const crypto = require('crypto');
const Subscription = require('../models/Subscription');
const SubscriptionDelivery = require('../models/SubscriptionDelivery');
const PaymentAttempt = require('../models/PaymentAttempt');
const SchedulerLock = require('../models/SchedulerLock');
const SiteSettings = require('../models/SiteSettings');
const { getSubscriptionSettings } = require('./subscriptionSettings.service');
const {
  ensureDeliveryForSubscription,
  createSkippedDelivery,
  advanceSubscriptionCycle,
  markSubscriptionPastDue,
  addDays,
} = require('./subscriptionDelivery.service');
const { calculatePriceChange } = require('./subscriptionPricing.service');
const paymentService = require('./payment.service');
const subscriptionPayment = require('./subscriptionPayment.service');
const { notifySubscriptionEvent } = require('./subscriptionNotification.service');
const { revalidate } = require('./revalidate.service');

const LOCK_KEY = 'subscriptions-daily';
const LOCK_MINUTES = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(later, earlier) {
  return Math.floor((new Date(later).getTime() - new Date(earlier).getTime()) / DAY_MS);
}

function maxDunningAttempts(settings = {}) {
  return Math.max(Number(settings.dunningRetryCount) || 3, 0) + 1;
}

function dunningIntervalDays(settings = {}, attemptNumber = 0) {
  const intervals = Array.isArray(settings.dunningIntervalsDays)
    ? settings.dunningIntervalsDays.map(Number).filter((value) => value > 0)
    : [];
  if (!intervals.length) return 5;
  return intervals[Math.min(Math.max(attemptNumber, 0), intervals.length - 1)];
}

async function acquireSchedulerLock(owner) {
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60 * 1000);

  const existing = await SchedulerLock.findOneAndUpdate(
    {
      key: LOCK_KEY,
      $or: [{ lockedUntil: { $lte: now } }, { lockedUntil: null }],
    },
    { $set: { owner, lockedUntil, lastStatus: 'running', lastError: '' } },
    { new: true }
  );
  if (existing) return existing;

  try {
    return await SchedulerLock.create({
      key: LOCK_KEY,
      owner,
      lockedUntil,
      lastStatus: 'running',
    });
  } catch (error) {
    if (error.code === 11000) return null;
    throw error;
  }
}

async function releaseSchedulerLock(owner, { status, summary, error } = {}) {
  const now = new Date();
  await SchedulerLock.updateOne(
    { key: LOCK_KEY, owner },
    {
      $set: {
        lockedUntil: new Date(0),
        lastRunAt: now,
        lastFinishedAt: now,
        lastStatus: status || 'success',
        lastSummary: summary || null,
        lastError: error ? String(error.message || error).slice(0, 2000) : '',
      },
    }
  );
}

async function resumePausedSubscriptions(now) {
  const subscriptions = await Subscription.find({
    status: 'paused',
    pausedUntil: { $ne: null, $lte: now },
  }).limit(100);

  for (const subscription of subscriptions) {
    subscription.status = 'active';
    subscription.pausedUntil = null;
    await subscription.save();
    await notifySubscriptionEvent('subscription.resumed', subscription, {
      actorType: 'system',
      message: 'Suscripción reanudada automáticamente.',
      data: { reason: 'pausedUntil_reached' },
    });
  }

  return { resumed: subscriptions.length };
}

async function syncPreapprovals(now, { limit = 40 } = {}) {
  const sixHoursAgo = new Date(now.getTime() - 6 * 60 * 60 * 1000);
  const subscriptions = await Subscription.find({
    mpPreapprovalId: { $nin: ['', null] },
    status: { $in: ['active', 'past_due', 'paused', 'pending'] },
    nextBillingDate: { $ne: null, $lte: addDays(now, 15) },
    $or: [
      { lastPreapprovalSyncAt: null },
      { lastPreapprovalSyncAt: { $lt: sixHoursAgo } },
    ],
  })
    .limit(limit)
    .lean();

  let synced = 0;
  let errors = 0;

  for (const subscription of subscriptions) {
    try {
      const preapproval = await paymentService.getPreapproval(subscription.mpPreapprovalId);
      const updated = await subscriptionPayment.applyPreapprovalState(preapproval);
      synced += 1;

      if (updated) {
        const hasPendingDelivery = await SubscriptionDelivery.exists({
          subscription: updated._id,
          paymentStatus: { $in: ['pending', 'failed'] },
          status: { $nin: ['skipped', 'delivered', 'failed'] },
        });
        if (hasPendingDelivery) {
          const search = await paymentService.searchAuthorizedPayments({
            preapprovalId: subscription.mpPreapprovalId,
            limit: 5,
          });
          for (const invoice of (search?.results || []).slice().reverse()) {
            if (
              invoice.payment?.status === 'approved' ||
              invoice.status === 'recycling'
            ) {
              await subscriptionPayment.handleAuthorizedPaymentData(invoice);
            }
          }
        }
      }
    } catch (error) {
      errors += 1;
      console.error(
        `[scheduler] no se pudo sincronizar preapproval ${subscription.mpPreapprovalId}:`,
        error.message
      );
    }
  }

  return { checked: subscriptions.length, synced, errors };
}

