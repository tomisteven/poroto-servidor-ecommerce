const Product = require('../models/Product');
const SubscriptionPlan = require('../models/SubscriptionPlan');
const SubscriptionDelivery = require('../models/SubscriptionDelivery');
const AppError = require('../utils/AppError');
const { roundMoney } = require('./shipping.service');
const {
  buildSubscriptionItem,
  buildPlanItems,
  calculateSubscriptionTotals,
  effectiveDiscountPercent,
  quoteSubscriptionShipping,
  addWeeks,
  monthlyDeliveryCountForPlan,
} = require('./subscriptionPricing.service');

const DAY_MS = 24 * 60 * 60 * 1000;

function addDays(date, days) {
  return new Date(new Date(date).getTime() + Number(days) * DAY_MS);
}

function formatCycleLabel(date = new Date()) {
  return new Date(date).toISOString().slice(0, 10);
}

const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function normalizeDayName(value = '') {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function nextWeekdayDate(from, preferredDay, allowedDays = []) {
  const normalizedPreferred = normalizeDayName(preferredDay);
  const allowed = (allowedDays || []).map(normalizeDayName).filter(Boolean);
  const start = new Date(from);
  if (Number.isNaN(start.getTime())) return null;

  for (let offset = 0; offset <= 7; offset += 1) {
    const candidate = addDays(start, offset);
    const dayName = DAY_NAMES[candidate.getDay()];
    if (normalizedPreferred) {
      if (dayName === normalizedPreferred && (!allowed.length || allowed.includes(dayName))) {
        return candidate;
      }
    } else if (!allowed.length || allowed.includes(dayName)) {
      return candidate;
    }
  }

  return addDays(start, 7);
}

function nextPreferredDeliveryDate({
  from = new Date(),
  preferredDay = '',
  allowedDays = [],
  minimumDaysAhead = 0,
} = {}) {
  const start = addDays(from, Math.max(Number(minimumDaysAhead) || 0, 0));
  return nextWeekdayDate(start, preferredDay, allowedDays) || start;
}

function deliveryItemPayload(item) {
  const isUnit = item.modality === 'unit';
  return {
    product: item.product,
    name: item.name,
    sku: item.sku || '',
    modality: item.modality,
    quantity: isUnit ? Number(item.quantity) || 0 : 0,
    kg: isUnit ? 0 : Number(item.quantity) || 0,
    amount: Number(item.amount) || 0,
    unitPrice: Number(item.unitPrice) || 0,
    pricePerKg: Number(item.pricePerKg) || 0,
    unitCost: item.unitCost ?? null,
    costPerKg: item.costPerKg ?? null,
    costSubtotal: item.costSubtotal ?? null,
    subtotal: Number(item.subtotal) || 0,
  };
}

async function buildDeliverySnapshot({
  subscription,
  plan,
  settings = {},
  siteSettings = {},
  now = new Date(),
}) {
  const planSnapshot =
    subscription?.planSnapshot && Array.isArray(subscription.planSnapshot.templateItems)
      ? subscription.planSnapshot
      : null;

  if (!planSnapshot && !subscription?.items?.length) {
    throw new AppError(
      'La suscripción no tiene ítems configurados.',
      422,
      'SUBSCRIPTION_WITHOUT_ITEMS'
    );
  }

  const resolvedPlan =
    plan ||
    planSnapshot ||
    (subscription.plan?.discountPercent != null
      ? subscription.plan
      : await SubscriptionPlan.findById(subscription.plan).lean());
  if (!resolvedPlan) {
    throw new AppError('El plan de la suscripción no existe.', 404, 'SUBSCRIPTION_PLAN_NOT_FOUND');
  }

  let builtItems = [];
  let variant = null;
  let extrasSubtotal = 0;

  if (planSnapshot) {
    const built = await buildPlanItems({
      plan: planSnapshot,
      variantKey: subscription.priceVariantKey || '',
      extras: planSnapshot.extras || [],
      selectedChoices: planSnapshot.selectedChoices || {},
      cycleIndex: Number(subscription.deliveriesCount) || 0,
      now,
      bulkConfig: siteSettings?.bulk || {},
      validateStock: false,
    });
    builtItems = built.items;
    variant = built.variant;
    extrasSubtotal = Number(built.extrasSubtotal) || 0;
  } else {
    const productIds = [
      ...new Set(subscription.items.map((item) => String(item.product || '')).filter(Boolean)),
    ];
    const products = await Product.find({ _id: { $in: productIds } }).lean();
    const productsById = new Map(products.map((product) => [product._id.toString(), product]));

    builtItems = subscription.items.map((item) => {
      const product = productsById.get(String(item.product));
      if (!product) {
        throw new AppError(
          'Uno de los productos de la suscripción ya no existe.',
          409,
          'SUBSCRIPTION_PRODUCT_NOT_FOUND',
          { productId: String(item.product) }
        );
      }

      return buildSubscriptionItem(
        product,
        {
          modality: item.modality,
          quantity: item.quantity,
          amount: item.amount,
          variant: item.variant,
        },
        { now, bulkConfig: siteSettings?.bulk || {}, validateStock: false }
      );
    });
  }

  const itemsSubtotal = roundMoney(
    builtItems.reduce((sum, item) => sum + (Number(item.subtotal) || 0), 0)
  );
  const deliveriesPerMonth = monthlyDeliveryCountForPlan(resolvedPlan);
  const deliveryShare = deliveriesPerMonth > 1 ? 1 / deliveriesPerMonth : 1;
  const planPrice = Number(resolvedPlan.price) || 0;
  const variantPrice = variant ? Number(variant.price) || 0 : 0;
  const fixedPrice = variantPrice > 0 ? variantPrice : planPrice;
  const pricingSubtotal =
    resolvedPlan.priceMode === 'catalog' || fixedPrice <= 0
      ? roundMoney(itemsSubtotal * deliveriesPerMonth)
      : roundMoney(fixedPrice + extrasSubtotal * deliveriesPerMonth);
  const discountPercent =
    planSnapshot
      ? effectiveDiscountPercent({
          plan: resolvedPlan,
          settings,
          siteSettings,
          paymentMethod: subscription.paymentMethod,
        })
      : Number(subscription.discountApplied) ||
        effectiveDiscountPercent({
          plan: resolvedPlan,
          settings,
          siteSettings,
          paymentMethod: subscription.paymentMethod,
        });
  const discount = roundMoney((pricingSubtotal * discountPercent) / 100);
  const shipping = quoteSubscriptionShipping({
    plan: resolvedPlan,
    discountedSubtotal: Math.max(pricingSubtotal - discount, 0),
    settings,
  });
  const totals = calculateSubscriptionTotals({
    items: builtItems,
    subtotal: roundMoney(pricingSubtotal * deliveryShare),
    shippingCost: roundMoney(shipping.cost * deliveryShare),
    shippingActualCost: roundMoney(shipping.actualCost * deliveryShare),
    costEstimate:
      resolvedPlan.costEstimate === null || resolvedPlan.costEstimate === undefined
        ? resolvedPlan.costEstimate
        : roundMoney((Number(resolvedPlan.costEstimate) || 0) * deliveryShare),
    plan: resolvedPlan,
    settings,
    siteSettings,
    paymentMethod: subscription.paymentMethod,
    discountPercent,
  });

  return {
    items: builtItems.map(deliveryItemPayload),
    subtotal: totals.subtotal,
    discount: totals.discount,
    shipping: totals.shipping,
    total: totals.total,
    productCost: totals.productCost,
    shippingCost: totals.shippingCost,
    profit: totals.profit,
    margin: totals.margin,
    costComplete: totals.costComplete,
    costSource: totals.costSource,
    discountPercent: totals.discountPercent,
    shippingQuote: {
      ...shipping,
      cost: roundMoney(shipping.cost * deliveryShare),
      address: subscription.address,
      actualCost: undefined,
    },
    address: subscription.address,
    zone: subscription.zone || subscription.address?.city || '',
    deliveryWindow:
      subscription.deliveryWindow ||
      subscription.preferredDeliveryDay ||
      settings.defaultDeliveryWindow ||
      '',
  };
}

async function ensureDeliveryForSubscription(
  subscription,
  { now = new Date(), plan, settings = {}, siteSettings = {} } = {}
) {
  const scheduledDate =
    subscription.nextDeliveryDate || subscription.nextBillingDate || now;
  const cycleLabel = formatCycleLabel(scheduledDate);

  const existing = await SubscriptionDelivery.findOne({
    subscription: subscription._id,
    cycleLabel,
  });
  if (existing) return { delivery: existing, created: false };

  const snapshot = await buildDeliverySnapshot({
    subscription,
    plan,
    settings,
    siteSettings,
    now,
  });

  try {
    const delivery = await SubscriptionDelivery.create({
      subscription: subscription._id,
      user: subscription.user?._id || subscription.user,
      cycleLabel,
      periodStart: subscription.nextBillingDate || now,
      periodEnd: scheduledDate,
      ...snapshot,
      paymentStatus: 'pending',
      status: 'scheduled',
      paymentMethod: subscription.paymentMethod,
      scheduledDate,
      deliveryWindow: snapshot.deliveryWindow,
      zone: snapshot.zone,
      address: subscription.address,
      paymentLinkUrl: '',
    });
    return { delivery, created: true };
  } catch (error) {
    if (error.code === 11000) {
      const delivery = await SubscriptionDelivery.findOne({
        subscription: subscription._id,
        cycleLabel,
      });
      if (delivery) return { delivery, created: false };
    }
    throw error;
  }
}

async function createSkippedDelivery(subscription, { now = new Date() } = {}) {
  const scheduledDate = subscription.nextDeliveryDate || subscription.nextBillingDate || now;
  const cycleLabel = formatCycleLabel(scheduledDate);
  const existing = await SubscriptionDelivery.findOne({
    subscription: subscription._id,
    cycleLabel,
  });
  if (existing) return { delivery: existing, created: false };

  try {
    const delivery = await SubscriptionDelivery.create({
      subscription: subscription._id,
      user: subscription.user?._id || subscription.user,
      cycleLabel,
      periodStart: subscription.nextBillingDate || now,
      periodEnd: scheduledDate,
      items: [],
      subtotal: 0,
      discount: 0,
      shipping: 0,
      total: 0,
      paymentStatus: 'pending',
      status: 'skipped',
      paymentMethod: subscription.paymentMethod,
      scheduledDate,
      deliveryWindow: subscription.deliveryWindow || '',
      zone: subscription.zone || '',
      address: subscription.address,
      skippedAt: now,
    });
    return { delivery, created: true };
  } catch (error) {
    if (error.code === 11000) {
      const delivery = await SubscriptionDelivery.findOne({
        subscription: subscription._id,
        cycleLabel,
      });
      if (delivery) return { delivery, created: false };
    }
    throw error;
  }
}

async function reserveDeliveryStock(delivery) {
  const claimed = await SubscriptionDelivery.findOneAndUpdate(
    { _id: delivery._id, stockReserved: false },
    { $set: { stockReserved: true } },
    { new: true }
  );

  if (!claimed) {
    const current = await SubscriptionDelivery.findById(delivery._id).lean();
    return { ok: true, alreadyReserved: Boolean(current?.stockReserved), missing: [] };
  }

  const reserved = [];
  try {
    for (const item of claimed.items || []) {
      if (!item.product) continue;
      const isUnit = item.modality === 'unit';
      const amount = isUnit ? Number(item.quantity) || 0 : Number(item.kg || item.quantity) || 0;
      if (amount <= 0) continue;

      const filter = {
        _id: item.product,
        status: 'activo',
        ...(isUnit ? { stock: { $gte: amount } } : { stockKg: { $gte: amount } }),
      };
      const update = isUnit ? { $inc: { stock: -amount } } : { $inc: { stockKg: -amount } };
      const result = await Product.updateOne(filter, update);

      if (result.modifiedCount !== 1) {
        await Promise.all(
          reserved.map((line) =>
            Product.updateOne(
              { _id: line.product },
              line.isUnit ? { $inc: { stock: line.amount } } : { $inc: { stockKg: line.amount } }
            )
          )
        );
        await SubscriptionDelivery.updateOne(
          { _id: claimed._id },
          { $set: { stockReserved: false } }
        );
        return {
          ok: false,
          missing: [{ productId: String(item.product), name: item.name, required: amount }],
        };
      }
      reserved.push({ product: item.product, amount, isUnit });
    }

    return { ok: true, alreadyReserved: false, missing: [] };
  } catch (error) {
    await Promise.all(
      reserved.map((line) =>
        Product.updateOne(
          { _id: line.product },
          line.isUnit ? { $inc: { stock: line.amount } } : { $inc: { stockKg: line.amount } }
        )
      )
    );
    await SubscriptionDelivery.updateOne(
      { _id: claimed._id },
      { $set: { stockReserved: false } }
    );
    throw error;
  }
}

async function releaseDeliveryStock(delivery) {
  const current = await SubscriptionDelivery.findById(delivery._id);
  if (!current || !current.stockReserved) return false;

  await Promise.all(
    (current.items || [])
      .filter((item) => item.product)
      .map((item) => {
        const isUnit = item.modality === 'unit';
        const amount = isUnit ? Number(item.quantity) || 0 : Number(item.kg || item.quantity) || 0;
        if (amount <= 0) return null;
        return Product.updateOne(
          { _id: item.product },
          isUnit ? { $inc: { stock: amount } } : { $inc: { stockKg: amount } }
        );
      })
      .filter(Boolean)
  );

  current.stockReserved = false;
  await current.save();
  return true;
}

async function advanceSubscriptionCycle(subscription, delivery, { now = new Date(), settings = {} } = {}) {
  const frequency = Math.max(Number(subscription.frequencyWeeks) || 4, 1);
  const previousBilling = subscription.nextBillingDate || delivery.scheduledDate || now;
  const previousDelivery = subscription.nextDeliveryDate || delivery.scheduledDate || previousBilling;
  const offsetMs = Math.max(
    new Date(previousDelivery).getTime() - new Date(previousBilling).getTime(),
    0
  );

  let nextBillingDate = addWeeks(previousBilling, frequency);
  while (nextBillingDate <= now) {
    nextBillingDate = addWeeks(nextBillingDate, frequency);
  }

  let nextDeliveryDate;
  if (subscription.preferredDeliveryDay) {
    nextDeliveryDate =
      nextPreferredDeliveryDate({
        from: nextBillingDate,
        preferredDay: subscription.preferredDeliveryDay,
        allowedDays: settings.deliveryDays || [],
        minimumDaysAhead: 0,
      }) || new Date(nextBillingDate.getTime() + offsetMs);
  } else {
    nextDeliveryDate = new Date(nextBillingDate.getTime() + offsetMs);
  }

  subscription.nextBillingDate = nextBillingDate;
  subscription.nextDeliveryDate = nextDeliveryDate;
  subscription.deliveriesCount = (Number(subscription.deliveriesCount) || 0) + 1;
  subscription.lastBillingAt = now;
  subscription.skipNext = false;
  subscription.billingFailureCount = 0;
  subscription.dunningStage = 0;
  subscription.lastPaymentError = '';
  subscription.priceChangeNotifiedFor = null;
  if (subscription.status !== 'cancelled') subscription.status = 'active';
  await subscription.save();

  return { nextBillingDate, nextDeliveryDate };
}

function markSubscriptionPastDue(subscription, reason = '') {
  if (subscription.status === 'cancelled') return subscription;
  subscription.status = 'past_due';
  subscription.lastPaymentError = String(reason || '').slice(0, 1000);
  return subscription;
}

module.exports = {
  addDays,
  formatCycleLabel,
  normalizeDayName,
  nextWeekdayDate,
  nextPreferredDeliveryDate,
  buildDeliverySnapshot,
  ensureDeliveryForSubscription,
  createSkippedDelivery,
  reserveDeliveryStock,
  releaseDeliveryStock,
  advanceSubscriptionCycle,
  markSubscriptionPastDue,
};
