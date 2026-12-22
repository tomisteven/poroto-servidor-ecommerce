const mongoose = require('mongoose');
const { BANNER_POSITIONS, POPUP_TEMPLATES } = require('../config/constants');
const { baseSchemaOptions, imageSchema } = require('./base');

const bannerVideoSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, trim: true, default: '' },
    alt: { type: String, trim: true, maxlength: 180, default: '' },
    format: { type: String, trim: true, default: '' },
    duration: { type: Number, min: 0, default: 0 },
  },
  { _id: false }
);

const bannerHighlightSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, maxlength: 80, default: '' },
    text: { type: String, trim: true, maxlength: 160, default: '' },
  },
  { _id: false }
);

const bannerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    position: { type: String, enum: BANNER_POSITIONS, required: true, index: true },
    // Plantilla visual fija para la portada principal.
    template: {
      type: String,
      enum: [
        'onda',
        'bloques',
        'editorial',
        'impacto',
        'animal-onda',
        'animal-circulo',
        'animal-escenario',
      ],
      default: 'onda',
      index: true,
    },
    title: { type: String, trim: true, default: '' },
    titleHighlight: { type: String, trim: true, default: '' },
    subtitle: { type: String, trim: true, default: '' },
    text: { type: String, trim: true, default: '' },
    badgeText: { type: String, trim: true, maxlength: 80, default: '' },
    highlights: { type: [bannerHighlightSchema], default: [] },
    imageDesktop: { type: imageSchema, default: undefined },
    imageMobile: { type: imageSchema, default: undefined },
    videoDesktop: { type: bannerVideoSchema, default: undefined },
    videoMobile: { type: bannerVideoSchema, default: undefined },
    titleEffect: {
      type: String,
      enum: ['none', 'mask', 'scramble'],
      default: 'none',
    },
    maskBackdrop: {
      type: String,
      enum: ['video', 'image', 'color', 'gradient', 'none'],
      default: 'video',
    },
    maskBackdropOpacity: { type: Number, min: 0, max: 100, default: 100 },
    maskBackdropBlur: { type: Number, min: 0, max: 100, default: 24 },
    maskBackdropFit: {
      type: String,
      enum: ['cover', 'contain'],
      default: 'cover',
    },
    maskBackdropColor: { type: String, trim: true, maxlength: 20, default: '#111111' },
    maskGradientFrom: { type: String, trim: true, maxlength: 20, default: '#1f2937' },
    maskGradientTo: { type: String, trim: true, maxlength: 20, default: '#000000' },
    maskGradientAngle: { type: Number, min: 0, max: 360, default: 180 },
    maskOverlayOpacity: { type: Number, min: 0, max: 100, default: 25 },
    maskMediaOpacity: { type: Number, min: 0, max: 100, default: 100 },
    maskOutlineEnabled: { type: Boolean, default: true },
    maskOutlineColor: { type: String, trim: true, maxlength: 20, default: '#ffffff' },
    maskOutlineWidth: { type: Number, min: 0, max: 40, default: 8 },
    darkOverlay: { type: Boolean, default: true },
    buttonText: { type: String, trim: true, default: '' },
    buttonColor: { type: String, trim: true, default: '' },
    link: { type: String, trim: true, default: '' },
    order: { type: Number, default: 0, min: 0 },
    rotationSeconds: { type: Number, min: 1, max: 60, default: 2 },
    isActive: { type: Boolean, default: true, index: true },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    popupTemplate: { type: String, enum: POPUP_TEMPLATES, default: 'club' },
    popupOffer: { type: String, trim: true, default: '', maxlength: 80 },
    popupOfferNote: { type: String, trim: true, default: '', maxlength: 240 },
    popupFrequencyDays: { type: Number, min: 0, default: 7 },
    isDismissible: { type: Boolean, default: true },
  },
  baseSchemaOptions
);

bannerSchema.index({ position: 1, isActive: 1, order: 1 });

module.exports = mongoose.model('Banner', bannerSchema);
