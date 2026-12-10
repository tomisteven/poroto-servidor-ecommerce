const Subscription = require('../models/Subscription');
const SubscriptionDelivery = require('../models/SubscriptionDelivery');
const SubscriptionPlan = require('../models/SubscriptionPlan');
const PaymentAttempt = require('../models/PaymentAttempt');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const paymentService = require('./payment.service');
const deliveryService = require('./subscriptionDelivery.service');
const { getSubscriptionSettings, releaseFounderSpot } = require('./subscriptionSettings.service');
const { notifySubscriptionEvent } = require('./subscriptionNotification.service');
const { revalidate } = require('./revalidate.service');
const { addWeeks } = require('./subscriptionPricing.service');

function parseSubscriptionReference(reference) {
  const value = String(reference || '');
  const match = value.match(/^sub:([a-f0-9]{24})(?::delivery:([a-f0-9]{24}))?$/i);
  if (!match) return null;
  return { subscriptionId: match[1], deliveryId: match[2] || null };
}

function subscriptionReference(subscription, delivery = null) {
  const base = `sub:${subscription._id.toString()}`;
  return delivery ? `${base}:delivery:${delivery._id.toString()}` : base;
}

async function loadSubscriptionContext(subscriptionOrId) {
  const id = subscriptionOrId?._id || subscriptionOrId;
  const subscription = await Subscription.findById(id)
    .populate('user', 'name email phone')
    .populate('plan', 'name slug discountPercent frequencies');
  if (!subscription) {
    throw new AppError('La suscripción no existe.', 404, 'SUBSCRIPTION_NOT_FOUND');
  }
  return subscription;
}

function preapprovalStatusToSubscriptionStatus(status) {
  if (status === 'authorized') return 'active';
  if (status === 'paused') return 'paused';
  if (status === 'cancelled') return 'cancelled';
  if (status === 'pending') return 'pending';
  return null;
}

async function createPreapprovalForSubscription(subscriptionOrId, { req } = {}) {
  const subscription = await loadSubscriptionContext(subscriptionOrId);
  if (subscription.status === 'cancelled') {
    throw new AppError('La suscripción está cancelada.', 409, 'SUBSCRIPTION_CANCELLED');
  }
  if (!subscription.user?.email && !subscription.contact?.email) {
    throw new AppError(
      'La suscripción necesita un email de contacto para crear el débito automático.',
      422,
      'SUBSCRIPTION_EMAIL_REQUIRED'
    );
  }

  const pendingDelivery = await SubscriptionDelivery.findOne({
    subscription: subscription._id,
    paymentStatus: { $ne: 'paid' },
    status: { $nin: ['skipped', 'failed'] },
  }).sort('-scheduledDate');
  const amount =
    Number(pendingDelivery?.total) ||
    Number(subscription.totals?.total) ||
    Number(subscription.preapprovalAmount) ||
    0;
  if (amount <= 0) {
    throw new AppError(
      'Cargá primero un total o generá el ciclo antes de crear el débito automático.',
      422,
      'SUBSCRIPTION_WITHOUT_AMOUNT'
    );
  }

  const result = await paymentService.createPreapproval({
    subscription,
    payerEmail: subscription.user?.email || subscription.contact?.email,
    planName: subscription.planName || subscription.plan?.name,
    amount,
    notificationUrl: paymentService.getWebhookUrl(),
  });

  subscription.mpPreapprovalId = result.preapprovalId;
  subscription.preapprovalStatus = result.status;
  subscription.preapprovalCheckoutUrl = result.checkoutUrl;
  subscription.preapprovalAmount = amount;
  subscription.lastPreapprovalSyncAt = new Date();
  await subscription.save();

  await notifySubscriptionEvent('subscription.updated', subscription, {
    actorType: req?.user ? 'admin' : 'system',
    actor: req?.user?._id || null,
    message: 'Débito automático de Mercado Pago creado. Falta que el cliente autorice el preapproval.',
    data: {
      mpPreapprovalId: result.preapprovalId,
      checkoutUrl: result.checkoutUrl,
      amount,
    },
  });

  return result;
}

