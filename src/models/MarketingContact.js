const mongoose = require('mongoose');

const marketingContactSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 180,
    },
    name: { type: String, trim: true, default: '', maxlength: 120 },
    status: {
      type: String,
      enum: ['subscribed', 'unsubscribed'],
      required: true,
      index: true,
    },
    source: { type: String, trim: true, default: 'admin', maxlength: 40 },
    consentAt: { type: Date, default: null },
    unsubscribedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

module.exports = mongoose.model('MarketingContact', marketingContactSchema);
