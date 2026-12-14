const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const mediaAssetSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, unique: true, trim: true },
    folder: {
      type: String,
      enum: ['products', 'banners', 'pages', 'brand', 'blog', 'subscriptions', 'general'],
      default: 'general',
      index: true,
    },
    alt: { type: String, required: true, trim: true, maxlength: 180 },
    width: { type: Number, min: 0, default: 0 },
    height: { type: Number, min: 0, default: 0 },
    format: { type: String, trim: true, default: '' },
    bytes: { type: Number, min: 0, default: 0 },
    tags: { type: [String], default: [] },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  baseSchemaOptions
);

mediaAssetSchema.index({ alt: 'text', tags: 'text' });

module.exports = mongoose.model('MediaAsset', mediaAssetSchema);
