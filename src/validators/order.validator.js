const { z } = require('zod');
const { ORDER_STATUS, PAYMENT_METHODS, PAYMENT_STATUS } = require('../config/constants');

const optionalString = (max) =>
  z.preprocess((value) => (value == null ? '' : value), z.string().trim().max(max).optional().default(''));

const optionalNumber = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? undefined : value),
  z.coerce.number().optional()
);

const customerEmailSchema = z.preprocess(
  (value) => (value == null ? '' : String(value).trim().toLowerCase()),
  z.union([z.literal(''), z.string().email('Ingresá un email válido')])
);

const customerSchema = z.object({
  firstName: z.string().trim().min(1, 'Ingresá tu nombre').max(80),
  lastName: z.string().trim().min(1, 'Ingresá tu apellido').max(80),
  email: customerEmailSchema,
  phone: z.string().trim().min(6, 'Ingresá un teléfono').max(40),
  dni: optionalString(20),
});

const addressSchema = z.object({
  label: optionalString(40),
  recipient: optionalString(120),
  phone: optionalString(40),
  street: optionalString(160),
  number: optionalString(20),
  floor: optionalString(40),
  city: optionalString(100),
  province: optionalString(100),
  postalCode: optionalString(20),
  references: optionalString(300),
  lat: optionalNumber,
  lng: optionalNumber,
});

const itemSchema = z.object({
  productId: z.string().trim().regex(/^[a-f0-9]{24}$/i, 'Producto inválido'),
  optionId: optionalString(40),
  quantity: optionalNumber,
  kg: optionalNumber,
});

const orderSchema = z.object({
  customer: customerSchema,
  items: z.array(itemSchema).min(1, 'Tu carrito está vacío').max(50),
  deliveryMethod: z.enum(['pickup', 'delivery']),
  shipping: addressSchema.optional().default({}),
  paymentMethod: z.enum(PAYMENT_METHODS),
  mpFlow: z.enum(['checkout', 'card']).optional().default('checkout'),
  couponCode: optionalString(40),
  notes: optionalString(1000),
});

const shippingQuoteSchema = z.object({
  deliveryMethod: z.enum(['pickup', 'delivery']).default('delivery'),
  street: optionalString(160),
  number: optionalString(20),
  city: optionalString(100),
  province: optionalString(100),
  postalCode: optionalString(20),
  lat: optionalNumber,
  lng: optionalNumber,
  subtotal: z.coerce.number().min(0).default(0),
  weightKg: z.coerce.number().min(0).default(0),
});

const couponValidateSchema = z.object({
  code: z.string().trim().min(1, 'Ingresá el código').max(40),
  subtotal: z.coerce.number().min(0),
  items: z
    .array(
      z.object({
        productId: z.string().trim().optional().default(''),
        categoryId: z.string().trim().optional().default(''),
        categoryIds: z
          .array(z.string().trim().max(40))
          .max(12)
          .optional()
          .default([]),
        subtotal: z.coerce.number().min(0),
      })
    )
    .optional()
    .default([]),
});

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá tu nombre').max(120),
  email: z.string().trim().toLowerCase().email('Ingresá un email válido'),
  phone: optionalString(40),
  message: z.string().trim().min(10, 'Escribí tu consulta').max(3000),
});

const newsletterSchema = z.object({
  email: z.string().trim().toLowerCase().email('Ingresá un email válido'),
});

const orderStatusSchema = z.object({
  status: z.enum(ORDER_STATUS).optional(),
  paymentStatus: z.enum(PAYMENT_STATUS).optional(),
  note: optionalString(500),
  internalNotes: optionalString(2000),
});

const cardPaymentSchema = z.object({
  email: customerEmailSchema.optional().default(''),
  payment: z
    .object({
      token: z.string().trim().min(8, 'Token de tarjeta inválido').max(300),
      payment_method_id: z.string().trim().min(2, 'Medio de pago inválido').max(60),
      issuer_id: z
        .union([z.string(), z.number()])
        .optional()
        .nullable()
        .transform((value) => (value == null ? '' : String(value).trim())),
      installments: z.coerce.number().int().min(1).max(36).default(1),
      payer: z
        .object({
          email: z.union([z.literal(''), z.string().trim().email()]).optional().default(''),
          identification: z
            .object({
              type: z.string().trim().max(20).optional().default(''),
              number: z.string().trim().max(30).optional().default(''),
            })
            .optional()
            .default({ type: '', number: '' }),
        })
        .optional()
        .default({ email: '', identification: { type: '', number: '' } }),
    })
    .passthrough(),
});

module.exports = {
  orderSchema,
  shippingQuoteSchema,
  couponValidateSchema,
  contactSchema,
  newsletterSchema,
  orderStatusSchema,
  cardPaymentSchema,
};
