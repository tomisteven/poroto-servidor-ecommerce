const mongoose = require('mongoose');
const {
  SPECIES,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_ITEM_MODALITIES,
  SUBSCRIPTION_PLAN_TYPES,
  SUBSCRIPTION_LEVELS,
  SUBSCRIPTION_COMPONENT_CADENCES,
  SUBSCRIPTION_PRICE_MODES,
} = require('../config/constants');
const { baseSchemaOptions, imageSchema, seoSchema } = require('./base');

const planTemplateItemSchema = new mongoose.Schema(
  {
    slot: { type: String, required: true, trim: true, maxlength: 60 },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    // Producto fijo que se incluye en el plan. Si es null, se elige por categoría/grupo.
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    species: {
      type: String,
      enum: [...SPECIES, 'todos'],
      default: 'todos',
    },
    modality: {
      type: String,
      enum: [...SUBSCRIPTION_ITEM_MODALITIES, 'any'],
      default: 'any',
    },
    quantity: { type: Number, min: 0, default: 1 },
    minAmount: { type: Number, min: 0, default: 0 },
    required: { type: Boolean, default: true },
    choiceGroup: { type: String, trim: true, maxlength: 60, default: '' },
    cadence: {
      type: String,
      enum: SUBSCRIPTION_COMPONENT_CADENCES,
      default: 'every_delivery',
    },
    role: {
      type: String,
      enum: ['base', 'food', 'extra'],
      default: 'base',
    },
    notes: { type: String, trim: true, maxlength: 300, default: '' },
  },
  { _id: true }
);

const planPriceVariantSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 80 },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    price: { type: Number, min: 0, default: 0 },
    foodWeightKg: { type: Number, min: 0, default: 1 },
  },
  { _id: true }
);

const subscriptionPlanSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, trim: true, default: '', maxlength: 2000 },
    type: {
      type: String,
      enum: SUBSCRIPTION_PLAN_TYPES,
      default: 'esencial',
      index: true,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubscriptionCategory',
      default: null,
      index: true,
    },
    level: {
      type: String,
      enum: [...SUBSCRIPTION_LEVELS, null],
      default: null,
      index: true,
    },
    templateItems: { type: [planTemplateItemSchema], default: [] },
    frequencies: {
      type: [Number],
      default: () => [...SUBSCRIPTION_FREQUENCIES],
    },
    priceMode: {
      type: String,
      enum: SUBSCRIPTION_PRICE_MODES,
      default: 'fixed',
    },
    price: { type: Number, min: 0, default: 0 },
    priceVariants: { type: [planPriceVariantSchema], default: [] },
    billingPeriod: {
      type: String,
      enum: ['weekly', 'monthly'],
      default: 'monthly',
    },
    deliveryFrequencyWeeks: { type: Number, min: 1, max: 52, default: 4 },
    allowExtras: { type: Boolean, default: true },
    applySubscriberDiscount: { type: Boolean, default: true },
    costEstimate: { type: Number, min: 0, default: null },
    freeShipping: { type: Boolean, default: false },
    includedItems: { type: [String], default: [] },
    isCustom: { type: Boolean, default: false, index: true },
    discountPercent: { type: Number, min: 0, max: 100, default: 0 },
    image: { type: imageSchema, default: undefined },
    isActive: { type: Boolean, default: true, index: true },
    isFeatured: { type: Boolean, default: false, index: true },
    order: { type: Number, default: 0, min: 0 },
    benefits: { type: [String], default: [] },
    seo: { type: seoSchema, default: () => ({}) },
  },
  baseSchemaOptions
);

subscriptionPlanSchema.index({ isActive: 1, order: 1, name: 1 });

module.exports = mongoose.model('SubscriptionPlan', subscriptionPlanSchema);
