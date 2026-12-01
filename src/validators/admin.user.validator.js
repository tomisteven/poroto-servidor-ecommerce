const { z } = require('zod');
const { ROLES } = require('../config/constants');

const passwordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(72)
  .regex(/[a-zA-Z]/, 'Debe incluir una letra')
  .regex(/[0-9]/, 'Debe incluir un número');

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email('Email inválido'),
  password: passwordSchema,
  phone: z.string().trim().max(40).optional().default(''),
  role: z.enum(Object.values(ROLES)).optional().default('customer'),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().toLowerCase().email('Email inválido').optional(),
  password: z.preprocess(
    (value) => (value === '' || value == null ? undefined : value),
    passwordSchema.optional()
  ),
  phone: z.string().trim().max(40).optional(),
  role: z.enum(Object.values(ROLES)).optional(),
  isBlocked: z.boolean().optional(),
  blockedReason: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(2000).optional(),
  dni: z.string().trim().max(20).optional(),
});

module.exports = { createUserSchema, updateUserSchema };
