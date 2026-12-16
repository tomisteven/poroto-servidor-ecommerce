const env = require('../config/env');
const SiteSettings = require('../models/SiteSettings');
const { buildSubscriptionReference } = require('../utils/subscriptionNumber');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatMoney(value) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

function renderString(template, variables) {
  return String(template || '').replace(/{{\s*([\w.]+)\s*}}/g, (_match, key) => {
    const value = key.split('.').reduce((current, part) => current?.[part], variables);
    return value == null ? '' : String(value);
  });
}

function wrapHtml(body, business) {
  const name = escapeHtml(business?.name || 'Poroto Petshop');
  const color = '#fcaf31';
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
  <div style="max-width:600px;margin:0 auto;padding:24px">
    <div style="background:${color};color:#ffffff;padding:20px 24px;border-radius:16px 16px 0 0">
      <strong style="font-size:20px">${name}</strong>
    </div>
    <div style="background:#fff;padding:24px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 16px 16px;line-height:1.6">
      ${body}
    </div>
    <p style="font-size:12px;color:#6b7280;text-align:center;margin-top:16px">${name}</p>
  </div>
</body></html>`;
}

async function sendWithResend({ to, subject, html, text }) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      text,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Resend respondió ${response.status}: ${detail.slice(0, 300)}`);
  }

  return response.json();
}

async function sendWithSmtp({ to, subject, html, text }) {
  const nodemailer = require('nodemailer');
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  return transporter.sendMail({
    from: env.MAIL_FROM,
    to,
    subject,
    html,
    text,
  });
}

async function sendMail({ to, subject, html, text }) {
  if (!to) return { sent: false, reason: 'NO_RECIPIENT' };

  const provider = env.MAIL_PROVIDER;
  const configured =
    provider === 'resend' ? Boolean(env.RESEND_API_KEY) : Boolean(env.SMTP_HOST && env.SMTP_USER);

  if (!configured) {
    console.log(`[mail:dev] ${subject} -> ${to}`);
    return { sent: false, reason: 'MAIL_NOT_CONFIGURED' };
  }

  try {
    const result =
      provider === 'resend'
        ? await sendWithResend({ to, subject, html, text })
        : await sendWithSmtp({ to, subject, html, text });
    return { sent: true, result };
  } catch (error) {
    console.error('[mail] no se pudo enviar:', error.message);
    return { sent: false, reason: 'SEND_ERROR' };
  }
}

async function getTemplate(key) {
  const settings = await SiteSettings.findOne({ key: 'site' }).lean();
  return {
    settings,
    template: (settings?.emails || []).find((item) => item.key === key && item.isActive !== false),
  };
}

async function sendTemplateEmail({ key, to, variables = {}, fallbackSubject = '', fallbackBody = '' }) {
  const { settings, template } = await getTemplate(key);
  const subject = renderString(template?.subject || fallbackSubject, variables);
  const body = renderString(template?.body || fallbackBody, variables);
  const html = wrapHtml(
    body
      .split('\n')
      .filter(Boolean)
      .map((line) => `<p style="margin:0 0 12px">${escapeHtml(line)}</p>`)
      .join(''),
    settings?.business
  );

  return sendMail({ to, subject, html, text: body });
}

async function sendOrderConfirmation(order) {
  const variables = {
    orderNumber: order.orderNumber,
    customerName: `${order.customer?.firstName || ''} ${order.customer?.lastName || ''}`.trim(),
    total: formatMoney(order.totals?.total),
    status: order.status,
    paymentMethod: order.paymentMethod,
    deliveryMethod: order.deliveryMethod,
  };

  return sendTemplateEmail({
    key: 'order_confirmation',
    to: order.customer?.email,
    variables,
    fallbackSubject: `Recibimos tu pedido ${order.orderNumber}`,
    fallbackBody: `Hola ${variables.customerName}, recibimos tu pedido por ${variables.total}. Te avisamos cuando esté listo.`,
  });
}

const ORDER_PAYMENT_LABELS = {
  mercadopago: 'Mercado Pago',
  transferencia: 'Transferencia bancaria',
  efectivo: 'Efectivo al retirar',
  whatsapp: 'A coordinar por WhatsApp',
};

