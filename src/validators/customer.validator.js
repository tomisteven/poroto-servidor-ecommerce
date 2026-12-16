const { z } = require('zod');
const {
  phoneSchema,
  dniSchema,
} = require('./auth.validator');

const passwordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(72, 'La contraseña no puede superar los 72 caracteres')
  .regex(/[a-zA-Z]/, 'La contraseña debe incluir al menos una letra')
  .regex(/[0-9]/, 'La contraseña debe incluir al menos un número');

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá tu nombre').max(120),
  email: z
    .union([z.literal(''), z.string().trim().toLowerCase().email('Ingresá un email válido')])
    .optional(),
  phone: phoneSchema({ withDefault: false }),
  dni: dniSchema({ withDefault: false }),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Ingresá tu contraseña actual').max(72),
  newPassword: passwordSchema,
});

const addressSchema = z.object({
  label: z.string().trim().max(60).optional().default('Casa'),
  recipient: z.string().trim().max(120).optional().default(''),
  phone: z.string().trim().max(30).optional().default(''),
  street: z.string().trim().min(1, 'Ingresá la calle').max(120),
  number: z.string().trim().min(1, 'Ingresá el número').max(20),
  floor: z.string().trim().max(40).optional().default(''),
  city: z.string().trim().min(1, 'Ingresá la ciudad').max(80),
  province: z.string().trim().min(1, 'Ingresá la provincia').max(80),
  postalCode: z.string().trim().min(1, 'Ingresá el código postal').max(12),
  references: z.string().trim().max(300).optional().default(''),
  lat: z.number().min(-90).max(90).nullable().optional().default(null),
  lng: z.number().min(-180).max(180).nullable().optional().default(null),
  isDefault: z.boolean().optional().default(false),
});

module.exports = {
  profileSchema,
  changePasswordSchema,
  addressSchema,
};
