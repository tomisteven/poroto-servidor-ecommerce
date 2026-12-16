const { z } = require('zod');
const {
  SPECIES,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_ITEM_MODALITIES,
  SUBSCRIPTION_PLAN_TYPES,
  SUBSCRIPTION_LEVELS,
  SUBSCRIPTION_COMPONENT_CADENCES,
  SUBSCRIPTION_PRICE_MODES,
  SUBSCRIPTION_PAYMENT_METHODS,
} = require('../config/constants');

const objectId = z.string().trim().regex(/^[a-f0-9]{24}$/i, 'ID inválido');

const nullableObjectId = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  objectId.nullable()
);

const optionalString = (max) =>
  z.preprocess(
    (value) => (value == null ? '' : value),
    z.string().trim().max(max).optional().default('')
  );

const nullableDate = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  z.coerce.date().nullable()
);

const imageSchema = z
  .object({
    url: z.string().trim().url('La URL de la imagen no es válida'),
    publicId: z.string().trim().min(1, 'Falta el publicId de la imagen'),
    alt: z.string().trim().min(1, 'El texto alternativo es obligatorio').max(180),
  })
  .passthrough()
  .nullable()
  .optional()
  .default(null);

const seoSchema = z
  .object({
    metaTitle: optionalString(70),
    metaDescription: optionalString(180),
    canonical: optionalString(500),
    noindex: z.boolean().optional().default(false),
  })
  .optional()
  .default({});

const frequencySchema = z
  .array(z.coerce.number().int().min(1).max(52))
  .min(1, 'Elegí al menos una frecuencia')
  .max(12)
  .transform((values) => [...new Set(values)].sort((a, b) => a - b))
  .default([...SUBSCRIPTION_FREQUENCIES]);

const planTemplateItemSchema = z.object({
  slot: optionalString(60),
  label: z.string().trim().min(2, 'Ingresá un nombre para el ítem').max(120),
  product: nullableObjectId.default(null),
  category: nullableObjectId.default(null),
  species: z.enum([...SPECIES, 'todos']).optional().default('todos'),
  modality: z.enum([...SUBSCRIPTION_ITEM_MODALITIES, 'any']).optional().default('any'),
  quantity: z.coerce.number().min(0).optional().default(1),
  minAmount: z.coerce.number().min(0).optional().default(0),
  required: z.boolean().optional().default(true),
  choiceGroup: optionalString(60),
  cadence: z.enum(SUBSCRIPTION_COMPONENT_CADENCES).optional().default('every_delivery'),
  role: z.enum(['base', 'food', 'extra']).optional().default('base'),
  notes: optionalString(300),
});

const planPriceVariantSchema = z.object({
  key: z.string().trim().min(1, 'Indicá una clave para la variante').max(80),
  label: z.string().trim().min(1, 'Indicá el nombre de la variante').max(120),
  product: nullableObjectId.default(null),
  price: z.coerce.number().min(0).optional().default(0),
  foodWeightKg: z.coerce.number().min(0).optional().default(1),
});

const subscriptionPlanSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre del plan').max(120),
  slug: z.string().trim().max(140).optional(),
  description: optionalString(2000),
  type: z.enum(SUBSCRIPTION_PLAN_TYPES).optional().default('esencial'),
  category: nullableObjectId.default(null),
  level: z.enum(SUBSCRIPTION_LEVELS).nullable().optional().default(null),
  templateItems: z.array(planTemplateItemSchema).max(30).optional().default([]),
  frequencies: frequencySchema,
  priceMode: z.enum(SUBSCRIPTION_PRICE_MODES).optional().default('fixed'),
  price: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? 0 : value),
    z.coerce.number().min(0).max(100000000)
  ).optional().default(0),
  priceVariants: z.array(planPriceVariantSchema).max(20).optional().default([]),
  billingPeriod: z.enum(['weekly', 'monthly']).optional().default('monthly'),
  deliveryFrequencyWeeks: z.coerce.number().int().min(1).max(52).optional().default(1),
  allowExtras: z.boolean().optional().default(true),
  applySubscriberDiscount: z.boolean().optional().default(true),
  costEstimate: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? null : value),
    z.coerce.number().min(0).nullable()
  ).optional().default(null),
  freeShipping: z.boolean().optional().default(false),
  includedItems: z
    .array(z.string().trim().min(1, 'Ingresá un ítem incluido').max(160))
    .max(20)
    .optional()
    .default([]),
  discountPercent: z.coerce.number().min(0).max(100).optional().default(0),
  isCustom: z.boolean().optional().default(false),
  image: imageSchema,
  isActive: z.boolean().optional().default(true),
  isFeatured: z.boolean().optional().default(false),
  order: z.coerce.number().int().min(0).optional().default(0),
  benefits: z.array(z.string().trim().max(160)).max(12).optional().default([]),
  seo: seoSchema,
});

