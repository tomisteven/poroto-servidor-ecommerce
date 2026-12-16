const SubscriptionEvent = require('../models/SubscriptionEvent');
const User = require('../models/User');
const { getSubscriptionSettings } = require('./subscriptionSettings.service');
const {
  sendTemplateEmail,
  sendNewSubscriptionNotification,
  formatMoney,
} = require('./email.service');

const EMAIL_TYPES = new Set([
  'payment.upcoming',
  'payment.approved',
  'payment.failed',
  'payment.recovered',
  'payment.retry',
  'delivery.scheduled',
  'price.changed',
  'subscription.paused',
  'subscription.cancelled',
]);

async function resolveUser(subscription) {
  if (subscription?.user) {
    if (subscription.user._id && subscription.user.email) return subscription.user;
    const user = await User.findById(subscription.user).select('name email phone').lean();
    if (user) return user;
  }
  const contact = subscription?.contact;
  if (contact && (contact.firstName || contact.email || contact.phone)) {
    return {
      name: [contact.firstName, contact.lastName].filter(Boolean).join(' '),
      email: contact.email || '',
      phone: contact.phone || '',
    };
  }
  return null;
}

function buildWebhookPayload(type, subscription, delivery, { message = '', data } = {}, user) {
  return {
    event: type,
    occurredAt: new Date().toISOString(),
    subscription: {
      id: subscription?._id ? subscription._id.toString() : null,
      planName: subscription?.planName || subscription?.plan?.name || '',
      status: subscription?.status || '',
      frequencyWeeks: subscription?.frequencyWeeks || null,
      nextBillingDate: subscription?.nextBillingDate || null,
      nextDeliveryDate: subscription?.nextDeliveryDate || null,
      isFounder: Boolean(subscription?.isFounder),
      founderNumber: subscription?.founderNumber || null,
    },
    customer: user
      ? {
          name: user.name || '',
          email: user.email || '',
          phone: user.phone || '',
        }
      : null,
    delivery: delivery
      ? {
          id: delivery._id ? delivery._id.toString() : null,
          cycleLabel: delivery.cycleLabel || '',
          scheduledDate: delivery.scheduledDate || null,
          total: Number(delivery.total) || 0,
          paymentStatus: delivery.paymentStatus || '',
          status: delivery.status || '',
        }
      : null,
    message,
    data: data || null,
  };
}

async function sendOutboundWebhook(type, subscription, delivery, options, user) {
  try {
    const settings = await getSubscriptionSettings();
    const url = settings.notificationWebhookUrl;
    if (!url) return { sent: false, reason: 'NOT_CONFIGURED' };

    const payload = buildWebhookPayload(type, subscription, delivery, options, user);
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Poroto-Event': type,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      console.error(`[subscriptions] webhook ${type} respondió ${response.status}`);
      return { sent: false, reason: 'HTTP_ERROR', status: response.status };
    }

    return { sent: true };
  } catch (error) {
    console.error(`[subscriptions] no se pudo enviar webhook ${type}:`, error.message);
    return { sent: false, reason: 'REQUEST_ERROR' };
  }
}

