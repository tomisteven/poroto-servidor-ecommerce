const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const couponSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    description: { type: String, trim: true, default: '' },
    type: { type: String, enum: ['percent', 'fixed'], required: true },
    value: { type: Number, required: true, min: 0 },
    minPurchase: { type: Number, min: 0, default: 0 },
    maxUses: { type: Number, min: 0, default: 0 },
    usedCount: { type: Number, min: 0, default: 0 },
    perUserLimit: { type: Number, min: 0, default: 0 },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    appliesTo: { type: String, enum: ['all', 'categories', 'products'], default: 'all' },
    categories: { type: [mongoose.Schema.Types.ObjectId], ref: 'Category', default: [] },
    products: { type: [mongoose.Schema.Types.ObjectId], ref: 'Product', default: [] },
    isActive: { type: Boolean, default: true, index: true },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('Coupon', couponSchema);
