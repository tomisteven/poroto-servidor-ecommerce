const Product = require('../models/Product');
const SiteSettings = require('../models/SiteSettings');
const AppError = require('../utils/AppError');
const { PRODUCT_TYPES } = require('../config/constants');
const { roundMoney, quoteShipping } = require('./shipping.service');
const { getSubscriptionSettings } = require('./subscriptionSettings.service');

const HOUR_MS = 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * HOUR_MS;

function roundKg(value) {
  return Math.round((Number(value) || 0) * 1000) / 1000;
}

function activeOffer(product, now = new Date()) {
  if (!product || product.type !== PRODUCT_TYPES.UNIT || product.offerPrice == null) return false;
  if (product.offerStartsAt && new Date(product.offerStartsAt) > now) return false;
  if (product.offerEndsAt && new Date(product.offerEndsAt) < now) return false;
  return Number(product.offerPrice) > 0 && Number(product.offerPrice) < Number(product.price);
}

function currentUnitPrice(product, now = new Date()) {
  if (product.type === PRODUCT_TYPES.BULK) return Number(product.pricePerKg) || 0;
  return activeOffer(product, now) ? Number(product.offerPrice) : Number(product.price) || 0;
}

function normalizeModality(product, raw = {}) {
  const fallback = product.type === PRODUCT_TYPES.BULK ? 'kilo' : 'unit';
  const modality = raw.modality || fallback;

  if (product.type === PRODUCT_TYPES.UNIT && modality !== 'unit') {
    if (!product.saleByKg) {
      throw new AppError(
        `El producto ${product.name} solo admite compra por unidad.`,
        422,
        'INVALID_SUBSCRIPTION_MODALITY'
      );
    }
    if (!['kilo', 'amount'].includes(modality)) {
      throw new AppError(
        `La modalidad elegida para ${product.name} no es válida.`,
        422,
        'INVALID_SUBSCRIPTION_MODALITY'
      );
    }
  }

  if (product.type === PRODUCT_TYPES.BULK && modality === 'unit') {
    throw new AppError(
      `El producto ${product.name} se vende por kilo o por monto.`,
      422,
      'INVALID_SUBSCRIPTION_MODALITY'
    );
  }

  return modality;
}

function buildSubscriptionItem(product, raw = {}, { now = new Date(), bulkConfig = {}, validateStock = true } = {}) {
  if (!product || product.status !== 'activo') {
    throw new AppError('Uno de los productos no está disponible.', 409, 'PRODUCT_UNAVAILABLE');
  }

  const modality = normalizeModality(product, raw);
  const variant = String(raw.variant || product.variantGroup || '').trim();

  if (modality === 'unit') {
    const quantity = Math.max(Math.floor(Number(raw.quantity) || 1), 1);
    const unitPrice = currentUnitPrice(product, now);
    if (unitPrice <= 0) {
      throw new AppError(`El producto ${product.name} no tiene un precio válido.`, 422, 'INVALID_PRICE');
    }
    if (validateStock && Number(product.stock) < quantity) {
      throw new AppError(
        `No hay stock suficiente de ${product.name}.`,
        409,
        'INSUFFICIENT_STOCK',
        { available: Number(product.stock) || 0, requested: quantity }
      );
    }

    return {
      product: product._id,
      variant,
      modality,
      quantity,
      amount: 0,
      name: product.name,
      sku: product.sku || '',
      unitPrice,
      pricePerKg: 0,
      subtotal: roundMoney(unitPrice * quantity),
      snapshotAt: now,
      weightKg: (Number(product.weightKg) || 0) * quantity,
    };
  }

  const fallbackPricePerKg =
    product.type === PRODUCT_TYPES.UNIT && Number(product.weightKg) > 0
      ? roundMoney(currentUnitPrice(product, now) / Number(product.weightKg))
      : 0;
  const pricePerKg = Number(product.pricePerKg) > 0 ? Number(product.pricePerKg) : fallbackPricePerKg;
  if (pricePerKg <= 0) {
    throw new AppError(`El producto ${product.name} no tiene precio por kilo.`, 422, 'INVALID_PRICE');
  }
  const stockKg = Number(product.stockKg) || 0;

  const minKg = Number(product.bulkMinKg ?? bulkConfig.minKg ?? 0.5);
  const stepKg = Number(product.bulkStepKg ?? bulkConfig.stepKg ?? 0.5) || 0.5;
  let kg = 0;
  let amount = 0;

  if (modality === 'amount') {
    amount = Number(raw.amount) || 0;
    const minAmount = Number(product.bulkMinAmount || bulkConfig.minAmount || 0);
    if (amount <= 0) {
      throw new AppError(`Indicá el monto para ${product.name}.`, 422, 'INVALID_AMOUNT');
    }
    if (minAmount > 0 && amount < minAmount) {
      throw new AppError(
        `El monto mínimo para ${product.name} es ${minAmount}.`,
        422,
        'BULK_MIN_AMOUNT',
        { minAmount }
      );
    }
    kg = amount / pricePerKg;
  } else {
    kg = Number(raw.quantity ?? raw.kg) || 0;
  }

  if (kg <= 0) {
    throw new AppError(`Indicá los kilos de ${product.name}.`, 422, 'INVALID_KG');
  }

  kg = Math.max(Math.round(kg / stepKg) * stepKg, minKg);
  kg = roundKg(kg);

  if (validateStock && stockKg < kg) {
    throw new AppError(
      `No hay stock suficiente de ${product.name}.`,
      409,
      'INSUFFICIENT_STOCK',
      { available: stockKg, requested: kg }
    );
  }

  return {
    product: product._id,
    variant,
    modality,
    quantity: kg,
    amount: modality === 'amount' ? amount : 0,
    name: product.name,
    sku: product.sku || '',
    unitPrice: 0,
    pricePerKg,
    subtotal: roundMoney(pricePerKg * kg),
    snapshotAt: now,
    weightKg: product.type === PRODUCT_TYPES.BULK ? (Number(product.weightKg) || 1) * kg : kg,
  };
}