async function reconcilePendingPayments(now, { limit = 30 } = {}) {
  const attempts = await PaymentAttempt.find({
    status: 'pending',
    externalReference: { $regex: /^sub:/ },
    createdAt: { $gte: addDays(now, -30) },
  })
    .sort('createdAt')
    .limit(limit)
    .lean();

  let checked = 0;
  let updated = 0;
  let errors = 0;

  for (const attempt of attempts) {
    try {
      const search = await paymentService.searchPayments({
        externalReference: attempt.externalReference,
        limit: 5,
      });
      const payments = (search?.results || [])
        .slice()
        .sort(
          (a, b) =>
            new Date(b.date_created || b.date_last_updated || 0).getTime() -
            new Date(a.date_created || a.date_last_updated || 0).getTime()
        );

      for (const payment of payments) {
        if (
          payment.status === 'approved' ||
          ['rejected', 'cancelled', 'refunded', 'charged_back'].includes(payment.status)
        ) {
          const result = await subscriptionPayment.handlePaymentData(payment);
          if (result && !result.ignored) updated += 1;
        }
      }
      checked += 1;
    } catch (error) {
      errors += 1;
      console.error(
        `[scheduler] no se pudo conciliar el intento ${attempt._id}:`,
        error.message
      );
    }
  }

  return { checked, updated, errors };
}

async function detectPriceChanges(now, settings, siteSettings) {
  const noticeDays = Math.max(Number(settings.priceChangeNoticeDays) || 7, 0);
  const threshold = Number(settings.priceChangeThresholdPercent) || 5;
  const subscriptions = await Subscription.find({
    status: 'active',
    nextBillingDate: { $ne: null, $lte: addDays(now, noticeDays) },
  })
    .populate('plan')
    .limit(100);

  let notified = 0;

  for (const subscription of subscriptions) {
    if (
      subscription.priceChangeNotifiedFor &&
      subscription.nextBillingDate &&
      new Date(subscription.priceChangeNotifiedFor).getTime() ===
        new Date(subscription.nextBillingDate).getTime()
    ) {
      continue;
    }

    const lastDelivery = await SubscriptionDelivery.findOne({
      subscription: subscription._id,
      paymentStatus: 'paid',
    })
      .sort('-scheduledDate')
      .lean();
    const previousTotal = Number(lastDelivery?.total || subscription.totals?.total) || 0;
    if (previousTotal <= 0) continue;

    try {
      const snapshot = await subscriptionDeliverySnapshot(subscription, {
        now,
        settings,
        siteSettings,
      });
      const change = calculatePriceChange(previousTotal, snapshot.total, threshold);
      if (!change.changed) continue;

      subscription.priceChangeNotifiedFor = subscription.nextBillingDate;
      await subscription.save();
      notified += 1;

      await notifySubscriptionEvent('price.changed', subscription, {
        actorType: 'system',
        message: `El total del próximo ciclo cambió un ${change.percent}%.`,
        data: {
          previousTotal,
          nextTotal: snapshot.total,
          difference: change.difference,
          percent: change.percent,
          thresholdPercent: threshold,
          nextBillingDate: subscription.nextBillingDate,
        },
        email: true,
      });
    } catch (error) {
      console.error(
        `[scheduler] no se pudo cotizar el cambio de precio de ${subscription._id}:`,
        error.message
      );
    }
  }

  return { checked: subscriptions.length, notified };
}