async function applyPreapprovalState(preapproval, { req } = {}) {
  if (!preapproval?.id) return null;
  const reference = parseSubscriptionReference(preapproval.external_reference);
  const subscription = await Subscription.findOne(
    reference?.subscriptionId
      ? { _id: reference.subscriptionId }
      : { mpPreapprovalId: preapproval.id }
  ).populate('user', 'name email phone');

  if (!subscription) return null;

  const previousStatus = subscription.status;
  const mappedStatus = preapprovalStatusToSubscriptionStatus(preapproval.status);
  subscription.mpPreapprovalId = preapproval.id;
  subscription.preapprovalStatus = preapproval.status || subscription.preapprovalStatus;
  subscription.lastPreapprovalSyncAt = new Date();
  if (preapproval.auto_recurring?.transaction_amount != null) {
    subscription.preapprovalAmount = Number(preapproval.auto_recurring.transaction_amount) || 0;
  }

  if (preapproval.next_payment_date) {
    const nextBillingDate = new Date(preapproval.next_payment_date);
    if (!Number.isNaN(nextBillingDate.getTime())) {
      const pendingCycle =
        subscription.nextBillingDate &&
        (await SubscriptionDelivery.exists({
          subscription: subscription._id,
          periodStart: subscription.nextBillingDate,
          paymentStatus: { $in: ['pending', 'failed'] },
          status: { $ne: 'skipped' },
        }));
      const isLater =
        !subscription.nextBillingDate ||
        nextBillingDate.getTime() > new Date(subscription.nextBillingDate).getTime();

      if (!pendingCycle && isLater) {
        const previousOffset =
          subscription.nextBillingDate && subscription.nextDeliveryDate
            ? Math.max(
                new Date(subscription.nextDeliveryDate).getTime() -
                  new Date(subscription.nextBillingDate).getTime(),
                0
              )
            : 24 * 60 * 60 * 1000;
        subscription.nextBillingDate = nextBillingDate;
        subscription.nextDeliveryDate = new Date(nextBillingDate.getTime() + previousOffset);
      }
    }
  }

  if (mappedStatus === 'cancelled' && subscription.status !== 'cancelled') {
    subscription.status = 'cancelled';
    subscription.cancelledAt = new Date();
    subscription.cancellationReason =
      subscription.cancellationReason || 'Cancelada desde Mercado Pago.';
    if (subscription.isFounder) await releaseFounderSpot();
  } else if (mappedStatus === 'paused') {
    if (subscription.status !== 'cancelled') subscription.status = 'paused';
  } else if (mappedStatus === 'active' && subscription.status !== 'cancelled') {
    if (subscription.status !== 'past_due') {
      subscription.status = 'active';
      subscription.lastPaymentError = '';
    }
  }

  await subscription.save();

  if (mappedStatus === 'cancelled' && previousStatus !== 'cancelled') {
    await notifySubscriptionEvent('subscription.cancelled', subscription, {
      actorType: 'system',
      message: 'Suscripción cancelada desde Mercado Pago.',
      email: true,
    });
  } else if (mappedStatus === 'paused' && previousStatus !== 'paused') {
    await notifySubscriptionEvent('subscription.paused', subscription, {
      actorType: 'system',
      message: 'Suscripción pausada desde Mercado Pago.',
      email: true,
    });
  } else if (mappedStatus === 'active' && previousStatus !== 'active') {
    await notifySubscriptionEvent('subscription.updated', subscription, {
      actorType: 'system',
      message: 'Suscripción autorizada en Mercado Pago.',
      data: { preapprovalStatus: preapproval.status },
    });
  }

  revalidate(['subscriptions'], ['/mi-suscripcion', '/suscripcion']).catch(() => {});
  return subscription;
}

async function nextAttemptNumber(delivery) {
  return (await PaymentAttempt.countDocuments({ delivery: delivery._id })) + 1;
}

