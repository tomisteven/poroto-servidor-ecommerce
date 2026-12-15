const Product = require('../models/Product');
const SiteSettings = require('../models/SiteSettings');
const AppError = require('../utils/AppError');
const { PRODUCT_TYPES } = require('../config/constants');
const { roundMoney } = require('./shipping.service');
const { getSubscriptionSettings } = require('./subscriptionSettings.service');

const HOUR_MS = 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * HOUR_MS;
const WEEKS_PER_MONTH = 4;

function monthlyDeliveryCountForPlan(plan = {}) {
  if (plan?.isCustom || plan?.type === 'personalizado') return 1;
  if ((plan?.billingPeriod || 'monthly') !== 'monthly') return 1;
  const frequency = Math.max(Number(plan?.deliveryFrequencyWeeks) || WEEKS_PER_MONTH, 1);
  return Math.max(Math.round(WEEKS_PER_MONTH / frequency), 1);
}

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
      unitCost: product.cost === null || product.cost === undefined ? null : Number(product.cost) || 0,
      costPerKg: null,
      costSubtotal:
        product.cost === null || product.cost === undefined
          ? null
          : roundMoney((Number(product.cost) || 0) * quantity),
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
  const fallbackCostPerKg =
    product.type === PRODUCT_TYPES.UNIT && Number(product.weightKg) > 0 && product.cost != null
      ? roundMoney((Number(product.cost) || 0) / Number(product.weightKg))
      : null;
  const costPerKg =
    product.costPerKg !== null && product.costPerKg !== undefined
      ? Number(product.costPerKg) || 0
      : fallbackCostPerKg;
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
    unitCost: null,
    costPerKg: costPerKg == null ? null : Number(costPerKg),
    costSubtotal: costPerKg == null ? null : roundMoney(Number(costPerKg) * kg),
    subtotal: roundMoney(pricePerKg * kg),
    snapshotAt: now,
    weightKg: product.type === PRODUCT_TYPES.BULK ? (Number(product.weightKg) || 1) * kg : kg,
  };
}

function effectiveDiscountPercent({ plan = {}, settings = {}, siteSettings = {}, paymentMethod = 'payment_link' }) {
  const isCustom = Boolean(plan.isCustom) || plan.type === 'personalizado';
  const planDiscount = Number(plan.discountPercent) || 0;
  const subscriberDiscount = isCustom
    ? Number(settings.customDiscountPercent) || planDiscount || 25
    : plan.applySubscriberDiscount === false
      ? 0
      : Number(settings.subscriberDiscountPercent) || 0;
  const baseDiscount = planDiscount > 0 ? planDiscount : subscriberDiscount;

  // Los planes fijos ya tienen un precio comercial cerrado. El descuento
  // por transferencia se aplica en el checkout normal, no en suscripciones.
  return Math.min(Math.max(baseDiscount, 0), 100);
}

function sumItemCost(items = []) {
  const costs = items.map((item) => {
    if (item.costSubtotal === null || item.costSubtotal === undefined) return null;
    return Number(item.costSubtotal) || 0;
  });
  const complete = costs.length > 0 && costs.every((cost) => cost !== null);
  return {
    complete,
    value: complete ? roundMoney(costs.reduce((sum, cost) => sum + cost, 0)) : null,
  };
}

