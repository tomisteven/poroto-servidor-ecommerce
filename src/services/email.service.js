const env = require('../config/env');
const SiteSettings = require('../models/SiteSettings');
const ThemeSettings = require('../models/ThemeSettings');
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

const DEFAULT_SITE_URL = 'https://porotopetshop.com.ar';
const EMAIL_FONT = "'Segoe UI',Arial,Helvetica,sans-serif";
const EMAIL_INK = '#17212b';
const EMAIL_BODY = '#374151';

const ORDER_STATUS_META = {
  pendiente_pago: {
    label: 'Pendiente de pago',
    labelLower: 'pendiente de pago',
    title: 'Tu pedido está pendiente de pago',
    message: 'Estamos esperando la confirmación del pago. Si ya pagaste, lo verificamos en breve.',
    tone: { bg: '#fff5e6', border: '#f2d2a2', text: '#8a4300' },
  },
  pagado: {
    label: 'Pagado',
    labelLower: 'pagado',
    title: '¡Recibimos tu pago!',
    message: 'Confirmamos el pago de tu pedido y ya empezamos a prepararlo.',
    tone: { bg: '#eaf6ee', border: '#b7dcc3', text: '#166534' },
  },
  en_preparacion: {
    label: 'En preparación',
    labelLower: 'en preparación',
    title: 'Estamos preparando tu pedido',
    message: 'Estamos armando tu pedido con cuidado. Te avisamos en cuanto esté listo.',
    tone: { bg: '#fff5e6', border: '#f2d2a2', text: '#8a4300' },
  },
  listo_retirar: {
    label: 'Listo para retirar',
    labelLower: 'listo para retirar',
    title: 'Tu pedido te espera en el local',
    message:
      'Ya podés retirarlo en Av. Juan B. Justo 4394, Caballito, de lunes a sábados de 10 a 19 h.',
    tone: { bg: '#eaf6ee', border: '#b7dcc3', text: '#166534' },
  },
  enviado: {
    label: 'Enviado',
    labelLower: 'enviado',
    title: 'Tu pedido está en camino',
    message: 'Despachamos tu pedido. En breve llega a destino.',
    tone: { bg: '#eaf3fb', border: '#b5d2ea', text: '#0b5a8a' },
  },
  entregado: {
    label: 'Entregado',
    labelLower: 'entregado',
    title: '¡Tu pedido llegó!',
    message: 'Tu pedido fue entregado. ¡Gracias por elegir Poroto Petshop!',
    tone: { bg: '#eaf6ee', border: '#b7dcc3', text: '#166534' },
  },
  cancelado: {
    label: 'Cancelado',
    labelLower: 'cancelado',
    title: 'Tu pedido fue cancelado',
    message:
      'El pedido fue cancelado y liberamos el stock reservado. Si tenés dudas, escribinos por WhatsApp.',
    tone: { bg: '#fdeeee', border: '#efc1c1', text: '#991b1b' },
  },
  reembolsado: {
    label: 'Reembolsado',
    labelLower: 'reembolsado',
    title: 'Procesamos tu reembolso',
    message:
      'Registramos el reembolso de tu pedido. Si tenés dudas sobre el plazo, escribinos por WhatsApp.',
    tone: { bg: '#eef2f7', border: '#cfd8e3', text: '#334155' },
  },
};

function getOrderStatusMeta(status) {
  const code = String(status || '').trim();
  if (ORDER_STATUS_META[code]) return { code, ...ORDER_STATUS_META[code] };
  const pretty = code.replace(/_/g, ' ').trim() || 'actualizado';
  const label = pretty.charAt(0).toUpperCase() + pretty.slice(1);
  const labelLower = label.charAt(0).toLowerCase() + label.slice(1);
  return {
    code,
    label,
    labelLower,
    title: `Tu pedido está ${labelLower}`,
    message: 'Actualizamos el estado de tu pedido.',
    tone: { bg: '#eef2f7', border: '#cfd8e3', text: '#334155' },
  };
}