async function subscriptionDeliverySnapshot(subscription, { now, settings, siteSettings }) {
  const { buildDeliverySnapshot } = require('./subscriptionDelivery.service');
  return buildDeliverySnapshot({
    subscription,
    plan: subscription.plan,
    settings,
    siteSettings,
    now,
  });
}

async function schedulePaymentForDelivery(subscription, delivery, { settings, now }) {
  if (delivery.paymentStatus === 'paid') return { action: 'already_paid' };
  if (['skipped', 'delivered', 'failed'].includes(delivery.status)) {
    return { action: 'ignored_status' };
  }

  if (subscription.paymentMethod === 'mp_preapproval' && subscription.mpPreapprovalId) {
    if (subscription.preapprovalStatus === 'authorized') {
      const amount = Number(delivery.total) || 0;
      if (amount > 0 && Number(subscription.preapprovalAmount) !== amount) {
        await paymentService.updatePreapproval(subscription.mpPreapprovalId, { amount });
        subscription.preapprovalAmount = amount;
        subscription.lastPreapprovalSyncAt = now;
        await subscription.save();
        await notifySubscriptionEvent('subscription.updated', subscription, {
          delivery,
          actorType: 'system',
          message: 'Monto del débito automático actualizado para el próximo cobro.',
          data: { amount, preapprovalId: subscription.mpPreapprovalId },
        });
      }
      if (!delivery.paymentNotifiedAt) {
        delivery.paymentNotifiedAt = now;
        await delivery.save();
        await notifySubscriptionEvent('payment.upcoming', subscription, {
          delivery,
          actorType: 'system',
          message: 'Próximo cobro automático de Mercado Pago.',
          data: {
            amount,
            paymentMethod: 'mp_preapproval',
            preapprovalId: subscription.mpPreapprovalId,
            nextBillingDate: subscription.nextBillingDate,
          },
          email: true,
        });
      }
      return { action: 'preapproval_updated' };
    }

    // Si el preapproval no está autorizado, generamos un link de pago como
    // respaldo para no bloquear la entrega.
    try {
      await subscriptionPayment.createPaymentLinkForDelivery({
        subscription,
        delivery,
      });
      return { action: 'fallback_payment_link' };
    } catch (error) {
      if (!delivery.paymentNotifiedAt) {
        delivery.paymentNotifiedAt = now;
        await delivery.save();
        await notifySubscriptionEvent('payment.upcoming', subscription, {
          delivery,
          actorType: 'system',
          message: 'El débito automático aún no está autorizado y no se pudo generar el link.',
          data: {
            amount: delivery.total,
            paymentMethod: 'mp_preapproval',
            preapprovalStatus: subscription.preapprovalStatus,
            error: error.message,
          },
          email: true,
        });
      }
      return { action: 'preapproval_pending' };
    }
  }

  if (subscription.paymentMethod === 'transferencia') {
    if (!delivery.paymentNotifiedAt) {
      delivery.paymentNotifiedAt = now;
      await delivery.save();
      await notifySubscriptionEvent('payment.upcoming', subscription, {
        delivery,
        actorType: 'system',
        message: 'Ciclo listo para transferencia. Enviar comprobante al confirmar.',
        data: {
          amount: delivery.total,
          paymentMethod: 'transferencia',
          cycleLabel: delivery.cycleLabel,
        },
        email: true,
      });
    }
    return { action: 'transfer_notice' };
  }

  if (!delivery.paymentLinkUrl) {
    await subscriptionPayment.createPaymentLinkForDelivery({ subscription, delivery });
    return { action: 'payment_link_created' };
  }

  return { action: 'payment_link_exists' };
}

