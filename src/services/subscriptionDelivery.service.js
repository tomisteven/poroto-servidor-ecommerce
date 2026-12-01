const Product = require('../models/Product');
const SubscriptionPlan = require('../models/SubscriptionPlan');
const SubscriptionDelivery = require('../models/SubscriptionDelivery');
const AppError = require('../utils/AppError');
const { roundMoney, quoteShipping } = require('./shipping.service');
const {
  buildSubscriptionItem,
  calculateSubscriptionTotals,
  addWeeks,
} = require('./subscriptionPricing.service');

const DAY_MS = 24 * 60 * 60 * 1000;

function addDays(date, days) {
  return new Date(new Date(date).getTime() + Number(days) * DAY_MS);
}

function formatCycleLabel(date = new Date()) {
  return new Date(date).toISOString().slice(0, 10);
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
  if (!subscription?.items?.length) {
    throw new AppError(
      'La suscripción no tiene ítems configurados.',
      422,
      'SUBSCRIPTION_WITHOUT_ITEMS'
    );
  }

  const resolvedPlan =
    plan ||
    (subscription.plan?.discountPercent != null
      ? subscription.plan
      : await SubscriptionPlan.findById(subscription.plan).lean());
  if (!resolvedPlan) {
    throw new AppError('El plan de la suscripción no existe.', 404, 'SUBSCRIPTION_PLAN_NOT_FOUND');
  }

  const productIds = [
    ...new Set(subscription.items.map((item) => String(item.product || '')).filter(Boolean)),
  ];
  const products = await Product.find({ _id: { $in: productIds } }).lean();
  const productsById = new Map(products.map((product) => [product._id.toString(), product]));

  const builtItems = subscription.items.map((item) => {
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

  const subtotal = roundMoney(builtItems.reduce((sum, item) => sum + item.subtotal, 0));
  const fixedPrice = Math.max(Number(resolvedPlan.price) || 0, 0);
  const pricingSubtotal = fixedPrice > 0 ? roundMoney(fixedPrice) : subtotal;
  const weightKg = builtItems.reduce((sum, item) => sum + (item.weightKg || 0), 0);
  let shippingCost = 0;
  let shippingQuote = subscription.shippingQuote || null;

  if (subscription.address?.street || subscription.address?.city) {
    try {
      const quote = await quoteShipping({
        deliveryMethod: 'delivery',
        ...subscription.address,
        subtotal: pricingSubtotal,
        weightKg,
      });
      shippingQuote = quote;
      shippingCost =
        quote.distanceKm != null &&
        quote.distanceKm <= (Number(settings.freeShippingRadiusKm) || 0)
          ? 0
          : quote.cost;
    } catch (error) {
      shippingCost = Number(subscription.shippingQuote?.cost) || 0;
    }
  } else {
    shippingCost = Number(subscription.shippingQuote?.cost) || 0;
  }

  const totals =
    fixedPrice > 0
      ? {
          subtotal: pricingSubtotal,
          discount: 0,
          discountPercent: 0,
          shipping: roundMoney(shippingCost),
          total: roundMoney(pricingSubtotal + shippingCost),
          calculatedAt: now,
        }
      : calculateSubscriptionTotals({
          items: builtItems,
          shippingCost,
          plan: resolvedPlan,
          settings,
          siteSettings,
          paymentMethod: subscription.paymentMethod,
        });

  return {
    items: builtItems.map(deliveryItemPayload),
    subtotal: totals.subtotal,
    discount: totals.discount,
    shipping: totals.shipping,
    total: totals.total,
    discountPercent: totals.discountPercent,
    shippingQuote,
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

async function advanceSubscriptionCycle(subscription, delivery, { now = new Date() } = {}) {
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
  const nextDeliveryDate = new Date(nextBillingDate.getTime() + offsetMs);

  subscription.nextBillingDate = nextBillingDate;
  subscription.nextDeliveryDate = nextDeliveryDate;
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
  buildDeliverySnapshot,
  ensureDeliveryForSubscription,
  createSkippedDelivery,
  reserveDeliveryStock,
  releaseDeliveryStock,
  advanceSubscriptionCycle,
  markSubscriptionPastDue,
};
