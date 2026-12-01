const mongoose = require('mongoose');
const { baseSchemaOptions, imageSchema, seoSchema } = require('./base');

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    parent: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    description: { type: String, trim: true, default: '' },
    seoText: { type: String, default: '' },
    image: { type: imageSchema, default: undefined },
    icon: { type: String, trim: true, default: '' },
    order: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
    showInMenu: { type: Boolean, default: true },
    seo: { type: seoSchema, default: () => ({}) },
  },
  baseSchemaOptions
);

categorySchema.index({ parent: 1, order: 1 });

module.exports = mongoose.model('Category', categorySchema);