async function createUpcomingDeliveries(now, settings, siteSettings) {
  const leadDays = Math.max(Number(settings.billingLeadDays) || 4, 0);
  const subscriptions = await Subscription.find({
    status: 'active',
    nextBillingDate: { $ne: null, $lte: addDays(now, leadDays) },
  })
    .populate('plan')
    .limit(100);

  let created = 0;
  let skipped = 0;
  let scheduled = 0;
  let errors = 0;

  for (const subscription of subscriptions) {
    try {
      if (subscription.skipNext) {
        const result = await createSkippedDelivery(subscription, { now });
        if (result.created) {
          skipped += 1;
          await notifySubscriptionEvent('subscription.skipped', subscription, {
            delivery: result.delivery,
            actorType: 'system',
            message: 'Próximo ciclo salteado. Avanzamos la fecha sin cobrar.',
            data: { cycleLabel: result.delivery.cycleLabel },
          });
        }
        await advanceSubscriptionCycle(subscription, result.delivery, { now, settings });
        continue;
      }

      const result = await ensureDeliveryForSubscription(subscription, {
        now,
        settings,
        siteSettings,
        plan: subscription.plan,
      });

      if (result.created) {
        created += 1;
        await notifySubscriptionEvent('delivery.scheduled', subscription, {
          delivery: result.delivery,
          actorType: 'system',
          message: 'Ciclo y entrega programados.',
          data: {
            cycleLabel: result.delivery.cycleLabel,
            total: result.delivery.total,
            scheduledDate: result.delivery.scheduledDate,
          },
          email: true,
        });
      }

      const payment = await schedulePaymentForDelivery(subscription, result.delivery, {
        settings,
        now,
      });
      if (payment.action !== 'already_paid' && payment.action !== 'ignored_status') {
        scheduled += 1;
      }
    } catch (error) {
      errors += 1;
      console.error(
        `[scheduler] no se pudo programar el ciclo de ${subscription._id}:`,
        error.message
      );
    }
  }

  return { checked: subscriptions.length, created, skipped, scheduled, errors };
}

async function processDunning(now, settings) {
  const deliveries = await SubscriptionDelivery.find({
    paymentStatus: { $in: ['pending', 'failed'] },
    status: { $nin: ['skipped', 'delivered', 'failed', 'out_for_delivery'] },
    $or: [
      { periodStart: { $ne: null, $lte: now } },
      { paymentStatus: 'failed' },
    ],
  })
    .sort('scheduledDate')
    .limit(100);

  const intervals = Array.isArray(settings.dunningIntervalsDays)
    ? settings.dunningIntervalsDays.map(Number).filter((value) => value > 0)
    : [];
  const maxDays = intervals.length ? Math.max(...intervals) : 7;
  const maxAttempts = maxDunningAttempts(settings);

  let retried = 0;
  let pastDue = 0;
  let errors = 0;

  for (const delivery of deliveries) {
    try {
      const subscription = await Subscription.findById(delivery.subscription).populate(
        'user',
        'name email phone'
      );
      if (!subscription || ['cancelled', 'paused'].includes(subscription.status)) continue;

      const attempts = await PaymentAttempt.countDocuments({ delivery: delivery._id });
      const overdueDays = delivery.periodStart
        ? daysBetween(now, delivery.periodStart)
        : daysBetween(now, delivery.scheduledDate);

      if (subscription.paymentMethod === 'mp_preapproval' && !delivery.paymentLinkUrl) {
        if (overdueDays >= maxDays && subscription.status !== 'past_due') {
          markSubscriptionPastDue(
            subscription,
            'Mercado Pago no confirmó el cobro automático en el plazo previsto.'
          );
          await subscription.save();
          pastDue += 1;
          await notifySubscriptionEvent('payment.failed', subscription, {
            delivery,
            actorType: 'system',
            message: subscription.lastPaymentError,
            data: {
              amount: delivery.total,
              overdueDays,
              paymentMethod: 'mp_preapproval',
              preapprovalStatus: subscription.preapprovalStatus,
            },
            email: true,
          });
        }
        continue;
      }

      if (attempts >= maxAttempts) {
        if (subscription.status !== 'past_due') {
          markSubscriptionPastDue(
            subscription,
            delivery.failureReason || 'Se agotaron los reintentos de pago.'
          );
          await subscription.save();
          pastDue += 1;
          await notifySubscriptionEvent('payment.failed', subscription, {
            delivery,
            actorType: 'system',
            message: subscription.lastPaymentError,
            data: { amount: delivery.total, attempts, maxAttempts },
            email: true,
          });
        }
        continue;
      }

      if (subscription.paymentMethod === 'transferencia' && !delivery.paymentLinkUrl) {
        if (overdueDays >= (intervals[0] || 5) && subscription.status !== 'past_due') {
          markSubscriptionPastDue(
            subscription,
            'Transferencia no confirmada dentro del plazo.'
          );
          await subscription.save();
          pastDue += 1;
          await notifySubscriptionEvent('payment.failed', subscription, {
            delivery,
            actorType: 'system',
            message: subscription.lastPaymentError,
            data: { amount: delivery.total, overdueDays, paymentMethod: 'transferencia' },
            email: true,
          });
        }
        continue;
      }

      const lastAttempt = await PaymentAttempt.findOne({ delivery: delivery._id })
        .sort('-createdAt')
        .lean();
      const lastAttemptAt = lastAttempt?.createdAt || delivery.lastPaymentAttemptAt;
      const interval = dunningIntervalDays(settings, attempts);
      const daysSinceAttempt = lastAttemptAt ? daysBetween(now, lastAttemptAt) : overdueDays;

      if (daysSinceAttempt < interval) continue;

      await subscriptionPayment.createPaymentLinkForDelivery({
        subscription,
        delivery,
        attemptNumber: attempts + 1,
      });
      retried += 1;
    } catch (error) {
      errors += 1;
      console.error(
        `[scheduler] error de dunning en entrega ${delivery._id}:`,
        error.message
      );
    }
  }

  return { checked: deliveries.length, retried, pastDue, errors };
}

