const Subscription = require('../models/Subscription');
const SubscriptionDelivery = require('../models/SubscriptionDelivery');
const PaymentAttempt = require('../models/PaymentAttempt');
const SubscriptionEvent = require('../models/SubscriptionEvent');
const SubscriptionPlan = require('../models/SubscriptionPlan');
const PetProfile = require('../models/PetProfile');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { getSubscriptionSettings, assertFrequencyAllowed, releaseFounderSpot } = require('./subscriptionSettings.service');
const { assertSubscriptionChangeAllowed, addWeeks } = require('./subscriptionPricing.service');
const paymentService = require('./payment.service');
const subscriptionPayment = require('./subscriptionPayment.service');
const subscriptionScheduler = require('./subscriptionScheduler.service');
const { revalidate } = require('./revalidate.service');
const { SUBSCRIPTION_STATUS } = require('../config/constants');
const { buildSubscriptionReference } = require('../utils/subscriptionNumber');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function withId(document) {
  if (!document) return null;
  return {
    ...document,
    id: document._id ? document._id.toString() : document.id,
    _id: undefined,
  };
}

function serializeSubscription(subscription) {
  if (!subscription) return null;
  const totals = subscription.totals || {};
  const contact = subscription.contact || {};
  const user =
    subscription.user && subscription.user._id
      ? {
          id: subscription.user._id.toString(),
          name: subscription.user.name,
          email: subscription.user.email,
          phone: subscription.user.phone,
        }
      : subscription.user
        ? { id: String(subscription.user) }
        : contact.firstName || contact.lastName || contact.email || contact.phone
          ? {
              id: null,
              name: [contact.firstName, contact.lastName].filter(Boolean).join(' '),
              email: contact.email || '',
              phone: contact.phone || '',
            }
          : null;
  return {
    ...withId(subscription),
    subscriptionNumber: buildSubscriptionReference(subscription),
    user,
    contact,
    plan: subscription.plan && subscription.plan._id
      ? {
          id: subscription.plan._id.toString(),
          name: subscription.plan.name,
          slug: subscription.plan.slug,
          type: subscription.plan.type,
          discountPercent: subscription.plan.discountPercent,
        }
      : subscription.plan
        ? { id: String(subscription.plan) }
        : null,
    pets: (subscription.pets || []).map((pet) =>
      pet && pet._id
        ? { id: pet._id.toString(), name: pet.name, type: pet.type }
        : { id: String(pet) }
    ),
    itemsCount: (subscription.items || []).length,
    totals: {
      subtotal: Number(totals.subtotal) || 0,
      discount: Number(totals.discount) || 0,
      shipping: Number(totals.shipping) || 0,
      total: Number(totals.total) || 0,
      productCost: totals.productCost ?? null,
      shippingCost: totals.shippingCost ?? null,
      profit: totals.profit ?? null,
      margin: totals.margin ?? null,
      costComplete: Boolean(totals.costComplete),
      costSource: totals.costSource || '',
      calculatedAt: totals.calculatedAt || null,
    },
  };
}

async function listSubscriptions(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });
  const filter = {};

  if (SUBSCRIPTION_STATUS.includes(query.status)) filter.status = query.status;
  if (query.frequency) filter.frequencyWeeks = Number(query.frequency);
  if (query.founder === 'true') filter.isFounder = true;
  if (query.founder === 'false') filter.isFounder = false;
  if (query.plan && /^[a-f0-9]{24}$/i.test(query.plan)) filter.plan = query.plan;
  if (query.zone) filter.zone = { $regex: escapeRegex(query.zone), $options: 'i' };

  const search = String(query.search || '').trim();
  if (search) {
    const escaped = escapeRegex(search);
    const users = await User.find({
      $or: [
        { name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
        { phone: { $regex: escaped, $options: 'i' } },
      ],
    })
      .select('_id')
      .limit(100)
      .lean();
    filter.$or = [
      { subscriptionNumber: { $regex: escaped, $options: 'i' } },
      { user: { $in: users.map((user) => user._id) } },
      { 'contact.firstName': { $regex: escaped, $options: 'i' } },
      { 'contact.lastName': { $regex: escaped, $options: 'i' } },
      { 'contact.email': { $regex: escaped, $options: 'i' } },
      { 'contact.phone': { $regex: escaped, $options: 'i' } },
    ];
  }

  const [items, total] = await Promise.all([
    Subscription.find(filter)
      .populate('user', 'name email phone')
      .populate('plan', 'name slug type discountPercent')
      .populate('pets', 'name type')
      .sort('nextDeliveryDate -createdAt')
      .skip(skip)
      .limit(limit)
      .lean(),
    Subscription.countDocuments(filter),
  ]);

  return {
    items: items.map(serializeSubscription),
    pagination: buildPagination(total, page, limit),
  };
}

