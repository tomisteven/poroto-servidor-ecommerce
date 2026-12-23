const mongoose = require('mongoose');
const storefrontService = require('../src/services/storefront.service');

function sampleProduct(overrides = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    name: 'Producto de prueba',
    slug: 'producto-de-prueba',
    shortDescription: '',
    description: '',
    type: 'unit',
    species: 'gato',
    stage: 'adulto',
    breedSize: 'todas',
    price: 15000,
    stock: 4,
    images: [],
    options: [],
    categories: [],
    category: null,
    brand: null,
    tags: [],
    ...overrides,
  };
}

describe('fecha de actualización del precio en productos', () => {
  test('usa la fecha local de Argentina aunque en UTC ya sea el día siguiente', () => {
    const product = storefrontService.serializeProduct(
      sampleProduct(),
      new Date('2026-12-23T02:30:00.000Z')
    );

    expect(product.priceUpdatedDate).toBe('2026-12-22');
  });

  test('durante el día de Argentina informa la fecha de hoy', () => {
    const product = storefrontService.serializeProduct(
      sampleProduct(),
      new Date('2026-12-23T15:00:00.000Z')
    );

    expect(product.priceUpdatedDate).toBe('2026-12-23');
    expect(storefrontService.argentinaDateKey(new Date('2026-01-01T03:00:00.000Z'))).toBe(
      '2026-01-01'
    );
  });

  test('incluye la fecha en productos con oferta y por kilo', () => {
    const offerProduct = storefrontService.serializeProduct(
      sampleProduct({ offerPrice: 12000 }),
      new Date('2026-12-23T15:00:00.000Z')
    );
    const bulkProduct = storefrontService.serializeProduct(
      sampleProduct({ type: 'bulk', price: 0, pricePerKg: 9000, stockKg: 10 }),
      new Date('2026-12-23T15:00:00.000Z')
    );

    expect(offerProduct.onOffer).toBe(true);
    expect(offerProduct.priceUpdatedDate).toBe('2026-12-23');
    expect(bulkProduct.priceUpdatedDate).toBe('2026-12-23');
  });
});
