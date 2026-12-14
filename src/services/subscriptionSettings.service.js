const SubscriptionSettings = require('../models/SubscriptionSettings');
const AppError = require('../utils/AppError');
const { revalidate } = require('./revalidate.service');
const { SUBSCRIPTION_FREQUENCIES } = require('../config/constants');

async function getSubscriptionSettings() {
  let settings = await SubscriptionSettings.findOne({ key: 'subscriptions' }).lean();
  if (!settings) {
    const created = await SubscriptionSettings.create({ key: 'subscriptions' });
    settings = created.toObject();
  }
  return settings;
}

async function updateSubscriptionSettings(data = {}) {
  const settings = await SubscriptionSettings.findOneAndUpdate(
    { key: 'subscriptions' },
    { $set: data },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  ).lean();

  revalidate(
    ['subscriptions', 'home'],
    ['/suscripcion', '/suscripcion/personalizada', '/']
  ).catch(() => {});
  return settings;
}

async function claimFounderSpot() {
  const settings = await SubscriptionSettings.findOneAndUpdate(
    {
      key: 'subscriptions',
      foundersEnabled: true,
      $expr: { $lt: ['$foundersClaimed', '$foundersCupo'] },
    },
    { $inc: { foundersClaimed: 1 } },
    { new: true }
  ).lean();

  if (!settings) return null;

  return {
    founderNumber: settings.foundersClaimed,
    benefit: settings.foundersBenefit,
    remaining: Math.max(settings.foundersCupo - settings.foundersClaimed, 0),
  };
}

async function releaseFounderSpot() {
  await SubscriptionSettings.updateOne(
    { key: 'subscriptions', foundersClaimed: { $gt: 0 } },
    { $inc: { foundersClaimed: -1 } }
  );
}

function allowedFrequencies(settings = {}) {
  const frequencies = Array.isArray(settings.frequencies) && settings.frequencies.length
    ? settings.frequencies
    : SUBSCRIPTION_FREQUENCIES;
  return [...new Set(frequencies.map(Number).filter((value) => value >= 1 && value <= 52))].sort(
    (a, b) => a - b
  );
}

function assertFrequencyAllowed(frequencyWeeks, plan = {}, settings = {}) {
  const frequency = Number(frequencyWeeks);
  if (!Number.isInteger(frequency) || frequency < 1 || frequency > 52) {
    throw new AppError('La frecuencia no es válida.', 422, 'INVALID_FREQUENCY');
  }

  const planFrequencies = Array.isArray(plan.frequencies) && plan.frequencies.length
    ? plan.frequencies
    : allowedFrequencies(settings);

  if (!planFrequencies.map(Number).includes(frequency)) {
    throw new AppError(
      'Ese plan no permite la frecuencia elegida.',
      422,
      'FREQUENCY_NOT_ALLOWED',
      { allowed: planFrequencies }
    );
  }

  return frequency;
}

function publicSubscriptionSettings(settings = {}) {
  const foundersCupo = Number(settings.foundersCupo) || 0;
  const foundersClaimed = Number(settings.foundersClaimed) || 0;

  return {
    heroImage: settings.heroImage?.url
      ? {
          url: settings.heroImage.url,
          alt: settings.heroImage.alt || 'Gato en el Club Poroto',
        }
      : null,
    subscriberDiscountPercent: Number(settings.subscriberDiscountPercent) || 0,
    customDiscountPercent: Number(settings.customDiscountPercent) || 0,
    frequencies: allowedFrequencies(settings),
    freeShippingRadiusKm: Number(settings.freeShippingRadiusKm) || 0,
    shippingFee: Number(settings.shippingFee) || 0,
    shippingCost: Number(settings.shippingCost) || 0,
    freeShippingMin: Number(settings.freeShippingMin) || 0,
    allowGuestSubscriptions: settings.allowGuestSubscriptions !== false,
    billingLeadDays: Number(settings.billingLeadDays) || 0,
    priceChangeThresholdPercent: Number(settings.priceChangeThresholdPercent) || 0,
    priceChangeNoticeDays: Number(settings.priceChangeNoticeDays) || 0,
    cutoffHours: Number(settings.cutoffHours) || 0,
    deliveryDays: settings.deliveryDays || [],
    deliveryWindows: settings.deliveryWindows || [],
    deliveryZones: settings.deliveryZones || [],
    defaultDeliveryWindow: settings.defaultDeliveryWindow || '',
    foundersEnabled: Boolean(settings.foundersEnabled),
    foundersCupo,
    foundersClaimed,
    foundersRemaining: Math.max(foundersCupo - foundersClaimed, 0),
    foundersBenefit: settings.foundersBenefit || '',
    termsHtml: settings.termsHtml || '',
    termsVersion: settings.termsVersion || '',
    consentText: settings.consentText || '',
    comingSoon: Boolean(settings.comingSoon),
    comingSoonBadge: settings.comingSoonBadge || 'Próximamente',
    comingSoonTitle: settings.comingSoonTitle || 'Estamos preparando el club de suscripciones',
    comingSoonText:
      settings.comingSoonText ||
      'Muy pronto vas a poder elegir tu plan, armar tu BOX SEMANAL y recibir tu reposición en la puerta de tu casa.',
  };
}

async function getPublicSubscriptionSettings() {
  return publicSubscriptionSettings(await getSubscriptionSettings());
}

module.exports = {
  getSubscriptionSettings,
  getPublicSubscriptionSettings,
  publicSubscriptionSettings,
  updateSubscriptionSettings,
  claimFounderSpot,
  releaseFounderSpot,
  allowedFrequencies,
  assertFrequencyAllowed,
};
