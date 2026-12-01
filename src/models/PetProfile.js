const mongoose = require('mongoose');
const { SPECIES } = require('../config/constants');
const { baseSchemaOptions } = require('./base');

const petProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: { type: String, enum: SPECIES, default: 'otros', index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    ageYears: { type: Number, min: 0, max: 40, default: null },
    weightKg: { type: Number, min: 0, max: 200, default: null },
    currentBrand: { type: String, trim: true, maxlength: 120, default: '' },
    allergies: { type: String, trim: true, maxlength: 1000, default: '' },
    restrictions: { type: String, trim: true, maxlength: 1000, default: '' },
    birthday: { type: Date, default: null },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    isActive: { type: Boolean, default: true, index: true },
  },
  baseSchemaOptions
);

petProfileSchema.index({ user: 1, isActive: 1, name: 1 });

module.exports = mongoose.model('PetProfile', petProfileSchema);
