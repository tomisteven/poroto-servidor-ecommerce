const { z } = require('zod');

const passwordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(72, 'La contraseña no puede superar los 72 caracteres')
  .regex(/[a-zA-Z]/, 'La contraseña debe incluir al menos una letra')
  .regex(/[0-9]/, 'La contraseña debe incluir al menos un número');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá tu nombre').max(120),
  email: z.string().trim().toLowerCase().email('Ingresá un email válido'),
  password: passwordSchema,
  phone: z.string().trim().max(30).optional().default(''),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Ingresá un email válido'),
  password: z.string().min(1, 'Ingresá tu contraseña').max(72),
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
};
