const mongoose = require('mongoose');
const { CONTENT_STATUS } = require('../config/constants');
const { baseSchemaOptions, imageSchema, seoSchema } = require('./base');

const pageSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 180 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    excerpt: { type: String, trim: true, default: '', maxlength: 300 },
    content: { type: String, default: '' },
    draftContent: { type: String, default: '' },
    coverImage: { type: imageSchema, default: undefined },
    template: { type: String, enum: ['default', 'contact', 'faq', 'legal'], default: 'default' },
    status: { type: String, enum: CONTENT_STATUS, default: 'borrador', index: true },
    showInFooter: { type: Boolean, default: true },
    order: { type: Number, default: 0, min: 0 },
    publishedAt: { type: Date, default: null },
    seo: { type: seoSchema, default: () => ({}) },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('Page', pageSchema);
