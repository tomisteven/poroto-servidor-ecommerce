const {
  categorySchema,
  brandSchema,
  tagSchema,
} = require('../src/validators/taxonomy.validator');

describe('validadores de taxonomía', () => {
  test('acepta una categoría válida', () => {
    const result = categorySchema.safeParse({
      name: 'Alimento para perros',
      parent: '507f1f77bcf86cd799439011',
    });

    expect(result.success).toBe(true);
    expect(result.data.isActive).toBe(true);
    expect(result.data.showInMenu).toBe(true);
  });

  test('rechaza una categoría con nombre corto', () => {
    expect(categorySchema.safeParse({ name: 'A' }).success).toBe(false);
  });

  test('acepta marca con web vacía y rechaza web inválida', () => {
    expect(brandSchema.safeParse({ name: 'Royal Canin', website: '' }).success).toBe(true);
    expect(brandSchema.safeParse({ name: 'Royal Canin', website: 'no-es-url' }).success).toBe(
      false
    );
  });

  test('valida el color hexadecimal de una etiqueta', () => {
    expect(tagSchema.safeParse({ name: 'Oferta', color: '#16a34a' }).success).toBe(true);
    expect(tagSchema.safeParse({ name: 'Oferta', color: 'verde' }).success).toBe(false);
  });
});
