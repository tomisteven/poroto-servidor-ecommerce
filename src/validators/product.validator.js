const { z } = require('zod');
const {
  PRODUCT_TYPES,
  PRODUCT_STATUS,
  SPECIES,
  STAGES,
  BREED_SIZES,
} = require('../config/constants');
const { formatOptionLabel } = require('../utils/productOption');

const objectId = z.string().trim().regex(/^[a-f0-9]{24}$/i, 'ID inválido');

const nullableObjectId = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  objectId.nullable()
);

const optionalNumber = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? undefined : value),
  z.coerce.number().min(0).optional()
);

const requiredNumber = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? undefined : value),
  z.coerce.number().min(0)
);

const nullableNumber = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  z.coerce.number().min(0).nullable()
);

const nullableDate = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  z.coerce.date().nullable()
);

const imageInputSchema = z.object({
  url: z.string().trim().url('La URL de la imagen no es válida'),
  publicId: z.string().trim().min(1, 'Falta el publicId de la imagen'),
  alt: z.string().trim().min(1, 'El texto alternativo es obligatorio').max(180),
  order: z.coerce.number().int().min(0).default(0),
  isPrimary: z.boolean().default(false),
});

const seoSchema = z.object({
  metaTitle: z.string().trim().max(70).optional().default(''),
  metaDescription: z.string().trim().max(180).optional().default(''),
  canonical: z.string().trim().max(500).optional().default(''),
  noindex: z.boolean().optional().default(false),
});

const faqSchema = z.object({
  question: z.string().trim().min(3, 'Escribí la pregunta').max(240),
  answer: z.string().trim().min(3, 'Escribí la respuesta').max(2000),
});

const productOptionSchema = z.object({
  id: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined)),
  label: z.string().trim().min(1, 'Indicá el peso o la presentación').max(60),
  price: z.coerce.number().min(0, 'El precio no puede ser negativo'),
  cost: nullableNumber.optional().default(null),
  stock: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? null : value),
    z.coerce.number().min(0).nullable()
  ),
  sku: z
    .preprocess((value) => (value === '' || value === null ? undefined : value), z.string().trim().max(60).optional())
    .optional(),
  isActive: z.boolean().optional().default(true),
});

const productSchema = z
  .object({
    name: z.string().trim().min(2, 'Ingresá el nombre del producto').max(180),
    slug: z.string().trim().max(180).optional(),
    shortDescription: z.string().trim().max(300).optional().default(''),
    description: z.string().max(30000).optional().default(''),

    category: nullableObjectId,
    categories: z.array(objectId).max(12, 'Máximo 12 categorías por producto').optional(),
    brand: nullableObjectId,
    tags: z.array(objectId).max(30).optional().default([]),

    species: z.enum(SPECIES).default('otros'),
    stage: z.enum(STAGES).default('todas'),
    breedSize: z.enum(BREED_SIZES).default('todas'),

    images: z.array(imageInputSchema).max(12).optional().default([]),

    type: z.enum(Object.values(PRODUCT_TYPES)),
    price: requiredNumber.optional(),
    offerPrice: nullableNumber.optional().default(null),
    offerStartsAt: nullableDate.optional().default(null),
    offerEndsAt: nullableDate.optional().default(null),
    pricePerKg: requiredNumber.optional(),
    cost: nullableNumber.optional().default(null),
    costPerKg: nullableNumber.optional().default(null),
    saleByKg: z.boolean().optional().default(false),

    stock: z.coerce.number().int().min(0).optional().default(0),
    stockKg: z.coerce.number().min(0).optional().default(0),
    minStock: z.coerce.number().int().min(0).optional().default(3),
    minStockKg: z.coerce.number().min(0).optional().default(2),

    options: z.array(productOptionSchema).max(30).optional().default([]),

    bulkMinKg: nullableNumber.optional().default(null),
    bulkStepKg: nullableNumber.optional().default(null),
    bulkMinAmount: nullableNumber.optional().default(null),

    weightKg: z.coerce.number().min(0).optional().default(0),
    sku: z.preprocess(
      (value) => (value === '' || value === null ? undefined : value),
      z.string().trim().max(60).optional()
    ),

    status: z.enum(PRODUCT_STATUS).default('borrador'),
    isFeatured: z.boolean().optional().default(false),
    subscriptionOnly: z.boolean().optional().default(false),
    order: z.coerce.number().int().min(0).optional().default(0),

    variantGroup: z.string().trim().max(80).optional().default(''),
    relatedProducts: z.array(objectId).max(20).optional().default([]),

    faqs: z.array(faqSchema).max(30).optional().default([]),
    seo: seoSchema.optional().default({}),
  })
  .superRefine((data, context) => {
    const hasOptions = Array.isArray(data.options) && data.options.length > 0;

    if (data.type === PRODUCT_TYPES.UNIT && data.price === undefined && !hasOptions) {
      context.addIssue({
        code: 'custom',
        path: ['price'],
        message: 'El precio es obligatorio para productos por unidad',
      });
    }

    if (data.type === PRODUCT_TYPES.BULK && data.pricePerKg === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['pricePerKg'],
        message: 'El precio por kilo es obligatorio para productos fraccionados',
      });
    }

    if (data.type === PRODUCT_TYPES.UNIT && data.saleByKg && data.pricePerKg === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['pricePerKg'],
        message: 'Indicá el precio por kilo para vender este producto por kilo',
      });
    }

    if (hasOptions) {
      const labels = new Set();
      data.options.forEach((option, index) => {
        const key = formatOptionLabel(option.label).toLowerCase();
        if (labels.has(key)) {
          context.addIssue({
            code: 'custom',
            path: ['options', index, 'label'],
            message: 'Ya cargaste una presentación con ese nombre',
          });
        }
        labels.add(key);
      });
    }

    if (
      data.offerPrice !== null &&
      data.offerPrice !== undefined &&
      data.price !== undefined &&
      data.offerPrice > data.price
    ) {
      context.addIssue({
        code: 'custom',
        path: ['offerPrice'],
        message: 'El precio de oferta no puede ser mayor al precio normal',
      });
    }

    if (data.offerStartsAt && data.offerEndsAt && data.offerStartsAt > data.offerEndsAt) {
      context.addIssue({
        code: 'custom',
        path: ['offerEndsAt'],
        message: 'La fecha de fin debe ser posterior al inicio de la oferta',
      });
    }
  });

