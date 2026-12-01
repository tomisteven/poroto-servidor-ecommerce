const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const tagSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    color: { type: String, trim: true, default: '#fcaf31' },
    isActive: { type: Boolean, default: true },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('Tag', tagSchema);