function emailContent(type, subscription, delivery, options, user) {
  const name = user?.name || 'hola';
  const planName = subscription?.planName || subscription?.plan?.name || 'tu plan';
  const amount = formatMoney(delivery?.total || options?.data?.amount || 0);
  const link = options?.data?.paymentLink || options?.data?.link || '';
  const date = delivery?.scheduledDate
    ? new Date(delivery.scheduledDate).toLocaleDateString('es-AR')
    : '';

  const content = {
    'payment.upcoming': {
      key: 'subscription_payment_upcoming',
      subject: `Tu próximo pago de ${planName}`,
      body: `Hola ${name}, se acerca el cobro de tu suscripción ${planName} por ${amount}.${
        link ? ` Podés pagar desde este link: ${link}` : ''
      }`,
    },
    'payment.retry': {
      key: 'subscription_payment_retry',
      subject: `Reintentá el pago de ${planName}`,
      body: `Hola ${name}, no pudimos cobrar tu suscripción ${planName}. Podés reintentar el pago de ${amount} desde este link: ${link}`,
    },
    'payment.approved': {
      key: 'subscription_payment_received',
      subject: `Pago confirmado de ${planName}`,
      body: `Hola ${name}, confirmamos el pago de ${amount} de tu suscripción ${planName}. Coordinamos la entrega para el ${date}.`,
    },
    'payment.recovered': {
      key: 'subscription_payment_recovered',
      subject: `Pago recuperado de ${planName}`,
      body: `Hola ${name}, pudimos recuperar el pago de ${amount} de tu suscripción ${planName}.`,
    },
    'payment.failed': {
      key: 'subscription_payment_failed',
      subject: `No pudimos cobrar ${planName}`,
      body: `Hola ${name}, el pago de ${amount} de tu suscripción ${planName} no se pudo completar. Vamos a reintentarlo o podés escribirnos para resolverlo.`,
    },
    'delivery.scheduled': {
      key: 'subscription_delivery_scheduled',
      subject: `Tu entrega de ${planName} está programada`,
      body: `Hola ${name}, tu entrega de ${planName} está programada para el ${date}.`,
    },
    'price.changed': {
      key: 'subscription_price_changed',
      subject: `Actualización de precio de ${planName}`,
      body: `Hola ${name}, el precio de tu suscripción ${planName} cambió. El nuevo total del ciclo es ${amount}. Si tenés dudas, escribinos.`,
    },
    'subscription.paused': {
      key: 'subscription_paused',
      subject: `Pausamos tu suscripción ${planName}`,
      body: `Hola ${name}, tu suscripción ${planName} quedó pausada. Cuando quieras la reactivamos.`,
    },
    'subscription.cancelled': {
      key: 'subscription_cancelled',
      subject: `Tu suscripción ${planName} fue cancelada`,
      body: `Hola ${name}, cancelamos tu suscripción ${planName}. Gracias por haber formado parte del club.`,
    },
  };

  return content[type] || null;
}

async function sendSubscriptionEmail(type, subscription, delivery, options, user) {
  const content = emailContent(type, subscription, delivery, options, user);
  if (!content || !user?.email) return { sent: false, reason: 'NOT_APPLICABLE' };

  return sendTemplateEmail({
    key: content.key,
    to: user.email,
    variables: {
      name: user.name || '',
      planName: subscription?.planName || '',
      amount: formatMoney(delivery?.total || options?.data?.amount || 0),
      date: delivery?.scheduledDate
        ? new Date(delivery.scheduledDate).toLocaleDateString('es-AR')
        : '',
      link: options?.data?.paymentLink || options?.data?.link || '',
    },
    fallbackSubject: content.subject,
    fallbackBody: content.body,
  });
}

async function notifySubscriptionEvent(
  type,
  subscription,
  { delivery = null, message = '', data, actorType = 'system', actor = null, email = false } = {}
) {
  if (!subscription?._id) return null;

  const user = await resolveUser(subscription);
  const event = await SubscriptionEvent.create({
    subscription: subscription._id,
    delivery: delivery?._id || null,
    type,
    actorType,
    actor,
    message,
    data,
  });

  await sendOutboundWebhook(type, subscription, delivery, { message, data }, user);
  if (type === 'subscription.created' && typeof sendNewSubscriptionNotification === 'function') {
    await sendNewSubscriptionNotification(subscription).catch(() => {});
  }
  if (email || EMAIL_TYPES.has(type)) {
    await sendSubscriptionEmail(type, subscription, delivery, { message, data }, user);
  }

  return event;
}

module.exports = {
  notifySubscriptionEvent,
  sendOutboundWebhook,
  sendSubscriptionEmail,
  buildWebhookPayload,
  EMAIL_TYPES,
};
