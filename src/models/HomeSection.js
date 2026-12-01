const mongoose = require('mongoose');
const { HOME_SECTION_TYPES, CONTENT_STATUS } = require('../config/constants');
const { baseSchemaOptions } = require('./base');

const homeSectionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    type: { type: String, enum: HOME_SECTION_TYPES, required: true },
    isActive: { type: Boolean, default: true },
    order: { type: Number, default: 0, min: 0 },
    content: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    draftContent: { type: mongoose.Schema.Types.Mixed, default: null },
    status: { type: String, enum: CONTENT_STATUS, default: 'publicado' },
    publishedAt: { type: Date, default: null },
  },
  baseSchemaOptions
);

homeSectionSchema.index({ isActive: 1, order: 1 });

module.exports = mongoose.model('HomeSection', homeSectionSchema);
