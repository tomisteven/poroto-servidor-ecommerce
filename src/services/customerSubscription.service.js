const Subscription = require('../models/Subscription');
const SubscriptionDelivery = require('../models/SubscriptionDelivery');
const { buildSubscriptionReference } = require('../utils/subscriptionNumber');
const { claimGuestRecords } = require('./customerLink.service');

function publicDelivery(delivery = {}) {
  return {
    id: delivery._id ? String(delivery._id) : undefined,
    cycleLabel: delivery.cycleLabel || '',
    scheduledDate: delivery.scheduledDate || null,
    status: delivery.status || 'scheduled',
    paymentStatus: delivery.paymentStatus || 'pending',
    total: Number(delivery.total) || 0,
    deliveredAt: delivery.deliveredAt || null,
    items: (delivery.items || []).map((item) => ({
      name: item.name || '',
      modality: item.modality || 'unit',
      quantity: Number(item.quantity) || 0,
      subtotal: Number(item.subtotal) || 0,
    })),
  };
}

function publicSubscriptionItem(item = {}) {
  return {
    id: item._id ? String(item._id) : undefined,
    name: item.name || '',
    sku: item.sku || '',
    variant: item.variant || '',
    modality: item.modality || 'unit',
    quantity: Number(item.quantity) || 0,
    amount: Number(item.amount) || 0,
    unitPrice: Number(item.unitPrice) || 0,
    pricePerKg: Number(item.pricePerKg) || 0,
    subtotal: Number(item.subtotal) || 0,
  };
}

function publicAddress(address) {
  if (!address) return null;
  const data = {
    street: address.street || '',
    number: address.number || '',
    floor: address.floor || '',
    city: address.city || '',
    province: address.province || '',
    postalCode: address.postalCode || '',
    references: address.references || '',
  };
  if (!data.street && !data.city) return null;
  return data;
}

async function listSubscriptionsForUser(user) {
  if (!user?._id) return [];

  // Vincula automáticamente suscripciones y pedidos hechos como invitado
  // que coincidan con el DNI, teléfono o email de la cuenta.
  await claimGuestRecords(user);

  const subscriptions = await Subscription.find({ user: user._id })
    .sort({ createdAt: -1 })
    .lean();
  if (!subscriptions.length) return [];

  const ids = subscriptions.map((subscription) => subscription._id);
  const deliveries = await SubscriptionDelivery.find({
    subscription: { $in: ids },
  })
    .sort({ scheduledDate: -1 })
    .limit(80)
    .lean();

  const deliveriesBySubscription = new Map();
  deliveries.forEach((delivery) => {
    const key = String(delivery.subscription);
    if (!deliveriesBySubscription.has(key)) deliveriesBySubscription.set(key, []);
    const list = deliveriesBySubscription.get(key);
    if (list.length < 6) list.push(publicDelivery(delivery));
  });

  return subscriptions.map((subscription) => {
    const totals = subscription.totals || {};
    const billingPlan = subscription.billingPlan || {};

    return {
      id: String(subscription._id),
      subscriptionNumber: buildSubscriptionReference(subscription),
      planName: subscription.planName || '',
      status: subscription.status || 'pending',
      frequencyWeeks: Number(subscription.frequencyWeeks) || 1,
      billingPeriod: subscription.billingPeriod || 'monthly',
      discountApplied: Number(subscription.discountApplied) || 0,
      nextDeliveryDate: subscription.nextDeliveryDate || null,
      nextBillingDate: subscription.nextBillingDate || null,
      pausedUntil: subscription.pausedUntil || null,
      cancelledAt: subscription.cancelledAt || null,
      createdAt: subscription.createdAt || null,
      preferredDeliveryDay: subscription.preferredDeliveryDay || '',
      deliveryWindow: subscription.deliveryWindow || '',
      totals: {
        subtotal: Number(totals.subtotal) || 0,
        discount: Number(totals.discount) || 0,
        shipping: Number(totals.shipping) || 0,
        total: Number(totals.total) || 0,
      },
      billingPlan: {
        cycle: billingPlan.cycle || 'monthly',
        weeksInMonth: Number(billingPlan.weeksInMonth) || 4,
        weeklyAmount: Number(billingPlan.weeklyAmount) || 0,
        monthlyAmount: Number(billingPlan.monthlyAmount) || 0,
        regularWeeklyAmount: Number(billingPlan.regularWeeklyAmount) || 0,
        regularMonthlyAmount: Number(billingPlan.regularMonthlyAmount) || 0,
      },
      items: (subscription.items || []).map(publicSubscriptionItem),
      address: publicAddress(subscription.address),
      deliveries: deliveriesBySubscription.get(String(subscription._id)) || [],
    };
  });
}

module.exports = {
  listSubscriptionsForUser,
};
