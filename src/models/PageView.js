const mongoose = require('mongoose');

const pageViewSchema = new mongoose.Schema(
  {
    path: { type: String, required: true, trim: true, maxlength: 500 },
    source: { type: String, required: true, trim: true, maxlength: 80, default: 'Directo' },
    referrerHost: { type: String, trim: true, maxlength: 120, default: '' },
    device: {
      type: String,
      enum: ['mobile', 'tablet', 'desktop', 'other'],
      default: 'other',
    },
    country: { type: String, trim: true, maxlength: 8, default: '' },
    city: { type: String, trim: true, maxlength: 100, default: '' },
    visitorId: { type: String, required: true, trim: true, maxlength: 64 },
    day: { type: String, required: true, trim: true, maxlength: 10 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  }
);

pageViewSchema.index({ day: 1, path: 1 });
pageViewSchema.index({ day: 1, source: 1 });
pageViewSchema.index({ day: 1, visitorId: 1 });
pageViewSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

module.exports = mongoose.model('PageView', pageViewSchema);
