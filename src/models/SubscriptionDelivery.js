const mongoose = require('mongoose');
const {
  SUBSCRIPTION_DELIVERY_STATUS,
  SUBSCRIPTION_ITEM_MODALITIES,
  SUBSCRIPTION_PAYMENT_METHODS,
  SUBSCRIPTION_PAYMENT_STATUS,
} = require('../config/constants');
const { addressSchema, baseSchemaOptions } = require('./base');

const deliveryItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    name: { type: String, trim: true, required: true },
    sku: { type: String, trim: true, default: '' },
    modality: { type: String, enum: SUBSCRIPTION_ITEM_MODALITIES, required: true },
    quantity: { type: Number, min: 0, default: 0 },
    kg: { type: Number, min: 0, default: 0 },
    amount: { type: Number, min: 0, default: 0 },
    unitPrice: { type: Number, min: 0, default: 0 },
    pricePerKg: { type: Number, min: 0, default: 0 },
    unitCost: { type: Number, min: 0, default: null },
    costPerKg: { type: Number, min: 0, default: null },
    costSubtotal: { type: Number, min: 0, default: null },
    subtotal: { type: Number, min: 0, default: 0 },
  },
  { _id: true }
);

const subscriptionDeliverySchema = new mongoose.Schema(
  {
    subscription: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subscription',
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      default: null,
      index: true,
    },
    cycleLabel: { type: String, required: true, trim: true },
    periodStart: { type: Date, default: null },
    periodEnd: { type: Date, default: null },
    items: { type: [deliveryItemSchema], default: [] },
    subtotal: { type: Number, min: 0, default: 0 },
    discount: { type: Number, min: 0, default: 0 },
    shipping: { type: Number, min: 0, default: 0 },
    total: { type: Number, min: 0, default: 0 },
    productCost: { type: Number, min: 0, default: null },
    shippingCost: { type: Number, min: 0, default: null },
    profit: { type: Number, default: null },
    margin: { type: Number, default: null },
    costComplete: { type: Boolean, default: false },
    costSource: { type: String, enum: ['catalog', 'estimate', 'incomplete', ''], default: '' },
    paymentStatus: {
      type: String,
      enum: SUBSCRIPTION_PAYMENT_STATUS,
      default: 'pending',
      index: true,
    },
    status: {
      type: String,
      enum: SUBSCRIPTION_DELIVERY_STATUS,
      default: 'scheduled',
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: SUBSCRIPTION_PAYMENT_METHODS,
      default: 'payment_link',
    },
    paymentLinkUrl: { type: String, trim: true, default: '' },
    paymentNotifiedAt: { type: Date, default: null },
    lastPaymentAttemptAt: { type: Date, default: null },
    deliveryReminderAt: { type: Date, default: null },
    stockReserved: { type: Boolean, default: false, index: true },
    cycleAdvanced: { type: Boolean, default: false },
    paidAmount: { type: Number, min: 0, default: 0 },
    scheduledDate: { type: Date, required: true, index: true },
    deliveryWindow: { type: String, trim: true, default: '' },
    zone: { type: String, trim: true, default: '', index: true },
    routeOrder: { type: Number, min: 0, default: 0 },
    address: { type: addressSchema, default: undefined },
    shippingQuote: { type: mongoose.Schema.Types.Mixed, default: null },
    notes: { type: String, trim: true, maxlength: 2000, default: '' },
    failureReason: { type: String, trim: true, default: '' },
    paidAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    skippedAt: { type: Date, default: null },
  },
  baseSchemaOptions
);

subscriptionDeliverySchema.index({ subscription: 1, cycleLabel: 1 }, { unique: true });
subscriptionDeliverySchema.index({ scheduledDate: 1, zone: 1, routeOrder: 1 });

module.exports = mongoose.model('SubscriptionDelivery', subscriptionDeliverySchema);
