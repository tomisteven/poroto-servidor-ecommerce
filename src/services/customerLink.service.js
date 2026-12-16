const Subscription = require('../models/Subscription');
const Order = require('../models/Order');
const { normalizeEmail, normalizePhone, normalizeDni } = require('../utils/identity');

function identityValues(user) {
  return {
    email: normalizeEmail(user?.email),
    phone: normalizePhone(user?.phone) || user?.phoneNormalized || '',
    dni: normalizeDni(user?.dni) || user?.dniNormalized || '',
  };
}

function buildIdentityQuery(prefix, { email, phone, dni }) {
  const or = [];
  if (email) or.push({ [`${prefix}email`]: email });
  if (phone) or.push({ [`${prefix}phoneNormalized`]: phone });
  if (dni) or.push({ [`${prefix}dniNormalized`]: dni });
  return or;
}

async function claimGuestRecords(user) {
  if (!user?._id) return { subscriptions: 0, orders: 0 };

  const identity = identityValues(user);
  const subOr = buildIdentityQuery('contact.', identity);
  const orderOr = buildIdentityQuery('customer.', identity);

  const [subscriptions, orders] = await Promise.all([
    subOr.length
      ? Subscription.updateMany(
          { user: null, $or: subOr },
          { $set: { user: user._id } }
        )
      : { modifiedCount: 0 },
    orderOr.length
      ? Order.updateMany(
          { user: null, $or: orderOr },
          { $set: { user: user._id } }
        )
      : { modifiedCount: 0 },
  ]);

  return {
    subscriptions: subscriptions.modifiedCount || 0,
    orders: orders.modifiedCount || 0,
  };
}

module.exports = {
  claimGuestRecords,
  identityValues,
};
