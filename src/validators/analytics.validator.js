const { z } = require('zod');

const visitSchema = z.object({
  path: z.string().trim().min(1).max(300),
  referrer: z.string().trim().max(1000).optional().default(''),
  utmSource: z.string().trim().max(80).optional().default(''),
});

const analyticsExclusionSchema = z.object({
  ip: z.string().trim().min(1).max(64),
});

module.exports = { visitSchema, analyticsExclusionSchema };
