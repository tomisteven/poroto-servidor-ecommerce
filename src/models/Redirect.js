const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const redirectSchema = new mongoose.Schema(
  {
    from: { type: String, required: true, unique: true, trim: true },
    to: { type: String, required: true, trim: true },
    statusCode: { type: Number, enum: [301, 302], default: 301 },
    isActive: { type: Boolean, default: true, index: true },
    hits: { type: Number, default: 0, min: 0 },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('Redirect', redirectSchema);
