const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const businessSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: 'Poroto Petshop' },
    legalName: { type: String, trim: true, default: '' },
    cuit: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
    orderNotificationEmail: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    whatsapp: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    province: { type: String, trim: true, default: '' },
    postalCode: { type: String, trim: true, default: '' },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    hours: {
      type: [
        new mongoose.Schema(
          {
            day: { type: String, trim: true, default: '' },
            open: { type: String, trim: true, default: '' },
            close: { type: String, trim: true, default: '' },
            closed: { type: Boolean, default: false },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    socials: {
      instagram: { type: String, trim: true, default: '' },
      facebook: { type: String, trim: true, default: '' },
      tiktok: { type: String, trim: true, default: '' },
      youtube: { type: String, trim: true, default: '' },
    },
  },
  { _id: false }
);

const shippingTierSchema = new mongoose.Schema(
  {
    fromKm: { type: Number, min: 0, default: 0 },
    toKm: { type: Number, min: 0, default: 0 },
    price: { type: Number, min: 0, default: 0 },
  },
  { _id: false }
);

const shippingZoneSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    postalCodes: { type: [String], default: [] },
    price: { type: Number, min: 0, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

const shippingSchema = new mongoose.Schema(
  {
    pickupEnabled: { type: Boolean, default: true },
    deliveryEnabled: { type: Boolean, default: true },
    originLat: { type: Number, default: null },
    originLng: { type: Number, default: null },
    freeRadiusKm: { type: Number, min: 0, default: 5 },
    maxDistanceKm: { type: Number, min: 0, default: 15 },
    baseFee: { type: Number, min: 0, default: 0 },
    pricePerKm: { type: Number, min: 0, default: 0 },
    useTiers: { type: Boolean, default: false },
    tiers: { type: [shippingTierSchema], default: [] },
    weightSurchargePerKg: { type: Number, min: 0, default: 0 },
    freeShippingMin: { type: Number, min: 0, default: 0 },
    zones: { type: [shippingZoneSchema], default: [] },
    outOfCoverageMessage: {
      type: String,
      trim: true,
      default: 'No llegamos a esa zona. Podés retirar en el local o consultarnos por WhatsApp.',
    },
    estimatedDeliveryText: {
      type: String,
      trim: true,
      default: 'Entrega en 24 a 72 horas hábiles.',
    },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    mercadopagoEnabled: { type: Boolean, default: true },
    transferEnabled: { type: Boolean, default: true },
    cashEnabled: { type: Boolean, default: true },
    transferDiscountPercent: { type: Number, min: 0, max: 100, default: 5 },
    transferDiscountAppliesToShipping: { type: Boolean, default: false },
    cashReservationHours: { type: Number, min: 1, default: 24 },
    cashOnlyPickup: { type: Boolean, default: true },
    bank: {
      bankName: { type: String, trim: true, default: '' },
      accountHolder: { type: String, trim: true, default: '' },
      cbu: { type: String, trim: true, default: '' },
      alias: { type: String, trim: true, default: '' },
      cuit: { type: String, trim: true, default: '' },
    },
    transferInstructions: { type: String, default: '' },
  },
  { _id: false }
);

const checkoutSchema = new mongoose.Schema(
  {
    mode: {
      type: String,
      enum: ['online', 'whatsapp'],
      default: 'online',
    },
    whatsappMessage: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
  },
  { _id: false }
);

const bulkSchema = new mongoose.Schema(
  {
    allowByWeight: { type: Boolean, default: true },
    allowByAmount: { type: Boolean, default: true },
    minKg: { type: Number, min: 0, default: 0.5 },
    stepKg: { type: Number, min: 0, default: 0.5 },
    minAmount: { type: Number, min: 0, default: 1000 },
    stepAmount: { type: Number, min: 0, default: 100 },
    roundingGrams: { type: Number, min: 1, default: 100 },
  },
  { _id: false }
);

const emailTemplateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    subject: { type: String, trim: true, default: '' },
    body: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

const announcementSchema = new mongoose.Schema(
  {
    text: { type: String, trim: true, maxlength: 160, default: '' },
    link: { type: String, trim: true, default: '' },
    duration: { type: Number, min: 1, max: 60, default: 4 },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

const seoSchema = new mongoose.Schema(
  {
    defaultTitle: { type: String, trim: true, default: 'Poroto Petshop' },
    titleTemplate: { type: String, trim: true, default: '%s | Poroto Petshop' },
    defaultDescription: { type: String, trim: true, default: '' },
    ga4Id: { type: String, trim: true, default: '' },
    searchConsoleVerification: { type: String, trim: true, default: '' },
    metaPixelId: { type: String, trim: true, default: '' },
    robotsExtra: { type: String, default: '' },
    sitemapExcludedPaths: { type: [String], default: [] },
  },
  { _id: false }
);

const siteSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'site', unique: true, immutable: true },
    business: { type: businessSchema, default: () => ({}) },
    shipping: { type: shippingSchema, default: () => ({}) },
    payments: { type: paymentSchema, default: () => ({}) },
    checkout: { type: checkoutSchema, default: () => ({}) },
    bulk: { type: bulkSchema, default: () => ({}) },
    emails: { type: [emailTemplateSchema], default: [] },
    seo: { type: seoSchema, default: () => ({}) },
    maintenance: {
      enabled: { type: Boolean, default: false },
      message: {
        type: String,
        default: 'Estamos actualizando la tienda. Volvemos en un rato.',
      },
    },
    whatsapp: {
      enabled: { type: Boolean, default: true },
      number: { type: String, trim: true, default: '' },
      message: { type: String, trim: true, default: 'Hola, quiero hacer una consulta.' },
    },
    globalTexts: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    announcements: { type: [announcementSchema], default: [] },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('SiteSettings', siteSettingsSchema);
