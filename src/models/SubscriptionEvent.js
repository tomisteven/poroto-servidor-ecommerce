const mongoose = require('mongoose');
const { SUBSCRIPTION_EVENT_TYPES } = require('../config/constants');
const { baseSchemaOptions } = require('./base');

const subscriptionEventSchema = new mongoose.Schema(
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
      default: null,
    },
    type: { type: String, enum: SUBSCRIPTION_EVENT_TYPES, required: true, index: true },
    actorType: {
      type: String,
      enum: ['system', 'customer', 'admin'],
      default: 'system',
    },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    message: { type: String, trim: true, maxlength: 500, default: '' },
    data: { type: mongoose.Schema.Types.Mixed, default: undefined },
  },
  baseSchemaOptions
);

subscriptionEventSchema.index({ subscription: 1, createdAt: -1 });

module.exports = mongoose.model('SubscriptionEvent', subscriptionEventSchema);
