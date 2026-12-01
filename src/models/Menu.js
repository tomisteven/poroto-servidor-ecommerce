const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const menuItemSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 80 },
    url: { type: String, trim: true, default: '' },
    type: { type: String, enum: ['link', 'category', 'page', 'group'], default: 'link' },
    referenceId: { type: mongoose.Schema.Types.ObjectId, default: null },
    order: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
    openInNewTab: { type: Boolean, default: false },
  },
  { _id: true }
);

menuItemSchema.add({ children: { type: [menuItemSchema], default: [] } });

const menuSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    location: {
      type: String,
      enum: ['header', 'footer', 'quickLinks', 'mobile'],
      required: true,
      index: true,
    },
    items: { type: [menuItemSchema], default: [] },
    isActive: { type: Boolean, default: true },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('Menu', menuSchema);
