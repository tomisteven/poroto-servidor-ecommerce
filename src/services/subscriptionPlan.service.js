const SubscriptionPlan = require('../models/SubscriptionPlan');
const Subscription = require('../models/Subscription');
const AppError = require('../utils/AppError');
const { uniqueSlug, toSlug } = require('../utils/slug');
const { resolveImage } = require('./media.service');
const { revalidate } = require('./revalidate.service');
const { SUBSCRIPTION_FREQUENCIES } = require('../config/constants');

function serializePlan(plan) {
  if (!plan) return null;
  return {
    ...plan,
    id: plan._id ? plan._id.toString() : plan.id,
    _id: undefined,
    category:
      plan.category && plan.category._id
        ? {
            id: plan.category._id.toString(),
            name: plan.category.name,
            slug: plan.category.slug,
          }
        : plan.category
          ? { id: String(plan.category) }
          : null,
    templateItems: (plan.templateItems || []).map((item) => ({
      ...item,
      id: item._id ? item._id.toString() : item.id,
      _id: undefined,
      product:
        item.product && item.product._id
          ? {
              id: item.product._id.toString(),
              name: item.product.name,
              slug: item.product.slug,
            }
          : item.product
            ? { id: String(item.product) }
            : null,
      category:
        item.category && item.category._id
          ? {
              id: item.category._id.toString(),
              name: item.category.name,
              slug: item.category.slug,
            }
          : item.category
            ? { id: String(item.category) }
            : null,
    })),
    priceVariants: (plan.priceVariants || []).map((variant) => ({
      ...variant,
      id: variant._id ? variant._id.toString() : variant.id,
      _id: undefined,
      product:
        variant.product && variant.product._id
          ? {
              id: variant.product._id.toString(),
              name: variant.product.name,
              slug: variant.product.slug,
            }
          : variant.product
            ? { id: String(variant.product) }
            : null,
    })),
  };
}

function publicPlan(plan) {
  const serialized = serializePlan(plan);
  if (!serialized) return null;
  const { costEstimate, applySubscriberDiscount, ...publicData } = serialized;
  return publicData;
}

function normalizeTemplateItems(items = []) {
  const usedSlots = new Set();

  return items.map((item, index) => {
    const baseSlot = toSlug(item.slot || item.label) || `item-${index + 1}`;
    let slot = baseSlot;
    let counter = 2;

    while (usedSlots.has(slot)) {
      slot = `${baseSlot}-${counter}`;
      counter += 1;
    }
    usedSlots.add(slot);

    return {
      ...item,
      slot,
      label: String(item.label || '').trim(),
      product: item.product || null,
      category: item.category || null,
      species: item.species || 'todos',
      modality: item.modality || 'any',
      quantity: Number(item.quantity) || 0,
      minAmount: Number(item.minAmount) || 0,
      required: item.required !== false,
      choiceGroup: String(item.choiceGroup || '').trim(),
      cadence: item.cadence || 'every_delivery',
      role: item.role || 'base',
      notes: String(item.notes || '').trim(),
    };
  });
}

async function preparePlanData(data, existing = null) {
  const prepared = { ...data };
  prepared.description = String(data.description || '').trim();
  prepared.benefits = [...new Set((data.benefits || []).map((item) => String(item).trim()).filter(Boolean))];
  prepared.includedItems = [
    ...new Set((data.includedItems || []).map((item) => String(item).trim()).filter(Boolean)),
  ];
  prepared.price = Math.max(Number(data.price) || 0, 0);
  prepared.isCustom = Boolean(data.isCustom);
  prepared.category = data.category || null;
  prepared.level = data.level || null;
  prepared.priceMode = data.priceMode || 'fixed';
  prepared.billingPeriod = data.billingPeriod || 'monthly';
  prepared.deliveryFrequencyWeeks = Math.max(
    Number(data.deliveryFrequencyWeeks) || 4,
    1
  );
  prepared.allowExtras = data.allowExtras !== false;
  prepared.applySubscriberDiscount = data.applySubscriberDiscount !== false;
  prepared.costEstimate =
    data.costEstimate === '' || data.costEstimate === null || data.costEstimate === undefined
      ? null
      : Math.max(Number(data.costEstimate) || 0, 0);
  prepared.freeShipping = Boolean(data.freeShipping);
  prepared.priceVariants = (data.priceVariants || [])
    .map((variant, index) => ({
      ...variant,
      key: String(variant.key || toSlug(variant.label) || `variant-${index + 1}`),
      label: String(variant.label || '').trim(),
      product: variant.product || null,
      price: Math.max(Number(variant.price) || 0, 0),
      foodWeightKg: Math.max(Number(variant.foodWeightKg) || 0, 0),
    }))
    .filter((variant) => variant.label);
  prepared.templateItems = normalizeTemplateItems(data.templateItems || []);
  prepared.frequencies = [
    ...new Set(
      (data.frequencies?.length ? data.frequencies : SUBSCRIPTION_FREQUENCIES)
        .map(Number)
        .filter((value) => Number.isInteger(value) && value >= 1 && value <= 52)
    ),
  ].sort((a, b) => a - b);

  prepared.image = data.image ? await resolveImage(data.image) : null;

  if (data.slug) {
    prepared.slug = await uniqueSlug(SubscriptionPlan, data.slug, existing?._id);
  } else if (!existing) {
    prepared.slug = await uniqueSlug(SubscriptionPlan, data.name);
  } else {
    delete prepared.slug;
  }

  return prepared;
}

