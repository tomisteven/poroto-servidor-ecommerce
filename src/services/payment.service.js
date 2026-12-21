const env = require('../config/env');
const AppError = require('../utils/AppError');

function isMercadoPagoConfigured() {
  return Boolean(env.MP_ACCESS_TOKEN);
}

function hasMercadoPagoBricks() {
  return Boolean(env.MP_ACCESS_TOKEN && env.MP_PUBLIC_KEY);
}

function getMercadoPagoPublicKey() {
  return env.MP_PUBLIC_KEY || '';
}

async function mercadoPagoRequest(path, options = {}) {
  if (!isMercadoPagoConfigured()) {
    throw new AppError(
      'Mercado Pago no está configurado. Elegí transferencia o efectivo.',
      503,
      'PAYMENT_NOT_CONFIGURED'
    );
  }

  const response = await fetch(`https://api.mercadopago.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const message = payload?.message || 'Mercado Pago rechazó la operación.';
    if (response.status === 404 && /^\/v1\/payments\/[^/]+$/.test(path)) {
      throw new AppError('El pago no existe en Mercado Pago.', 404, 'PAYMENT_NOT_FOUND', payload);
    }
    throw new AppError(message, 502, 'PAYMENT_PROVIDER_ERROR', payload);
  }

  return payload;
}

function supportsAutoReturn(siteUrl) {
  try {
    const url = new URL(siteUrl);
    return (
      url.protocol === 'https:' &&
      !['localhost', '127.0.0.1', '::1'].includes(url.hostname)
    );
  } catch (error) {
    return false;
  }
}

function getSiteUrl() {
  return (env.CLIENT_URL || '').split(',')[0].trim().replace(/\/$/, '');
}

function getWebhookUrl() {
  if (env.MP_WEBHOOK_URL) return env.MP_WEBHOOK_URL;
  if (env.MP_NOTIFICATION_URL) return env.MP_NOTIFICATION_URL;
  const base = (env.SERVER_PUBLIC_URL || `http://localhost:${env.PORT}`).replace(/\/$/, '');
  return `${base}/api/payments/mercadopago/webhook`;
}

// URL de notificación confiable para preferencias y pagos creados desde la API.
// Prioriza variables de entorno y, como último recurso, valida el Host recibido
// para evitar que un Host header arbitrario desvíe los webhooks.
function getNotificationUrl(
  req,
  { webhookUrl = env.MP_WEBHOOK_URL, publicBase = env.SERVER_PUBLIC_URL } = {}
) {
  const explicit = String(webhookUrl || '').trim();
  if (explicit) return explicit;

  const base = String(publicBase || '').trim().replace(/\/$/, '');
  if (base) return `${base}/api/payments/mercadopago/webhook`;

  const host = String(req?.get?.('host') || '').trim();
  if (!host || host.length > 255 || !/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host)) {
    throw new AppError(
      'No pudimos determinar la URL de notificación de pagos.',
      500,
      'WEBHOOK_URL_UNAVAILABLE'
    );
  }

  const protocol = String(req?.protocol || '').toLowerCase() === 'http' ? 'http' : 'https';
  return `${protocol}://${host}/api/payments/mercadopago/webhook`;
}

function isSandbox() {
  return /^TEST-/i.test(String(env.MP_ACCESS_TOKEN || ''));
}

function checkoutUrl(resource) {
  if (!resource) return '';
  if (isSandbox() && resource.sandbox_init_point) return resource.sandbox_init_point;
  return resource.init_point || resource.sandbox_init_point || '';
}