function calculateSubscriptionTotals({
  items = [],
  subtotal: subtotalOverride,
  shippingCost = 0,
  shippingActualCost = 0,
  productCost: productCostOverride,
  costEstimate = null,
  discountPercent: discountPercentOverride,
  plan = {},
  settings = {},
  siteSettings = {},
  paymentMethod = 'payment_link',
}) {
  const itemsSubtotal = roundMoney(
    (items || []).reduce((sum, item) => sum + (Number(item.subtotal) || 0), 0)
  );
  const subtotal =
    subtotalOverride === null || subtotalOverride === undefined
      ? itemsSubtotal
      : roundMoney(subtotalOverride);
  const discountPercent =
    discountPercentOverride === null || discountPercentOverride === undefined
      ? effectiveDiscountPercent({ plan, settings, siteSettings, paymentMethod })
      : Number(discountPercentOverride) || 0;
  const discount = roundMoney((subtotal * discountPercent) / 100);
  const shipping = roundMoney(shippingCost);
  const total = roundMoney(Math.max(subtotal - discount, 0) + shipping);
  const itemCost = sumItemCost(items);

  let productCost =
    productCostOverride === null || productCostOverride === undefined
      ? itemCost.value
      : roundMoney(productCostOverride);
  let costComplete = itemCost.complete;
  let costSource = costComplete ? 'catalog' : 'incomplete';

  if (!costComplete && costEstimate !== null && costEstimate !== undefined) {
    productCost = roundMoney(Number(costEstimate) || 0);
    costSource = 'estimate';
  } else if (!costComplete) {
    productCost = null;
  }

  const actualShipping = roundMoney(
    shippingActualCost === null || shippingActualCost === undefined
      ? 0
      : shippingActualCost
  );
  const profit =
    productCost === null ? null : roundMoney(total - productCost - actualShipping);
  const margin =
    profit === null || total <= 0 ? null : Math.round((profit / total) * 1000) / 10;

  return {
    subtotal,
    discount,
    discountPercent,
    shipping,
    total,
    productCost,
    shippingCost: actualShipping,
    profit,
    margin,
    costComplete,
    costSource,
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

function refId(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value._id) return value._id.toString();
  if (value.id) return value.id.toString();
  return '';
}

function resolvePlanPriceVariant(plan = {}, variantKey = '') {
  const variants = Array.isArray(plan.priceVariants) ? plan.priceVariants : [];
  if (!variants.length) return null;
  const requested = String(variantKey || '').trim();
  const selected = requested
    ? variants.find((variant) => String(variant.key) === requested || String(variant.label) === requested)
    : variants.length === 1
      ? variants[0]
      : null;
  if (!selected) {
    throw new AppError(
      'Elegí el alimento para este plan.',
      422,
      'PLAN_VARIANT_REQUIRED',
      { variants: variants.map((variant) => ({ key: variant.key, label: variant.label, price: variant.price })) }
    );
  }
  return selected;
}

function cadenceDue(cadence = 'every_delivery', cycleIndex = 0, deliveriesPerMonth = 1) {
  const perMonth = Math.max(Number(deliveriesPerMonth) || 1, 1);
  if (cadence === 'bimonthly') return cycleIndex % (perMonth * 2) === 0;
  if (cadence === 'monthly') return cycleIndex % perMonth === 0;
  if (cadence === 'once') return cycleIndex === 0;
  return true;
}

async function buildPlanItems({
  plan,
  variantKey = '',
  extras = [],
  selectedChoices = {},
  cycleIndex = 0,
  now = new Date(),
  bulkConfig = {},
  validateStock = false,
} = {}) {
  const variant = resolvePlanPriceVariant(plan, variantKey);
  const requests = [];
  const deliveriesPerMonth = monthlyDeliveryCountForPlan(plan);

  if (variant?.product) {
    requests.push({
      productId: refId(variant.product),
      modality: 'kilo',
      quantity: Math.max(Number(variant.foodWeightKg) || 1, 0.1),
      variant: variant.label || '',
      scope: 'base',
    });
  }

  for (const component of plan.templateItems || []) {
    if (!component || component.role === 'food' || component.choiceGroup === 'food') continue;
    if (!cadenceDue(component.cadence, cycleIndex, deliveriesPerMonth)) continue;

    const choiceValue =
      selectedChoices?.[component.choiceGroup] ||
      selectedChoices?.[component.slot] ||
      '';
    const productId = refId(component.product) || refId(choiceValue);
    if (!productId) {
      if (component.required) {
        throw new AppError(
          `Elegí ${component.label || 'un producto del plan'} para continuar.`,
          422,
          'PLAN_COMPONENT_REQUIRED',
          { slot: component.slot, label: component.label }
        );
      }
      continue;
    }

    requests.push({
      productId,
      modality: component.modality === 'any' ? undefined : component.modality,
      quantity: Math.max(Number(component.quantity) || 1, 0),
      amount: Math.max(Number(component.minAmount) || 0, 0),
      variant: component.label || '',
      scope: 'base',
    });
  }

  if (extras.length && plan.allowExtras === false) {
    throw new AppError('Este plan no permite agregar productos extra.', 422, 'EXTRAS_NOT_ALLOWED');
  }
  for (const extra of extras) {
    requests.push({
      productId: refId(extra.productId || extra.product),
      modality: extra.modality,
      quantity: Math.max(Number(extra.quantity || extra.kg) || 0, 0),
      amount: Math.max(Number(extra.amount) || 0, 0),
      variant: extra.variant || '',
      scope: 'extra',
    });
  }

  if (!requests.length) {
    throw new AppError('El plan no tiene productos configurados.', 422, 'PLAN_WITHOUT_COMPONENTS');
  }

  // Validar todos los pedidos antes de deduplicar: el mismo producto puede
  // aparecer como componente del plan y como extra.
  if (requests.some((request) => !/^[a-f0-9]{24}$/i.test(String(request.productId || '')))) {
    throw new AppError('Hay un producto inválido en el plan.', 422, 'INVALID_PRODUCT');
  }
  const ids = [...new Set(requests.map((request) => request.productId))];

  const products = await Product.find({ _id: { $in: ids }, status: 'activo' }).lean();
  const byId = new Map(products.map((product) => [product._id.toString(), product]));

  const built = requests.map((request) => {
    const product = byId.get(request.productId);
    if (!product) {
      throw new AppError('Uno de los productos del plan no está disponible.', 409, 'PRODUCT_UNAVAILABLE');
    }
    return {
      item: buildSubscriptionItem(product, request, {
        now,
        bulkConfig,
        validateStock,
      }),
      scope: request.scope,
    };
  });

  const items = built.map((row) => row.item);
  const extrasSubtotal = roundMoney(
    built
      .filter((row) => row.scope === 'extra')
      .reduce((sum, row) => sum + (Number(row.item.subtotal) || 0), 0)
  );

  return { items, variant, extrasSubtotal };
}

function quoteSubscriptionShipping({ plan = {}, discountedSubtotal = 0, settings = {} }) {
  const fee =
    settings.shippingFee === null || settings.shippingFee === undefined
      ? 1500
      : Number(settings.shippingFee) || 0;
  const actualCost =
    settings.shippingCost === null || settings.shippingCost === undefined
      ? fee
      : Number(settings.shippingCost) || 0;
  const threshold =
    settings.freeShippingMin === null || settings.freeShippingMin === undefined
      ? 30000
      : Number(settings.freeShippingMin) || 0;
  const freeByThreshold = threshold > 0 && Number(discountedSubtotal) >= threshold;
  const free = freeByThreshold;

  return {
    deliveryMethod: 'delivery',
    cost: free ? 0 : roundMoney(fee),
    fee: roundMoney(fee),
    threshold: roundMoney(threshold),
    freeShippingApplied: free,
    freeByPlan: false,
    freeByThreshold,
    actualCost: roundMoney(actualCost),
    pending: false,
    zoneLabel: '',
  };
}

async function quoteSubscription({
  plan,
  items = [],
  address = {},
  paymentMethod = 'payment_link',
  settings: providedSettings,
  allowUnquotedShipping = false,
  validateStock = false,
  variantKey = '',
  extras = [],
  selectedChoices = {},
  cycleIndex = 0,
} = {}) {
  if (!plan?._id && !plan?.id) {
    throw new AppError('Elegí un plan de suscripción.', 422, 'SUBSCRIPTION_PLAN_REQUIRED');
  }

  const [siteSettings, settings] = await Promise.all([
    SiteSettings.findOne({ key: 'site' }).lean(),
    providedSettings || getSubscriptionSettings(),
  ]);

  const now = new Date();
  let builtItems = [];
  let variant = null;
  let extrasSubtotal = 0;
  let deliveriesPerMonth = 1;

  if (plan.isCustom || plan.type === 'personalizado') {
    if (!Array.isArray(items) || items.length === 0) {
      throw new AppError('Agregá al menos un producto.', 422, 'SUBSCRIPTION_ITEMS_REQUIRED');
    }
    const ids = [...new Set(items.map((item) => String(item.productId || item.product || '')))];
    if (ids.some((id) => !/^[a-f0-9]{24}$/i.test(id))) {
      throw new AppError('Hay un producto inválido.', 422, 'INVALID_PRODUCT');
    }
    const products = await Product.find({ _id: { $in: ids }, status: 'activo' }).lean();
    const byId = new Map(products.map((product) => [product._id.toString(), product]));
    builtItems = items.map((item) => {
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
  } else {
    const built = await buildPlanItems({
      plan,
      variantKey,
      extras,
      selectedChoices,
      cycleIndex,
      now,
      bulkConfig: siteSettings?.bulk || {},
      validateStock,
    });
    builtItems = built.items;
    variant = built.variant;
    deliveriesPerMonth = monthlyDeliveryCountForPlan(plan);
    extrasSubtotal = roundMoney((Number(built.extrasSubtotal) || 0) * deliveriesPerMonth);
  }

  const itemSubtotal = roundMoney(
    builtItems.reduce((sum, item) => sum + (Number(item.subtotal) || 0), 0)
  );
  const variantPrice = variant ? Number(variant.price) || 0 : 0;
  const planPrice = Math.max(Number(plan.price) || 0, 0);
  const fixedPrice = variantPrice > 0 ? variantPrice : planPrice;
  const useCatalogPrice = plan.priceMode === 'catalog';
  const pricingSubtotal =
    useCatalogPrice || fixedPrice <= 0
      ? roundMoney(itemSubtotal * deliveriesPerMonth)
      : roundMoney(fixedPrice + extrasSubtotal);
  const discountPercent = effectiveDiscountPercent({
    plan,
    settings,
    siteSettings,
    paymentMethod,
  });
  const discount = roundMoney((pricingSubtotal * discountPercent) / 100);
  const discountedSubtotal = Math.max(pricingSubtotal - discount, 0);
  const shipping = quoteSubscriptionShipping({
    plan,
    discountedSubtotal,
    settings,
  });
  const totals = calculateSubscriptionTotals({
    items: builtItems,
    subtotal: pricingSubtotal,
    shippingCost: shipping.cost,
    shippingActualCost: shipping.actualCost,
    costEstimate: plan.costEstimate,
    plan,
    settings,
    siteSettings,
    paymentMethod,
    discountPercent,
  });

  return {
    items: builtItems,
    totals,
    shippingQuote: {
      ...shipping,
      address,
      actualCost: undefined,
    },
    priceVariant: variant
      ? {
          key: variant.key,
          label: variant.label,
          price: Number(variant.price) || 0,
          foodWeightKg: Number(variant.foodWeightKg) || 0,
        }
      : null,
    frequencyWeeks: null,
    paymentMethod,
    cycleIndex,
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
  resolvePlanPriceVariant,
  buildPlanItems,
  quoteSubscriptionShipping,
  monthlyDeliveryCountForPlan,
};
