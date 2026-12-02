const { z } = require('zod');

const MEDIA_FOLDERS = ['products', 'banners', 'pages', 'brand', 'blog', 'subscriptions', 'general'];

const tagsSchema = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      return value
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);
    }
    return value;
  },
  z.array(z.string().trim().min(1).max(40)).max(20).default([])
);

const folderSchema = z.enum(MEDIA_FOLDERS).default('general');

const mediaUploadSchema = z.object({
  alt: z.string().trim().max(180).optional().default(''),
  folder: folderSchema,
  tags: tagsSchema,
});

const mediaUpdateSchema = z.object({
  alt: z.string().trim().min(1, 'El texto alternativo es obligatorio').max(180),
  folder: folderSchema,
  tags: tagsSchema,
});

const mediaSignatureSchema = z.object({
  folder: folderSchema,
  resourceType: z.enum(['image', 'video']).optional().default('video'),
});

module.exports = {
  MEDIA_FOLDERS,
  mediaUploadSchema,
  mediaUpdateSchema,
  mediaSignatureSchema,
};