async function createPreference({ order, siteUrl, notificationUrl }) {
  const emailParam = encodeURIComponent(order.customer?.email || '');
  const emailQuery = emailParam ? `&email=${emailParam}` : '';
  const backUrls = {
    success: `${siteUrl}/seguimiento/${order.orderNumber}?pago=exitoso${emailQuery}`,
    pending: `${siteUrl}/seguimiento/${order.orderNumber}?pago=pendiente${emailQuery}`,
    failure: `${siteUrl}/seguimiento/${order.orderNumber}?pago=fallido${emailQuery}`,
  };

  const body = {
    items: order.items.map((item) => ({
      id: String(item.product),
      title: item.name,
      quantity: 1,
      unit_price: Number(item.subtotal) || 0,
      currency_id: 'ARS',
      description:
        item.type === 'bulk'
          ? `${item.kg} kg`
          : `${Math.max(Number(item.quantity) || 1, 1)} unidad(es)${item.sku ? ` · ${item.sku}` : ''}`,
    })),
    payer: {
      name: order.customer.firstName,
      surname: order.customer.lastName,
      email: order.customer.email,
      phone: { number: order.customer.phone || '' },
    },
    external_reference: order.orderNumber,
    statement_descriptor: 'POROTO PETSHOP',
    notification_url: notificationUrl || env.MP_NOTIFICATION_URL || undefined,
    back_urls: backUrls,
    metadata: { orderId: String(order._id), orderNumber: order.orderNumber },
  };

  if (supportsAutoReturn(siteUrl)) body.auto_return = 'approved';

  const preference = await mercadoPagoRequest('/checkout/preferences', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  return {
    preferenceId: preference.id,
    initPoint: preference.init_point,
    sandboxInitPoint: preference.sandbox_init_point,
  };
}

async function createCardPayment({ order, paymentData = {}, notificationUrl, idempotencyKey }) {
  const crypto = require('crypto');
  const formData =
    paymentData && typeof paymentData.formData === 'object' && paymentData.formData
      ? paymentData.formData
      : paymentData || {};
  const token = String(formData.token || '').trim();
  const paymentMethodId = String(formData.payment_method_id || '').trim();
  const installments = Math.min(Math.max(Math.round(Number(formData.installments) || 1), 1), 36);
  const rawIssuerId = formData.issuer_id != null ? String(formData.issuer_id).trim() : '';
  const issuerId = /^\d+$/.test(rawIssuerId) ? Number(rawIssuerId) : rawIssuerId;
  const payer = formData.payer && typeof formData.payer === 'object' ? formData.payer : {};
  const identification =
    payer.identification && typeof payer.identification === 'object' ? payer.identification : {};
  const email = String(order?.customer?.email || payer.email || '').trim().toLowerCase();
  const idType = String(identification.type || 'DNI').trim().slice(0, 20) || 'DNI';
  const idNumber = String(identification.number || order?.customer?.dni || '')
    .replace(/[^\dA-Za-z]/g, '')
    .slice(0, 20);
  const amount = Number(order?.totals?.total);

  if (!token) {
    throw new AppError(
      'No pudimos validar los datos de la tarjeta. Volvé a intentarlo.',
      422,
      'CARD_TOKEN_REQUIRED'
    );
  }
  if (!paymentMethodId) {
    throw new AppError(
      'No pudimos identificar la tarjeta. Probá con otra tarjeta.',
      422,
      'CARD_METHOD_REQUIRED'
    );
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError(
      'El pedido no tiene un monto válido para cobrar.',
      422,
      'INVALID_ORDER_AMOUNT'
    );
  }
  if (!email) {
    throw new AppError(
      'El pedido necesita un email de pagador.',
      422,
      'PAYER_EMAIL_REQUIRED'
    );
  }
  if (!idNumber) {
    throw new AppError(
      'Ingresá el DNI del titular de la tarjeta.',
      422,
      'PAYER_IDENTIFICATION_REQUIRED'
    );
  }

  const body = {
    transaction_amount: roundMoney(amount),
    token,
    description: `Pedido ${order.orderNumber} · Poroto Petshop`.slice(0, 255),
    installments,
    payment_method_id: paymentMethodId,
    ...(issuerId ? { issuer_id: issuerId } : {}),
    payer: {
      email,
      first_name: order?.customer?.firstName || undefined,
      last_name: order?.customer?.lastName || undefined,
      identification: {
        type: idType,
        number: idNumber,
      },
    },
    external_reference: order.orderNumber,
    statement_descriptor: 'POROTO PETSHOP',
    notification_url: notificationUrl || getWebhookUrl(),
    metadata: {
      orderId: String(order._id || ''),
      orderNumber: order.orderNumber,
    },
  };

  const key =
    idempotencyKey ||
    crypto
      .createHash('sha256')
      .update(`${order._id || order.orderNumber}:${token}`)
      .digest('hex');

  return mercadoPagoRequest('/v1/payments', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': key },
    body: JSON.stringify(body),
  });
}

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