function effectiveDiscountPercent({ plan = {}, settings = {}, siteSettings = {}, paymentMethod = 'payment_link' }) {
  const planDiscount = Number(plan.discountPercent) || 0;
  const subscriberDiscount = planDiscount > 0
    ? planDiscount
    : Number(settings.subscriberDiscountPercent) || 0;
  const transferDiscount =
    paymentMethod === 'transferencia'
      ? Number(siteSettings?.payments?.transferDiscountPercent) || 0
      : 0;

  return Math.min(Math.max(planDiscount > 0 ? planDiscount : subscriberDiscount, transferDiscount), 100);
}

function calculateSubscriptionTotals({
  items = [],
  shippingCost = 0,
  plan = {},
  settings = {},
  siteSettings = {},
  paymentMethod = 'payment_link',
}) {
  const subtotal = roundMoney(items.reduce((sum, item) => sum + (Number(item.subtotal) || 0), 0));
  const discountPercent = effectiveDiscountPercent({ plan, settings, siteSettings, paymentMethod });
  const discount = roundMoney((subtotal * discountPercent) / 100);
  const shipping = roundMoney(shippingCost);
  const total = roundMoney(Math.max(subtotal - discount, 0) + shipping);

  return {
    subtotal,
    discount,
    discountPercent,
    shipping,
    total,
    calculatedAt: new Date(),
  };
}

function calculatePriceChange(previousTotal, nextTotal, thresholdPercent = 5) {
  const previous = Number(previousTotal) || 0;
  const next = Number(nextTotal) || 0;
  const difference = roundMoney(next - previous);
  const percent = previous > 0 ? Math.abs(difference / previous) * 100 : 0;

  return {
    changed: previous > 0 && percent > Number(thresholdPercent || 0),
    difference,
    percent: Math.round(percent * 10) / 10,
    thresholdPercent: Number(thresholdPercent) || 0,
  };
}

function assertSubscriptionChangeAllowed(subscription, settings = {}, { now = new Date(), force = false } = {}) {
  if (!subscription) throw new AppError('La suscripción no existe.', 404, 'SUBSCRIPTION_NOT_FOUND');
  if (subscription.status === 'cancelled') {
    throw new AppError('La suscripción ya está cancelada.', 409, 'SUBSCRIPTION_CANCELLED');
  }
  if (force) return true;
  if (!subscription.nextDeliveryDate) return true;

  const cutoffHours = Number(settings.cutoffHours) || 48;
  const deadline = new Date(new Date(subscription.nextDeliveryDate).getTime() - cutoffHours * HOUR_MS);
  if (now > deadline) {
    throw new AppError(
      `Los cambios cierran ${cutoffHours} horas antes del armado.`,
      409,
      'SUBSCRIPTION_CUTOFF_REACHED',
      { deadline }
    );
  }

  return true;
}

