const crypto = require('crypto');
const Subscription = require('../models/Subscription');

function buildSubscriptionReference(subscription) {
  const stored = String(subscription?.subscriptionNumber || '').trim();
  if (stored) return stored;
  const id = String(subscription?._id || subscription?.id || '').replace(/[^a-f0-9]/gi, '');
  return id ? `SUS-${id.slice(-6).toUpperCase()}` : 'SUS-XXXXXX';
}

async function generateSubscriptionNumber() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const date = new Date();
    const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(
      date.getDate()
    ).padStart(2, '0')}`;
    const suffix = crypto.randomInt(1000, 9999);
    const subscriptionNumber = `SUS-${stamp}-${suffix}`;
    const exists = await Subscription.exists({ subscriptionNumber });
    if (!exists) return subscriptionNumber;
  }
  throw new Error('No pudimos generar el número de suscripción.');
}

module.exports = {
  buildSubscriptionReference,
  generateSubscriptionNumber,
};
