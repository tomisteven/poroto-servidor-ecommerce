const mongoose = require('mongoose');
const {
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  DELIVERY_METHODS,
} = require('../config/constants');
const { baseSchemaOptions, addressSchema } = require('./base');

const orderItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true, trim: true },
    sku: { type: String, trim: true, default: '' },
    type: { type: String, enum: ['unit', 'bulk'], required: true },
    image: { type: String, default: '' },
    quantity: { type: Number, min: 0, default: 1 },
    kg: { type: Number, min: 0, default: 0 },
    unitPrice: { type: Number, min: 0, default: 0 },
    pricePerKg: { type: Number, min: 0, default: 0 },
    // Presentación elegida (bolsa de 400 g, 1 kg, etc.).
    optionId: { type: String, trim: true, default: '' },
    variantLabel: { type: String, trim: true, default: '' },
    optionWeightKg: { type: Number, min: 0, default: 0 },
    optionStockManaged: { type: Boolean, default: false },
    stockSource: { type: String, enum: ['quantity', 'kg', 'option'], default: 'quantity' },
    subtotal: { type: Number, min: 0, required: true },
  },
  { _id: true }
);

const orderStatusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: ORDER_STATUS, required: true },
    note: { type: String, trim: true, default: '' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    customer: {
      firstName: { type: String, trim: true, default: '' },
      lastName: { type: String, trim: true, default: '' },
      email: { type: String, lowercase: true, trim: true, default: '' },
      phone: { type: String, trim: true, default: '' },
      phoneNormalized: { type: String, trim: true, default: '' },
      dni: { type: String, trim: true, default: '' },
      dniNormalized: { type: String, trim: true, default: '' },
    },

    items: { type: [orderItemSchema], default: [] },

    status: { type: String, enum: ORDER_STATUS, default: 'pendiente_pago', index: true },

    deliveryMethod: { type: String, enum: DELIVERY_METHODS, required: true },
    shipping: {
      address: { type: addressSchema, default: undefined },
      distanceKm: { type: Number, min: 0, default: null },
      cost: { type: Number, min: 0, default: 0 },
      freeShippingApplied: { type: Boolean, default: false },
      zoneLabel: { type: String, trim: true, default: '' },
    },

    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    paymentStatus: { type: String, enum: PAYMENT_STATUS, default: 'pendiente', index: true },
    payment: {
      provider: { type: String, trim: true, default: '' },
      preferenceId: { type: String, trim: true, default: '' },
      paymentId: { type: String, trim: true, default: '' },
      approvedAt: { type: Date, default: null },
      discountPercent: { type: Number, min: 0, max: 100, default: 0 },
      discountAmount: { type: Number, min: 0, default: 0 },
      receiptUrl: { type: String, trim: true, default: '' },
      receiptPublicId: { type: String, trim: true, default: '' },
      confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },

    coupon: {
      code: { type: String, uppercase: true, trim: true, default: '' },
      discount: { type: Number, min: 0, default: 0 },
    },

    totals: {
      subtotal: { type: Number, min: 0, default: 0 },
      discount: { type: Number, min: 0, default: 0 },
      shipping: { type: Number, min: 0, default: 0 },
      total: { type: Number, min: 0, default: 0 },
    },

    stockReserved: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null },
    notes: { type: String, trim: true, default: '' },
    internalNotes: { type: String, trim: true, default: '' },
    statusHistory: { type: [orderStatusHistorySchema], default: [] },
    cancelledAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
  },
  baseSchemaOptions
);

orderSchema.index({ createdAt: -1 });
orderSchema.index({ 'customer.email': 1, createdAt: -1 });
orderSchema.index({ 'customer.phoneNormalized': 1 });
orderSchema.index({ 'customer.dniNormalized': 1 });
orderSchema.index({ expiresAt: 1, status: 1 });

module.exports = mongoose.model('Order', orderSchema);