async function createPaymentLinkForDelivery({
  subscription,
  delivery,
  attemptNumber,
  req,
  notify = true,
} = {}) {
  if (!subscription || !delivery) {
    throw new AppError('Falta la suscripción o el ciclo.', 422, 'SUBSCRIPTION_DELIVERY_REQUIRED');
  }
  if (delivery.paymentStatus === 'paid') {
    throw new AppError('Ese ciclo ya está pago.', 409, 'DELIVERY_ALREADY_PAID');
  }

  const user = subscription.user?._id
    ? subscription.user
    : subscription.user
      ? await User.findById(subscription.user).select('name email phone').lean()
      : null;
  const payer =
    user ||
    (subscription.contact?.firstName || subscription.contact?.email || subscription.contact?.phone
      ? {
          name: [subscription.contact.firstName, subscription.contact.lastName]
            .filter(Boolean)
            .join(' '),
          email: subscription.contact.email || '',
          phone: subscription.contact.phone || '',
        }
      : null);
  const attempt = attemptNumber || (await nextAttemptNumber(delivery));

  const preference = await paymentService.createSubscriptionPreference({
    subscription,
    delivery,
    payer,
    planName: subscription.planName || subscription.plan?.name,
    notificationUrl: paymentService.getWebhookUrl(),
  });

  const paymentAttempt = await PaymentAttempt.create({
    subscription: subscription._id,
    delivery: delivery._id,
    attemptNumber: attempt,
    provider: 'mercadopago',
    preferenceId: preference.preferenceId,
    externalReference: subscriptionReference(subscription, delivery),
    initPoint: preference.checkoutUrl,
    status: 'pending',
    amount: Number(delivery.total) || 0,
    idempotencyKey: `sub:${subscription._id}:delivery:${delivery._id}:attempt:${attempt}`,
  });

  delivery.paymentLinkUrl = preference.checkoutUrl;
  delivery.paymentNotifiedAt = new Date();
  delivery.lastPaymentAttemptAt = new Date();
  await delivery.save();

  if (notify) {
    await notifySubscriptionEvent(
      attempt > 1 ? 'payment.retry' : 'payment.upcoming',
      subscription,
      {
        delivery,
        actorType: req?.user ? 'admin' : 'system',
        actor: req?.user?._id || null,
        message:
          attempt > 1
            ? `Nuevo link de pago (intento ${attempt}).`
            : 'Link de pago del ciclo generado.',
        data: {
          paymentLink: preference.checkoutUrl,
          preferenceId: preference.preferenceId,
          paymentAttemptId: paymentAttempt._id.toString(),
          amount: delivery.total,
        },
        email: true,
      }
    );
  }

  return { delivery, paymentAttempt, checkoutUrl: preference.checkoutUrl };
}