function safeColor(value, fallback) {
  const text = String(value || '').trim();
  if (/^#[0-9a-f]{3,8}$/i.test(text) || /^rgba?\([\d.,\s%]+\)$/i.test(text)) return text;
  return fallback;
}

function absoluteAssetUrl(value) {
  const url = String(value || '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
}

function optimizeEmailImageUrl(value) {
  const url = absoluteAssetUrl(value);
  if (!url) return '';
  const cloudinary = url.match(/^(https?:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/i);
  if (cloudinary && !/^[^/]*(?:_|,)[^/]*\//.test(cloudinary[2])) {
    return `${cloudinary[1]}w_400,c_limit,q_auto:good/${cloudinary[2]}`;
  }
  return url;
}

function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

function getSiteBaseUrl(siteUrl = '') {
  const configured = String(siteUrl || (env.CLIENT_URL || '').split(',')[0] || '').trim();
  return (configured || DEFAULT_SITE_URL).replace(/\/+$/, '');
}

function buildOrderUrl(order, siteUrl = '') {
  const base = getSiteBaseUrl(siteUrl);
  const orderNumber = encodeURIComponent(order?.orderNumber || '');
  const email = String(order?.customer?.email || '').trim();
  const query = email ? `?email=${encodeURIComponent(email)}` : '';
  return `${base}/pedido/${orderNumber}${query}`;
}

function wrapHtml(bodyHtml, settings, theme, { preheader = '', cta = null, siteUrl = '' } = {}) {
  const business = settings?.business || {};
  const colors = theme?.colors || {};
  const brandName = business.name || 'Poroto Petshop';
  const safeBrandName = escapeHtml(brandName);
  const primary = safeColor(colors.primary, '#fcaf31');
  const logoUrl = optimizeEmailImageUrl(theme?.logoLight?.url || theme?.logoDark?.url);
  const logoAlt = escapeHtml(theme?.logoLight?.alt || brandName);
  const logoHeight = Math.min(Math.max(Number(theme?.logoHeight) || 42, 32), 54);
  const siteBase = getSiteBaseUrl(siteUrl);
  const siteLabel = siteBase.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const whatsappDigits = digitsOnly(business.whatsapp);
  const whatsappUrl = whatsappDigits ? `https://wa.me/${whatsappDigits}` : '';

  const addressLine = [
    business.address,
    [business.city, business.province].filter(Boolean).join(', '),
    business.postalCode ? `CP ${business.postalCode}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const hoursText = (Array.isArray(business.hours) ? business.hours : [])
    .filter((entry) => entry && !entry.closed && entry.open && entry.close)
    .map((entry) => `${entry.day || ''} de ${entry.open} a ${entry.close} h`.trim())
    .join(' · ');

  const contactBits = [];
  if (business.phone) {
    contactBits.push(
      `<a href="tel:${escapeHtml(String(business.phone).replace(/[^\d+]/g, ''))}" style="color:#8a4300;text-decoration:none;font-weight:600;">${escapeHtml(business.phone)}</a>`
    );
  }
  if (business.email) {
    contactBits.push(
      `<a href="mailto:${escapeHtml(business.email)}" style="color:#8a4300;text-decoration:none;font-weight:600;">${escapeHtml(business.email)}</a>`
    );
  }

  const socialLinks = [
    ['Instagram', business.socials?.instagram],
    ['TikTok', business.socials?.tiktok],
    ['Facebook', business.socials?.facebook],
    ['YouTube', business.socials?.youtube],
  ]
    .map(([label, url]) => ({ label, url: absoluteAssetUrl(url) }))
    .filter((item) => item.url);
  if (whatsappUrl) socialLinks.push({ label: 'WhatsApp', url: whatsappUrl });

  const socialButtons = socialLinks.length
    ? `<div style="margin-top:14px;">${socialLinks
        .map(
          ({ label, url }) =>
            `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" style="display:inline-block;margin:0 6px 6px 0;padding:7px 12px;border-radius:999px;background:#ffffff;border:1px solid #eadcc4;color:${EMAIL_INK};font-family:${EMAIL_FONT};font-size:12px;font-weight:700;text-decoration:none;">${escapeHtml(label)}</a>`
        )
        .join('')}</div>`
    : '';

  const ctaBlock =
    cta?.url && cta?.label
      ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:26px auto 4px;">
          <tr>
            <td align="center" bgcolor="${primary}" style="border-radius:999px;">
              <a href="${escapeHtml(cta.url)}" style="display:inline-block;padding:13px 26px;font-family:${EMAIL_FONT};font-size:15px;font-weight:800;color:${EMAIL_INK};text-decoration:none;border-radius:999px;">${escapeHtml(cta.label)} &rarr;</a>
            </td>
          </tr>
        </table>`
      : '';

  const headerLogo = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${logoAlt}" height="${logoHeight}" style="display:block;height:${logoHeight}px;width:auto;max-width:220px;border:0;outline:none;text-decoration:none;">`
    : `<span style="font-family:${EMAIL_FONT};font-size:22px;font-weight:800;color:${EMAIL_INK};letter-spacing:-0.02em;">${safeBrandName}</span>`;

  const preheaderBlock = preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${escapeHtml(preheader)}</div>`
    : '';

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${safeBrandName}</title>
<style>
  @media only screen and (max-width:620px) {
    .email-pad { padding-left:20px !important; padding-right:20px !important; }
    .email-badge { display:none !important; }
    .email-title { font-size:23px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:#f4f0e8;-webkit-text-size-adjust:100%;">
${preheaderBlock}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f0e8;">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e7dfd2;border-radius:20px;overflow:hidden;border-collapse:separate;">
        <tr>
          <td bgcolor="${primary}" style="height:6px;line-height:6px;font-size:6px;">&nbsp;</td>
        </tr>
        <tr>
          <td class="email-pad" style="padding:22px 30px 20px;border-bottom:1px solid #f1ece3;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="left" valign="middle">${headerLogo}</td>
                <td class="email-badge" align="right" valign="middle">
                  <span style="display:inline-block;padding:6px 11px;border-radius:999px;background:#fff4e3;border:1px solid #f2d6ae;color:#8a4300;font-family:${EMAIL_FONT};font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;">Caballito · CABA</span>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td class="email-pad" style="padding:30px 30px 28px;font-family:${EMAIL_FONT};font-size:16px;line-height:1.6;color:${EMAIL_BODY};">
            ${bodyHtml}
            ${ctaBlock}
          </td>
        </tr>
        <tr>
          <td class="email-pad" style="padding:22px 30px 24px;background:#fffaf1;border-top:1px solid #f0e4cf;font-family:${EMAIL_FONT};">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="font-size:13px;line-height:1.6;color:#64748b;">
                  <strong style="display:block;font-size:14px;color:${EMAIL_INK};margin-bottom:2px;">${safeBrandName}</strong>
                  ${addressLine ? `<span style="display:block;">${escapeHtml(addressLine)}</span>` : ''}
                  ${hoursText ? `<span style="display:block;">${escapeHtml(hoursText)}</span>` : ''}
                  ${contactBits.length ? `<span style="display:block;margin-top:4px;">${contactBits.join(' · ')}</span>` : ''}
                </td>
              </tr>
            </table>
            ${socialButtons}
            <div style="height:1px;line-height:1px;font-size:1px;background:#efe2cb;margin:16px 0 12px;">&nbsp;</div>
            <p style="margin:0;font-size:12px;line-height:1.5;color:#7b8794;text-align:center;font-family:${EMAIL_FONT};">
              <a href="${escapeHtml(siteBase)}" style="color:#8a4300;font-weight:700;text-decoration:none;">${escapeHtml(siteLabel)}</a> · Gracias por elegir ${safeBrandName}.
            </p>
          </td>
        </tr>
      </table>
      <p style="margin:14px 0 0;font-family:${EMAIL_FONT};font-size:11.5px;line-height:1.5;color:#7b8794;text-align:center;">
        Correo automático de ${safeBrandName}. Podés responder este mensaje si necesitás ayuda.
      </p>
    </td>
  </tr>
</table>
</body>
</html>`;
}

function renderTextBody(body) {
  return String(body || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(
      (line) =>
        `<p style="margin:0 0 12px;font-family:${EMAIL_FONT};font-size:16px;line-height:1.6;color:${EMAIL_BODY};">${escapeHtml(line)}</p>`
    )
    .join('');
}

function renderSummaryRow(label, valueHtml, isLast = false) {
  const border = isLast ? '0' : '1px solid #eef1f4';
  return `<tr>
    <td style="padding:9px 0;border-bottom:${border};font-family:${EMAIL_FONT};font-size:13px;color:#64748b;vertical-align:top;">${escapeHtml(label)}</td>
    <td align="right" style="padding:9px 0;border-bottom:${border};font-family:${EMAIL_FONT};font-size:14px;font-weight:700;color:${EMAIL_INK};vertical-align:top;">${valueHtml}</td>
  </tr>`;
}

function renderStatusBadge(meta) {
  return `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${meta.tone.bg};border:1px solid ${meta.tone.border};color:${meta.tone.text};font-family:${EMAIL_FONT};font-size:12px;font-weight:800;line-height:1.3;">${escapeHtml(meta.label)}</span>`;
}

function buildStatusChangeEmail({ order, settings = {}, theme = {}, template = null, siteUrl = '' }) {
  const meta = getOrderStatusMeta(order?.status);
  const orderNumber = order?.orderNumber || '';
  const customerName =
    [order?.customer?.firstName, order?.customer?.lastName].filter(Boolean).join(' ').trim() ||
    'hola';
  const total = formatMoney(order?.totals?.total);
  const paymentText =
    ORDER_PAYMENT_LABELS[order?.paymentMethod] || order?.paymentMethod || 'A coordinar';
  const deliveryText =
    order?.deliveryMethod === 'pickup'
      ? 'Retiro en el local'
      : order?.deliveryMethod === 'delivery'
        ? 'Envío a domicilio'
        : 'A coordinar';
  const variables = {
    orderNumber,
    customerName,
    status: meta.labelLower,
    statusLabel: meta.label,
    statusCode: meta.code,
    statusMessage: meta.message,
    total,
    paymentMethod: paymentText,
    deliveryMethod: deliveryText,
  };
  const subject = renderString(
    template?.subject || `Tu pedido ${orderNumber} está ${meta.labelLower}`,
    variables
  );
  const body = renderString(
    template?.body ||
      `Hola ${customerName}, actualizamos el estado de tu pedido ${orderNumber}: ${meta.labelLower}.`,
    variables
  );
  const cta = { label: 'Ver seguimiento del pedido', url: buildOrderUrl(order, siteUrl) };
  const summaryRows = [
    renderSummaryRow('Pedido', escapeHtml(orderNumber)),
    renderSummaryRow('Estado', renderStatusBadge(meta)),
    renderSummaryRow('Total', escapeHtml(total)),
    renderSummaryRow('Entrega', escapeHtml(deliveryText)),
    renderSummaryRow('Medio de pago', escapeHtml(paymentText), true),
  ].join('');

  const contentHtml = `
    <p style="margin:0 0 6px;font-family:${EMAIL_FONT};font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#a84300;">Pedido ${escapeHtml(orderNumber)}</p>
    <h1 class="email-title" style="margin:0 0 14px;font-family:${EMAIL_FONT};font-size:26px;line-height:1.22;font-weight:800;color:${EMAIL_INK};letter-spacing:-0.02em;">${escapeHtml(meta.title)}</h1>
    <p style="margin:0 0 16px;font-family:${EMAIL_FONT};font-size:16px;line-height:1.6;color:${EMAIL_BODY};">${escapeHtml(body)}</p>
    <div style="margin:0 0 20px;padding:16px 18px;border-radius:14px;background:${meta.tone.bg};border:1px solid ${meta.tone.border};font-family:${EMAIL_FONT};font-size:15px;line-height:1.55;color:${meta.tone.text};">
      <strong style="display:block;margin-bottom:3px;font-size:12px;letter-spacing:0.1em;text-transform:uppercase;">${escapeHtml(meta.label)}</strong>
      ${escapeHtml(meta.message)}
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f8fafc;border:1px solid #e7edf3;border-radius:14px;border-collapse:separate;">
      <tr>
        <td style="padding:8px 18px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${summaryRows}</table>
        </td>
      </tr>
    </table>`;

  const html = wrapHtml(contentHtml, settings, theme, {
    preheader: `${meta.label}: ${meta.message}`,
    cta,
    siteUrl,
  });
  const text = [
    `Pedido ${orderNumber}`,
    meta.title,
    '',
    body,
    '',
    meta.message,
    '',
    `Estado: ${meta.label}`,
    `Total: ${total}`,
    `Entrega: ${deliveryText}`,
    `Medio de pago: ${paymentText}`,
    '',
    `Ver seguimiento: ${cta.url}`,
  ].join('\n');

  return { to: order?.customer?.email || '', subject, html, text, variables, meta };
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
  const [settings, theme] = await Promise.all([
    SiteSettings.findOne({ key: 'site' }).lean(),
    ThemeSettings.findOne({ key: 'theme' }).lean(),
  ]);
  return {
    settings,
    theme,
    template: (settings?.emails || []).find(
      (item) => item.key === key && item.isActive !== false
    ),
  };
}

async function sendTemplateEmail({
  key,
  to,
  variables = {},
  fallbackSubject = '',
  fallbackBody = '',
  cta = null,
  preheader = '',
}) {
  const { settings, theme, template } = await getTemplate(key);
  const subject = renderString(template?.subject || fallbackSubject, variables);
  const body = renderString(template?.body || fallbackBody, variables);
  const html = wrapHtml(renderTextBody(body), settings, theme, {
    preheader: preheader || body.replace(/\s+/g, ' ').trim().slice(0, 140),
    cta,
  });

  return sendMail({ to, subject, html, text: body });
}

async function sendOrderConfirmation(order) {
  const customerName =
    `${order.customer?.firstName || ''} ${order.customer?.lastName || ''}`.trim() || 'hola';
  const total = formatMoney(order.totals?.total);
  const orderUrl = buildOrderUrl(order);
  const variables = {
    orderNumber: order.orderNumber,
    customerName,
    total,
    status: getOrderStatusMeta(order.status).labelLower,
    paymentMethod: order.paymentMethod,
    deliveryMethod: order.deliveryMethod,
    orderUrl,
  };

  return sendTemplateEmail({
    key: 'order_confirmation',
    to: order.customer?.email,
    variables,
    fallbackSubject: `Recibimos tu pedido ${order.orderNumber}`,
    fallbackBody: `Hola ${customerName}, recibimos tu pedido por ${total}. Te avisamos cuando esté listo.`,
    preheader: `Recibimos tu pedido ${order.orderNumber}. Total: ${total}.`,
    cta: { label: 'Ver mi pedido', url: orderUrl },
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
  const customerName =
    `${order.customer?.firstName || ''} ${order.customer?.lastName || ''}`.trim() || 'hola';
  const total = formatMoney(order.totals?.total);
  const orderUrl = buildOrderUrl(order);
  return sendTemplateEmail({
    key: 'payment_received',
    to: order.customer?.email,
    variables: {
      orderNumber: order.orderNumber,
      customerName,
      status: getOrderStatusMeta(order.status).labelLower,
      total,
      orderUrl,
    },
    fallbackSubject: `Pago confirmado del pedido ${order.orderNumber}`,
    fallbackBody: `Hola ${customerName}, confirmamos el pago de tu pedido ${order.orderNumber} por ${total}.`,
    preheader: `Pago confirmado del pedido ${order.orderNumber}. Total: ${total}.`,
    cta: { label: 'Ver mi pedido', url: orderUrl },
  });
}

const MP_REJECTION_REASONS = {
  cc_rejected_insufficient_amount: 'Fondos insuficientes',
  cc_rejected_bad_filled_security_code: 'Código de seguridad inválido',
  cc_rejected_bad_filled_date: 'Fecha de vencimiento inválida',
  cc_rejected_bad_filled_card_number: 'Número de tarjeta inválido',
  cc_rejected_bad_filled_other: 'Datos de la tarjeta inválidos',
  cc_rejected_call_for_authorize: 'El banco requiere autorización del pago',
  cc_rejected_card_disabled: 'La tarjeta no está habilitada',
  cc_rejected_duplicated_payment: 'Pago duplicado',
  cc_rejected_high_risk: 'Rechazado por prevención de fraude',
  cc_rejected_max_attempts: 'Se alcanzó el máximo de intentos permitidos',
  cc_rejected_other_reason: 'Rechazado por el banco',
  rejected_by_bank: 'Rechazado por el banco',
  expired: 'El pago expiró',
  cancelled: 'Pago cancelado',
};

function paymentRejectionReason(paymentData = {}) {
  const detail = String(paymentData?.status_detail || '').trim().toLowerCase();
  return MP_REJECTION_REASONS[detail] || 'Pago rechazado por Mercado Pago';
}

async function sendPaymentFailed(order, { paymentData = {} } = {}) {
  const customerName =
    `${order.customer?.firstName || ''} ${order.customer?.lastName || ''}`.trim() || 'hola';
  const total = formatMoney(order.totals?.total);
  const orderUrl = buildOrderUrl(order);
  const reason = paymentRejectionReason(paymentData);
  return sendTemplateEmail({
    key: 'payment_failed',
    to: order.customer?.email,
    variables: {
      orderNumber: order.orderNumber,
      customerName,
      total,
      reason,
      orderUrl,
    },
    fallbackSubject: `No pudimos procesar el pago de tu pedido ${order.orderNumber}`,
    fallbackBody: `Hola ${customerName}, Mercado Pago no aprobó el pago de tu pedido ${order.orderNumber} por ${total}. Motivo: ${reason}. El pedido no fue confirmado; si querés, podés iniciar una nueva compra o escribirnos para ayudarte.`,
    preheader: `El pago de tu pedido ${order.orderNumber} no se completó.`,
    cta: { label: 'Ver mi pedido', url: orderUrl },
  });
}

async function sendAdminPaymentFailedNotification(
  order,
  { settings = null, paymentData = {}, siteUrl = '' } = {}
) {
  const settingsData = settings || (await SiteSettings.findOne({ key: 'site' }).lean());
  const to = resolveOrderNotificationRecipient(settingsData);
  if (!to) return { sent: false, reason: 'NO_RECIPIENT' };

  const baseUrl = getSiteBaseUrl(siteUrl);
  const customerName =
    `${order.customer?.firstName || ''} ${order.customer?.lastName || ''}`.trim() || 'Sin nombre';
  const total = formatMoney(order.totals?.total);
  const reason = paymentRejectionReason(paymentData);
  const variables = {
    orderNumber: order.orderNumber || '',
    customerName,
    customerPhone: order.customer?.phone || 'No informado',
    customerEmail: order.customer?.email || 'No informado',
    total,
    reason,
    adminUrl: baseUrl ? `${baseUrl}/admin/pedidos` : '',
  };

  return sendTemplateEmail({
    key: 'admin_payment_failed',
    to,
    variables,
    fallbackSubject: 'PAGO RECHAZADO · Pedido {{orderNumber}} — {{total}}',
    fallbackBody: `El pago del pedido {{orderNumber}} no se completó.

Cliente: {{customerName}}
Teléfono: {{customerPhone}}
Email: {{customerEmail}}
Total: {{total}}
Motivo: {{reason}}

El pedido NO fue confirmado como venta. Podés revisarlo en el panel: {{adminUrl}}`,
    preheader: `Pago rechazado del pedido ${order.orderNumber}: ${reason}`,
  });
}

async function sendStatusChange(order) {
  const { settings, theme, template } = await getTemplate('status_change');
  const built = buildStatusChangeEmail({ order, settings, theme, template });
  return sendMail({
    to: built.to,
    subject: built.subject,
    html: built.html,
    text: built.text,
  });
}

async function sendPasswordReset({ to, name, token }) {
  const siteUrl = getSiteBaseUrl();
  const link = `${siteUrl}/cuenta/restablecer?token=${encodeURIComponent(token)}`;
  return sendTemplateEmail({
    key: 'password_reset',
    to,
    variables: { name, link },
    fallbackSubject: 'Restablecé tu contraseña',
    fallbackBody: `Hola ${name}, recibimos un pedido para restablecer tu contraseña. Ingresá a ${link}. Si no fuiste vos, ignorá este mensaje.`,
    preheader: 'Restablecé tu contraseña de Poroto Petshop.',
    cta: { label: 'Restablecer mi contraseña', url: link },
  });
}

async function sendContactMessage({ name, email, phone, message }) {
  const { settings, theme } = await getTemplate('contact');
  const to = settings?.business?.email;
  if (!to) return { sent: false, reason: 'NO_BUSINESS_EMAIL' };

  const content = `
    <h1 class="email-title" style="margin:0 0 14px;font-family:${EMAIL_FONT};font-size:24px;line-height:1.25;font-weight:800;color:${EMAIL_INK};">Nueva consulta desde la web</h1>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f8fafc;border:1px solid #e7edf3;border-radius:14px;border-collapse:separate;margin-bottom:18px;">
      <tr><td style="padding:14px 18px;font-family:${EMAIL_FONT};font-size:14px;line-height:1.65;color:${EMAIL_BODY};">
        <strong style="color:${EMAIL_INK};">Nombre:</strong> ${escapeHtml(name)}<br>
        <strong style="color:${EMAIL_INK};">Email:</strong> ${escapeHtml(email)}<br>
        <strong style="color:${EMAIL_INK};">Teléfono:</strong> ${escapeHtml(phone || '-')}
      </td></tr>
    </table>
    <p style="margin:0 0 6px;font-family:${EMAIL_FONT};font-size:12px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#a84300;">Mensaje</p>
    <p style="margin:0;font-family:${EMAIL_FONT};font-size:16px;line-height:1.6;color:${EMAIL_BODY};">${escapeHtml(message).replace(/\n/g, '<br>')}</p>`;

  const html = wrapHtml(content, settings, theme, {
    preheader: `Consulta de ${name}: ${String(message || '').slice(0, 100)}`,
  });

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
  sendPaymentFailed,
  sendAdminPaymentFailedNotification,
  sendStatusChange,
  sendPasswordReset,
  sendContactMessage,
  sendNewsletterWelcome,
  buildNewOrderNotification,
  buildNewSubscriptionNotification,
  buildStatusChangeEmail,
  wrapHtml,
  resolveOrderNotificationRecipient,
  renderString,
  formatMoney,
  getOrderStatusMeta,
  ADMIN_NEW_ORDER_FALLBACK_SUBJECT,
  ADMIN_NEW_ORDER_FALLBACK_BODY,
  ADMIN_NEW_SUBSCRIPTION_FALLBACK_SUBJECT,
  ADMIN_NEW_SUBSCRIPTION_FALLBACK_BODY,
};
