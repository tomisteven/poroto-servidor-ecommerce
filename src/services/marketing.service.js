const crypto = require('crypto');
const env = require('../config/env');
const Order = require('../models/Order');
const User = require('../models/User');
const Subscription = require('../models/Subscription');
const MarketingContact = require('../models/MarketingContact');
const SiteSettings = require('../models/SiteSettings');
const ThemeSettings = require('../models/ThemeSettings');
const emailService = require('./email.service');
const AppError = require('../utils/AppError');
const { normalizeEmail } = require('../utils/identity');
const { timingSafeEqualStrings } = require('../utils/safeCompare');

const EMAIL_FONT = "'Segoe UI',Arial,Helvetica,sans-serif";

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function contactName(firstName, lastName) {
  return [firstName, lastName]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(' ')
    .trim();
}

function unsubscribeSecret() {
  return String(
    env.MARKETING_UNSUBSCRIBE_SECRET || env.JWT_ACCESS_SECRET || 'poroto-marketing'
  );
}

function unsubscribeToken(email) {
  const normalized = normalizeEmail(email);
  return crypto
    .createHmac('sha256', unsubscribeSecret())
    .update(`marketing-unsubscribe:${normalized}`)
    .digest('hex')
    .slice(0, 40);
}

function verifyUnsubscribeToken(email, token) {
  const normalized = normalizeEmail(email);
  if (!normalized || !token) return false;
  return timingSafeEqualStrings(String(token), unsubscribeToken(normalized));
}

function buildUnsubscribeUrl(email) {
  const base = emailService.getSiteBaseUrl();
  const normalized = normalizeEmail(email);
  return `${base}/baja?email=${encodeURIComponent(normalized)}&token=${unsubscribeToken(normalized)}`;
}

