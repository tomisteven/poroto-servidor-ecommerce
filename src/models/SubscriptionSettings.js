const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const heroImageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, trim: true },
    alt: { type: String, required: true, trim: true, maxlength: 180 },
  },
  { _id: false }
);

const subscriptionSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'subscriptions', unique: true, immutable: true },
    // Foto principal del banner de la página de suscripciones.
    heroImage: { type: heroImageSchema, default: undefined },
    subscriberDiscountPercent: { type: Number, min: 0, max: 100, default: 5 },
    customDiscountPercent: { type: Number, min: 0, max: 100, default: 25 },
    frequencies: {
      type: [Number],
      default: () => [1, 2, 4, 6, 8],
    },
    freeShippingRadiusKm: { type: Number, min: 0, default: 5 },
    shippingFee: { type: Number, min: 0, default: 1500 },
    shippingCost: { type: Number, min: 0, default: 1500 },
    freeShippingMin: { type: Number, min: 0, default: 30000 },
    allowGuestSubscriptions: { type: Boolean, default: true },
    billingLeadDays: { type: Number, min: 0, max: 30, default: 4 },
    priceChangeThresholdPercent: { type: Number, min: 0, max: 100, default: 5 },
    priceChangeNoticeDays: { type: Number, min: 0, max: 60, default: 7 },
    cutoffHours: { type: Number, min: 0, max: 168, default: 48 },
    dunningRetryCount: { type: Number, min: 0, max: 10, default: 3 },
    dunningIntervalsDays: {
      type: [Number],
      default: () => [5, 6, 7],
    },
    deliveryDays: {
      type: [String],
      default: () => ['Lunes', 'Viernes'],
    },
    deliveryWindows: {
      type: [String],
      default: () => ['10:00 a 14:00', '14:00 a 19:00'],
    },
    deliveryZones: { type: [String], default: [] },
    defaultDeliveryWindow: { type: String, trim: true, default: '10:00 a 19:00' },
    foundersEnabled: { type: Boolean, default: true },
    foundersCupo: { type: Number, min: 0, default: 20 },
    foundersClaimed: { type: Number, min: 0, default: 0 },
    foundersBenefit: {
      type: String,
      trim: true,
      default: 'Entrá ahora y conservá tu beneficio de por vida.',
    },
    termsHtml: { type: String, default: '' },
    termsVersion: { type: String, trim: true, default: '1.0' },
    consentText: {
      type: String,
      trim: true,
      default:
        'Acepto guardar los datos de mi mascota y recibir comunicaciones sobre mi suscripción.',
    },
    notificationWebhookUrl: { type: String, trim: true, default: '' },
    comingSoon: { type: Boolean, default: false },
    comingSoonBadge: { type: String, trim: true, default: 'Próximamente', maxlength: 80 },
    comingSoonTitle: {
      type: String,
      trim: true,
      default: 'Estamos preparando el club de suscripciones',
      maxlength: 160,
    },
    comingSoonText: {
      type: String,
      trim: true,
      default:
        'Muy pronto vas a poder elegir tu plan, armar tu BOX SEMANAL y recibir tu reposición en la puerta de tu casa. Dejanos tus datos y te avisamos cuando esté disponible.',
      maxlength: 800,
    },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('SubscriptionSettings', subscriptionSettingsSchema);
