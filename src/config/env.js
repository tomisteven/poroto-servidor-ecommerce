const path = require('path');
const { z } = require('zod');

require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

function optionalInt(min, max, fallback) {
  return z.preprocess(
    (value) => (value === '' || value === undefined || value === null ? undefined : value),
    z.coerce.number().int().min(min).max(max).default(fallback)
  );
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  CLIENT_URL: z.string().default('http://localhost:3000'),
  SERVER_PUBLIC_URL: z.string().optional().default(''),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/poroto-petshop'),
  MONGODB_MAX_POOL_SIZE: optionalInt(1, 100, 5),
  MONGODB_MIN_POOL_SIZE: optionalInt(0, 100, 0),
  MONGODB_MAX_IDLE_TIME_MS: optionalInt(1000, 600000, 30000),
  MONGODB_MAX_CONNECTING: optionalInt(1, 10, 2),

  GOOGLE_MERCHANT_ACCOUNT_ID: z.string().optional().default(''),
  GOOGLE_MERCHANT_DATA_SOURCE_ID: z.string().optional().default(''),
  GOOGLE_MERCHANT_DEVELOPER_EMAIL: z.string().optional().default(''),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().optional().default(''),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().optional().default(''),
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: z.string().optional().default(''),
  GOOGLE_MERCHANT_FEED_LABEL: z.string().default('AR'),
  GOOGLE_MERCHANT_CONTENT_LANGUAGE: z.string().default('es'),
  GOOGLE_MERCHANT_CURRENCY: z.string().default('ARS'),
  GOOGLE_MERCHANT_SITE_URL: z.string().url().default('https://porotopetshop.com.ar'),

  JWT_ACCESS_SECRET: z.string().min(16).default('dev-access-secret-change-me-please'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-refresh-secret-change-me-please'),
  JWT_ACCESS_EXPIRES: z.string().default('15m'),
  JWT_REFRESH_EXPIRES: z.string().default('7d'),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().optional().default(''),
  ACCESS_COOKIE_MAX_AGE: z.coerce.number().int().positive().default(15 * 60 * 1000),
  REFRESH_COOKIE_MAX_AGE: z.coerce.number().int().positive().default(7 * 24 * 60 * 60 * 1000),
  ANALYTICS_HASH_SALT: z.string().optional().default(''),
  ANALYTICS_EXCLUDED_IPS: z.string().optional().default(''),
  MARKETING_UNSUBSCRIBE_SECRET: z.string().optional().default(''),

  ADMIN_NAME: z.string().default('Administrador'),
  ADMIN_EMAIL: z.string().email().default('admin@porotopetshop.com'),
  ADMIN_PASSWORD: z.string().min(8).default('Admin1234!'),

  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
  CLOUDINARY_FOLDER: z.string().default('poroto-petshop'),

  MP_ACCESS_TOKEN: z.string().optional().default(''),
  MP_PUBLIC_KEY: z.string().optional().default(''),
  MP_WEBHOOK_SECRET: z.string().optional().default(''),
  MP_NOTIFICATION_URL: z.string().optional().default(''),
  MP_WEBHOOK_URL: z.string().optional().default(''),
  MP_WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(0).max(3600).optional().default(300),
  MP_PREAPPROVAL_BACK_URL: z.string().optional().default(''),

  SUBSCRIPTION_SCHEDULER_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .default('true')
    .transform((value) => value === 'true'),
  SUBSCRIPTION_SCHEDULER_CRON: z.string().optional().default('0 8 * * *'),
  SUBSCRIPTION_SCHEDULER_TIMEZONE: z
    .string()
    .optional()
    .default('America/Argentina/Buenos_Aires'),

  GOOGLE_MAPS_API_KEY: z.string().optional().default(''),
  MAPBOX_ACCESS_TOKEN: z.string().optional().default(''),
  NOMINATIM_USER_AGENT: z.string().default('poroto-petshop/1.0'),

  MAIL_PROVIDER: z.enum(['resend', 'smtp']).default('resend'),
  RESEND_API_KEY: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().optional().default(587),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .default('false')
    .transform((value) => value === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().default('Poroto Petshop <no-reply@porotopetshop.com>'),

  CLIENT_REVALIDATE_URL: z.string().optional().default('http://localhost:3000/api/revalidate'),
  REVALIDATE_SECRET: z.string().optional().default('dev-revalidate-secret'),
  ALLOWED_COUNTRY_CODES: z.string().optional().default('AR'),
  CRON_SECRET: z.string().optional().default(''),
  POS_SYNC_API_KEY: z.string().optional().default(''),

  OPENAI_API_KEY: z.string().optional().default(''),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  OPENAI_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Configuración de entorno inválida:');
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = parsed.data;

if (env.NODE_ENV === 'production') {
  const insecure = [
    ['JWT_ACCESS_SECRET', env.JWT_ACCESS_SECRET],
    ['JWT_REFRESH_SECRET', env.JWT_REFRESH_SECRET],
    ['REVALIDATE_SECRET', env.REVALIDATE_SECRET],
    ['CRON_SECRET', env.CRON_SECRET],
  ].filter(([, value]) => value.startsWith('dev-') || value.startsWith('cambiar-'));

  if (insecure.length > 0) {
    console.warn(
      `[seguridad] Cambiá estos secretos antes de producción: ${insecure
        .map(([name]) => name)
        .join(', ')}`
    );
  }
}

module.exports = env;