async function listContacts() {
  const [orders, users, subscriptions, marketingRecords] = await Promise.all([
    Order.find({ 'customer.email': { $exists: true, $ne: '' } })
      .select(
        'customer.firstName customer.lastName customer.email customer.phone totals.total paymentStatus status createdAt'
      )
      .sort('-createdAt')
      .lean(),
    User.find({ role: 'customer', email: { $exists: true, $ne: '' } })
      .select('name email phone createdAt')
      .lean(),
    Subscription.find({ 'contact.email': { $exists: true, $ne: '' } })
      .select('contact.firstName contact.lastName contact.email contact.phone status createdAt')
      .sort('-createdAt')
      .lean(),
    MarketingContact.find({}).lean(),
  ]);

  const contacts = new Map();
  const ensure = (rawEmail) => {
    const email = normalizeEmail(rawEmail);
    if (!email) return null;
    let contact = contacts.get(email);
    if (!contact) {
      contact = {
        email,
        name: '',
        phone: '',
        orders: 0,
        paidOrders: 0,
        totalSpent: 0,
        lastOrderAt: null,
        subscriptionCount: 0,
        hasAccount: false,
        customerSince: null,
        marketingStatus: 'none',
        marketingSource: '',
        consentAt: null,
        unsubscribedAt: null,
      };
      contacts.set(email, contact);
    }
    return contact;
  };

  for (const order of orders) {
    const contact = ensure(order.customer?.email);
    if (!contact) continue;
    contact.orders += 1;
    if (order.paymentStatus === 'aprobado') {
      contact.paidOrders += 1;
      contact.totalSpent += Number(order.totals?.total) || 0;
    }
    if (!contact.name) {
      contact.name = contactName(order.customer?.firstName, order.customer?.lastName);
    }
    if (!contact.phone && order.customer?.phone) contact.phone = order.customer.phone;
    const createdAt = order.createdAt ? new Date(order.createdAt) : null;
    if (createdAt) {
      if (!contact.lastOrderAt || createdAt > new Date(contact.lastOrderAt)) {
        contact.lastOrderAt = createdAt;
      }
      if (!contact.customerSince || createdAt < new Date(contact.customerSince)) {
        contact.customerSince = createdAt;
      }
    }
  }

  for (const user of users) {
    const contact = ensure(user.email);
    if (!contact) continue;
    contact.hasAccount = true;
    if (!contact.name && user.name) contact.name = user.name;
    if (!contact.phone && user.phone) contact.phone = user.phone;
    const createdAt = user.createdAt ? new Date(user.createdAt) : null;
    if (createdAt && (!contact.customerSince || createdAt < new Date(contact.customerSince))) {
      contact.customerSince = createdAt;
    }
  }

  for (const subscription of subscriptions) {
    const contact = ensure(subscription.contact?.email);
    if (!contact) continue;
    contact.subscriptionCount += 1;
    if (!contact.name) {
      contact.name = contactName(
        subscription.contact?.firstName,
        subscription.contact?.lastName
      );
    }
    if (!contact.phone && subscription.contact?.phone) {
      contact.phone = subscription.contact.phone;
    }
  }

  for (const record of marketingRecords) {
    const contact = ensure(record.email);
    if (!contact) continue;
    contact.marketingStatus = record.status;
    contact.marketingSource = record.source || '';
    contact.consentAt = record.consentAt || null;
    contact.unsubscribedAt = record.unsubscribedAt || null;
    if (!contact.name && record.name) contact.name = record.name;
  }

  const items = [...contacts.values()]
    .map((contact) => ({ ...contact, isBuyer: contact.orders > 0 }))
    .sort((a, b) => {
      if (Number(b.isBuyer) !== Number(a.isBuyer)) return Number(b.isBuyer) - Number(a.isBuyer);
      const aTime = new Date(a.lastOrderAt || a.consentAt || a.customerSince || 0).getTime();
      const bTime = new Date(b.lastOrderAt || b.consentAt || b.customerSince || 0).getTime();
      if (bTime !== aTime) return bTime - aTime;
      return a.email.localeCompare(b.email);
    });

  const summary = {
    total: items.length,
    buyers: items.filter((item) => item.isBuyer).length,
    buyersEligible: items.filter(
      (item) => item.isBuyer && item.marketingStatus !== 'unsubscribed'
    ).length,
    subscribed: items.filter((item) => item.marketingStatus === 'subscribed').length,
    unsubscribed: items.filter((item) => item.marketingStatus === 'unsubscribed').length,
    withoutConsent: items.filter((item) => item.marketingStatus === 'none').length,
  };

  return { items, summary };
}

async function setContactStatus(email, status, { name = '', source = 'admin' } = {}) {
  const normalized = normalizeEmail(email);
  if (!normalized) {
    throw new AppError('Ingresá un email válido.', 422, 'INVALID_EMAIL');
  }

  if (status === 'none') {
    await MarketingContact.deleteOne({ email: normalized });
    return { email: normalized, status: 'none' };
  }

  const now = new Date();
  const update =
    status === 'subscribed'
      ? {
          status,
          source,
          consentAt: now,
          unsubscribedAt: null,
          ...(name ? { name } : {}),
        }
      : { status, source, unsubscribedAt: now };

  const document = await MarketingContact.findOneAndUpdate(
    { email: normalized },
    { $set: update, $setOnInsert: { email: normalized } },
    { upsert: true, returnDocument: 'after' }
  ).lean();

  return {
    email: normalized,
    status: document.status,
    consentAt: document.consentAt || null,
    unsubscribedAt: document.unsubscribedAt || null,
  };
}

async function subscribeFromNewsletter(email) {
  return setContactStatus(email, 'subscribed', { source: 'newsletter' });
}

async function unsubscribeByToken(email, token) {
  if (!verifyUnsubscribeToken(email, token)) {
    throw new AppError(
      'El enlace de baja no es válido o está incompleto.',
      400,
      'INVALID_UNSUBSCRIBE_TOKEN'
    );
  }
  const normalized = normalizeEmail(email);
  const existing = await MarketingContact.findOne({ email: normalized }).lean();
  if (existing?.status === 'unsubscribed') {
    return { email: normalized, alreadyUnsubscribed: true };
  }

  await MarketingContact.findOneAndUpdate(
    { email: normalized },
    {
      $set: {
        status: 'unsubscribed',
        source: 'unsubscribe',
        unsubscribedAt: new Date(),
      },
      $setOnInsert: { email: normalized },
    },
    { upsert: true }
  );
  return { email: normalized, alreadyUnsubscribed: false };
}

