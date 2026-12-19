const os = require('os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../src/services/revalidate.service', () => ({
  revalidate: jest.fn().mockResolvedValue({ ok: true }),
}));

const { revalidate } = require('../src/services/revalidate.service');
const { kgPriceUpdateSchema } = require('../src/validators/product.validator');

let mongod;
let Product;
let productService;

function buildProduct(overrides = {}) {
  return new Product({
    name: overrides.name || 'Producto de prueba',
    slug: overrides.slug || `producto-${Math.random().toString(36).slice(2, 10)}`,
    type: 'unit',
    price: 10000,
    status: 'activo',
    ...overrides,
  });
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-kg-prices'), {
    runtimeAdapters: { os },
  });
  Product = require('../src/models/Product');
  productService = require('../src/services/product.service');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  jest.clearAllMocks();
  await Product.deleteMany({});
});

describe('precios por kilo del admin', () => {
  test('lista solo los productos que se venden por kg', async () => {
    await buildProduct({
      name: 'Alimento fraccionado',
      type: 'bulk',
      price: undefined,
      pricePerKg: 4500,
      saleByKg: true,
    }).save();
    await buildProduct({
      name: 'Bolsa con venta por kg',
      type: 'unit',
      price: 56000,
      weightKg: 3,
      pricePerKg: 18667,
      saleByKg: true,
    }).save();
    await buildProduct({
      name: 'Bolsa con venta por kg sin precio',
      type: 'unit',
      price: 41000,
      saleByKg: true,
    }).save();
    await buildProduct({
      name: 'Solo por unidad',
      type: 'unit',
      price: 12000,
      saleByKg: false,
    }).save();
    await buildProduct({
      name: 'Archivado con venta por kg',
      type: 'unit',
      price: 98000,
      pricePerKg: 7000,
      saleByKg: true,
      status: 'archivado',
    }).save();

    const data = await productService.listKgPrices();

    expect(data.items.map((item) => item.name)).not.toContain('Solo por unidad');
    expect(data.items).toHaveLength(4);
    expect(data.summary).toEqual({
      total: 4,
      active: 3,
      enabledKg: 4,
      calculated: 0,
      missingPrice: 1,
    });
    const missing = data.items.find((item) => item.name.includes('sin precio'));
    expect(missing.pricePerKg).toBeNull();
    expect(missing.saleByKg).toBe(true);

    await buildProduct({
      name: 'Bolsa con precio calculado por peso',
      type: 'unit',
      price: 41000,
      weightKg: 10,
      saleByKg: true,
    }).save();
    const withDerived = await productService.listKgPrices();
    const derived = withDerived.items.find((item) => item.name.includes('calculado'));
    expect(derived.pricePerKg).toBeNull();
    expect(derived.derivedPricePerKg).toBe(4100);
    expect(withDerived.summary).toEqual({
      total: 5,
      active: 4,
      enabledKg: 5,
      calculated: 1,
      missingPrice: 1,
    });
  });

  test('actualiza precios por kg y revalida la tienda', async () => {
    const bulk = await buildProduct({
      name: 'Alimento fraccionado',
      slug: 'alimento-fraccionado',
      type: 'bulk',
      price: undefined,
      pricePerKg: 4500,
      saleByKg: true,
    }).save();
    const unit = await buildProduct({
      name: 'Bolsa con venta por kg',
      slug: 'bolsa-venta-kg',
      type: 'unit',
      price: 56000,
      weightKg: 3,
      pricePerKg: 18667,
      saleByKg: true,
    }).save();
    const unitWithoutPrice = await buildProduct({
      name: 'Sin precio por kg',
      slug: 'sin-precio-kg',
      type: 'unit',
      price: 41000,
      saleByKg: true,
    }).save();

    const result = await productService.updateKgPrices({
      updates: [
        { id: bulk._id.toString(), pricePerKg: 5000.555 },
        { id: unit._id.toString(), pricePerKg: 19000 },
        { id: unitWithoutPrice._id.toString(), pricePerKg: 7200 },
      ],
    });

    expect(result.modified).toBe(3);
    expect(result.updated).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: bulk._id.toString(), previousPricePerKg: 4500, pricePerKg: 5000.56 }),
        expect.objectContaining({ id: unit._id.toString(), previousPricePerKg: 18667, pricePerKg: 19000 }),
      ])
    );

    const storedBulk = await Product.findById(bulk._id).lean();
    const storedUnit = await Product.findById(unit._id).lean();
    const storedWithoutPrice = await Product.findById(unitWithoutPrice._id).lean();
    expect(storedBulk.pricePerKg).toBe(5000.56);
    expect(storedUnit.pricePerKg).toBe(19000);
    expect(storedWithoutPrice.pricePerKg).toBe(7200);
    expect(result.summary.missingPrice).toBe(0);

    expect(revalidate).toHaveBeenCalledTimes(1);
    const [tags, paths] = revalidate.mock.calls[0];
    expect(tags).toEqual(
      expect.arrayContaining([
        'products',
        'home',
        'subscriptions',
        'sitemap',
        'product-alimento-fraccionado',
      ])
    );
    expect(paths).toEqual(
      expect.arrayContaining(['/', '/productos', '/suscripcion', '/producto/bolsa-venta-kg'])
    );
  });

  test('permite desactivar y reactivar la venta por kg de productos por unidad', async () => {
    const unit = await buildProduct({
      name: 'Bolsa con venta por kg',
      slug: 'bolsa-venta-kg-toggle',
      type: 'unit',
      price: 56000,
      weightKg: 3,
      pricePerKg: 18667,
      saleByKg: true,
    }).save();
    const calculated = await buildProduct({
      name: 'Bolsa calculada por peso',
      slug: 'bolsa-calculada-toggle',
      type: 'unit',
      price: 41000,
      weightKg: 10,
      saleByKg: true,
    }).save();
    const bulk = await buildProduct({
      name: 'Fraccionado',
      slug: 'fraccionado-toggle',
      type: 'bulk',
      price: undefined,
      pricePerKg: 4500,
      saleByKg: true,
    }).save();

    const disabled = await productService.updateKgPrices({
      updates: [
        { id: unit._id.toString(), saleByKg: false },
        { id: calculated._id.toString(), saleByKg: false },
      ],
    });
    expect(disabled.modified).toBe(2);

    const storedUnit = await Product.findById(unit._id).lean();
    const storedCalculated = await Product.findById(calculated._id).lean();
    expect(storedUnit.saleByKg).toBe(false);
    expect(storedUnit.pricePerKg).toBe(18667);
    expect(storedCalculated.saleByKg).toBe(false);
    expect(storedCalculated.pricePerKg).toBe(4100);

    const disabledUnitItem = disabled.items.find((item) => item.id === unit._id.toString());
    const calculatedItem = disabled.items.find(
      (item) => item.id === calculated._id.toString()
    );
    expect(disabledUnitItem.saleByKg).toBe(false);
    expect(calculatedItem.saleByKg).toBe(false);
    expect(disabled.summary.enabledKg).toBe(1);
    expect(disabled.summary.calculated).toBe(0);

    const enabled = await productService.updateKgPrices({
      updates: [{ id: unit._id.toString(), saleByKg: true }],
    });
    expect(enabled.modified).toBe(1);
    expect((await Product.findById(unit._id).lean()).saleByKg).toBe(true);
    expect(enabled.summary.enabledKg).toBe(2);

    await expect(
      productService.updateKgPrices({
        updates: [{ id: bulk._id.toString(), saleByKg: false }],
      })
    ).rejects.toMatchObject({ code: 'BULK_KG_REQUIRED' });
    expect((await Product.findById(bulk._id).lean()).saleByKg).toBe(true);
  });

  test('rechaza productos que no se venden por kg o inexistentes', async () => {
    const unitOnly = await buildProduct({
      name: 'Solo por unidad',
      type: 'unit',
      price: 12000,
      saleByKg: false,
    }).save();

    await expect(
      productService.updateKgPrices({
        updates: [{ id: unitOnly._id.toString(), pricePerKg: 9500 }],
      })
    ).rejects.toMatchObject({ code: 'INVALID_KG_PRODUCT' });

    await expect(
      productService.updateKgPrices({
        updates: [{ id: new mongoose.Types.ObjectId().toString(), pricePerKg: 9500 }],
      })
    ).rejects.toMatchObject({ code: 'INVALID_KG_PRODUCT' });

    expect((await Product.findById(unitOnly._id).lean()).pricePerKg).toBeUndefined();
    expect(revalidate).not.toHaveBeenCalled();
  });

  test('el validador exige precios válidos y al menos un producto', () => {
    const id = new mongoose.Types.ObjectId().toString();
    expect(kgPriceUpdateSchema.safeParse({ updates: [] }).success).toBe(false);
    expect(
      kgPriceUpdateSchema.safeParse({ updates: [{ id, pricePerKg: -10 }] }).success
    ).toBe(false);
    const parsed = kgPriceUpdateSchema.safeParse({
      updates: [{ id, pricePerKg: '1234.567' }],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data.updates[0].pricePerKg).toBe(1234.57);

    const toggle = kgPriceUpdateSchema.safeParse({
      updates: [{ id, saleByKg: false }],
    });
    expect(toggle.success).toBe(true);
    expect(toggle.data.updates[0].saleByKg).toBe(false);
    expect(kgPriceUpdateSchema.safeParse({ updates: [{ id }] }).success).toBe(false);
  });
});