const stockUpdateSchema = z
  .object({
    stock: optionalNumber,
    stockKg: optionalNumber,
  })
  .refine((data) => data.stock !== undefined || data.stockKg !== undefined, {
    message: 'Indicá el stock por unidad o por kilo',
  });

const bulkProductActionSchema = z
  .object({
    ids: z.array(objectId).min(1, 'Seleccioná al menos un producto').max(100, 'Máximo 100 productos por vez'),
    action: z.enum([
      'publish',
      'draft',
      'archive',
      'feature',
      'unfeature',
      'delete',
      'setCategory',
      'setBrand',
      'tagAdd',
      'tagRemove',
      'price',
    ]),
    categoryId: nullableObjectId.optional(),
    brandId: nullableObjectId.optional(),
    tagId: objectId.optional(),
    percent: z.coerce.number().min(-90).max(500).optional(),
  })
  .superRefine((data, context) => {
    if (data.action === 'setCategory' && data.categoryId === undefined) {
      context.addIssue({ code: 'custom', path: ['categoryId'], message: 'Elegí una categoría' });
    }
    if (data.action === 'setBrand' && data.brandId === undefined) {
      context.addIssue({ code: 'custom', path: ['brandId'], message: 'Elegí una marca' });
    }
    if ((data.action === 'tagAdd' || data.action === 'tagRemove') && !data.tagId) {
      context.addIssue({ code: 'custom', path: ['tagId'], message: 'Elegí una etiqueta' });
    }
    if (data.action === 'price' && data.percent === undefined) {
      context.addIssue({ code: 'custom', path: ['percent'], message: 'Indicá el porcentaje' });
    }
  });

const kgPriceUpdateSchema = z.object({
  updates: z
    .array(
      z
        .object({
          id: objectId,
          pricePerKg: z.coerce
            .number()
            .finite('Ingresá un precio por kilo válido')
            .min(0, 'El precio no puede ser negativo')
            .max(100000000, 'El precio por kilo es demasiado alto')
            .transform((value) => Math.round(value * 100) / 100)
            .optional(),
          saleByKg: z.boolean().optional(),
        })
        .superRefine((data, context) => {
          if (data.pricePerKg === undefined && data.saleByKg === undefined) {
            context.addIssue({
              code: 'custom',
              message: 'Indicá un precio por kilo o si se vende por kg',
            });
          }
        })
    )
    .min(1, 'Indicá al menos un producto para actualizar')
    .max(500, 'Máximo 500 productos por vez'),
});

const productCategoriesUpdateSchema = z.object({
  updates: z
    .array(
      z.object({
        id: objectId,
        categoryIds: z
          .array(objectId)
          .max(12, 'Máximo 12 categorías por producto')
          .transform((ids) => [...new Set(ids)]),
      })
    )
    .min(1, 'Indicá al menos un producto para actualizar')
    .max(500, 'Máximo 500 productos por vez'),
});

const productOrderingSchema = z.object({
  list: z.enum(['featured', 'offers', 'new', 'catalog']),
  ids: z
    .array(objectId)
    .min(1, 'La lista no puede estar vacía')
    .max(500, 'Máximo 500 productos por lista'),
});

const productGenerationSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre del producto').max(180),
  sku: z.string().trim().max(60).optional().default(''),
  brandName: z.string().trim().max(120).optional().default(''),
  categoryName: z.string().trim().max(120).optional().default(''),
  tags: z.array(z.string().trim().max(80)).max(30).optional().default([]),
  species: z.enum(SPECIES).optional().default('otros'),
  stage: z.enum(STAGES).optional().default('todas'),
  breedSize: z.enum(BREED_SIZES).optional().default('todas'),
  type: z.enum(Object.values(PRODUCT_TYPES)).optional().default('unit'),
  weightKg: z.coerce.number().min(0).optional().default(0),
  currentShortDescription: z.string().trim().max(300).optional().default(''),
  currentDescription: z.string().max(4000).optional().default(''),
  prompt: z.string().trim().max(1000).optional().default(''),
});

module.exports = {
  productSchema,
  productOrderingSchema,
  stockUpdateSchema,
  productGenerationSchema,
  bulkProductActionSchema,
  kgPriceUpdateSchema,
  productCategoriesUpdateSchema,
  imageInputSchema,
};