async function getSubscriptionDetail(id) {
  const subscription = await Subscription.findById(id)
    .populate('user', 'name email phone dni')
    .populate('plan', 'name slug type discountPercent frequencies')
    .populate('pets', 'name type ageYears weightKg currentBrand allergies restrictions birthday')
    .lean();

  if (!subscription) {
    throw new AppError('La suscripción no existe.', 404, 'SUBSCRIPTION_NOT_FOUND');
  }

  const [deliveries, paymentAttempts, events] = await Promise.all([
    SubscriptionDelivery.find({ subscription: id })
      .sort('-scheduledDate')
      .limit(50)
      .lean(),
    PaymentAttempt.find({ subscription: id })
      .sort('-createdAt -attemptNumber')
      .limit(50)
      .lean(),
    SubscriptionEvent.find({ subscription: id })
      .populate('actor', 'name email')
      .sort('-createdAt')
      .limit(100)
      .lean(),
  ]);

  return {
    subscription: {
      ...serializeSubscription(subscription),
      items: (subscription.items || []).map((item) => ({
        ...item,
        id: item._id ? item._id.toString() : item.id,
        _id: undefined,
      })),
    },
    deliveries: deliveries.map(withId),
    paymentAttempts: paymentAttempts.map(withId),
    events: events.map((event) => ({
      ...withId(event),
      actor: event.actor && event.actor._id
        ? { id: event.actor._id.toString(), name: event.actor.name, email: event.actor.email }
        : null,
    })),
  };
}

async function addEvent(subscriptionId, type, { req, message = '', data, delivery = null } = {}) {
  await SubscriptionEvent.create({
    subscription: subscriptionId,
    delivery,
    type,
    actorType: req?.user ? 'admin' : 'system',
    actor: req?.user?._id || null,
    message,
    data,
  });
}