async function getEligibleEmails(audience) {
  if (audience === 'subscribed') {
    const contacts = await MarketingContact.find({ status: 'subscribed' })
      .select('email')
      .lean();
    return new Set(contacts.map((contact) => normalizeEmail(contact.email)).filter(Boolean));
  }

  if (audience === 'buyers') {
    const [orderEmails, unsubscribed] = await Promise.all([
      Order.distinct('customer.email', { 'customer.email': { $exists: true, $ne: '' } }),
      MarketingContact.find({ status: 'unsubscribed' }).select('email').lean(),
    ]);
    const blocked = new Set(
      unsubscribed.map((contact) => normalizeEmail(contact.email)).filter(Boolean)
    );
    return new Set(
      orderEmails
        .map((email) => normalizeEmail(email))
        .filter((email) => email && !blocked.has(email))
    );
  }

  throw new AppError('La audiencia seleccionada no es válida.', 422, 'INVALID_AUDIENCE');
}

function resolveCtaUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/') && !raw.startsWith('//')) {
    return `${emailService.getSiteBaseUrl()}${raw}`;
  }
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    return parsed.toString();
  } catch (error) {
    return '';
  }
}

function renderParagraphs(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(
      (line) =>
        `<p style="margin:0 0 14px;font-family:${EMAIL_FONT};font-size:16px;line-height:1.65;color:#374151;">${escapeHtml(line)}</p>`
    )
    .join('');
}

async function getEmailContext() {
  const [settings, theme] = await Promise.all([
    SiteSettings.findOne({ key: 'site' }).lean(),
    ThemeSettings.findOne({ key: 'theme' }).lean(),
  ]);
  return { settings, theme };
}

function buildCampaignEmail(campaign, { email, settings, theme, isTest = false }) {
  const heading = String(campaign.heading || '').trim();
  const body = String(campaign.body || '').trim();
  const subject = String(campaign.subject || '').trim();
  const ctaLabel = String(campaign.ctaLabel || '').trim();
  const ctaUrlRaw = String(campaign.ctaUrl || '').trim();
  const resolvedCtaUrl = resolveCtaUrl(ctaUrlRaw);
  if (ctaUrlRaw && !resolvedCtaUrl) {
    throw new AppError(
      'El link del botón no es válido. Usá una dirección que empiece con https:// o una ruta interna.',
      422,
      'INVALID_CTA_URL'
    );
  }
  const cta = ctaLabel && resolvedCtaUrl ? { label: ctaLabel, url: resolvedCtaUrl } : null;
  const flyerUrl = String(campaign.flyer?.url || '').trim();
  const flyerAlt = String(
    campaign.flyer?.alt || heading || 'Novedades de Poroto Petshop'
  ).trim();
  const unsubscribeUrl = buildUnsubscribeUrl(email);
  const brandName = settings?.business?.name || 'Poroto Petshop';

  const parts = [];
  if (isTest) {
    parts.push(
      `<div style="margin:0 0 18px;padding:12px 16px;border-radius:12px;background:#fff7e8;border:1px solid #f4ddb3;font-family:${EMAIL_FONT};font-size:13px;line-height:1.5;color:#7a4300;"><strong>Envío de prueba</strong> · Esta es una vista previa de la campaña.</div>`
    );
  }
  if (heading) {
    parts.push(
      `<h1 class="email-title" style="margin:0 0 16px;font-family:${EMAIL_FONT};font-size:26px;line-height:1.2;font-weight:800;color:#17212b;">${escapeHtml(heading)}</h1>`
    );
  }
  if (flyerUrl) {
    const image = `<img src="${escapeHtml(flyerUrl)}" alt="${escapeHtml(flyerAlt)}" width="540" style="display:block;width:100%;max-width:540px;height:auto;border:0;outline:none;text-decoration:none;border-radius:16px;margin:0 auto 20px;">`;
    parts.push(
      cta
        ? `<a href="${escapeHtml(cta.url)}" target="_blank" rel="noopener" style="text-decoration:none;">${image}</a>`
        : image
    );
  }
  if (body) {
    parts.push(renderParagraphs(body));
  }

  const footerExtraHtml = `<p style="margin:14px 0 0;font-family:${EMAIL_FONT};font-size:11.5px;line-height:1.5;color:#7b8794;text-align:center;">Recibís este correo de ${escapeHtml(brandName)} porque te suscribiste o compraste con nosotros. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#8a4300;font-weight:700;text-decoration:underline;">Darme de baja</a>.</p>`;

  const html = emailService.wrapHtml(parts.join(''), settings, theme, {
    preheader: body ? body.replace(/\s+/g, ' ').slice(0, 140) : heading,
    cta,
    footerExtraHtml,
  });

  const textParts = [
    heading,
    body,
    flyerUrl ? `Imagen: ${flyerUrl}` : '',
    cta ? `${cta.label}: ${cta.url}` : '',
    `Darte de baja: ${unsubscribeUrl}`,
  ].filter(Boolean);

  return {
    subject: isTest ? `[Prueba] ${subject}` : subject,
    html,
    text: textParts.join('\n\n'),
    unsubscribeUrl,
  };
}

