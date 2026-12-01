const mongoose = require('mongoose');

function transformDocument(_doc, ret) {
  if (ret._id) {
    ret.id = ret._id.toString();
    delete ret._id;
  }
  return ret;
}

const baseSchemaOptions = {
  timestamps: true,
  toJSON: {
    virtuals: true,
    versionKey: false,
    transform: transformDocument,
  },
  toObject: {
    virtuals: true,
    versionKey: false,
    transform: transformDocument,
  },
};

const imageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, trim: true },
    alt: { type: String, required: true, trim: true, maxlength: 180 },
    order: { type: Number, default: 0, min: 0 },
    isPrimary: { type: Boolean, default: false },
  },
  { _id: true }
);

const seoSchema = new mongoose.Schema(
  {
    metaTitle: { type: String, trim: true, default: '', maxlength: 70 },
    metaDescription: { type: String, trim: true, default: '', maxlength: 180 },
    canonical: { type: String, trim: true, default: '' },
    noindex: { type: Boolean, default: false },
  },
  { _id: false }
);

const addressSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, default: 'Casa' },
    recipient: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    street: { type: String, trim: true, default: '' },
    number: { type: String, trim: true, default: '' },
    floor: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    province: { type: String, trim: true, default: '' },
    postalCode: { type: String, trim: true, default: '' },
    references: { type: String, trim: true, default: '' },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true }
);

module.exports = {
  baseSchemaOptions,
  imageSchema,
  seoSchema,
  addressSchema,
  transformDocument,
};
