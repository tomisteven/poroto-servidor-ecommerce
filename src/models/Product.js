const mongoose = require('mongoose');
const {
  PRODUCT_TYPES,
  PRODUCT_STATUS,
  SPECIES,
  STAGES,
  BREED_SIZES,
} = require('../config/constants');
const { baseSchemaOptions, imageSchema, seoSchema } = require('./base');

const productFaqSchema = new mongoose.Schema(
  {
    question: { type: String, required: true, trim: true, maxlength: 240 },
    answer: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { _id: true }
);

// Presentaciones del mismo producto (por ejemplo 400 g, 1,5 kg o 7,5 kg),
// cada una con su propio precio y stock opcional.
const productOptionSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 60 },
    price: { type: Number, min: 0, required: true },
    // Costo interno de la presentación. null = costo pendiente de carga.
    cost: { type: Number, min: 0, default: null },
    // null = usa el stock general del producto
    stock: { type: Number, min: 0, default: null },
    sku: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { _id: true }
);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 180 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    shortDescription: { type: String, trim: true, default: '', maxlength: 300 },
    description: { type: String, default: '' },

    // `category` es la categoría principal histórica (se mantiene sincronizada
    // con categories[0]); `categories` guarda todas las categorías asignadas.
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    categories: { type: [mongoose.Schema.Types.ObjectId], ref: 'Category', default: [] },
    brand: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', default: null },
    tags: { type: [mongoose.Schema.Types.ObjectId], ref: 'Tag', default: [] },

    species: { type: String, enum: SPECIES, default: 'otros', index: true },
    stage: { type: String, enum: STAGES, default: 'todas', index: true },
    breedSize: { type: String, enum: BREED_SIZES, default: 'todas', index: true },

    images: { type: [imageSchema], default: [] },

    type: { type: String, enum: Object.values(PRODUCT_TYPES), required: true, index: true },

    price: {
      type: Number,
      min: 0,
      required: function priceRequired() {
        return this.type === PRODUCT_TYPES.UNIT;
      },
    },
    offerPrice: { type: Number, min: 0, default: null },
    offerStartsAt: { type: Date, default: null },
    offerEndsAt: { type: Date, default: null },
    pricePerKg: {
      type: Number,
      min: 0,
      required: function pricePerKgRequired() {
        return this.type === PRODUCT_TYPES.BULK;
      },
    },
    // Costos internos para calcular ganancia y margen. null = pendiente.
    cost: { type: Number, min: 0, default: null },
    costPerKg: { type: Number, min: 0, default: null },
    costUpdatedAt: { type: Date, default: null },
    saleByKg: { type: Boolean, default: false, index: true },

    stock: { type: Number, min: 0, default: 0 },
    stockKg: { type: Number, min: 0, default: 0 },
    minStock: { type: Number, min: 0, default: 3 },
    minStockKg: { type: Number, min: 0, default: 2 },

    // Presentaciones con precio propio (bolsas de distintos pesos, etc.).
    options: { type: [productOptionSchema], default: [] },

    bulkMinKg: { type: Number, min: 0, default: null },
    bulkStepKg: { type: Number, min: 0, default: null },
    bulkMinAmount: { type: Number, min: 0, default: null },

    weightKg: { type: Number, min: 0, default: 0 },
    sku: { type: String, trim: true, unique: true, sparse: true, default: undefined },

    status: { type: String, enum: PRODUCT_STATUS, default: 'borrador', index: true },
    isFeatured: { type: Boolean, default: false, index: true },
    // Producto creado para el club de suscripciones: no se vende suelto.
    subscriptionOnly: { type: Boolean, default: false, index: true },
    order: { type: Number, default: 0, min: 0 },
    featuredOrder: { type: Number, default: 0, min: 0 },
    offersOrder: { type: Number, default: 0, min: 0 },
    newOrder: { type: Number, default: 0, min: 0 },
    catalogOrder: { type: Number, default: 0, min: 0 },
    salesCount: { type: Number, default: 0, min: 0 },

    // Agrupa presentaciones del mismo alimento (bolsa cerrada + fraccionado).
    variantGroup: { type: String, trim: true, default: '', index: true },
    relatedProducts: { type: [mongoose.Schema.Types.ObjectId], ref: 'Product', default: [] },

    faqs: { type: [productFaqSchema], default: [] },
    seo: { type: seoSchema, default: () => ({}) },
  },
  baseSchemaOptions
);

productSchema.index({ name: 'text', shortDescription: 'text', description: 'text' });
productSchema.index({ category: 1, status: 1, order: 1 });
productSchema.index({ categories: 1, status: 1, order: 1 });
productSchema.index({ isFeatured: 1, status: 1, order: 1 });

productSchema.pre('validate', function syncCategories() {
  const list = [];
  for (const value of Array.isArray(this.categories) ? this.categories : []) {
    const id = value ? String(value) : '';
    if (id && !list.includes(id)) list.push(id);
  }
  if (!list.length && this.category) list.push(String(this.category));
  this.categories = list;
  this.category = list[0] || null;
});

productSchema.methods.hasActiveOffer = function hasActiveOffer(now = new Date()) {
  if (this.offerPrice == null) return false;
  if (this.offerStartsAt && this.offerStartsAt > now) return false;
  if (this.offerEndsAt && this.offerEndsAt < now) return false;
  return true;
};

productSchema.virtual('effectivePrice').get(function effectivePrice() {
  if (this.type === PRODUCT_TYPES.BULK) return this.pricePerKg;
  if (this.hasActiveOffer()) return this.offerPrice;
  return this.price;
});

productSchema.virtual('availableStock').get(function availableStock() {
  return this.type === PRODUCT_TYPES.BULK ? this.stockKg : this.stock;
});

productSchema.virtual('inStock').get(function inStock() {
  return this.availableStock > 0;
});

module.exports = mongoose.model('Product', productSchema);
