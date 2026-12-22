const { z } = require('zod');

const objectId = z.string().trim().regex(/^[a-f0-9]{24}$/i, 'ID inválido');

const nullableObjectId = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  objectId.nullable()
);

const imageInputSchema = z.object({
  url: z.string().trim().url('La URL de la imagen no es válida'),
  publicId: z.string().trim().min(1, 'Falta el publicId de la imagen'),
  alt: z.string().trim().min(1, 'El texto alternativo es obligatorio').max(180),
  order: z.coerce.number().int().min(0).default(0),
  isPrimary: z.boolean().default(false),
});

const nullableImage = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  imageInputSchema.nullable()
);

const seoSchema = z.object({
  metaTitle: z.string().trim().max(70).optional().default(''),
  metaDescription: z.string().trim().max(180).optional().default(''),
  canonical: z.string().trim().max(500).optional().default(''),
  noindex: z.boolean().optional().default(false),
});

const categorySchema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre de la categoría').max(120),
  slug: z.string().trim().max(140).optional(),
  parent: nullableObjectId,
  description: z.string().trim().max(2000).optional().default(''),
  seoText: z.string().max(20000).optional().default(''),
  image: nullableImage.optional().default(null),
  icon: z.string().trim().max(80).optional().default(''),
  order: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
  showInMenu: z.boolean().optional().default(true),
  seo: seoSchema.optional().default({}),
});

const brandSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre de la marca').max(120),
  slug: z.string().trim().max(140).optional(),
  logo: nullableImage.optional().default(null),
  description: z.string().trim().max(2000).optional().default(''),
  website: z
    .union([z.literal(''), z.string().trim().url('La web de la marca no es válida')])
    .optional()
    .default(''),
  order: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
  hideInHomeCarousel: z.boolean().optional().default(false),
  seo: seoSchema.optional().default({}),
});

const tagSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre de la etiqueta').max(60),
  slug: z.string().trim().max(80).optional(),
  color: z
    .string()
    .trim()
    .regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, 'Usá un color hexadecimal, por ejemplo #fcaf31')
    .optional()
    .default('#fcaf31'),
  isActive: z.boolean().optional().default(true),
});

module.exports = {
  categorySchema,
  brandSchema,
  tagSchema,
};
