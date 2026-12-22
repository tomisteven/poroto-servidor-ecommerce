const mongoose = require('mongoose');
const { baseSchemaOptions, imageSchema, seoSchema } = require('./base');

const brandSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    logo: { type: imageSchema, default: undefined },
    description: { type: String, trim: true, default: '' },
    website: { type: String, trim: true, default: '' },
    order: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
    // Oculta la marca solo en el carrusel de marcas del home.
    hideInHomeCarousel: { type: Boolean, default: false },
    seo: { type: seoSchema, default: () => ({}) },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('Brand', brandSchema);
