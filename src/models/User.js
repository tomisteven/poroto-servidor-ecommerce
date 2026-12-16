const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { ROLES } = require('../config/constants');
const { normalizeEmail, normalizeDni, normalizePhone } = require('../utils/identity');
const { baseSchemaOptions, addressSchema, transformDocument } = require('./base');

const refreshTokenSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    ip: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'El nombre es obligatorio'],
      trim: true,
      maxlength: 120,
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'El email no es válido'],
    },
    password: {
      type: String,
      required: [true, 'La contraseña es obligatoria'],
      select: false,
    },
    role: {
      type: String,
      enum: Object.values(ROLES),
      default: ROLES.CUSTOMER,
      index: true,
    },
    phone: { type: String, trim: true, default: '' },
    phoneNormalized: { type: String, trim: true },
    dni: { type: String, trim: true, default: '' },
    dniNormalized: { type: String, trim: true },
    isBlocked: { type: Boolean, default: false },
    blockedReason: { type: String, trim: true, default: '' },
    addresses: { type: [addressSchema], default: [] },
    notes: { type: String, trim: true, default: '' },
    lastLoginAt: { type: Date, default: null },
    refreshTokens: { type: [refreshTokenSchema], default: [] },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpires: { type: Date, select: false },
  },
  baseSchemaOptions
);

userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } }
);
userSchema.index({ phoneNormalized: 1 });
userSchema.index({ dniNormalized: 1 });

userSchema.pre('validate', function normalizeIdentity() {
  if (typeof this.email === 'string') {
    const email = normalizeEmail(this.email);
    this.email = email || undefined;
  }
  if (typeof this.phone === 'string') this.phone = this.phone.trim();
  if (typeof this.dni === 'string') this.dni = this.dni.trim();

  const phoneNormalized = normalizePhone(this.phone);
  this.phoneNormalized = phoneNormalized || undefined;
  const dniNormalized = normalizeDni(this.dni);
  this.dniNormalized = dniNormalized || undefined;
});

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.toSafeJSON = function toSafeJSON() {
  const object = this.toObject();
  delete object.password;
  delete object.refreshTokens;
  delete object.passwordResetTokenHash;
  delete object.passwordResetExpires;
  delete object.phoneNormalized;
  delete object.dniNormalized;
  return object;
};

userSchema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform: (_doc, ret) => {
    delete ret.password;
    delete ret.refreshTokens;
    delete ret.passwordResetTokenHash;
    delete ret.passwordResetExpires;
    delete ret.phoneNormalized;
    delete ret.dniNormalized;
    return transformDocument(_doc, ret);
  },
});

module.exports = mongoose.model('User', userSchema);