const ADMIN_NEW_ORDER_FALLBACK_SUBJECT = 'NUEVO PEDIDO N° {{orderNumber}} — {{total}}';
const ADMIN_NEW_ORDER_FALLBACK_BODY = `Nuevo pedido {{orderNumber}} por {{total}}.

Cliente: {{customerName}}
Teléfono: {{customerPhone}}
Email: {{customerEmail}}

Entrega: {{deliveryMethodText}}
Dirección: {{deliveryAddress}}
Pago: {{paymentMethodText}}
Envío: {{shippingText}}

Productos:
{{itemsText}}

Subtotal: {{subtotal}}
Descuento: {{discount}}
Total: {{total}}
{{notesLine}}

Revisalo en el panel: {{adminUrl}}`;

function resolveOrderNotificationRecipient(settings) {
  const candidates = [
    settings?.business?.orderNotificationEmail,
    env.SMTP_USER,
    settings?.business?.email,
    env.ADMIN_EMAIL,
  ];
  for (const candidate of candidates) {
    const value = String(candidate || '').trim();
    if (value) return value;
  }
  return '';
}

function formatKg(value) {
  return Number(value || 0).toLocaleString('es-AR', { maximumFractionDigits: 3 });
}

function buildNewOrderNotification(order, settings, siteUrl = '') {
  const baseUrl = String(siteUrl || (env.CLIENT_URL || '').split(',')[0] || '')
    .trim()
    .replace(/\/$/, '');
  const customerName = `${order.customer?.firstName || ''} ${order.customer?.lastName || ''}`.trim();
  const address = order.shipping?.address || {};
  const addressParts = [
    [address.street, address.number].filter(Boolean).join(' '),
    address.floor,
    address.city,
    address.province,
    address.postalCode ? `CP ${address.postalCode}` : '',
  ].filter(Boolean);
  const addressLine = addressParts.join(', ') || 'A coordinar';
  const shippingCost = Number(order.shipping?.cost) || 0;
  const shippingText =
    order.deliveryMethod === 'pickup'
      ? 'Retiro en el local (sin costo)'
      : order.shipping?.freeShippingApplied
        ? 'Sin costo'
        : shippingCost > 0
          ? formatMoney(shippingCost)
          : 'A coordinar por WhatsApp';
  const itemsText = (order.items || [])
    .map((item) => {
      const detail =
        item.type === 'bulk'
          ? `${formatKg(item.kg)} kg de ${item.name}`
          : `${item.quantity} x ${item.name}`;
      return `• ${detail} — ${formatMoney(item.subtotal)}`;
    })
    .join('\n');
  const variables = {
    orderNumber: order.orderNumber || '',
    createdAt: order.createdAt ? new Date(order.createdAt).toLocaleString('es-AR') : '',
    customerName: customerName || 'Sin nombre',
    customerPhone: order.customer?.phone || 'No informado',
    customerEmail: order.customer?.email || 'No informado',
    deliveryMethodText:
      order.deliveryMethod === 'pickup' ? 'Retiro en el local' : 'Envío a domicilio',
    deliveryAddress: order.deliveryMethod === 'pickup' ? 'Retiro en el local' : addressLine,
    paymentMethodText:
      ORDER_PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod || 'No informado',
    shippingText,
    itemsText,
    subtotal: formatMoney(order.totals?.subtotal),
    discount: formatMoney(order.totals?.discount),
    total: formatMoney(order.totals?.total),
    notesLine: order.notes ? `Notas del cliente: ${order.notes}` : '',
    adminUrl: baseUrl ? `${baseUrl}/admin/pedidos` : '',
  };

  return {
    to: resolveOrderNotificationRecipient(settings),
    variables,
  };
}

async function sendNewOrderNotification(order, { settings = null, siteUrl = '' } = {}) {
  const settingsData = settings || (await SiteSettings.findOne({ key: 'site' }).lean());
  const { to, variables } = buildNewOrderNotification(order, settingsData, siteUrl);
  if (!to) {
    console.log(`[mail] aviso de nuevo pedido sin destinatario: ${order.orderNumber}`);
    return { sent: false, reason: 'NO_RECIPIENT' };
  }

  return sendTemplateEmail({
    key: 'admin_new_order',
    to,
    variables,
    fallbackSubject: ADMIN_NEW_ORDER_FALLBACK_SUBJECT,
    fallbackBody: ADMIN_NEW_ORDER_FALLBACK_BODY,
  });
}