const subscriptionSettingsSchema = z.object({
  heroImage: imageSchema,
  subscriberDiscountPercent: z.coerce.number().min(0).max(100).optional().default(5),
  customDiscountPercent: z.coerce.number().min(0).max(100).optional().default(25),
  frequencies: frequencySchema,
  freeShippingRadiusKm: z.coerce.number().min(0).max(200).optional().default(5),
  shippingFee: z.coerce.number().min(0).max(1000000).optional().default(1500),
  shippingCost: z.coerce.number().min(0).max(1000000).optional().default(1500),
  freeShippingMin: z.coerce.number().min(0).max(100000000).optional().default(30000),
  allowGuestSubscriptions: z.boolean().optional().default(true),
  billingLeadDays: z.coerce.number().int().min(0).max(30).optional().default(4),
  priceChangeThresholdPercent: z.coerce.number().min(0).max(100).optional().default(5),
  priceChangeNoticeDays: z.coerce.number().int().min(0).max(60).optional().default(7),
  cutoffHours: z.coerce.number().int().min(0).max(168).optional().default(48),
  dunningRetryCount: z.coerce.number().int().min(0).max(10).optional().default(3),
  dunningIntervalsDays: z
    .array(z.coerce.number().int().min(1).max(60))
    .max(10)
    .optional()
    .default([5, 6, 7]),
  deliveryDays: z.array(z.string().trim().max(40)).max(7).optional().default([]),
  deliveryWindows: z.array(z.string().trim().max(80)).max(10).optional().default([]),
  deliveryZones: z.array(z.string().trim().max(80)).max(50).optional().default([]),
  defaultDeliveryWindow: optionalString(80),
  foundersEnabled: z.boolean().optional().default(true),
  foundersCupo: z.coerce.number().int().min(0).max(10000).optional().default(20),
  foundersBenefit: optionalString(500),
  termsHtml: z.string().max(100000).optional().default(''),
  termsVersion: optionalString(40),
  consentText: optionalString(1000),
  notificationWebhookUrl: z
    .union([z.literal(''), z.string().trim().url('La URL del webhook no es válida')])
    .optional()
    .default(''),
  comingSoon: z.boolean().optional().default(false),
  comingSoonBadge: optionalString(80),
  comingSoonTitle: optionalString(160),
  comingSoonText: optionalString(800),
});

const subscriptionActionSchema = z
  .object({
    action: z.enum([
      'activate',
      'pause',
      'resume',
      'cancel',
      'skip',
      'updateFrequency',
      'reschedule',
    ]),
    pausedUntil: nullableDate.optional(),
    reason: optionalString(1000),
    frequencyWeeks: z.coerce.number().int().min(1).max(52).optional(),
    nextBillingDate: nullableDate.optional(),
    nextDeliveryDate: nullableDate.optional(),
    force: z.boolean().optional().default(true),
  })
  .superRefine((data, context) => {
    if (data.action === 'updateFrequency' && !data.frequencyWeeks) {
      context.addIssue({
        code: 'custom',
        path: ['frequencyWeeks'],
        message: 'Indicá la nueva frecuencia',
      });
    }
    if (data.action === 'reschedule' && !data.nextBillingDate && !data.nextDeliveryDate) {
      context.addIssue({
        code: 'custom',
        path: ['nextBillingDate'],
        message: 'Indicá al menos una fecha nueva',
      });
    }
  });

const petProfileSchema = z.object({
  type: z.enum(SPECIES).optional().default('otros'),
  name: z.string().trim().min(2, 'Ingresá el nombre de la mascota').max(100),
  ageYears: z.coerce.number().min(0).max(40).nullable().optional().default(null),
  weightKg: z.coerce.number().min(0).max(200).nullable().optional().default(null),
  currentBrand: optionalString(120),
  allergies: optionalString(1000),
  restrictions: optionalString(1000),
  birthday: nullableDate.optional().default(null),
  notes: optionalString(1000),
  isActive: z.boolean().optional().default(true),
});

const subscriptionPaymentMethodSchema = z.enum(SUBSCRIPTION_PAYMENT_METHODS);

const subscriptionPaymentMarkSchema = z.object({
  amount: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? undefined : value),
    z.coerce.number().min(0).max(100000000)
  ).optional(),
  note: optionalString(500),
});

const subscriptionCategorySchema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre de la categoría').max(120),
  slug: z.string().trim().max(140).optional(),
  description: optionalString(1000),
  order: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

const subscriptionSeoGenerationSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre del plan').max(120),
  description: optionalString(2000),
  includedItems: z.array(z.string().trim().max(160)).max(20).optional().default([]),
  benefits: z.array(z.string().trim().max(160)).max(12).optional().default([]),
  frequencies: z
    .array(z.coerce.number().int().min(1).max(52))
    .max(12)
    .optional()
    .default([]),
  price: z.coerce.number().min(0).max(100000000).optional().default(0),
  prompt: optionalString(1000),
});

const customSubscriptionItemSchema = z
  .object({
    productId: objectId,
    modality: z.enum(SUBSCRIPTION_ITEM_MODALITIES),
    quantity: z.coerce.number().min(0).optional().default(0),
    amount: z.coerce.number().min(0).optional().default(0),
  })
  .superRefine((item, context) => {
    if (item.modality === 'amount' && item.amount <= 0) {
      context.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'Indicá el monto del producto.',
      });
    }
    if (item.modality !== 'amount' && item.quantity <= 0) {
      context.addIssue({
        code: 'custom',
        path: ['quantity'],
        message: 'Indicá la cantidad o los kilos.',
      });
    }
  });

const customAddressSchema = z.object({
  street: z.string().trim().min(2, 'Ingresá la calle').max(160),
  number: z.string().trim().min(1, 'Ingresá el número').max(20),
  floor: optionalString(40),
  city: z.string().trim().min(2, 'Ingresá la ciudad').max(120),
  province: z.string().trim().min(2, 'Ingresá la provincia').max(120),
  postalCode: z.string().trim().min(2, 'Ingresá el código postal').max(20),
  references: optionalString(300),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

const customSubscriptionSchema = z.object({
  contact: z.object({
    firstName: z.string().trim().min(2, 'Ingresá tu nombre').max(80),
    lastName: optionalString(80),
    email: z
      .union([z.literal(''), z.string().trim().email('El email no es válido')])
      .optional()
      .default(''),
    phone: z.string().trim().min(6, 'Ingresá un celular de contacto').max(40),
    dni: optionalString(20),
  }),
  address: customAddressSchema,
  frequencyWeeks: z.coerce.number().int().min(1).max(52),
  billingCycle: z.enum(['weekly', 'monthly']).optional().default('monthly'),
  preferredDeliveryDay: optionalString(40),
  items: z
    .array(customSubscriptionItemSchema)
    .min(1, 'Agregá al menos un producto')
    .max(30),
  notes: optionalString(1000),
  termsAccepted: z.boolean().refine((value) => value === true, {
    message: 'Tenés que aceptar los términos y condiciones',
  }),
  consentAccepted: z.boolean().refine((value) => value === true, {
    message: 'Tenés que aceptar el guardado de tus datos',
  }),
});

const planExtraSchema = z.object({
  productId: objectId,
  modality: z.enum(SUBSCRIPTION_ITEM_MODALITIES),
  quantity: z.coerce.number().min(0).optional().default(0),
  amount: z.coerce.number().min(0).optional().default(0),
});

const planSubscriptionBaseSchema = z.object({
  variantKey: optionalString(80),
  extras: z.array(planExtraSchema).max(20).optional().default([]),
  selectedChoices: z.record(z.string(), z.string()).optional().default({}),
  paymentMethod: z.enum(SUBSCRIPTION_PAYMENT_METHODS).optional().default('transferencia'),
});

const planSubscriptionQuoteSchema = planSubscriptionBaseSchema.extend({
  address: customAddressSchema.partial().optional().default({}),
});

const planSubscriptionSchema = planSubscriptionBaseSchema.extend({
  contact: customSubscriptionSchema.shape.contact,
  address: customAddressSchema,
  frequencyWeeks: z.coerce.number().int().min(1).max(52),
  billingCycle: z.enum(['weekly', 'monthly']).optional().default('monthly'),
  preferredDeliveryDay: optionalString(40),
  notes: optionalString(1000),
  termsAccepted: z.boolean().refine((value) => value === true, {
    message: 'Tenés que aceptar los términos y condiciones',
  }),
  consentAccepted: z.boolean().refine((value) => value === true, {
    message: 'Tenés que aceptar el guardado de tus datos',
  }),
});

module.exports = {
  subscriptionPlanSchema,
  subscriptionCategorySchema,
  subscriptionSettingsSchema,
  subscriptionActionSchema,
  subscriptionPaymentMarkSchema,
  subscriptionSeoGenerationSchema,
  customSubscriptionSchema,
  planSubscriptionQuoteSchema,
  planSubscriptionSchema,
  petProfileSchema,
  subscriptionPaymentMethodSchema,
  planTemplateItemSchema,
};