async function markDeliveryPaid(deliveryOrId, paymentData = {}, { req, source = 'webhook' } = {}) {
  const deliveryId = deliveryOrId?._id || deliveryOrId;
  const current = await SubscriptionDelivery.findById(deliveryId);
  if (!current) {
    throw new AppError('La entrega no existe.', 404, 'DELIVERY_NOT_FOUND');
  }

  const previousSubscription = await Subscription.findById(current.subscription);
  const wasPastDue = previousSubscription?.status === 'past_due';
  const paidAt = paymentData.paidAt ? new Date(paymentData.paidAt) : new Date();
  const settings = await getSubscriptionSettings();

  const delivery = await SubscriptionDelivery.findOneAndUpdate(
    { _id: current._id, paymentStatus: { $ne: 'paid' } },
    {
      $set: {
        paymentStatus: 'paid',
        paidAt,
        paidAmount: Number(paymentData.amount) || current.total,
        failureReason: '',
        status: current.status === 'scheduled' ? 'paid' : current.status,
      },
    },
    { new: true }
  );

  if (!delivery) {
    const already = await SubscriptionDelivery.findById(current._id);
    if (already && !already.cycleAdvanced) {
      const subscription = await Subscription.findById(already.subscription);
      if (subscription) {
        await deliveryService.advanceSubscriptionCycle(subscription, already, {
          now: paidAt,
          settings,
        });
        already.cycleAdvanced = true;
        await already.save();
      }
    }
    return { delivery: already, alreadyPaid: true };
  }

  const stock = await deliveryService.reserveDeliveryStock(delivery);
  if (!stock.ok) {
    delivery.status = 'failed';
    delivery.failureReason = `Sin stock: ${stock.missing
      .map((item) => item.name)
      .join(', ')}`;
    await delivery.save();
    await notifySubscriptionEvent('delivery.stock_issue', previousSubscription || current, {
      delivery,
      actorType: 'system',
      message: 'El pago se confirmó pero falta stock de uno o más productos.',
      data: { missing: stock.missing },
      email: true,
    });
  }

  let attempt = null;
  if (paymentData.paymentId) {
    attempt = await PaymentAttempt.findOne({
      subscription: delivery.subscription,
      delivery: delivery._id,
      paymentId: String(paymentData.paymentId),
    });
  }
  if (!attempt) {
    attempt = await PaymentAttempt.findOne({
      subscription: delivery.subscription,
      delivery: delivery._id,
      status: 'paid',
    });
  }
  if (!attempt && paymentData.externalReference) {
    attempt = await PaymentAttempt.findOne({
      subscription: delivery.subscription,
      delivery: delivery._id,
      externalReference: paymentData.externalReference,
      status: 'pending',
    }).sort('-createdAt');
  }
  if (!attempt) {
    attempt = new PaymentAttempt({
      subscription: delivery.subscription,
      delivery: delivery._id,
      attemptNumber: await nextAttemptNumber(delivery),
      provider: paymentData.provider || 'mercadopago',
      preferenceId: paymentData.preferenceId || '',
      externalReference:
        paymentData.externalReference ||
        subscriptionReference({ _id: current.subscription }, delivery),
      amount: Number(paymentData.amount) || delivery.total,
    });
  }
  attempt.paymentId = String(paymentData.paymentId || attempt.paymentId || '');
  attempt.authorizedPaymentId = String(
    paymentData.authorizedPaymentId || attempt.authorizedPaymentId || ''
  );
  attempt.status = 'paid';
  attempt.statusDetail = paymentData.statusDetail || 'approved';
  attempt.paidAt = paidAt;
  await attempt.save();

  const subscription = await Subscription.findById(delivery.subscription);
  if (subscription) {
    const advanced = await deliveryService.advanceSubscriptionCycle(subscription, delivery, {
      now: paidAt,
      settings,
    });
    delivery.cycleAdvanced = true;
    await delivery.save();
    await notifySubscriptionEvent(
      wasPastDue ? 'payment.recovered' : 'payment.approved',
      subscription,
      {
        delivery,
        actorType: req?.user ? 'admin' : 'system',
        actor: req?.user?._id || null,
        message: wasPastDue
          ? 'Pago recuperado y ciclo avanzado.'
          : 'Pago confirmado y ciclo avanzado.',
        data: {
          amount: attempt.amount,
          paymentId: attempt.paymentId,
          authorizedPaymentId: attempt.authorizedPaymentId,
          source,
          nextBillingDate: advanced.nextBillingDate,
          nextDeliveryDate: advanced.nextDeliveryDate,
        },
        email: true,
      }
    );
  }

  revalidate(['subscriptions'], ['/mi-suscripcion', '/suscripcion']).catch(() => {});
  return { delivery, paymentAttempt: attempt, alreadyPaid: false };
}

