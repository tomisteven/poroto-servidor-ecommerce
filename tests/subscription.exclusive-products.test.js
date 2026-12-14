process.env.NODE_ENV = 'test';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { Product } = require('../src/models');
const { getCustomCatalog } = require('../src/services/customSubscription.service');
const storefrontService = require('../src/services/storefront.service');

jest.setTimeout(120000);

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-exclusive-products-test'), {
    runtimeAdapters: { os: require('os') },
  });
  await Product.init();
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Product.deleteMany({});
});

async function createProduct(overrides = {}) {
  return Product.create({
    name: 'Producto Normal',
    slug: 'producto-normal',
    type: 'unit',
    price: 10000,
    stock: 10,
    status: 'activo',
    ...overrides,
  });
}

describe('productos exclusivos de suscripción', () => {
  test('el catálogo de suscripciones los muestra primero', async () => {
    await createProduct({ name: 'Producto Normal', slug: 'producto-normal' });
    await createProduct({
      name: 'Producto Exclusivo',
      slug: 'producto-exclusivo',
      subscriptionOnly: true,
    });

    const catalog = await getCustomCatalog();
    expect(catalog[0].slug).toBe('producto-exclusivo');
    expect(catalog[0].subscriptionOnly).toBe(true);
    expect(catalog.some((product) => product.slug === 'producto-normal')).toBe(true);
  });

  test('no aparecen en listados, búsqueda ni ficha pública', async () => {
    await createProduct({ name: 'Producto Normal', slug: 'producto-normal' });
    await createProduct({
      name: 'Producto Exclusivo',
      slug: 'producto-exclusivo',
      subscriptionOnly: true,
    });

    const list = await storefrontService.listProducts({ search: 'Producto' });
    expect(list.items.map((product) => product.slug)).toEqual(['producto-normal']);

    const search = await storefrontService.search({ q: 'Producto' });
    expect(search.products.map((product) => product.slug)).toEqual(['producto-normal']);

    await expect(storefrontService.getProductBySlug('producto-exclusivo')).rejects.toThrow();
  });
});
