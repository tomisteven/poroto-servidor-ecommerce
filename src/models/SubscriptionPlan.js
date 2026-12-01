const mongoose = require('mongoose');
const {
  SPECIES,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_ITEM_MODALITIES,
  SUBSCRIPTION_PLAN_TYPES,
} = require('../config/constants');
const { baseSchemaOptions, imageSchema, seoSchema } = require('./base');

const planTemplateItemSchema = new mongoose.Schema(
  {
    slot: { type: String, required: true, trim: true, maxlength: 60 },
    label: { type: String, required: true, trim: true, maxlength: 120 },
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
    notes: { type: String, trim: true, maxlength: 300, default: '' },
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
    templateItems: { type: [planTemplateItemSchema], default: [] },
    frequencies: {
      type: [Number],
      default: () => [...SUBSCRIPTION_FREQUENCIES],
    },
    price: { type: Number, min: 0, default: 0 },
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