async function sendDeliveryReminders(now) {
  const deliveries = await SubscriptionDelivery.find({
    status: { $in: ['scheduled', 'paid', 'preparing'] },
    scheduledDate: { $gte: now, $lte: addDays(now, 1) },
    deliveryReminderAt: null,
  })
    .limit(100)
    .populate('subscription')
    .populate('user', 'name email phone');

  let sent = 0;
  for (const delivery of deliveries) {
    if (!delivery.subscription) continue;
    delivery.deliveryReminderAt = now;
    await delivery.save();
    await notifySubscriptionEvent('delivery.scheduled', delivery.subscription, {
      delivery,
      actorType: 'system',
      message: 'Recordatorio: tu entrega está programada para mañana.',
      data: { scheduledDate: delivery.scheduledDate, deliveryWindow: delivery.deliveryWindow },
      email: true,
    });
    sent += 1;
  }
  return { sent };
}

async function runPhases(now) {
  const [settings, siteSettings] = await Promise.all([
    getSubscriptionSettings(),
    SiteSettings.findOne({ key: 'site' }).lean(),
  ]);

  const resumed = await resumePausedSubscriptions(now);
  const preapprovals = await syncPreapprovals(now);
  const payments = await reconcilePendingPayments(now);
  const prices = await detectPriceChanges(now, settings, siteSettings);
  const cycles = await createUpcomingDeliveries(now, settings, siteSettings);
  const dunning = await processDunning(now, settings);
  const reminders = await sendDeliveryReminders(now);

  const summary = {
    startedAt: new Date(now).toISOString(),
    finishedAt: new Date().toISOString(),
    resumed: resumed.resumed,
    preapprovals,
    payments,
    prices,
    cycles,
    dunning,
    reminders,
  };

  revalidate(['subscriptions'], ['/mi-suscripcion']).catch(() => {});
  return summary;
}

async function runSubscriptionScheduler({ now = new Date(), owner } = {}) {
  const runOwner =
    owner || `scheduler-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const lock = await acquireSchedulerLock(runOwner);
  if (!lock) {
    return { skipped: true, reason: 'LOCKED', owner: runOwner };
  }

  try {
    const summary = await runPhases(now);
    await releaseSchedulerLock(runOwner, { status: 'success', summary });
    return summary;
  } catch (error) {
    await releaseSchedulerLock(runOwner, { status: 'failed', error });
    throw error;
  }
}

async function getSchedulerStatus() {
  const lock = await SchedulerLock.findOne({ key: LOCK_KEY }).lean();
  return {
    key: LOCK_KEY,
    owner: lock?.owner || '',
    lockedUntil: lock?.lockedUntil || null,
    lastRunAt: lock?.lastRunAt || null,
    lastFinishedAt: lock?.lastFinishedAt || null,
    lastStatus: lock?.lastStatus || 'never',
    lastSummary: lock?.lastSummary || null,
    lastError: lock?.lastError || '',
  };
}

module.exports = {
  runSubscriptionScheduler,
  getSchedulerStatus,
  daysBetween,
  dunningIntervalDays,
  maxDunningAttempts,
  resumePausedSubscriptions,
  syncPreapprovals,
  reconcilePendingPayments,
  detectPriceChanges,
  createUpcomingDeliveries,
  processDunning,
  sendDeliveryReminders,
};
