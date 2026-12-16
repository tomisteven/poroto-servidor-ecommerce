const SiteSettings = require('../models/SiteSettings');

function normalizeWhatsAppNumber(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = digits.replace(/^0+/, '');
  if (digits.length === 10) digits = `549${digits}`;
  return digits;
}

function formatMoney(value) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

function formatQuantity(item) {
  if (item.modality === 'kilo') {
    return `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 }).format(
      Number(item.quantity) || 0
    )} kg`;
  }
  return `${Number(item.quantity) || 0} u.`;
}

function addressLine(address = {}) {
  return [address.street, address.number, address.floor, address.city, address.province, address.postalCode]
    .filter(Boolean)
    .join(', ');
}

function buildMessage({ subscription, items = [], intro = '' }) {
  const totals = subscription.totals || {};
  const contact = subscription.contact || {};
  const customerName = [contact.firstName, contact.lastName].filter(Boolean).join(' ');
  const fixedPlan =
    subscription.planSnapshot && subscription.planSnapshot.priceMode === 'fixed';
  const weeklyFixed = fixedPlan && Number(subscription.frequencyWeeks) === 1;
  const frequency =
    Number(subscription.frequencyWeeks) === 1
      ? weeklyFixed
        ? '1 BOX por semana (4 entregas al mes)'
        : 'todas las semanas (semanal)'
      : `cada ${subscription.frequencyWeeks || 4} semanas`;
  const deliveryDay = subscription.preferredDeliveryDay || 'A coordinar';
  const monthlyTotal =
    Number(subscription.billingPlan?.monthlyAmount) || Number(totals.total) || 0;
  const nextDeliveryDate = subscription.nextDeliveryDate
    ? new Intl.DateTimeFormat('es-AR', { dateStyle: 'long' }).format(
        new Date(subscription.nextDeliveryDate)
      )
    : '';
  const lines = [
    intro || 'Hola, quiero confirmar esta suscripción:',
    '',
    'NUEVA SUSCRIPCIÓN',
    `Plan: ${subscription.planName || subscription.plan?.name || ''}`,
    `Referencia: ${subscription.subscriptionNumber || subscription._id || subscription.id || ''}`,
    `Cliente: ${customerName || 'Sin nombre'}`,
    contact.phone ? `Teléfono: ${contact.phone}` : null,
    contact.email ? `Email: ${contact.email}` : null,
    `Entrega: ${deliveryDay}${nextDeliveryDate ? ` (${nextDeliveryDate})` : ''}`,
    `Frecuencia: ${frequency}`,
    '',
    weeklyFixed
      ? 'Incluye en cada BOX semanal (cantidades por semana):'
      : 'Productos de cada BOX:',
    ...items.map((item) =>
      fixedPlan
        ? `• ${item.name} — ${formatQuantity(item)}`
        : `• ${item.name} — ${formatQuantity(item)} — ${formatMoney(item.subtotal)}`
    ),
    weeklyFixed
      ? 'Las cantidades indicadas son por semana; el total es mensual.'
      : null,
    '',
    `Subtotal: ${formatMoney(totals.subtotal)}`,
    Number(totals.discount) > 0
      ? `Descuento: -${formatMoney(totals.discount)}`
      : null,
    `Envío: ${Number(totals.shipping) > 0 ? formatMoney(totals.shipping) : 'Sin costo'}`,
    `Total mensual: ${formatMoney(monthlyTotal)}`,
    '',
    `Dirección: ${addressLine(subscription.address) || 'A coordinar'}`,
    subscription.notes ? `Notas: ${subscription.notes}` : null,
    '',
    'Quiero coordinar el pago y la primera entrega.',
  ].filter((line) => line !== null);

  return lines.join('\n');
}

async function buildSubscriptionWhatsApp(subscription, items = []) {
  const site = await SiteSettings.findOne({ key: 'site' }).lean();
  const number = normalizeWhatsAppNumber(
    site?.whatsapp?.number || site?.business?.whatsapp || ''
  );
  if (!number) return null;

  const message = buildMessage({
    subscription,
    items,
    intro: site?.checkout?.whatsappMessage || '',
  });

  return {
    number,
    message,
    url: `https://wa.me/${number}?text=${encodeURIComponent(message)}`,
  };
}

module.exports = {
  normalizeWhatsAppNumber,
  buildMessage,
  buildSubscriptionWhatsApp,
};