async function markDeliveryFailed(deliveryOrId, failure = {}, { req, source = 'webhook' } = {}) {
  const deliveryId = deliveryOrId?._id || deliveryOrId;
  const delivery = await SubscriptionDelivery.findById(deliveryId);
  if (!delivery) throw new AppError('La entrega no existe.', 404, 'DELIVERY_NOT_FOUND');
  if (delivery.paymentStatus === 'paid') {
    return { delivery, ignored: true, reason: 'ALREADY_PAID' };
  }

  const subscription = await Subscription.findById(delivery.subscription);
  const settings = await getSubscriptionSettings();
  const maxAttempts = Math.max(
    (Number(settings.dunningRetryCount) || 3) + 1,
    1
  );

  delivery.paymentStatus = 'failed';
  delivery.failureReason = String(failure.reason || 'Pago rechazado.').slice(0, 1000);
  await delivery.save();

  if (subscription) {
    subscription.billingFailureCount = (Number(subscription.billingFailureCount) || 0) + 1;
    subscription.dunningStage = Math.min(
      subscription.billingFailureCount,
      Number(settings.dunningRetryCount) || 3
    );
    subscription.lastPaymentError = delivery.failureReason;
    if (subscription.billingFailureCount >= maxAttempts) {
      deliveryService.markSubscriptionPastDue(subscription, delivery.failureReason);
    }
    await subscription.save();

    await notifySubscriptionEvent('payment.failed', subscription, {
      delivery,
      actorType: req?.user ? 'admin' : 'system',
      actor: req?.user?._id || null,
      message: delivery.failureReason,
      data: {
        amount: paymentDataAmount(failure) || delivery.total,
        paymentId: failure.paymentId || '',
        authorizedPaymentId: failure.authorizedPaymentId || '',
        source,
        retryAttempt: failure.retryAttempt || null,
        billingFailureCount: subscription.billingFailureCount,
        status: subscription.status,
      },
      email: true,
    });
  }

  revalidate(['subscriptions'], ['/mi-suscripcion', '/suscripcion']).catch(() => {});
  return { delivery, subscription };
}

function paymentDataAmount(data = {}) {
  return Number(data.amount) || 0;
}

async function findUnpaidDelivery(subscriptionId) {
  return SubscriptionDelivery.findOne({
    subscription: subscriptionId,
    paymentStatus: { $in: ['pending', 'failed'] },
    status: { $nin: ['skipped', 'delivered', 'failed'] },
  }).sort('scheduledDate');
}

