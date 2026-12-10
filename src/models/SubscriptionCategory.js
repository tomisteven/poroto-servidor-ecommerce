const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const subscriptionCategorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, trim: true, default: '', maxlength: 1000 },
    order: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true, index: true },
  },
  baseSchemaOptions
);

subscriptionCategorySchema.index({ isActive: 1, order: 1, name: 1 });

module.exports = mongoose.model('SubscriptionCategory', subscriptionCategorySchema);