function addWeeks(date, weeks) {
  const base = date ? new Date(date) : new Date();
  return new Date(base.getTime() + Number(weeks) * WEEK_MS);
}

function nextCycleDates({ frequencyWeeks, from = new Date(), deliveryOffsetDays = 0 } = {}) {
  const nextBillingDate = addWeeks(from, frequencyWeeks);
  const nextDeliveryDate = new Date(
    nextBillingDate.getTime() + (Number(deliveryOffsetDays) || 0) * 24 * HOUR_MS
  );
  return { nextBillingDate, nextDeliveryDate };
}

async function quoteSubscription({
  plan,
  items = [],
  address = {},
  paymentMethod = 'payment_link',
  settings: providedSettings,
  allowUnquotedShipping = false,
  validateStock = false,
} = {}) {
  if (!plan?._id && !plan?.id) {
    throw new AppError('Elegí un plan de suscripción.', 422, 'SUBSCRIPTION_PLAN_REQUIRED');
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError('Agregá al menos un producto.', 422, 'SUBSCRIPTION_ITEMS_REQUIRED');
  }

  const [siteSettings, settings] = await Promise.all([
    SiteSettings.findOne({ key: 'site' }).lean(),
    providedSettings || getSubscriptionSettings(),
  ]);

  const ids = [...new Set(items.map((item) => String(item.productId || item.product || '')))];
  if (ids.some((id) => !/^[a-f0-9]{24}$/i.test(id))) {
    throw new AppError('Hay un producto inválido.', 422, 'INVALID_PRODUCT');
  }

  const products = await Product.find({ _id: { $in: ids }, status: 'activo' }).lean();
  const byId = new Map(products.map((product) => [product._id.toString(), product]));
  const now = new Date();
  const builtItems = items.map((item) => {
    const product = byId.get(String(item.productId || item.product));
    if (!product) {
      throw new AppError('Uno de los productos no está disponible.', 409, 'PRODUCT_UNAVAILABLE');
    }
    return buildSubscriptionItem(product, item, {
      now,
      bulkConfig: siteSettings?.bulk || {},
      validateStock,
    });
  });

  const estimatedSubtotal = roundMoney(
    builtItems.reduce((sum, item) => sum + item.subtotal, 0)
  );
  const fixedPrice = Math.max(Number(plan.price) || 0, 0);
  const pricingSubtotal = fixedPrice > 0 ? roundMoney(fixedPrice) : estimatedSubtotal;
  const weightKg = builtItems.reduce((sum, item) => sum + (item.weightKg || 0), 0);
  let shipping;
  try {
    shipping = await quoteShipping({
      deliveryMethod: 'delivery',
      ...address,
      subtotal: pricingSubtotal,
      weightKg,
    });
  } catch (error) {
    if (!allowUnquotedShipping) throw error;
    shipping = {
      cost: 0,
      distanceKm: null,
      zoneLabel: address.city || '',
      pending: true,
      message: error.message,
    };
  }

  const shippingCost =
    shipping.distanceKm != null &&
    shipping.distanceKm <= (Number(settings.freeShippingRadiusKm) || 0)
      ? 0
      : shipping.cost;

  const totals =
    fixedPrice > 0
      ? {
          subtotal: pricingSubtotal,
          discount: 0,
          discountPercent: 0,
          shipping: roundMoney(shippingCost),
          total: roundMoney(pricingSubtotal + shippingCost),
          calculatedAt: new Date(),
        }
      : calculateSubscriptionTotals({
          items: builtItems,
          shippingCost,
          plan,
          settings,
          siteSettings,
          paymentMethod,
        });

  return {
    items: builtItems,
    totals,
    shippingQuote: {
      ...shipping,
      cost: shippingCost,
      freeShippingApplied: !shipping.pending && shippingCost === 0,
    },
    frequencyWeeks: null,
    paymentMethod,
  };
}

module.exports = {
  roundKg,
  activeOffer,
  currentUnitPrice,
  buildSubscriptionItem,
  effectiveDiscountPercent,
  calculateSubscriptionTotals,
  calculatePriceChange,
  assertSubscriptionChangeAllowed,
  addWeeks,
  nextCycleDates,
  quoteSubscription,
};
