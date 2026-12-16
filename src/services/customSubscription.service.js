const Product = require('../models/Product');
const Category = require('../models/Category');
const Subscription = require('../models/Subscription');
const SubscriptionPlan = require('../models/SubscriptionPlan');
const AppError = require('../utils/AppError');
const { roundMoney } = require('./shipping.service');
const { quoteSubscription, currentUnitPrice, activeOffer } = require('./subscriptionPricing.service');
const { getSubscriptionSettings, assertFrequencyAllowed } = require('./subscriptionSettings.service');
const { notifySubscriptionEvent } = require('./subscriptionNotification.service');
const { nextPreferredDeliveryDate } = require('./subscriptionDelivery.service');
const { buildSubscriptionWhatsApp } = require('./subscriptionWhatsApp.service');
const { revalidate } = require('./revalidate.service');
const { generateSubscriptionNumber } = require('../utils/subscriptionNumber');
const { normalizeDni, normalizePhone } = require('../utils/identity');

const CATALOG_CATEGORY_PRIORITY = {
  'piedras-sanitarias': 1,
  'alimentos-para-gatos': 2,
  'alimento-para-gatos': 2,
  'alimentos-para-perros': 3,
  'alimento-para-perros': 3,
  snack: 4,
};

function catalogCategoryPriority(product) {
  return CATALOG_CATEGORY_PRIORITY[product.category?.slug] || 99;
}

function publicProduct(product) {
  const images = (product.images || [])
    .map((image) => ({
      url: image.url,
      alt: image.alt || product.name,
      isPrimary: image.isPrimary,
      order: image.order || 0,
    }))
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.order - b.order);
  const isUnit = product.type === 'unit';
  const onOffer = activeOffer(product);
  const price = isUnit ? currentUnitPrice(product) : Number(product.pricePerKg) || 0;
  const derivedPricePerKg =
    Number(product.pricePerKg) > 0
      ? Number(product.pricePerKg)
      : isUnit && Number(product.weightKg) > 0 && price > 0
        ? Math.round(price / Number(product.weightKg))
        : 0;
  const saleByKg = !isUnit || Boolean(product.saleByKg);
  const stock = isUnit ? Number(product.stock) || 0 : Number(product.stockKg) || 0;
  const stockKg = Number(product.stockKg) || 0;

  return {
    id: product._id.toString(),
    name: product.name,
    slug: product.slug,
    shortDescription: product.shortDescription || '',
    type: product.type,
    species: product.species,
    category: product.category
      ? {
          id: product.category._id?.toString() || String(product.category),
          name: product.category.name || '',
          slug: product.category.slug || '',
        }
      : null,
    image: images[0] || null,
    price,
    pricePerKg: saleByKg ? derivedPricePerKg : 0,
    saleByKg,
    onOffer,
    subscriptionOnly: Boolean(product.subscriptionOnly),
    stock,
    stockKg,
    inStock: stock > 0 || (saleByKg && stockKg > 0),
    kgInStock: saleByKg && stockKg > 0,
    bulkMinKg: Number(product.bulkMinKg) || 0.5,
    bulkStepKg: Number(product.bulkStepKg) || 0.5,
    weightKg: Number(product.weightKg) || 0,
  };
}

async function getCustomCatalog() {
  const [products, categories] = await Promise.all([
    Product.find({ status: 'activo' })
      .select(
        'name slug shortDescription type species category images price offerPrice offerStartsAt offerEndsAt pricePerKg saleByKg stock stockKg bulkMinKg bulkStepKg weightKg subscriptionOnly'
      )
      .sort({ subscriptionOnly: -1, name: 1 })
      .limit(500)
      .lean(),
    Category.find().select('name slug').lean(),
  ]);
  const categoriesById = new Map(
    categories.map((category) => [category._id.toString(), category])
  );

  return products
    .map((product) =>
      publicProduct({
        ...product,
        category: product.category
          ? categoriesById.get(String(product.category)) || product.category
          : null,
      })
    )
    .filter((product) => product.price > 0)
    .sort(
      (a, b) =>
        Number(b.subscriptionOnly) - Number(a.subscriptionOnly) ||
        catalogCategoryPriority(a) - catalogCategoryPriority(b) ||
        a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
    );
}

async function getCustomPlan() {
  const plan = await SubscriptionPlan.findOne({ isCustom: true, isActive: true }).lean();
  if (!plan) {
    throw new AppError(
      'Todavía no está disponible la suscripción a gusto del cliente.',
      404,
      'CUSTOM_SUBSCRIPTION_PLAN_NOT_FOUND'
    );
  }
  return plan;
}

function normalizeContact(contact = {}) {
  const phone = String(contact.phone || '').trim().slice(0, 40);
  const dni = String(contact.dni || '').trim().slice(0, 20);
  return {
    firstName: String(contact.firstName || '').trim().slice(0, 80),
    lastName: String(contact.lastName || '').trim().slice(0, 80),
    email: String(contact.email || '').trim().toLowerCase().slice(0, 160),
    phone,
    phoneNormalized: normalizePhone(phone),
    dni,
    dniNormalized: normalizeDni(dni),
  };
}

const WEEKS_PER_MONTH = 4;

