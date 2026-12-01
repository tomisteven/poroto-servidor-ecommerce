const env = require('../config/env');
const SiteSettings = require('../models/SiteSettings');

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
    <div style="background:${color};color:#1f2937;padding:20px 24px;border-radius:16px 16px 0 0">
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
  sendPaymentReceived,
  sendStatusChange,
  sendPasswordReset,
  sendContactMessage,
  sendNewsletterWelcome,
  renderString,
  formatMoney,
};
