const Subscription = require('../models/Subscription');
const SubscriptionPlan = require('../models/SubscriptionPlan');
const AppError = require('../utils/AppError');
const { roundMoney } = require('./shipping.service');
const { quoteSubscription } = require('./subscriptionPricing.service');
const { getSubscriptionSettings, assertFrequencyAllowed } = require('./subscriptionSettings.service');
const { nextPreferredDeliveryDate } = require('./subscriptionDelivery.service');
const { notifySubscriptionEvent } = require('./subscriptionNotification.service');
const { revalidate } = require('./revalidate.service');
const { buildSubscriptionWhatsApp } = require('./subscriptionWhatsApp.service');
const { generateSubscriptionNumber } = require('../utils/subscriptionNumber');
const { normalizeDni, normalizePhone } = require('../utils/identity');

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

function publicQuote(quote) {
  return {
    items: (quote.items || []).map((item) => ({
      product: item.product,
      name: item.name,
      sku: item.sku,
      modality: item.modality,
      quantity: item.quantity,
      amount: item.amount,
      unitPrice: item.unitPrice,
      pricePerKg: item.pricePerKg,
      subtotal: item.subtotal,
      weightKg: item.weightKg,
    })),
    totals: {
      subtotal: quote.totals.subtotal,
      discount: quote.totals.discount,
      discountPercent: quote.totals.discountPercent,
      shipping: quote.totals.shipping,
      total: quote.totals.total,
    },
    shippingQuote: {
      cost: quote.shippingQuote?.cost || 0,
      fee: quote.shippingQuote?.fee || 0,
      threshold: quote.shippingQuote?.threshold || 0,
      freeShippingApplied: Boolean(quote.shippingQuote?.freeShippingApplied),
      freeByPlan: Boolean(quote.shippingQuote?.freeByPlan),
      freeByThreshold: Boolean(quote.shippingQuote?.freeByThreshold),
    },
    priceVariant: quote.priceVariant,
  };
}

async function getPlanBySlug(slug, { includeInactive = false } = {}) {
  const query = { slug: String(slug || '').trim().toLowerCase() };
  if (!includeInactive) query.isActive = true;
  const plan = await SubscriptionPlan.findOne(query)
    .populate('category', 'name slug description order')
    .populate('templateItems.category', 'name slug')
    .populate('templateItems.product', 'name slug type price pricePerKg weightKg')
    .populate('priceVariants.product', 'name slug type price pricePerKg weightKg')
    .lean();
  if (!plan) throw new AppError('El plan no existe o no está activo.', 404, 'SUBSCRIPTION_PLAN_NOT_FOUND');
  return plan;
}

async function quotePlan({ slug, variantKey = '', extras = [], selectedChoices = {}, address = {}, paymentMethod = 'transferencia' }) {
  const plan = await getPlanBySlug(slug);
  const settings = await getSubscriptionSettings();
  const quote = await quoteSubscription({
    plan,
    variantKey,
    extras,
    selectedChoices,
    address,
    paymentMethod,
    settings,
    validateStock: false,
    cycleIndex: 0,
  });
  return { plan, quote: publicQuote(quote), frequencyWeeks: plan.deliveryFrequencyWeeks || 1 };
}

