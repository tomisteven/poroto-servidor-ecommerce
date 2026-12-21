const { z } = require('zod');

const visitSchema = z.object({
  path: z.string().trim().min(1).max(300),
  referrer: z.string().trim().max(1000).optional().default(''),
  utmSource: z.string().trim().max(80).optional().default(''),
});

module.exports = { visitSchema };