const SUBSCRIPTION_PAYMENT_LABELS = {
  mp_preapproval: 'Débito automático Mercado Pago',
  payment_link: 'Link de pago por ciclo',
  transferencia: 'Transferencia bancaria',
};

const ADMIN_NEW_SUBSCRIPTION_FALLBACK_SUBJECT =
  'NUEVA SUSCRIPCIÓN N° {{subscriptionNumber}} — {{planName}}';
const ADMIN_NEW_SUBSCRIPTION_FALLBACK_BODY = `Nueva suscripción {{subscriptionNumber}} — {{planName}}.

Cliente: {{customerName}}
Teléfono: {{customerPhone}}
Email: {{customerEmail}}

Plan: {{planName}}
Frecuencia: {{frequencyText}}
Pago: {{paymentMethodText}}
Total estimado: {{total}}
Próximo cobro: {{nextBillingDate}}
Próxima entrega: {{nextDeliveryDate}}
Dirección: {{deliveryAddress}}

Productos de cada entrega:
{{itemsText}}
{{notesLine}}

Revisala en el panel: {{adminUrl}}`;

function formatDateAr(value, fallback = 'A coordinar') {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toLocaleDateString('es-AR');
}

function buildNewSubscriptionNotification(subscription, settings, siteUrl = '') {
  const baseUrl = String(siteUrl || (env.CLIENT_URL || '').split(',')[0] || '')
    .trim()
    .replace(/\/$/, '');
  const subscriptionNumber = buildSubscriptionReference(subscription);
  const planName =
    subscription.planName ||
    (subscription.plan && subscription.plan.name ? subscription.plan.name : '') ||
    'Plan de suscripción';
  const contact = subscription.contact || {};
  const customerName = [contact.firstName, contact.lastName].filter(Boolean).join(' ').trim();
  const address = subscription.address || {};
  const addressParts = [
    [address.street, address.number].filter(Boolean).join(' '),
    address.floor,
    address.city,
    address.province,
    address.postalCode ? `CP ${address.postalCode}` : '',
  ].filter(Boolean);
  const frequencyWeeks = Number(subscription.frequencyWeeks) || 1;
  const frequencyText =
    frequencyWeeks === 1
      ? 'Semanal (1 BOX por semana, 4 entregas al mes)'
      : `Cada ${frequencyWeeks} semanas`;
  const itemsText =
    (subscription.items || [])
      .map((item) => {
        let detail;
        if (item.modality === 'kilo') {
          detail = `${formatKg(item.quantity)} kg de ${item.name || 'Producto'}`;
        } else if (item.modality === 'amount') {
          detail = `${formatMoney(item.amount || item.subtotal)} de ${item.name || 'Producto'}`;
        } else {
          detail = `${Number(item.quantity) || 0} x ${item.name || 'Producto'}`;
        }
        return `• ${detail}${Number(item.subtotal) > 0 ? ` — ${formatMoney(item.subtotal)}` : ''}`;
      })
      .join('\n') || '• Sin productos detallados';
  const variables = {
    subscriptionNumber,
    createdAt: subscription.createdAt
      ? new Date(subscription.createdAt).toLocaleString('es-AR')
      : '',
    customerName: customerName || 'Sin nombre',
    customerPhone: contact.phone || 'No informado',
    customerEmail: contact.email || 'No informado',
    planName,
    frequencyText,
    paymentMethodText:
      SUBSCRIPTION_PAYMENT_LABELS[subscription.paymentMethod] ||
      subscription.paymentMethod ||
      'No informado',
    total: formatMoney(subscription.totals?.total),
    monthlyAmount: formatMoney(subscription.billingPlan?.monthlyAmount),
    nextBillingDate: formatDateAr(subscription.nextBillingDate),
    nextDeliveryDate: formatDateAr(subscription.nextDeliveryDate),
    deliveryAddress: addressParts.join(', ') || 'A coordinar',
    itemsText,
    notesLine: subscription.notes ? `Notas del cliente: ${subscription.notes}` : '',
    adminUrl: baseUrl ? `${baseUrl}/admin/suscripciones` : '',
  };

  return {
    to: resolveOrderNotificationRecipient(settings),
    variables,
  };
}