async function applySubscriptionAction(id, payload = {}, req = null) {
  const subscription = await Subscription.findById(id);
  if (!subscription) {
    throw new AppError('La suscripción no existe.', 404, 'SUBSCRIPTION_NOT_FOUND');
  }

  const [settings, plan] = await Promise.all([
    getSubscriptionSettings(),
    SubscriptionPlan.findById(subscription.plan).lean(),
  ]);
  const force = payload.force !== false;
  const now = new Date();

  if (subscription.status === 'cancelled') {
    throw new AppError(
      'La suscripción está cancelada. Creá una nueva suscripción para reactivar el servicio.',
      409,
      'SUBSCRIPTION_CANCELLED'
    );
  }

  if (payload.action === 'activate') {
    subscription.status = 'active';
    if (!subscription.nextBillingDate) subscription.nextBillingDate = now;
    if (!subscription.nextDeliveryDate) {
      subscription.nextDeliveryDate = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    }
    await subscription.save();
    await addEvent(id, 'subscription.resumed', {
      req,
      message: payload.reason || 'Suscripción activada desde el panel.',
    });
  } else if (payload.action === 'pause') {
    assertSubscriptionChangeAllowed(subscription, settings, { now, force });
    if (subscription.mpPreapprovalId && subscription.preapprovalStatus === 'authorized') {
      try {
        await paymentService.pausePreapproval(subscription.mpPreapprovalId);
        subscription.preapprovalStatus = 'paused';
      } catch (error) {
        console.error('[subscriptions] no se pudo pausar el preapproval:', error.message);
      }
    }
    subscription.status = 'paused';
    subscription.pausedUntil = payload.pausedUntil || null;
    await subscription.save();
    await addEvent(id, 'subscription.paused', {
      req,
      message: payload.reason || 'Suscripción pausada desde el panel.',
      data: { pausedUntil: subscription.pausedUntil },
    });
  } else if (payload.action === 'resume') {
    if (subscription.mpPreapprovalId && subscription.preapprovalStatus === 'paused') {
      try {
        await paymentService.resumePreapproval(subscription.mpPreapprovalId);
        subscription.preapprovalStatus = 'authorized';
      } catch (error) {
        console.error('[subscriptions] no se pudo reanudar el preapproval:', error.message);
      }
    }
    subscription.status = 'active';
    subscription.pausedUntil = null;
    if (!subscription.nextBillingDate) subscription.nextBillingDate = now;
    if (!subscription.nextDeliveryDate) subscription.nextDeliveryDate = now;
    await subscription.save();
    await addEvent(id, 'subscription.resumed', {
      req,
      message: 'Suscripción reanudada desde el panel.',
    });
  } else if (payload.action === 'cancel') {
    assertSubscriptionChangeAllowed(subscription, settings, { now, force });
    let preapprovalError = '';
    if (subscription.mpPreapprovalId && subscription.preapprovalStatus !== 'cancelled') {
      try {
        await paymentService.cancelPreapproval(subscription.mpPreapprovalId);
        subscription.preapprovalStatus = 'cancelled';
      } catch (error) {
        preapprovalError = error.message;
        subscription.lastPaymentError =
          'No se pudo cancelar el preapproval en Mercado Pago; revisar manualmente.';
        console.error('[subscriptions] no se pudo cancelar el preapproval:', error.message);
      }
    }
    subscription.status = 'cancelled';
    subscription.cancelledAt = now;
    subscription.cancellationReason = payload.reason || '';
    if (subscription.isFounder) {
      await releaseFounderSpot();
      subscription.isFounder = false;
    }
    await subscription.save();
    await addEvent(id, 'subscription.cancelled', {
      req,
      message: payload.reason || 'Suscripción cancelada desde el panel.',
      data: { reason: subscription.cancellationReason, preapprovalError },
    });
  } else if (payload.action === 'skip') {
    assertSubscriptionChangeAllowed(subscription, settings, { now, force });
    subscription.skipNext = true;
    await subscription.save();
    await addEvent(id, 'subscription.skipped', {
      req,
      message: payload.reason || 'Próximo envío marcado como salteado.',
    });
  } else if (payload.action === 'updateFrequency') {
    assertSubscriptionChangeAllowed(subscription, settings, { now, force });
    const frequency = assertFrequencyAllowed(payload.frequencyWeeks, plan || {}, settings);
    const previous = subscription.frequencyWeeks;
    if (subscription.mpPreapprovalId && subscription.preapprovalStatus === 'authorized') {
      try {
        await paymentService.cancelPreapproval(subscription.mpPreapprovalId);
        subscription.preapprovalStatus = 'cancelled';
      } catch (error) {
        console.error('[subscriptions] no se pudo cancelar el preapproval:', error.message);
        throw new AppError(
          'No se pudo cancelar el débito automático en Mercado Pago. Revisá el estado del preapproval antes de cambiar la frecuencia.',
          502,
          'PREAPPROVAL_CANCEL_FAILED'
        );
      }
    }
    subscription.frequencyWeeks = frequency;
    if (subscription.nextBillingDate) {
      subscription.nextBillingDate = addWeeks(subscription.nextBillingDate, frequency - previous);
    }
    if (subscription.nextDeliveryDate) {
      subscription.nextDeliveryDate = addWeeks(subscription.nextDeliveryDate, frequency - previous);
    }
    await subscription.save();
    await addEvent(id, 'subscription.updated', {
      req,
      message: `Frecuencia actualizada de ${previous} a ${frequency} semanas.${
        subscription.preapprovalStatus === 'cancelled'
          ? ' El débito automático anterior quedó cancelado y hace falta autorizar uno nuevo.'
          : ''
      }`,
      data: { previousFrequency: previous, frequencyWeeks: frequency },
    });
  } else if (payload.action === 'reschedule') {
    if (payload.nextBillingDate) subscription.nextBillingDate = payload.nextBillingDate;
    if (payload.nextDeliveryDate) subscription.nextDeliveryDate = payload.nextDeliveryDate;
    await subscription.save();
    await addEvent(id, 'subscription.updated', {
      req,
      message: 'Fechas de cobro/entrega reprogramadas.',
      data: {
        nextBillingDate: subscription.nextBillingDate,
        nextDeliveryDate: subscription.nextDeliveryDate,
      },
    });
  } else {
    throw new AppError('La acción no es válida.', 422, 'INVALID_SUBSCRIPTION_ACTION');
  }

  revalidate(['subscriptions'], ['/suscripcion', '/mi-suscripcion']).catch(() => {});
  return getSubscriptionDetail(id);
}

async function createPreapproval(id, { req } = {}) {
  return subscriptionPayment.createPreapprovalForSubscription(id, { req });
}

async function createPaymentLink(id, { req } = {}) {
  return subscriptionPayment.createPaymentLinkForUpcomingDelivery(id, { req });
}

async function retryPayment(id, { req } = {}) {
  return subscriptionPayment.retryPaymentForSubscription(id, { req });
}

async function syncPayment(id) {
  return subscriptionPayment.syncSubscriptionWithMercadoPago(id);
}

async function markDeliveryPaid(id, deliveryId, payload = {}, req = null) {
  return subscriptionPayment.markDeliveryPaidManually(id, deliveryId, payload, { req });
}

async function runSchedulerNow() {
  return subscriptionScheduler.runSubscriptionScheduler();
}

async function getSchedulerStatus() {
  return subscriptionScheduler.getSchedulerStatus();
}

module.exports = {
  listSubscriptions,
  getSubscriptionDetail,
  applySubscriptionAction,
  serializeSubscription,
  addEvent,
  createPreapproval,
  createPaymentLink,
  retryPayment,
  syncPayment,
  markDeliveryPaid,
  runSchedulerNow,
  getSchedulerStatus,
};