async function getPayment(paymentId) {
  return mercadoPagoRequest(`/v1/payments/${encodeURIComponent(paymentId)}`);
}

async function searchPayments({ externalReference, status, limit = 20, offset = 0 } = {}) {
  const params = new URLSearchParams();
  if (externalReference) params.set('external_reference', externalReference);
  if (status) params.set('status', status);
  params.set('limit', String(Math.min(Math.max(Number(limit) || 20, 1), 50)));
  params.set('offset', String(Math.max(Number(offset) || 0, 0)));
  return mercadoPagoRequest(`/v1/payments/search?${params.toString()}`);
}

async function createPreapproval({
  subscription,
  payerEmail,
  planName = '',
  amount,
  backUrl,
  notificationUrl,
}) {
  const total = Number(amount);
  if (!Number.isFinite(total) || total <= 0) {
    throw new AppError(
      'La suscripción no tiene un monto válido para cobrar.',
      422,
      'INVALID_SUBSCRIPTION_AMOUNT'
    );
  }
  if (!payerEmail) {
    throw new AppError(
      'La suscripción necesita un email de pagador.',
      422,
      'SUBSCRIPTION_PAYER_EMAIL_REQUIRED'
    );
  }

  const startDate = subscription.nextBillingDate
    ? new Date(subscription.nextBillingDate)
    : new Date();
  if (!Number.isFinite(startDate.getTime()) || startDate.getTime() <= Date.now()) {
    startDate.setTime(Date.now() + 5 * 60 * 1000);
  }
  const body = {
    reason: `Suscripción ${planName || subscription.planName || 'Poroto Petshop'}`.slice(0, 255),
    external_reference: `sub:${subscription._id.toString()}`,
    payer_email: payerEmail,
    back_url:
      backUrl ||
      env.MP_PREAPPROVAL_BACK_URL ||
      `${getSiteUrl()}/suscripcion?mp=retorno`,
    notification_url: notificationUrl || getWebhookUrl(),
    auto_recurring: {
      frequency: Math.max(Math.round((Number(subscription.frequencyWeeks) || 4) * 7), 1),
      frequency_type: 'days',
      transaction_amount: total,
      currency_id: 'ARS',
      start_date: startDate.toISOString(),
    },
    status: 'pending',
  };

  const preapproval = await mercadoPagoRequest('/preapproval', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  return {
    preapprovalId: preapproval.id,
    status: preapproval.status || 'pending',
    checkoutUrl: checkoutUrl(preapproval),
    initPoint: preapproval.init_point,
    sandboxInitPoint: preapproval.sandbox_init_point,
    nextPaymentDate: preapproval.next_payment_date || null,
    autoRecurring: preapproval.auto_recurring || body.auto_recurring,
    raw: preapproval,
  };
}

async function getPreapproval(preapprovalId) {
  return mercadoPagoRequest(`/preapproval/${encodeURIComponent(preapprovalId)}`);
}

async function updatePreapproval(preapprovalId, { amount, status } = {}) {
  const body = {};
  if (amount != null) {
    body.auto_recurring = {
      transaction_amount: Number(amount),
      currency_id: 'ARS',
    };
  }
  if (status) body.status = status;

  if (!Object.keys(body).length) return getPreapproval(preapprovalId);

  return mercadoPagoRequest(`/preapproval/${encodeURIComponent(preapprovalId)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

async function cancelPreapproval(preapprovalId) {
  return updatePreapproval(preapprovalId, { status: 'cancelled' });
}

async function pausePreapproval(preapprovalId) {
  return updatePreapproval(preapprovalId, { status: 'paused' });
}

async function resumePreapproval(preapprovalId) {
  return updatePreapproval(preapprovalId, { status: 'authorized' });
}

async function getAuthorizedPayment(authorizedPaymentId) {
  return mercadoPagoRequest(
    `/authorized_payments/${encodeURIComponent(authorizedPaymentId)}`
  );
}

async function searchAuthorizedPayments({ preapprovalId, paymentId, payerId, limit = 20 } = {}) {
  const params = new URLSearchParams();
  if (preapprovalId) params.set('preapproval_id', preapprovalId);
  if (paymentId) params.set('payment_id', paymentId);
  if (payerId) params.set('payer_id', payerId);
  params.set('limit', String(Math.min(Math.max(Number(limit) || 20, 1), 50)));

  return mercadoPagoRequest(`/authorized_payments/search?${params.toString()}`);
}

async function createSubscriptionPreference({
  subscription,
  delivery,
  payer,
  planName = '',
  notificationUrl,
}) {
  const total = Number(delivery.total);
  if (!Number.isFinite(total) || total <= 0) {
    throw new AppError(
      'El ciclo no tiene un total válido para generar el link de pago.',
      422,
      'INVALID_DELIVERY_AMOUNT'
    );
  }

  const siteUrl = getSiteUrl();
  const backUrls = {
    success: `${siteUrl}/suscripcion?pago=exitoso`,
    pending: `${siteUrl}/suscripcion?pago=pendiente`,
    failure: `${siteUrl}/suscripcion?pago=fallido`,
  };
  const body = {
    items: [
      {
        id: String(delivery._id),
        title: `Suscripción ${planName || subscription.planName || 'Poroto Petshop'} · ${delivery.cycleLabel}`,
        quantity: 1,
        unit_price: total,
        currency_id: 'ARS',
        description: `Ciclo ${delivery.cycleLabel}`,
      },
    ],
    payer: payer?.email
      ? {
          name: payer.name || '',
          email: payer.email,
          phone: payer.phone ? { number: payer.phone } : undefined,
        }
      : undefined,
    external_reference: `sub:${subscription._id.toString()}:delivery:${delivery._id.toString()}`,
    statement_descriptor: 'POROTO PETSHOP',
    notification_url: notificationUrl || getWebhookUrl(),
    back_urls: backUrls,
    metadata: {
      subscriptionId: String(subscription._id),
      deliveryId: String(delivery._id),
      cycleLabel: delivery.cycleLabel,
    },
  };

  if (supportsAutoReturn(siteUrl)) body.auto_return = 'approved';

  const preference = await mercadoPagoRequest('/checkout/preferences', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  return {
    preferenceId: preference.id,
    initPoint: preference.init_point,
    sandboxInitPoint: preference.sandbox_init_point,
    checkoutUrl: checkoutUrl(preference),
  };
}

function verifyWebhookSignature({
  signature,
  requestId,
  dataId,
  secret,
  toleranceSeconds,
  now = new Date(),
}) {
  const webhookSecret = secret == null ? env.MP_WEBHOOK_SECRET : secret;
  if (!webhookSecret) return env.NODE_ENV !== 'production';
  if (!signature || dataId == null || dataId === '') return false;

  const crypto = require('crypto');
  const parts = String(signature)
    .split(',')
    .map((part) => part.trim())
    .reduce((result, part) => {
      const index = part.indexOf('=');
      if (index === -1) return result;
      result[part.slice(0, index)] = part.slice(index + 1);
      return result;
    }, {});

  if (!parts.ts || !parts.v1) return false;

  const timestamp = Number(parts.ts);
  if (!Number.isFinite(timestamp)) return false;
  const tolerance =
    toleranceSeconds == null
      ? Number(env.MP_WEBHOOK_TOLERANCE_SECONDS) || 0
      : Number(toleranceSeconds);
  if (tolerance > 0) {
    const nowSeconds = Math.floor(new Date(now).getTime() / 1000);
    if (Math.abs(nowSeconds - timestamp) > tolerance) return false;
  }

  const normalizedDataId = String(dataId).toLowerCase();
  const manifest = `id:${normalizedDataId};${
    requestId ? `request-id:${requestId};` : ''
  }ts:${parts.ts};`;
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(manifest)
    .digest('hex');

  const received = Buffer.from(parts.v1);
  const calculated = Buffer.from(expected);
  return (
    received.length === calculated.length && crypto.timingSafeEqual(received, calculated)
  );
}

module.exports = {
  isMercadoPagoConfigured,
  hasMercadoPagoBricks,
  getMercadoPagoPublicKey,
  createPreference,
  createCardPayment,
  getPayment,
  createPreapproval,
  getPreapproval,
  updatePreapproval,
  cancelPreapproval,
  pausePreapproval,
  resumePreapproval,
  getAuthorizedPayment,
  searchAuthorizedPayments,
  searchPayments,
  createSubscriptionPreference,
  verifyWebhookSignature,
  getSiteUrl,
  getWebhookUrl,
  getNotificationUrl,
  checkoutUrl,
};
