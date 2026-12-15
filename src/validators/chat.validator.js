const { z } = require('zod');

const chatHistoryItemSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z
    .string()
    .trim()
    .min(1, 'El mensaje del historial está vacío')
    .max(1500, 'El mensaje del historial es demasiado largo'),
});

const chatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Escribí tu consulta')
    .max(800, 'Tu consulta es demasiado larga'),
  history: z
    .array(chatHistoryItemSchema)
    .max(12, 'El historial es demasiado largo')
    .optional()
    .default([]),
});

module.exports = { chatSchema, chatHistoryItemSchema };
