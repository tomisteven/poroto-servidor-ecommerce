const { mediaUploadSchema, mediaUpdateSchema } = require('../src/validators/media.validator');
const { defaultAlt, normalizeImages } = require('../src/services/media.service');
const { folderPath } = require('../src/services/cloudinary.service');

describe('medios', () => {
  test('normaliza tags separados por coma', () => {
    const result = mediaUploadSchema.safeParse({
      folder: 'products',
      tags: 'alimento, perro ,, oferta',
    });

    expect(result.success).toBe(true);
    expect(result.data.tags).toEqual(['alimento', 'perro', 'oferta']);
  });

  test('rechaza folders desconocidos', () => {
    expect(mediaUploadSchema.safeParse({ folder: 'otro' }).success).toBe(false);
  });

  test('exige alt al actualizar', () => {
    expect(mediaUpdateSchema.safeParse({ folder: 'products', alt: '' }).success).toBe(false);
  });

  test('genera un alt legible desde el nombre del archivo', () => {
    expect(defaultAlt('royal-canin_adulto-15kg.jpg')).toBe('royal canin adulto 15kg');
    expect(defaultAlt('')).toBe('Imagen');
  });

  test('deja una sola imagen principal y reordena', () => {
    const images = normalizeImages(
      [
        { publicId: 'a', alt: 'A', order: 2, isPrimary: false },
        { publicId: 'b', alt: 'B', order: 1, isPrimary: true },
        { publicId: 'c', alt: 'C', order: 3, isPrimary: true },
      ],
      [
        { publicId: 'a', url: 'https://a', alt: 'A' },
        { publicId: 'b', url: 'https://b', alt: 'B' },
        { publicId: 'c', url: 'https://c', alt: 'C' },
      ]
    );

    expect(images.map((image) => image.publicId)).toEqual(['b', 'a', 'c']);
    expect(images.filter((image) => image.isPrimary)).toHaveLength(1);
    expect(images[0].isPrimary).toBe(true);
    expect(images.map((image) => image.order)).toEqual([0, 1, 2]);
  });

  test('construye la carpeta de Cloudinary', () => {
    expect(folderPath('products')).toContain('products');
    expect(folderPath('products')).not.toMatch(/^\/|\/$/);
  });
});
