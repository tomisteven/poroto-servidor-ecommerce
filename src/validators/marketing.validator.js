const { z } = require('zod');

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Ingresá un email válido')
  .max(180);

const contactStatusSchema = z.object({
  email: emailSchema,
  status: z.enum(['subscribed', 'unsubscribed', 'none'], {
    message: 'El estado de marketing no es válido',
  }),
  name: z.string().trim().max(120).optional().default(''),
});

const unsubscribeSchema = z.object({
  email: emailSchema,
  token: z.string().trim().min(16, 'El enlace de baja no es válido').max(200),
});

const campaignFlyerSchema = z
  .object({
    url: z
      .string()
      .trim()
      .url('La URL de la imagen no es válida')
      .refine((value) => /^https:\/\//i.test(value), 'La imagen debe usar https'),
    publicId: z.string().trim().max(200).optional().default(''),
    alt: z.string().trim().max(180).optional().default(''),
  })
  .nullable()
  .optional()
  .default(null);

const campaignSchema = z
  .object({
    subject: z.string().trim().min(2, 'Ingresá el asunto').max(150),
    heading: z.string().trim().max(120).optional().default(''),
    body: z.string().trim().max(5000, 'El mensaje es demasiado largo').optional().default(''),
    flyer: campaignFlyerSchema,
    ctaLabel: z.string().trim().max(60).optional().default(''),
    ctaUrl: z.string().trim().max(500).optional().default(''),
  })
  .superRefine((data, context) => {
    if (!data.heading && !data.body && !data.flyer?.url) {
      context.addIssue({
        code: 'custom',
        path: ['body'],
        message: 'Escribí un título, un mensaje o agregá una imagen de flyer.',
      });
    }
    if (Boolean(data.ctaLabel) !== Boolean(data.ctaUrl)) {
      context.addIssue({
        code: 'custom',
        path: ['ctaUrl'],
        message: 'Completá el texto y el link del botón, o dejá ambos vacíos.',
      });
    }
  });

const testCampaignSchema = z.object({
  campaign: campaignSchema,
  testEmail: emailSchema,
});

const sendCampaignSchema = z.object({
  campaign: campaignSchema,
  audience: z.enum(['subscribed', 'buyers']),
  emails: z.array(emailSchema).min(1, 'No hay destinatarios').max(10, 'Máximo 10 destinatarios por lote'),
  acknowledgeConsent: z.boolean().optional().default(false),
});

module.exports = {
  emailSchema,
  contactStatusSchema,
  unsubscribeSchema,
  campaignSchema,
  testCampaignSchema,
  sendCampaignSchema,
};
