const { z } = require('zod');
const { normalizeDni, normalizePhone } = require('../utils/identity');

const passwordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(72, 'La contraseña no puede superar los 72 caracteres')
  .regex(/[a-zA-Z]/, 'La contraseña debe incluir al menos una letra')
  .regex(/[0-9]/, 'La contraseña debe incluir al menos un número');

const optionalEmailSchema = z
  .union([z.literal(''), z.string().trim().toLowerCase().email('Ingresá un email válido')])
  .optional()
  .default('');

const phoneSchema = ({ withDefault = true } = {}) => {
  const base = z.string().trim().max(30);
  const schema = withDefault ? base.optional().default('') : base.optional();
  return schema.superRefine((value, ctx) => {
    if (!value) return;
    const digits = String(value).replace(/\D/g, '');
    if (digits.length < 8 || normalizePhone(value).length < 8) {
      ctx.addIssue({
        code: 'custom',
        message: 'Ingresá un teléfono válido (ej: 11 2345 6789).',
      });
    }
  });
};

const dniSchema = ({ withDefault = true } = {}) => {
  const base = z.string().trim().max(20);
  const schema = withDefault ? base.optional().default('') : base.optional();
  return schema.superRefine((value, ctx) => {
    if (!value) return;
    const normalized = normalizeDni(value);
    if (normalized.length < 6 || normalized.length > 9) {
      ctx.addIssue({
        code: 'custom',
        message: 'Ingresá un DNI válido (solo números, sin puntos).',
      });
    }
  });
};

const registerSchema = z
  .object({
    name: z.string().trim().min(2, 'Ingresá tu nombre').max(120),
    email: optionalEmailSchema,
    password: passwordSchema,
    phone: phoneSchema(),
    dni: dniSchema(),
  })
  .superRefine((data, ctx) => {
    if (!data.email && !data.phone && !data.dni) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Ingresá tu DNI, teléfono o email para crear tu cuenta.',
      });
    }
  });

const loginSchema = z
  .object({
    identifier: z.string().trim().max(160).optional(),
    email: z.string().trim().max(160).optional(),
    password: z.string().min(1, 'Ingresá tu contraseña').max(72),
  })
  .superRefine((data, ctx) => {
    const raw = String(data.identifier || data.email || '').trim();
    if (!raw) {
      ctx.addIssue({
        code: 'custom',
        path: ['identifier'],
        message: 'Ingresá tu DNI, teléfono o email.',
      });
      return;
    }
    if (raw.includes('@')) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
        ctx.addIssue({
          code: 'custom',
          path: ['identifier'],
          message: 'Ingresá un email válido.',
        });
      }
    } else if (raw.replace(/\D/g, '').length < 6) {
      ctx.addIssue({
        code: 'custom',
        path: ['identifier'],
        message: 'Ingresá un DNI o teléfono válido.',
      });
    }
  });

const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Ingresá un email válido'),
});

const resetPasswordSchema = z.object({
  token: z.string().min(20, 'El token es inválido'),
  password: passwordSchema,
});

module.exports = {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  phoneSchema,
  dniSchema,
  optionalEmailSchema,
};
