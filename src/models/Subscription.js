const mongoose = require('mongoose');
const {
  SUBSCRIPTION_ITEM_MODALITIES,
  SUBSCRIPTION_PAYMENT_METHODS,
  SUBSCRIPTION_STATUS,
} = require('../config/constants');
const { addressSchema, baseSchemaOptions } = require('./base');

const subscriptionItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    variant: { type: String, trim: true, default: '' },
    modality: {
      type: String,
      enum: SUBSCRIPTION_ITEM_MODALITIES,
      required: true,
    },
    quantity: { type: Number, min: 0, default: 1 },
    amount: { type: Number, min: 0, default: 0 },
    name: { type: String, trim: true, default: '' },
    sku: { type: String, trim: true, default: '' },
    unitPrice: { type: Number, min: 0, default: 0 },
    pricePerKg: { type: Number, min: 0, default: 0 },
    unitCost: { type: Number, min: 0, default: null },
    costPerKg: { type: Number, min: 0, default: null },
    costSubtotal: { type: Number, min: 0, default: null },
    subtotal: { type: Number, min: 0, default: 0 },
    snapshotAt: { type: Date, default: null },
  },
  { _id: true }
);

const subscriptionTotalsSchema = new mongoose.Schema(
  {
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
    calculatedAt: { type: Date, default: null },
  },
  { _id: false }
);

const subscriptionContactSchema = new mongoose.Schema(
  {
    firstName: { type: String, trim: true, default: '', maxlength: 80 },
    lastName: { type: String, trim: true, default: '', maxlength: 80 },
    email: { type: String, trim: true, lowercase: true, default: '', maxlength: 160 },
    phone: { type: String, trim: true, default: '', maxlength: 40 },
    phoneNormalized: { type: String, trim: true, default: '', maxlength: 20 },
    dni: { type: String, trim: true, default: '', maxlength: 20 },
    dniNormalized: { type: String, trim: true, default: '', maxlength: 20 },
  },
  { _id: false }
);

const subscriptionBillingPlanSchema = new mongoose.Schema(
  {
    cycle: { type: String, enum: ['weekly', 'monthly'], default: 'monthly' },
    weeksInMonth: { type: Number, min: 0, default: 0 },
    weeklyAmount: { type: Number, min: 0, default: 0 },
    monthlyAmount: { type: Number, min: 0, default: 0 },
    regularWeeklyAmount: { type: Number, min: 0, default: 0 },
    regularMonthlyAmount: { type: Number, min: 0, default: 0 },
    calculatedAt: { type: Date, default: null },
  },
  { _id: false }
);

const subscriptionSchema = new mongoose.Schema(
  {
    subscriptionNumber: { type: String, trim: true, default: '', index: true },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      default: null,
      index: true,
    },
    contact: { type: subscriptionContactSchema, default: () => ({}) },
    billingPlan: { type: subscriptionBillingPlanSchema, default: () => ({}) },
    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubscriptionPlan',
      required: true,
      index: true,
    },
    planName: { type: String, trim: true, default: '' },
    planSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    priceVariantKey: { type: String, trim: true, default: '' },
    billingPeriod: { type: String, enum: ['weekly', 'monthly'], default: 'monthly' },
    deliveriesCount: { type: Number, min: 0, default: 0 },
    pets: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PetProfile' }],
    items: { type: [subscriptionItemSchema], default: [] },
    frequencyWeeks: { type: Number, min: 1, max: 52, required: true },
    status: {
      type: String,
      enum: SUBSCRIPTION_STATUS,
      default: 'pending',
      index: true,
    },
    nextBillingDate: { type: Date, default: null, index: true },
    nextDeliveryDate: { type: Date, default: null, index: true },
    address: { type: addressSchema, default: undefined },
    zone: { type: String, trim: true, default: '' },
    shippingQuote: { type: mongoose.Schema.Types.Mixed, default: null },
    paymentMethod: {
      type: String,
      enum: SUBSCRIPTION_PAYMENT_METHODS,
      default: 'payment_link',
    },
    mpPreapprovalId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    preapprovalStatus: {
      type: String,
      enum: ['', 'pending', 'authorized', 'paused', 'cancelled'],
      default: '',
      index: true,
    },
    preapprovalCheckoutUrl: { type: String, trim: true, default: '' },
    preapprovalAmount: { type: Number, min: 0, default: 0 },
    lastPreapprovalSyncAt: { type: Date, default: null },
    billingFailureCount: { type: Number, min: 0, default: 0 },
    lastPaymentError: { type: String, trim: true, maxlength: 1000, default: '' },
    priceChangeNotifiedFor: { type: Date, default: null },
    discountApplied: { type: Number, min: 0, max: 100, default: 0 },
    totals: { type: subscriptionTotalsSchema, default: () => ({}) },
    skipNext: { type: Boolean, default: false },
    pausedUntil: { type: Date, default: null },
    cancellationReason: { type: String, trim: true, default: '', maxlength: 1000 },
    cancelledAt: { type: Date, default: null },
    isFounder: { type: Boolean, default: false, index: true },
    founderNumber: { type: Number, min: 1, default: null },
    referralCode: { type: String, trim: true, default: undefined },
    deliveryWindow: { type: String, trim: true, default: '' },
    preferredDeliveryDay: { type: String, trim: true, default: '' },
    termsAcceptedAt: { type: Date, default: null },
    termsVersion: { type: String, trim: true, default: '' },
    consentAcceptedAt: { type: Date, default: null },
    lastBillingAt: { type: Date, default: null },
    lastDeliveryAt: { type: Date, default: null },
    dunningStage: { type: Number, min: 0, default: 0 },
    notes: { type: String, trim: true, maxlength: 2000, default: '' },
    source: { type: String, enum: ['web', 'admin', 'import'], default: 'web' },
  },
  baseSchemaOptions
);

subscriptionSchema.index({ status: 1, nextBillingDate: 1 });
subscriptionSchema.index({ status: 1, nextDeliveryDate: 1 });
subscriptionSchema.index({ user: 1, status: 1 });
subscriptionSchema.index({ 'contact.phoneNormalized': 1 });
subscriptionSchema.index({ 'contact.dniNormalized': 1 });
subscriptionSchema.index(
  { referralCode: 1 },
  { unique: true, partialFilterExpression: { referralCode: { $type: 'string' } } }
);

module.exports = mongoose.model('Subscription', subscriptionSchema);