async function handleAuthorizedPaymentData(authorizedPayment) {
  if (!authorizedPayment?.id) return null;
  const subscription = await Subscription.findOne({
    mpPreapprovalId: authorizedPayment.preapproval_id,
  }).populate('user', 'name email phone');
  if (!subscription) return null;

  let delivery = null;
  if (authorizedPayment.debit_date) {
    const debit = new Date(authorizedPayment.debit_date);
    if (!Number.isNaN(debit.getTime())) {
      delivery = await SubscriptionDelivery.findOne({
        subscription: subscription._id,
        status: { $ne: 'skipped' },
        periodStart: {
          $gte: new Date(debit.getTime() - 24 * 60 * 60 * 1000),
          $lte: new Date(debit.getTime() + 24 * 60 * 60 * 1000),
        },
      }).sort('periodStart');
    }
  }
  if (!delivery) {
    const unpaidCount = await SubscriptionDelivery.countDocuments({
      subscription: subscription._id,
      paymentStatus: { $in: ['pending', 'failed'] },
      status: { $nin: ['skipped', 'delivered', 'failed'] },
    });
    if (unpaidCount === 1) {
      delivery = await findUnpaidDelivery(subscription._id);
    }
  }
  if (!delivery) {
    return { ignored: true, reason: 'DELIVERY_NOT_FOUND_FOR_INVOICE' };
  }

  const payment = authorizedPayment.payment || {};
  const attemptNumber =
    (Number(authorizedPayment.retry_attempt) || 0) +
    (await PaymentAttempt.countDocuments({ delivery: delivery._id })) +
    1;

  const attemptData = {
    subscription: subscription._id,
    delivery: delivery._id,
    attemptNumber,
    provider: 'mercadopago',
    paymentId: payment.id ? String(payment.id) : '',
    authorizedPaymentId: String(authorizedPayment.id),
    externalReference: subscriptionReference(subscription, delivery),
    status: payment.status || authorizedPayment.status || 'pending',
    statusDetail: payment.status_detail || authorizedPayment.status || '',
    amount: Number(authorizedPayment.transaction_amount) || delivery.total,
    rejectionReason:
      payment.status && payment.status !== 'approved'
        ? `Mercado Pago: ${payment.status} ${payment.status_detail || ''}`.trim()
        : '',
    idempotencyKey: `mp:authorized:${authorizedPayment.id}`,
  };

  await PaymentAttempt.findOneAndUpdate(
    { idempotencyKey: attemptData.idempotencyKey },
    { $set: attemptData },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  if (payment.status === 'approved') {
    return markDeliveryPaid(delivery._id, {
      paymentId: payment.id,
      authorizedPaymentId: authorizedPayment.id,
      amount: authorizedPayment.transaction_amount,
      statusDetail: payment.status_detail,
      provider: 'mercadopago',
      externalReference: subscriptionReference(subscription, delivery),
    });
  }

  if (['rejected', 'cancelled', 'refunded', 'charged_back'].includes(payment.status)) {
    return markDeliveryFailed(delivery._id, {
      reason:
        attemptData.rejectionReason || `Pago ${payment.status || 'rechazado'} en Mercado Pago.`,
      amount: authorizedPayment.transaction_amount,
      paymentId: payment.id,
      authorizedPaymentId: authorizedPayment.id,
      retryAttempt: authorizedPayment.retry_attempt,
    });
  }

  return { delivery, ignored: true, status: authorizedPayment.status || payment.status };
}

async function handlePaymentData(payment) {
  if (!payment?.id) return null;
  let delivery = null;
  const attempt = await PaymentAttempt.findOne({ paymentId: String(payment.id) });

  if (attempt?.delivery) {
    delivery = await SubscriptionDelivery.findById(attempt.delivery);
  }

  const reference = parseSubscriptionReference(
    payment.external_reference || payment.metadata?.external_reference
  );
  if (!delivery && reference?.deliveryId) {
    delivery = await SubscriptionDelivery.findById(reference.deliveryId);
  }
  if (!delivery && reference?.subscriptionId) {
    delivery = await findUnpaidDelivery(reference.subscriptionId);
  }
  if (!delivery) return null;

  const subscription = await Subscription.findById(delivery.subscription).populate(
    'user',
    'name email phone'
  );

  if (payment.status === 'approved') {
    return markDeliveryPaid(delivery._id, {
      paymentId: payment.id,
      amount: payment.transaction_amount,
      statusDetail: payment.status_detail,
      provider: 'mercadopago',
      externalReference: payment.external_reference,
    });
  }

  if (['rejected', 'cancelled', 'refunded', 'charged_back'].includes(payment.status)) {
    return markDeliveryFailed(delivery._id, {
      reason: `Mercado Pago: ${payment.status} ${payment.status_detail || ''}`.trim(),
      amount: payment.transaction_amount,
      paymentId: payment.id,
      source: 'payment',
    });
  }

  return { delivery, subscription, ignored: true, status: payment.status };
}

async function syncSubscriptionWithMercadoPago(subscriptionOrId) {
  const subscription = await loadSubscriptionContext(subscriptionOrId);
  if (!subscription.mpPreapprovalId) {
    throw new AppError(
      'La suscripción no tiene un preapproval de Mercado Pago.',
      422,
      'MISSING_PREAPPROVAL'
    );
  }

  const preapproval = await paymentService.getPreapproval(subscription.mpPreapprovalId);
  const updated = await applyPreapprovalState(preapproval);

  let authorizedPayments = [];
  try {
    const search = await paymentService.searchAuthorizedPayments({
      preapprovalId: subscription.mpPreapprovalId,
      limit: 10,
    });
    authorizedPayments = search?.results || [];
  } catch (error) {
    console.error('[subscriptions] no se pudieron buscar pagos autorizados:', error.message);
  }

  const results = [];
  for (const invoice of authorizedPayments.slice().reverse()) {
    if (invoice.payment?.status === 'approved' || invoice.status === 'recycling') {
      results.push(await handleAuthorizedPaymentData(invoice));
    }
  }

  return { subscription: updated, authorizedPayments: authorizedPayments.length, results };
}

async function retryPaymentForSubscription(subscriptionOrId, { req } = {}) {
  const subscription = await loadSubscriptionContext(subscriptionOrId);
  if (subscription.status === 'cancelled') {
    throw new AppError('La suscripción está cancelada.', 409, 'SUBSCRIPTION_CANCELLED');
  }

  if (subscription.paymentMethod === 'mp_preapproval' && subscription.mpPreapprovalId) {
    const preapproval = await paymentService.getPreapproval(subscription.mpPreapprovalId);
    await applyPreapprovalState(preapproval, { req });
    if (preapproval.status !== 'authorized') {
      throw new AppError(
        'El débito automático todavía no está autorizado. Compartí el link de autorización con el cliente.',
        409,
        'PREAPPROVAL_NOT_AUTHORIZED',
        { checkoutUrl: subscription.preapprovalCheckoutUrl }
      );
    }
    return {
      mode: 'mp_preapproval',
      preapproval,
      message: 'Mercado Pago reintenta el cobro automáticamente. Sincronizamos el estado.',
    };
  }

  let delivery = await findUnpaidDelivery(subscription._id);
  if (!delivery) {
    const settings = await getSubscriptionSettings();
    const ensured = await deliveryService.ensureDeliveryForSubscription(subscription, {
      settings,
    });
    delivery = ensured.delivery;
  }

  return createPaymentLinkForDelivery({ subscription, delivery, req });
}

async function createPaymentLinkForUpcomingDelivery(subscriptionOrId, { req } = {}) {
  const subscription = await loadSubscriptionContext(subscriptionOrId);
  if (subscription.status === 'cancelled') {
    throw new AppError('La suscripción está cancelada.', 409, 'SUBSCRIPTION_CANCELLED');
  }
  const settings = await getSubscriptionSettings();
  const ensured = await deliveryService.ensureDeliveryForSubscription(subscription, {
    settings,
  });
  return createPaymentLinkForDelivery({
    subscription,
    delivery: ensured.delivery,
    req,
  });
}

async function markDeliveryPaidManually(
  subscriptionOrId,
  deliveryId,
  { amount, note } = {},
  { req } = {}
) {
  const subscription = await loadSubscriptionContext(subscriptionOrId);
  const delivery = await SubscriptionDelivery.findOne({
    _id: deliveryId,
    subscription: subscription._id,
  });
  if (!delivery) {
    throw new AppError('La entrega no pertenece a esa suscripción.', 404, 'DELIVERY_NOT_FOUND');
  }

  const result = await markDeliveryPaid(
    delivery._id,
    {
      amount: amount || delivery.total,
      statusDetail: note || 'Confirmado manualmente desde el panel',
      provider: 'manual',
    },
    { req, source: 'admin' }
  );

  return result;
}

async function createPreapprovalForExistingSubscription(subscriptionId, { req } = {}) {
  return createPreapprovalForSubscription(subscriptionId, { req });
}

module.exports = {
  parseSubscriptionReference,
  subscriptionReference,
  createPreapprovalForSubscription,
  createPreapprovalForExistingSubscription,
  applyPreapprovalState,
  createPaymentLinkForDelivery,
  createPaymentLinkForUpcomingDelivery,
  markDeliveryPaid,
  markDeliveryFailed,
  markDeliveryPaidManually,
  handleAuthorizedPaymentData,
  handlePaymentData,
  syncSubscriptionWithMercadoPago,
  retryPaymentForSubscription,
  findUnpaidDelivery,
};