async function sendTestCampaign({ campaign, testEmail }) {
  const email = normalizeEmail(testEmail);
  if (!email) throw new AppError('Ingresá un email de prueba válido.', 422, 'INVALID_TEST_EMAIL');
  const { settings, theme } = await getEmailContext();
  const built = buildCampaignEmail(campaign, {
    email,
    settings,
    theme,
    isTest: true,
  });
  const result = await emailService.sendMail({
    to: email,
    subject: built.subject,
    html: built.html,
    text: built.text,
  });
  return {
    to: email,
    sent: Boolean(result?.sent),
    reason: result?.sent ? '' : result?.reason || 'SEND_ERROR',
  };
}

async function sendCampaignBatch({
  campaign,
  audience,
  emails = [],
  acknowledgeConsent = false,
}) {
  if (audience === 'buyers' && !acknowledgeConsent) {
    throw new AppError(
      'Para enviar a compradores tenés que confirmar que contás con su consentimiento para recibir promociones.',
      422,
      'CONSENT_REQUIRED'
    );
  }

  const eligible = await getEligibleEmails(audience);
  const uniqueEmails = [
    ...new Set((Array.isArray(emails) ? emails : []).map((email) => normalizeEmail(email)).filter(Boolean)),
  ];
  const { settings, theme } = await getEmailContext();
  const results = [];

  for (const email of uniqueEmails) {
    if (!eligible.has(email)) {
      results.push({ email, sent: false, skipped: true, reason: 'NOT_ELIGIBLE' });
      continue;
    }
    const built = buildCampaignEmail(campaign, {
      email,
      settings,
      theme,
      isTest: false,
    });
    const response = await emailService.sendMail({
      to: email,
      subject: built.subject,
      html: built.html,
      text: built.text,
    });
    results.push({
      email,
      sent: Boolean(response?.sent),
      skipped: false,
      reason: response?.sent ? '' : response?.reason || 'SEND_ERROR',
    });
  }

  return {
    sent: results.filter((item) => item.sent).length,
    failed: results.filter((item) => !item.sent && !item.skipped).length,
    skipped: results.filter((item) => item.skipped).length,
    results,
  };
}

module.exports = {
  listContacts,
  setContactStatus,
  subscribeFromNewsletter,
  unsubscribeByToken,
  verifyUnsubscribeToken,
  unsubscribeToken,
  buildUnsubscribeUrl,
  getEligibleEmails,
  buildCampaignEmail,
  sendTestCampaign,
  sendCampaignBatch,
};
