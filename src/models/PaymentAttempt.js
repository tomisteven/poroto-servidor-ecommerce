const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const paymentAttemptSchema = new mongoose.Schema(
  {
    subscription: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subscription',
      required: true,
      index: true,
    },
    delivery: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubscriptionDelivery',
      required: true,
      index: true,
    },
    attemptNumber: { type: Number, min: 1, default: 1 },
    provider: { type: String, default: 'mercadopago', trim: true },
    paymentId: { type: String, trim: true, default: '', index: true },
    preferenceId: { type: String, trim: true, default: '' },
    authorizedPaymentId: { type: String, trim: true, default: '', index: true },
    externalReference: { type: String, trim: true, default: '', index: true },
    initPoint: { type: String, trim: true, default: '' },
    status: { type: String, trim: true, default: 'pending', index: true },
    statusDetail: { type: String, trim: true, default: '' },
    amount: { type: Number, min: 0, default: 0 },
    rejectionReason: { type: String, trim: true, default: '' },
    paidAt: { type: Date, default: null },
    idempotencyKey: { type: String, trim: true, default: undefined },
  },
  baseSchemaOptions
);

paymentAttemptSchema.index(
  { idempotencyKey: 1 },
  { unique: true, sparse: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

module.exports = mongoose.model('PaymentAttempt', paymentAttemptSchema);