async function createPlanSubscription({
  slug,
  contact,
  address,
  frequencyWeeks,
  billingCycle = 'monthly',
  variantKey = '',
  extras = [],
  selectedChoices = {},
  preferredDeliveryDay = '',
  notes = '',
  user = null,
  termsAccepted = false,
  consentAccepted = false,
  paymentMethod = 'transferencia',
}) {
  if (!termsAccepted) {
    throw new AppError('Tenés que aceptar los términos y condiciones.', 422, 'TERMS_REQUIRED');
  }
  if (!consentAccepted) {
    throw new AppError('Tenés que aceptar el guardado de tus datos para continuar.', 422, 'CONSENT_REQUIRED');
  }

  const [plan, settings] = await Promise.all([getPlanBySlug(slug), getSubscriptionSettings()]);
  if (settings.comingSoon) {
    throw new AppError(
      'El club de suscripciones está en preparación. Muy pronto vas a poder sumarte.',
      503,
      'SUBSCRIPTIONS_COMING_SOON'
    );
  }

  const frequency = assertFrequencyAllowed(
    frequencyWeeks || plan.deliveryFrequencyWeeks || 1,
    plan,
    settings
  );
  const now = new Date();
  const quote = await quoteSubscription({
    plan,
    variantKey,
    extras,
    selectedChoices,
    address,
    paymentMethod,
    settings,
    validateStock: true,
    cycleIndex: 0,
  });

  const nextDeliveryDate = nextPreferredDeliveryDate({
    from: now,
    preferredDay: preferredDeliveryDay,
    allowedDays: settings.deliveryDays || [],
    minimumDaysAhead: 1,
  });

  const planSnapshot = {
    id: plan._id.toString(),
    name: plan.name,
    slug: plan.slug,
    type: plan.type,
    category: plan.category || null,
    level: plan.level || null,
    price: Number(plan.price) || 0,
    priceMode: plan.priceMode || 'fixed',
    priceVariants: (plan.priceVariants || []).map((variant) => ({
      key: variant.key,
      label: variant.label,
      product: variant.product || null,
      price: Number(variant.price) || 0,
      foodWeightKg: Number(variant.foodWeightKg) || 0,
    })),
    templateItems: (plan.templateItems || []).map((item) => ({
      slot: item.slot,
      label: item.label,
      product: item.product || null,
      category: item.category || null,
      species: item.species,
      modality: item.modality,
      quantity: item.quantity,
      minAmount: item.minAmount,
      required: item.required,
      choiceGroup: item.choiceGroup,
      cadence: item.cadence,
      role: item.role,
      notes: item.notes,
    })),
    allowExtras: plan.allowExtras !== false,
    applySubscriberDiscount: plan.applySubscriberDiscount !== false,
    costEstimate: plan.costEstimate ?? null,
    freeShipping: Boolean(plan.freeShipping),
    billingPeriod: plan.billingPeriod || 'monthly',
    deliveryFrequencyWeeks: plan.deliveryFrequencyWeeks || frequency,
    extras,
    selectedChoices,
  };

  const subscriptionNumber = await generateSubscriptionNumber();
  const subscription = await Subscription.create({
    subscriptionNumber,
    user: user?._id || null,
    contact: normalizeContact(contact),
    plan: plan._id,
    planName: plan.name,
    planSnapshot,
    priceVariantKey: quote.priceVariant?.key || '',
    pets: [],
    items: quote.items,
    frequencyWeeks: frequency,
    billingPlan: (() => {
      const billing = buildBillingPlan({
        totals: quote.totals,
        frequencyWeeks: frequency,
        billingCycle,
        now,
      });
      if ((plan.billingPeriod || 'monthly') === 'monthly') {
        const monthlyAmount = roundMoney(quote.totals.total);
        const regularMonthlyAmount = roundMoney(
          Math.max(
            (Number(quote.totals.subtotal) || 0) + (Number(quote.totals.shipping) || 0),
            0
          )
        );
        billing.cycle = 'monthly';
        billing.monthlyAmount = monthlyAmount;
        billing.weeklyAmount = roundMoney(monthlyAmount / WEEKS_PER_MONTH);
        billing.regularMonthlyAmount = regularMonthlyAmount;
        billing.regularWeeklyAmount = roundMoney(regularMonthlyAmount / WEEKS_PER_MONTH);
      }
      return billing;
    })(),
    status: 'pending',
    nextBillingDate: now,
    nextDeliveryDate,
    deliveriesCount: 0,
    billingPeriod: billingCycle === 'weekly' ? 'weekly' : 'monthly',
    preferredDeliveryDay: String(preferredDeliveryDay || '').trim(),
    address,
    zone: address.city || '',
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
    message: 'Suscripción a plan predeterminado creada desde la tienda.',
    data: {
      source: 'plan-checkout',
      planSlug: plan.slug,
      category: plan.category?.slug || '',
      level: plan.level || '',
      variantKey: quote.priceVariant?.key || '',
      itemsCount: quote.items.length,
      frequencyWeeks: frequency,
      total: quote.totals.total,
      discountPercent: quote.totals.discountPercent,
      billingCycle: subscription.billingPlan?.cycle,
      monthlyAmount: subscription.billingPlan?.monthlyAmount,
    },
  });

  revalidate(['subscriptions', 'home'], ['/suscripcion', '/suscripcion/personalizada', '/']).catch(
    () => {}
  );

  const whatsapp = await buildSubscriptionWhatsApp(subscription.toObject(), quote.items);

  return {
    subscription: {
      id: subscription._id.toString(),
      subscriptionNumber: subscription.subscriptionNumber,
      status: subscription.status,
      planName: subscription.planName,
      frequencyWeeks: subscription.frequencyWeeks,
      nextBillingDate: subscription.nextBillingDate,
      nextDeliveryDate: subscription.nextDeliveryDate,
      preferredDeliveryDay: subscription.preferredDeliveryDay,
      totals: {
        subtotal: subscription.totals.subtotal,
        discount: subscription.totals.discount,
        shipping: subscription.totals.shipping,
        total: subscription.totals.total,
      },
      billingPlan: subscription.billingPlan,
      items: publicQuote(quote).items,
      address: subscription.address,
    },
    quote: publicQuote(quote),
    whatsapp,
  };
}

module.exports = {
  getPlanBySlug,
  quotePlan,
  createPlanSubscription,
  publicQuote,
};
