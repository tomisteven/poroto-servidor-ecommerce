const {
  productSchema,
  stockUpdateSchema,
  productGenerationSchema,
} = require('../src/validators/product.validator');

function baseProduct(overrides = {}) {
  return {
    name: 'Alimento Premium 10 kg',
    type: 'unit',
    price: 25000,
    stock: 10,
    ...overrides,
  };
}

describe('validador de productos', () => {
  test('acepta un producto unit válido', () => {
    const result = productSchema.safeParse(baseProduct());
    expect(result.success).toBe(true);
    expect(result.data.status).toBe('borrador');
    expect(result.data.images).toEqual([]);
  });

  test('exige precio para productos unit', () => {
    const result = productSchema.safeParse(baseProduct({ price: undefined }));
    expect(result.success).toBe(false);
    expect(result.error.flatten().fieldErrors.price).toBeDefined();
  });

  test('exige precio por kilo para productos bulk', () => {
    const result = productSchema.safeParse(
      baseProduct({ type: 'bulk', price: undefined, pricePerKg: undefined })
    );
    expect(result.success).toBe(false);
    expect(result.error.flatten().fieldErrors.pricePerKg).toBeDefined();
  });

  test('acepta un producto bulk válido', () => {
    const result = productSchema.safeParse(
      baseProduct({ type: 'bulk', price: undefined, pricePerKg: 4200, stockKg: 20 })
    );
    expect(result.success).toBe(true);
  });

  test('acepta una venta por kilo en producto unitario', () => {
    const result = productSchema.safeParse(
      baseProduct({ saleByKg: true, pricePerKg: 9000, stockKg: 20 })
    );
    expect(result.success).toBe(true);
    expect(result.data.saleByKg).toBe(true);
  });

  test('exige precio por kilo si el producto unitario se vende por kilo', () => {
    const result = productSchema.safeParse(baseProduct({ saleByKg: true }));
    expect(result.success).toBe(false);
    expect(result.error.flatten().fieldErrors.pricePerKg).toBeDefined();
  });

  test('rechaza una oferta mayor al precio normal', () => {
    const result = productSchema.safeParse(baseProduct({ offerPrice: 30000 }));
    expect(result.success).toBe(false);
    expect(result.error.flatten().fieldErrors.offerPrice).toBeDefined();
  });

  test('rechaza un rango de fechas de oferta inválido', () => {
    const result = productSchema.safeParse(
      baseProduct({
        offerPrice: 20000,
        offerStartsAt: '2026-12-31',
        offerEndsAt: '2026-01-01',
      })
    );
    expect(result.success).toBe(false);
    expect(result.error.flatten().fieldErrors.offerEndsAt).toBeDefined();
  });

  test('valida stock por unidad o por kilo', () => {
    expect(stockUpdateSchema.safeParse({ stock: 5 }).success).toBe(true);
    expect(stockUpdateSchema.safeParse({ stockKg: 2.5 }).success).toBe(true);
    expect(stockUpdateSchema.safeParse({}).success).toBe(false);
  });
});

describe('validador de generación de producto con IA', () => {
  test('aplica valores por defecto y acepta contexto del producto', () => {
    const result = productGenerationSchema.safeParse({
      name: 'Alimento Premium 10 kg',
      brandName: 'Marca',
      tags: ['cordero', 'adulto'],
    });
    expect(result.success).toBe(true);
    expect(result.data.type).toBe('unit');
    expect(result.data.species).toBe('otros');
    expect(result.data.tags).toEqual(['cordero', 'adulto']);
  });

  test('exige el nombre del producto', () => {
    const result = productGenerationSchema.safeParse({ name: 'A' });
    expect(result.success).toBe(false);
    expect(result.error.flatten().fieldErrors.name).toBeDefined();
  });
});