async function sendNewSubscriptionNotification(subscription, { settings = null, siteUrl = '' } = {}) {
  const settingsData = settings || (await SiteSettings.findOne({ key: 'site' }).lean());
  const { to, variables } = buildNewSubscriptionNotification(subscription, settingsData, siteUrl);
  if (!to) {
    console.log(
      `[mail] aviso de nueva suscripción sin destinatario: ${variables.subscriptionNumber}`
    );
    return { sent: false, reason: 'NO_RECIPIENT' };
  }

  return sendTemplateEmail({
    key: 'admin_new_subscription',
    to,
    variables,
    fallbackSubject: ADMIN_NEW_SUBSCRIPTION_FALLBACK_SUBJECT,
    fallbackBody: ADMIN_NEW_SUBSCRIPTION_FALLBACK_BODY,
  });
}

async function sendPaymentReceived(order) {
  return sendTemplateEmail({
    key: 'payment_received',
    to: order.customer?.email,
    variables: {
      orderNumber: order.orderNumber,
      customerName: `${order.customer?.firstName || ''} ${order.customer?.lastName || ''}`.trim(),
      total: formatMoney(order.totals?.total),
    },
    fallbackSubject: `Pago confirmado del pedido ${order.orderNumber}`,
    fallbackBody: `Confirmamos el pago de tu pedido ${order.orderNumber} por ${formatMoney(
      order.totals?.total
    )}.`,
  });
}

async function sendStatusChange(order) {
  return sendTemplateEmail({
    key: 'status_change',
    to: order.customer?.email,
    variables: {
      orderNumber: order.orderNumber,
      customerName: `${order.customer?.firstName || ''} ${order.customer?.lastName || ''}`.trim(),
      status: order.status,
      total: formatMoney(order.totals?.total),
    },
    fallbackSubject: `Actualizamos tu pedido ${order.orderNumber}`,
    fallbackBody: `El estado de tu pedido ${order.orderNumber} ahora es ${order.status}.`,
  });
}

async function sendPasswordReset({ to, name, token }) {
  const siteUrl = (env.CLIENT_URL || '').split(',')[0].trim().replace(/\/$/, '');
  const link = `${siteUrl}/cuenta/restablecer?token=${encodeURIComponent(token)}`;
  return sendTemplateEmail({
    key: 'password_reset',
    to,
    variables: { name, link },
    fallbackSubject: 'Restablecé tu contraseña',
    fallbackBody: `Hola ${name}, recibimos un pedido para restablecer tu contraseña. Ingresá a ${link}. Si no fuiste vos, ignorá este mensaje.`,
  });
}

async function sendContactMessage({ name, email, phone, message }) {
  const { settings } = await getTemplate('contact');
  const to = settings?.business?.email;
  if (!to) return { sent: false, reason: 'NO_BUSINESS_EMAIL' };

  const html = wrapHtml(
    `<p><strong>Nombre:</strong> ${escapeHtml(name)}</p>
     <p><strong>Email:</strong> ${escapeHtml(email)}</p>
     <p><strong>Teléfono:</strong> ${escapeHtml(phone || '-')}</p>
     <p><strong>Mensaje:</strong></p><p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>`,
    settings?.business
  );

  return sendMail({
    to,
    subject: `Consulta desde la web: ${name}`,
    html,
    text: `${name} (${email}, ${phone || '-'})\n\n${message}`,
  });
}

async function sendNewsletterWelcome({ email }) {
  return sendTemplateEmail({
    key: 'newsletter_welcome',
    to: email,
    variables: { email },
    fallbackSubject: 'Gracias por sumarte',
    fallbackBody: 'Gracias por suscribirte. Vas a recibir nuestras ofertas y novedades.',
  });
}

module.exports = {
  sendMail,
  sendTemplateEmail,
  sendOrderConfirmation,
  sendNewOrderNotification,
  sendNewSubscriptionNotification,
  sendPaymentReceived,
  sendStatusChange,
  sendPasswordReset,
  sendContactMessage,
  sendNewsletterWelcome,
  buildNewOrderNotification,
  buildNewSubscriptionNotification,
  resolveOrderNotificationRecipient,
  renderString,
  formatMoney,
  ADMIN_NEW_ORDER_FALLBACK_SUBJECT,
  ADMIN_NEW_ORDER_FALLBACK_BODY,
  ADMIN_NEW_SUBSCRIPTION_FALLBACK_SUBJECT,
  ADMIN_NEW_SUBSCRIPTION_FALLBACK_BODY,
};
