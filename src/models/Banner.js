const mongoose = require('mongoose');
const { BANNER_POSITIONS } = require('../config/constants');
const { baseSchemaOptions, imageSchema } = require('./base');

const bannerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    position: { type: String, enum: BANNER_POSITIONS, required: true, index: true },
    title: { type: String, trim: true, default: '' },
    subtitle: { type: String, trim: true, default: '' },
    text: { type: String, trim: true, default: '' },
    imageDesktop: { type: imageSchema, default: undefined },
    imageMobile: { type: imageSchema, default: undefined },
    darkOverlay: { type: Boolean, default: true },
    buttonText: { type: String, trim: true, default: '' },
    buttonColor: { type: String, trim: true, default: '' },
    link: { type: String, trim: true, default: '' },
    order: { type: Number, default: 0, min: 0 },
    rotationSeconds: { type: Number, min: 1, max: 60, default: 2 },
    isActive: { type: Boolean, default: true, index: true },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    popupFrequencyDays: { type: Number, min: 0, default: 7 },
    isDismissible: { type: Boolean, default: true },
  },
  baseSchemaOptions
);

bannerSchema.index({ position: 1, isActive: 1, order: 1 });

module.exports = mongoose.model('Banner', bannerSchema);