function buildBillingPlan({ totals, frequencyWeeks, billingCycle, now }) {
  const frequency = Math.max(Number(frequencyWeeks) || 1, 1);
  const cycleTotal = roundMoney(totals.total);
  const regularCycleTotal = roundMoney(totals.subtotal + (Number(totals.shipping) || 0));
  const monthlyFactor = WEEKS_PER_MONTH / frequency;
  const weeklyAmount = roundMoney(cycleTotal / frequency);
  const regularWeeklyAmount = roundMoney(regularCycleTotal / frequency);
  const monthlyAmount = roundMoney(cycleTotal * monthlyFactor);
  const regularMonthlyAmount = roundMoney(regularCycleTotal * monthlyFactor);

  return {
    cycle: billingCycle === 'weekly' ? 'weekly' : 'monthly',
    weeksInMonth: WEEKS_PER_MONTH,
    weeklyAmount,
    monthlyAmount,
    regularWeeklyAmount,
    regularMonthlyAmount,
    calculatedAt: now,
  };
}

async function createCustomSubscription({
  contact,
  address,
  frequencyWeeks,
  billingCycle = 'monthly',
  items,
  notes = '',
  user = null,
  termsAccepted = false,
  consentAccepted = false,
  preferredDeliveryDay = '',
  paymentMethod = 'transferencia',
}) {
  if (!termsAccepted) {
    throw new AppError(
      'Tenés que aceptar los términos y condiciones.',
      422,
      'TERMS_REQUIRED'
    );
  }
  if (!consentAccepted) {
    throw new AppError(
      'Tenés que aceptar el guardado de tus datos para continuar.',
      422,
      'CONSENT_REQUIRED'
    );
  }

  const [plan, settings] = await Promise.all([getCustomPlan(), getSubscriptionSettings()]);
  if (settings.comingSoon) {
    throw new AppError(
      'El club de suscripciones está en preparación. Muy pronto vas a poder sumarte.',
      503,
      'SUBSCRIPTIONS_COMING_SOON'
    );
  }
  const frequency = assertFrequencyAllowed(frequencyWeeks, plan, settings);
  const now = new Date();

  const quote = await quoteSubscription({
    plan,
    items,
    address,
    paymentMethod,
    allowUnquotedShipping: true,
    validateStock: true,
  });

  const nextDeliveryDate = nextPreferredDeliveryDate({
    from: now,
    preferredDay: preferredDeliveryDay,
    allowedDays: settings.deliveryDays || [],
    minimumDaysAhead: 1,
  });

  const subscriptionNumber = await generateSubscriptionNumber();
  const subscription = await Subscription.create({
    subscriptionNumber,
    user: user?._id || null,
    contact: normalizeContact(contact),
    plan: plan._id,
    planName: plan.name,
    pets: [],
    items: quote.items,
    frequencyWeeks: frequency,
    billingPlan: buildBillingPlan({
      totals: quote.totals,
      frequencyWeeks: frequency,
      billingCycle,
      now,
    }),
    status: 'pending',
    nextBillingDate: now,
    nextDeliveryDate,
    deliveriesCount: 0,
    billingPeriod: billingCycle === 'weekly' ? 'weekly' : 'monthly',
    preferredDeliveryDay: String(preferredDeliveryDay || '').trim(),
    address,
    zone: quote.shippingQuote?.zoneLabel || address.city || '',
    shippingQuote: quote.shippingQuote,
    paymentMethod,
    discountApplied: quote.totals.discountPercent,
    totals: {
      subtotal: quote.totals.subtotal,
      discount: quote.totals.discount,
      shipping: quote.totals.shipping,
      total: quote.totals.total,
      productCost: quote.totals.productCost,
      shippingCost: quote.totals.shippingCost,
      profit: quote.totals.profit,
      margin: quote.totals.margin,
      costComplete: quote.totals.costComplete,
      costSource: quote.totals.costSource,
      calculatedAt: quote.totals.calculatedAt,
    },
    deliveryWindow: settings.defaultDeliveryWindow || '',
    termsAcceptedAt: now,
    termsVersion: settings.termsVersion || '',
    consentAcceptedAt: now,
    notes: String(notes || '').trim().slice(0, 2000),
    source: 'web',
  });

  await notifySubscriptionEvent('subscription.created', subscription, {
    message: 'Suscripción a gusto del cliente creada desde la tienda.',
    data: {
      source: 'custom-wizard',
      itemsCount: quote.items.length,
      frequencyWeeks: frequency,
      total: quote.totals.total,
      discountPercent: quote.totals.discountPercent,
      billingCycle: subscription.billingPlan?.cycle,
      monthlyAmount: subscription.billingPlan?.monthlyAmount,
      weeklyAmount: subscription.billingPlan?.weeklyAmount,
    },
  });

  revalidate(['subscriptions'], ['/suscripcion', '/productos']).catch(() => {});

  const whatsapp = await buildSubscriptionWhatsApp(subscription.toObject(), quote.items);

  return {
    subscription: {
      id: subscription._id.toString(),
      subscriptionNumber: subscription.subscriptionNumber,
      status: subscription.status,
      frequencyWeeks: subscription.frequencyWeeks,
      nextBillingDate: subscription.nextBillingDate,
      nextDeliveryDate: subscription.nextDeliveryDate,
      totals: subscription.totals,
      billingPlan: subscription.billingPlan,
      items: quote.items,
      address: subscription.address,
      contact: subscription.contact,
      planName: subscription.planName,
    },
    quote: {
      items: quote.items,
      totals: quote.totals,
      shippingQuote: quote.shippingQuote,
    },
    whatsapp,
  };
}

module.exports = {
  getCustomCatalog,
  getCustomPlan,
  createCustomSubscription,
  publicProduct,
};
