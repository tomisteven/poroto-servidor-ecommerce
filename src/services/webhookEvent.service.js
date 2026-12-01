const WebhookEvent = require('../models/WebhookEvent');

const STALE_PROCESSING_MS = 5 * 60 * 1000;

function buildWebhookEventKey({
  topic,
  notificationId,
  resourceId,
  action,
  dateCreated,
  provider = 'mercadopago',
}) {
  if (notificationId) return `${provider}:${topic}:notification:${notificationId}`;
  return `${provider}:${topic}:${resourceId || 'unknown'}:${action || 'update'}:${
    dateCreated || ''
  }`;
}

async function claimWebhookEvent({
  provider = 'mercadopago',
  topic,
  notificationId = '',
  resourceId = '',
  action = '',
  dateCreated = '',
  payload,
}) {
  const eventKey = buildWebhookEventKey({
    provider,
    topic,
    notificationId,
    resourceId,
    action,
    dateCreated,
  });

  try {
    const event = await WebhookEvent.create({
      provider,
      eventKey,
      notificationId,
      topic,
      resourceId,
      action,
      status: 'processing',
      attempts: 1,
      payload,
    });
    return { claimed: true, event, eventKey };
  } catch (error) {
    if (error.code !== 11000) throw error;

    const existing = await WebhookEvent.findOne({ eventKey });
    if (!existing) throw error;
    if (['processed', 'ignored'].includes(existing.status)) {
      return { claimed: false, event: existing, eventKey, duplicate: true };
    }

    const stale =
      existing.status === 'failed' ||
      new Date(existing.updatedAt).getTime() < Date.now() - STALE_PROCESSING_MS;
    if (!stale) {
      return { claimed: false, event: existing, eventKey, duplicate: true };
    }

    existing.status = 'processing';
    existing.attempts = (Number(existing.attempts) || 1) + 1;
    existing.lastError = '';
    existing.payload = payload;
    await existing.save();
    return { claimed: true, event: existing, eventKey, retried: true };
  }
}

async function completeWebhookEvent(event, { status = 'processed', detail = '' } = {}) {
  if (!event) return null;
  event.status = status;
  event.processedAt = new Date();
  event.lastError = status === 'failed' ? String(detail || '').slice(0, 2000) : '';
  await event.save();
  return event;
}

async function failWebhookEvent(event, error) {
  return completeWebhookEvent(event, {
    status: 'failed',
    detail: error?.message || String(error || 'Error desconocido'),
  });
}

module.exports = {
  buildWebhookEventKey,
  claimWebhookEvent,
  completeWebhookEvent,
  failWebhookEvent,
  STALE_PROCESSING_MS,
};
