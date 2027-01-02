const { z } = require('zod');
const {
  BANNER_POSITIONS,
  POPUP_TEMPLATES,
  HOME_SECTION_TYPES,
  CONTENT_STATUS,
} = require('../config/constants');

const optionalString = (max) =>
  z.preprocess((value) => (value == null ? '' : value), z.string().trim().max(max).optional().default(''));

const optionalNumber = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? undefined : value),
  z.coerce.number().optional()
);

const nullableDate = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  z.coerce.date().nullable().optional().default(null)
);

const imageSchema = z
  .object({
    url: z.string().trim().optional().default(''),
    publicId: z.string().trim().min(1),
    alt: z.string().trim().min(1).max(180),
  })
  .passthrough()
  .nullable()
  .optional()
  .default(null);

// Para actualizaciones parciales: si el campo no viene, no debe borrarse.
const optionalImageSchema = z
  .object({
    url: z.string().trim().optional().default(''),
    publicId: z.string().trim().min(1),
    alt: z.string().trim().min(1).max(180),
  })
  .passthrough()
  .nullable()
  .optional();

const videoSchema = z
  .object({
    url: z.string().trim().url('La URL del video no es válida'),
    publicId: z.string().trim().optional().default(''),
    alt: z.string().trim().max(180).optional().default(''),
    format: z.string().trim().optional().default(''),
    duration: z.coerce.number().min(0).optional().default(0),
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

const bannerHighlightSchema = z.object({
  title: optionalString(80),
  text: optionalString(160),
});

const bannerSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá un nombre').max(120),
  position: z.enum(BANNER_POSITIONS),
  template: z
    .enum([
      'onda',
      'bloques',
      'editorial',
      'impacto',
      'animal-onda',
      'animal-circulo',
      'animal-escenario',
    ])
    .optional()
    .default('onda'),
  title: optionalString(180),
  titleHighlight: optionalString(180),
  subtitle: optionalString(240),
  text: optionalString(1000),
  badgeText: optionalString(80),
  highlights: z.array(bannerHighlightSchema).max(3).optional().default([]),
  imageDesktop: imageSchema,
  imageMobile: imageSchema,
  videoDesktop: videoSchema,
  videoMobile: videoSchema,
  titleEffect: z.enum(['none', 'mask', 'scramble']).optional().default('none'),
  maskBackdrop: z
    .enum(['video', 'image', 'color', 'gradient', 'none'])
    .optional()
    .default('video'),
  maskBackdropOpacity: z.coerce.number().min(0).max(100).optional().default(100),
  maskBackdropBlur: z.coerce.number().min(0).max(100).optional().default(24),
  maskBackdropFit: z.enum(['cover', 'contain']).optional().default('cover'),
  maskBackdropColor: optionalString(20),
  maskGradientFrom: optionalString(20),
  maskGradientTo: optionalString(20),
  maskGradientAngle: z.coerce.number().min(0).max(360).optional().default(180),
  maskOverlayOpacity: z.coerce.number().min(0).max(100).optional().default(25),
  maskMediaOpacity: z.coerce.number().min(0).max(100).optional().default(100),
  maskOutlineEnabled: z.boolean().optional().default(true),
  maskOutlineColor: optionalString(20),
  maskOutlineWidth: z.coerce.number().min(0).max(40).optional().default(8),
  darkOverlay: z.boolean().optional().default(true),
  buttonText: optionalString(80),
  buttonColor: optionalString(30),
  link: optionalString(500),
  order: z.coerce.number().int().min(0).optional().default(0),
  rotationSeconds: z.coerce.number().int().min(1).max(60).optional().default(2),
  isActive: z.boolean().optional().default(true),
  startsAt: nullableDate,
  endsAt: nullableDate,
  popupTemplate: z.enum(POPUP_TEMPLATES).optional().default('club'),
  popupOffer: optionalString(80),
  popupOfferNote: optionalString(240),
  popupFrequencyDays: z.coerce.number().int().min(0).optional().default(7),
  isDismissible: z.boolean().optional().default(true),
});

const pageSchema = z.object({
  title: z.string().trim().min(2, 'Ingresá un título').max(180),
  slug: optionalString(180),
  excerpt: optionalString(300),
  content: z.string().max(100000).optional().default(''),
  draftContent: z.string().max(100000).optional().default(''),
  coverImage: imageSchema,
  template: z.enum(['default', 'contact', 'faq', 'legal']).optional().default('default'),
  status: z.enum(CONTENT_STATUS).optional().default('borrador'),
  showInFooter: z.boolean().optional().default(true),
  order: z.coerce.number().int().min(0).optional().default(0),
  publishedAt: nullableDate,
  seo: seoSchema,
});

const postSchema = z.object({
  title: z.string().trim().min(2, 'Ingresá un título').max(200),
  slug: optionalString(200),
  excerpt: optionalString(400),
  content: z.string().max(180000).optional().default(''),
  draftContent: z.string().max(180000).optional().default(''),
  coverImage: imageSchema,
  categories: z.array(z.string().trim().max(80)).max(10).optional().default([]),
  tags: z.array(z.string().trim().max(80)).max(20).optional().default([]),
  author: z.string().trim().regex(/^[a-f0-9]{24}$/i).nullable().optional().default(null),
  status: z.enum(CONTENT_STATUS).optional().default('borrador'),
  publishedAt: nullableDate,
  readingMinutes: z.coerce.number().min(0).optional().default(0),
  seo: seoSchema,
});

