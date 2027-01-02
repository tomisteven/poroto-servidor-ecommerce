const { posProductSchema, posBatchSchema } = require('../src/validators/pos.sync.validator');

const validProduct = {
  sku: 'SKU-1',
  nombre: 'Alimento de prueba 10 kg',
  precioVenta: 25000,
};

describe('validación de sincronización POS', () => {
  test('acepta un producto válido y completa los valores por defecto', () => {
    const result = posProductSchema.safeParse(validProduct);
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      sku: 'SKU-1',
      nombre: 'Alimento de prueba 10 kg',
      descripcion: '',
      stock: 0,
      activo: true,
      mostrarEnCatalogo: true,
      categoria: '',
    });
  });

  test('rechaza campos vacíos, precios inválidos y textos demasiado largos', () => {
    expect(posProductSchema.safeParse({ ...validProduct, sku: '   ' }).success).toBe(false);
    expect(posProductSchema.safeParse({ ...validProduct, nombre: '' }).success).toBe(false);
    expect(posProductSchema.safeParse({ ...validProduct, precioVenta: 0 }).success).toBe(false);
    expect(posProductSchema.safeParse({ ...validProduct, stock: -1 }).success).toBe(false);
    expect(posProductSchema.safeParse({ ...validProduct, nombre: 'x'.repeat(161) }).success).toBe(false);
    expect(posProductSchema.safeParse({ ...validProduct, descripcion: 'x'.repeat(5001) }).success).toBe(false);
    expect(posProductSchema.safeParse({ ...validProduct, categoria: 'x'.repeat(121) }).success).toBe(false);
  });

  test('solo admite imágenes http o https', () => {
    expect(
      posProductSchema.safeParse({ ...validProduct, imagen: 'https://cdn.example.com/foto.webp' }).success
    ).toBe(true);
    expect(posProductSchema.safeParse({ ...validProduct, imagen: '' }).success).toBe(true);
    expect(
      posProductSchema.safeParse({ ...validProduct, imagen: 'javascript:alert(1)' }).success
    ).toBe(false);
    expect(
      posProductSchema.safeParse({ ...validProduct, imagen: 'ftp://example.com/foto.jpg' }).success
    ).toBe(false);
    expect(posProductSchema.safeParse({ ...validProduct, imagen: 'no-es-url' }).success).toBe(false);
  });

  test('valida el lote completo de productos', () => {
    expect(posBatchSchema.safeParse({ products: [validProduct] }).success).toBe(true);
    expect(posBatchSchema.safeParse({ products: [] }).success).toBe(false);
    expect(posBatchSchema.safeParse({}).success).toBe(false);
    expect(posBatchSchema.safeParse({ products: [validProduct, { sku: 'X' }] }).success).toBe(false);
    const tooMany = Array.from({ length: 501 }, (_, index) => ({
      ...validProduct,
      sku: `SKU-${index}`,
    }));
    expect(posBatchSchema.safeParse({ products: tooMany }).success).toBe(false);
  });
});
