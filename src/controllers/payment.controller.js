const asyncHandler = require('../utils/asyncHandler');
const paymentService = require('../services/payment.service');
const orderService = require('../services/order.service');
const subscriptionWebhookService = require('../services/subscriptionWebhook.service');
const {
  claimWebhookEvent,
  completeWebhookEvent,
  failWebhookEvent,
} = require('../services/webhookEvent.service');
const AppError = require('../utils/AppError');

const SUPPORTED_TOPICS = new Set([
  'payment',
  'subscription_preapproval',
  'subscription_authorized_payment',
]);

function normalizeTopic(req) {
  const raw = req.query.type || req.body?.type || req.body?.topic || req.body?.action || '';
  const value = String(raw).toLowerCase();
  if (value.startsWith('payment.')) return 'payment';
  if (value.startsWith('subscription_preapproval')) return 'subscription_preapproval';
  if (value.startsWith('subscription_authorized_payment')) {
    return 'subscription_authorized_payment';
  }
  if (SUPPORTED_TOPICS.has(value)) return value;
  return value;
}

function extractResourceId(req) {
  const direct = req.query['data.id'] || req.body?.data?.id || req.query.id;
  if (direct != null && direct !== '') return String(direct);

  const resource = req.body?.resource;
  if (resource) {
    const parts = String(resource).split('/').filter(Boolean);
    return parts[parts.length - 1] || '';
  }
  return '';
}

function legacyDateCreated(req) {
  return req.body?.date_created || '';
}

const webhook = asyncHandler(async (req, res) => {
  const topic = normalizeTopic(req);
  if (!SUPPORTED_TOPICS.has(topic)) {
    return res.json({ success: true, data: { ignored: true, reason: 'unsupported_topic' } });
  }

  const resourceId = extractResourceId(req);
  if (!resourceId) {
    return res.json({ success: true, data: { ignored: true, reason: 'missing_resource_id' } });
  }

  const valid = paymentService.verifyWebhookSignature({
    signature: req.get('x-signature'),
    requestId: req.get('x-request-id'),
    dataId: resourceId,
  });

  if (!valid) {
    throw new AppError('Firma de webhook inválida.', 401, 'INVALID_WEBHOOK_SIGNATURE');
  }

  const eventKeyData = {
    provider: 'mercadopago',
    topic,
    notificationId: req.body?.id ? String(req.body.id) : '',
    resourceId,
    action: req.body?.action || '',
    dateCreated: legacyDateCreated(req),
    payload: {
      type: req.body?.type || req.body?.topic || '',
      action: req.body?.action || '',
      data: req.body?.data || null,
      resource: req.body?.resource || '',
    },
  };

  const claim = await claimWebhookEvent(eventKeyData);
  if (!claim.claimed) {
    return res.json({
      success: true,
      data: { duplicate: true, eventKey: claim.eventKey },
    });
  }

  try {
    const result = await processWebhook(topic, resourceId);
    const ignored = result?.ignored;
    await completeWebhookEvent(claim.event, { status: ignored ? 'ignored' : 'processed' });
    return res.json({ success: true, data: { received: true, ...(ignored ? { ignored: true } : {}) } });
  } catch (error) {
    await failWebhookEvent(claim.event, error);
    throw error;
  }
});

async function processWebhook(topic, resourceId) {
  if (topic === 'subscription_preapproval') {
    const preapproval = await paymentService.getPreapproval(resourceId);
    return subscriptionWebhookService.handlePreapproval(preapproval);
  }

  if (topic === 'subscription_authorized_payment') {
    const invoice = await paymentService.getAuthorizedPayment(resourceId);
    return subscriptionWebhookService.handleAuthorizedPayment(invoice);
  }

  let payment;
  try {
    payment = await paymentService.getPayment(resourceId);
  } catch (error) {
    if (error.code === 'PAYMENT_NOT_FOUND') {
      return { ignored: true, reason: 'payment_not_found' };
    }
    throw error;
  }

  if (
    subscriptionWebhookService.isSubscriptionPayment(payment) ||
    (await subscriptionWebhookService.hasSubscriptionAttempt(payment.id))
  ) {
    const result = await subscriptionWebhookService.handlePayment(payment);
    return result || { ignored: true, reason: 'subscription_payment_not_found' };
  }

  const orderNumber = payment.external_reference || payment.metadata?.order_number;
  if (!orderNumber) {
    throw new AppError('El pago no tiene un pedido asociado.', 422, 'PAYMENT_WITHOUT_ORDER');
  }

  await orderService.confirmPaymentByOrderNumber(orderNumber, payment);
  return { received: true, orderNumber };
}

module.exports = { webhook, normalizeTopic, extractResourceId };
