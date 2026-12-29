const mongoose = require('mongoose');
const { baseSchemaOptions, imageSchema } = require('./base');

const colorsSchema = new mongoose.Schema(
  {
    primary: { type: String, default: '#fcaf31' },
    primaryContrast: { type: String, default: '#1f2937' },
    secondary: { type: String, default: '#f97316' },
    accent: { type: String, default: '#0ea5e9' },
    background: { type: String, default: '#ffffff' },
    surface: { type: String, default: '#f8fafc' },
    text: { type: String, default: '#1f2937' },
    muted: { type: String, default: '#6b7280' },
    border: { type: String, default: '#e5e7eb' },
    success: { type: String, default: '#166534' },
    error: { type: String, default: '#dc2626' },
    // Textos de la portada (hero).
    heroTitle: { type: String, default: '#17212b' },
    heroTitleAccent: { type: String, default: '#fc8b2c' },
    heroSubtitle: { type: String, default: '#17212b' },
    heroEyebrow: { type: String, default: '#17212b' },
  },
  { _id: false }
);

const themeSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'theme', unique: true, immutable: true },
    logoLight: { type: imageSchema, default: undefined },
    logoDark: { type: imageSchema, default: undefined },
    favicon: { type: imageSchema, default: undefined },
    ogImage: { type: imageSchema, default: undefined },
    logoHeight: { type: Number, default: 48, min: 24, max: 96 },
    colors: { type: colorsSchema, default: () => ({}) },
    fonts: {
      heading: { type: String, default: 'Nunito' },
      body: { type: String, default: 'Nunito' },
    },
    radius: {
      base: { type: String, default: '0.75rem' },
      button: { type: String, default: '9999px' },
      card: { type: String, default: '1rem' },
    },
    buttons: {
      style: { type: String, enum: ['solid', 'outline', 'soft'], default: 'solid' },
      uppercase: { type: Boolean, default: false },
      shadow: { type: Boolean, default: true },
    },
    cards: {
      style: { type: String, enum: ['elevated', 'bordered', 'flat'], default: 'elevated' },
      shadow: { type: Boolean, default: true },
    },
    // Modelo de tarjetas de producto y cantidad de columnas por dispositivo.
    productDisplay: {
      cardModel: {
        type: String,
        enum: ['classic', 'minimal', 'premium', 'editorial'],
        default: 'classic',
      },
      mobileColumns: { type: Number, enum: [2, 3, 4], default: 2 },
      desktopColumns: { type: Number, enum: [2, 3, 4], default: 4 },
    },
    animations: {
      enabled: { type: Boolean, default: true },
      intensity: { type: String, enum: ['suave', 'media', 'alta'], default: 'media' },
    },
    draft: { type: mongoose.Schema.Types.Mixed, default: null },
    publishedAt: { type: Date, default: null },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('ThemeSettings', themeSettingsSchema);