async function listPlans({ includeInactive = false } = {}) {
  const filter = includeInactive ? {} : { isActive: true };
  const plans = await SubscriptionPlan.find(filter)
    .populate('category', 'name slug')
    .populate('templateItems.category', 'name slug')
    .populate('templateItems.product', 'name slug type price pricePerKg weightKg')
    .populate('priceVariants.product', 'name slug type price pricePerKg weightKg')
    .sort('order name')
    .lean();

  if (!includeInactive) return plans.map(serializePlan);

  const counts = await Subscription.aggregate([
    { $match: { status: { $ne: 'cancelled' } } },
    { $group: { _id: '$plan', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((row) => [row._id.toString(), row.count]));

  return plans.map((plan) => ({
    ...serializePlan(plan),
    subscriberCount: countMap.get(plan._id.toString()) || 0,
  }));
}

async function getPlan(id) {
  const plan = await SubscriptionPlan.findById(id)
    .populate('category', 'name slug')
    .populate('templateItems.category', 'name slug')
    .populate('templateItems.product', 'name slug type price pricePerKg weightKg')
    .populate('priceVariants.product', 'name slug type price pricePerKg weightKg')
    .lean();
  if (!plan) throw new AppError('El plan no existe.', 404, 'SUBSCRIPTION_PLAN_NOT_FOUND');
  return serializePlan(plan);
}

async function createPlan(data) {
  const prepared = await preparePlanData(data);
  const plan = await SubscriptionPlan.create(prepared);
  revalidate(['subscriptions', 'plans', 'home'], [
    '/suscripcion',
    '/suscripcion/personalizada',
    '/',
  ]).catch(() => {});
  return getPlan(plan._id);
}

async function updatePlan(id, data) {
  const plan = await SubscriptionPlan.findById(id);
  if (!plan) throw new AppError('El plan no existe.', 404, 'SUBSCRIPTION_PLAN_NOT_FOUND');

  const prepared = await preparePlanData(data, plan);
  plan.set(prepared);
  await plan.save();
  revalidate(['subscriptions', 'plans', 'home'], [
    '/suscripcion',
    '/suscripcion/personalizada',
    '/',
  ]).catch(() => {});
  return getPlan(plan._id);
}

async function deletePlan(id) {
  const plan = await SubscriptionPlan.findById(id);
  if (!plan) throw new AppError('El plan no existe.', 404, 'SUBSCRIPTION_PLAN_NOT_FOUND');

  const subscriptions = await Subscription.countDocuments({ plan: id });
  if (subscriptions > 0) {
    throw new AppError(
      'No podés eliminar un plan con suscriptores asociados.',
      409,
      'SUBSCRIPTION_PLAN_IN_USE',
      { subscriptions }
    );
  }

  await plan.deleteOne();
  revalidate(['subscriptions', 'plans', 'home'], [
    '/suscripcion',
    '/suscripcion/personalizada',
    '/',
  ]).catch(() => {});
  return { id: id.toString() };
}

module.exports = {
  serializePlan,
  publicPlan,
  listPlans,
  getPlan,
  createPlan,
  updatePlan,
  deletePlan,
};
