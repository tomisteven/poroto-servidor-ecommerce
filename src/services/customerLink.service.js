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

// Para reclamar pedidos o suscripciones hechas como invitado exigimos que
// coincidan al menos DOS identificadores (email, teléfono normalizado o DNI).
// Así una cuenta creada con un email o teléfono ajeno no alcanza para acceder
// al historial de otra persona. Con uno solo se puede seguir usando el link
// de seguimiento con número de pedido.
function buildIdentityPairs(prefix, { email, phone, dni }) {
  const pairs = [];
  if (email && phone) {
    pairs.push({ [`${prefix}email`]: email, [`${prefix}phoneNormalized`]: phone });
  }
  if (email && dni) {
    pairs.push({ [`${prefix}email`]: email, [`${prefix}dniNormalized`]: dni });
  }
  if (phone && dni) {
    pairs.push({ [`${prefix}phoneNormalized`]: phone, [`${prefix}dniNormalized`]: dni });
  }
  return pairs;
}

async function claimGuestRecords(user) {
  if (!user?._id) return { subscriptions: 0, orders: 0 };

  const identity = identityValues(user);
  const subOr = buildIdentityPairs('contact.', identity);
  const orderOr = buildIdentityPairs('customer.', identity);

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
  buildIdentityPairs,
};