const faqSchema = z.object({
  question: z.string().trim().min(3).max(240),
  answer: z.string().trim().min(3).max(4000),
  category: optionalString(80),
  product: z.string().trim().regex(/^[a-f0-9]{24}$/i).nullable().optional().default(null),
  order: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

const menuItemSchema = z.object({
  label: z.string().trim().min(1).max(80),
  url: optionalString(500),
  type: z.enum(['link', 'category', 'page', 'group']).optional().default('link'),
  referenceId: z.string().trim().regex(/^[a-f0-9]{24}$/i).nullable().optional().default(null),
  order: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
  openInNewTab: z.boolean().optional().default(false),
  children: z.array(z.any()).optional().default([]),
});

const menuSchema = z.object({
  name: z.string().trim().min(2).max(80),
  location: z.enum(['header', 'footer', 'quickLinks', 'mobile']),
  items: z.array(menuItemSchema).max(100).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

const redirectPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (value) =>
      !value.startsWith('//') &&
      !value.includes('\\') &&
      !/^[a-z][a-z0-9+.-]*:/i.test(value) &&
      // Espacios y caracteres de control: el parser de URL los elimina y
      // "/\t/evil.com" se convertiría en "//evil.com" (redirección abierta).
      !/[\u0000-\u0020\u007f]/.test(value),
    'Ingresá una ruta interna válida (sin //, \\, espacios ni esquemas como https:).'
  );

const redirectSchema = z.object({
  from: redirectPathSchema,
  to: redirectPathSchema,
  statusCode: z.coerce.number().int().refine((value) => [301, 302].includes(value), 'Usá 301 o 302').optional().default(301),
  isActive: z.boolean().optional().default(true),
});

const homeSectionSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(HOME_SECTION_TYPES),
  isActive: z.boolean().optional().default(true),
  order: z.coerce.number().int().min(0).optional().default(0),
  content: z.record(z.string(), z.any()).optional().default({}),
  draftContent: z.record(z.string(), z.any()).nullable().optional().default(null),
  status: z.enum(CONTENT_STATUS).optional().default('publicado'),
  publishedAt: nullableDate,
});

const couponSchema = z.object({
  code: z.string().trim().min(2).max(40).transform((value) => value.toUpperCase()),
  description: optionalString(300),
  type: z.enum(['percent', 'fixed']),
  value: z.coerce.number().min(0),
  minPurchase: z.coerce.number().min(0).optional().default(0),
  maxUses: z.coerce.number().int().min(0).optional().default(0),
  perUserLimit: z.coerce.number().int().min(0).optional().default(0),
  startsAt: nullableDate,
  endsAt: nullableDate,
  appliesTo: z.enum(['all', 'categories', 'products']).optional().default('all'),
  categories: z.array(z.string().trim().regex(/^[a-f0-9]{24}$/i)).optional().default([]),
  products: z.array(z.string().trim().regex(/^[a-f0-9]{24}$/i)).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

const siteSettingsSchema = z.object({
  business: z.record(z.string(), z.any()).optional(),
  shipping: z.record(z.string(), z.any()).optional(),
  payments: z.record(z.string(), z.any()).optional(),
  checkout: z.record(z.string(), z.any()).optional(),
  bulk: z.record(z.string(), z.any()).optional(),
  emails: z.array(z.record(z.string(), z.any())).optional(),
  seo: z.record(z.string(), z.any()).optional(),
  maintenance: z.record(z.string(), z.any()).optional(),
  whatsapp: z.record(z.string(), z.any()).optional(),
  globalTexts: z.record(z.string(), z.any()).optional(),
  announcements: z.array(z.record(z.string(), z.any())).optional(),
});

const contentGenerationSchema = z
  .object({
    kind: z.enum(['page', 'post']).default('post'),
    title: optionalString(200),
    prompt: optionalString(2000),
    imageUrl: optionalString(2000),
  })
  .refine((data) => data.title || data.prompt, {
    message: 'Escribí un título o instrucciones para generar el contenido.',
    path: ['prompt'],
  });

const themeSettingsSchema = z.object({
  logoLight: optionalImageSchema,
  logoDark: optionalImageSchema,
  favicon: optionalImageSchema,
  ogImage: optionalImageSchema,
  logoHeight: z.coerce.number().min(24).max(96).optional(),
  colors: z.record(z.string(), z.string()).optional(),
  fonts: z.record(z.string(), z.string()).optional(),
  radius: z.record(z.string(), z.string()).optional(),
  buttons: z.record(z.string(), z.any()).optional(),
  cards: z.record(z.string(), z.any()).optional(),
  productDisplay: z
    .object({
      cardModel: z.enum(['classic', 'minimal', 'premium', 'editorial']).optional(),
      mobileColumns: z.coerce.number().int().min(2).max(4).optional(),
      desktopColumns: z.coerce.number().int().min(2).max(4).optional(),
    })
    .optional(),
  animations: z.record(z.string(), z.any()).optional(),
});

module.exports = {
  bannerSchema,
  pageSchema,
  postSchema,
  faqSchema,
  menuSchema,
  redirectSchema,
  homeSectionSchema,
  couponSchema,
  siteSettingsSchema,
  themeSettingsSchema,
  contentGenerationSchema,
  optionalNumber,
};
