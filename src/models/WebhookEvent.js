const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const webhookEventSchema = new mongoose.Schema(
  {
    provider: { type: String, default: 'mercadopago', trim: true, index: true },
    eventKey: { type: String, required: true, unique: true, index: true },
    notificationId: { type: String, trim: true, default: '' },
    topic: { type: String, required: true, trim: true, index: true },
    resourceId: { type: String, trim: true, default: '' },
    action: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['processing', 'processed', 'ignored', 'failed'],
      default: 'processing',
      index: true,
    },
    attempts: { type: Number, min: 1, default: 1 },
    lastError: { type: String, trim: true, maxlength: 2000, default: '' },
    payload: { type: mongoose.Schema.Types.Mixed, default: undefined },
    processedAt: { type: Date, default: null },
  },
  baseSchemaOptions
);

webhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

module.exports = mongoose.model('WebhookEvent', webhookEventSchema);
