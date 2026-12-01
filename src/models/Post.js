const mongoose = require('mongoose');
const { CONTENT_STATUS } = require('../config/constants');
const { baseSchemaOptions, imageSchema, seoSchema } = require('./base');

const postSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    excerpt: { type: String, trim: true, default: '', maxlength: 400 },
    content: { type: String, default: '' },
    draftContent: { type: String, default: '' },
    coverImage: { type: imageSchema, default: undefined },
    categories: { type: [String], default: [] },
    tags: { type: [String], default: [] },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: CONTENT_STATUS, default: 'borrador', index: true },
    publishedAt: { type: Date, default: null },
    readingMinutes: { type: Number, min: 0, default: 0 },
    seo: { type: seoSchema, default: () => ({}) },
  },
  baseSchemaOptions
);

postSchema.index({ status: 1, publishedAt: -1 });

module.exports = mongoose.model('Post', postSchema);
