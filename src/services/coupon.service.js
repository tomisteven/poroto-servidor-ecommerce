const Coupon = require('../models/Coupon');
const Order = require('../models/Order');
const AppError = require('../utils/AppError');

function roundMoney(value) {
  return Math.max(Math.round(Number(value) || 0), 0);
}

function normalizeCode(code) {
  return String(code || '').trim().toUpperCase();
}

function calculateDiscount(coupon, subtotal, items = []) {
  let eligibleSubtotal = subtotal;

  if (coupon.appliesTo === 'categories' && coupon.categories?.length) {
    const allowed = new Set(coupon.categories.map((id) => String(id)));
    eligibleSubtotal = items
      .filter((item) => {
        const itemCategories =
          Array.isArray(item.categoryIds) && item.categoryIds.length
            ? item.categoryIds
            : [item.categoryId];
        return itemCategories.some((id) => allowed.has(String(id || '')));
      })
      .reduce((total, item) => total + Number(item.subtotal || 0), 0);
  }

  if (coupon.appliesTo === 'products' && coupon.products?.length) {
    const allowed = new Set(coupon.products.map((id) => String(id)));
    eligibleSubtotal = items
      .filter((item) => allowed.has(String(item.productId || '')))
      .reduce((total, item) => total + Number(item.subtotal || 0), 0);
  }

  if (eligibleSubtotal <= 0) return 0;

  const raw =
    coupon.type === 'percent'
      ? (eligibleSubtotal * Number(coupon.value)) / 100
      : Number(coupon.value);

  return roundMoney(Math.min(raw, eligibleSubtotal));
}

async function validateCoupon({ code, subtotal, items = [], user = null }) {
  const normalized = normalizeCode(code);
  if (!normalized) throw new AppError('Ingresá un código de cupón.', 422, 'COUPON_REQUIRED');

  const coupon = await Coupon.findOne({ code: normalized, isActive: true });
  if (!coupon) throw new AppError('El cupón no existe o no está activo.', 422, 'COUPON_INVALID');

  const now = new Date();
  if (coupon.startsAt && coupon.startsAt > now) {
    throw new AppError('El cupón todavía no está vigente.', 422, 'COUPON_NOT_STARTED');
  }
  if (coupon.endsAt && coupon.endsAt < now) {
    throw new AppError('El cupón venció.', 422, 'COUPON_EXPIRED');
  }
  if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
    throw new AppError('El cupón ya alcanzó su límite de usos.', 422, 'COUPON_EXHAUSTED');
  }
  if (coupon.minPurchase > 0 && subtotal < coupon.minPurchase) {
    throw new AppError(
      `El cupón requiere una compra mínima de $${coupon.minPurchase.toLocaleString('es-AR')}.`,
      422,
      'COUPON_MIN_PURCHASE',
      { minPurchase: coupon.minPurchase }
    );
  }

  if (coupon.perUserLimit > 0 && user) {
    const used = await Order.countDocuments({
      'coupon.code': normalized,
      status: { $ne: 'cancelado' },
      $or: [{ user: user._id }, { 'customer.email': user.email }],
    });

    if (used >= coupon.perUserLimit) {
      throw new AppError('Ya usaste este cupón.', 422, 'COUPON_USER_LIMIT');
    }
  }

  const discount = calculateDiscount(coupon, subtotal, items);
  if (discount <= 0) {
    throw new AppError(
      'El cupón no aplica a los productos de tu carrito.',
      422,
      'COUPON_NOT_APPLICABLE'
    );
  }

  return {
    code: coupon.code,
    description: coupon.description || '',
    type: coupon.type,
    value: coupon.value,
    discount,
  };
}

async function consumeCoupon(code) {
  const normalized = normalizeCode(code);
  if (!normalized) return;
  await Coupon.updateOne(
    {
      code: normalized,
      $or: [{ maxUses: 0 }, { $expr: { $lt: ['$usedCount', '$maxUses'] } }],
    },
    { $inc: { usedCount: 1 } }
  );
}

module.exports = { validateCoupon, consumeCoupon, calculateDiscount, normalizeCode };
