const os = require('os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../src/services/revalidate.service', () => ({
  revalidate: jest.fn().mockResolvedValue({ ok: true }),
}));

let mongod;
let Category;
let Product;
let productService;
let storefrontService;
let taxonomyService;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-product-categories'), {
    runtimeAdapters: { os },
  });
  Category = require('../src/models/Category');
  Product = require('../src/models/Product');
  productService = require('../src/services/product.service');
  storefrontService = require('../src/services/storefront.service');
  taxonomyService = require('../src/services/taxonomy.service');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Product.deleteMany({});
  await Category.deleteMany({});
});

async function createCategory(name, slug, extra = {}) {
  return Category.create({ name, slug, ...extra });
}

function buildProduct(overrides = {}) {
  return Product.create({
    name: 'Producto de prueba',
    slug: `producto-${Math.random().toString(16).slice(2, 10)}`,
    type: 'unit',
    price: 1000,
    stock: 5,
    status: 'activo',
    ...overrides,
  });
}

describe('productos con múltiples categorías', () => {
  test('normaliza categories y mantiene category como la principal', async () => {
    const perros = await createCategory('Perros', 'perros');
    const snack = await createCategory('Snack', 'snack');

    const legacy = await buildProduct({
      name: 'Legacy',
      category: perros._id,
    });
    expect(legacy.categories.map(String)).toEqual([String(perros._id)]);
    expect(String(legacy.category)).toBe(String(perros._id));

    const multiple = await buildProduct({
      name: 'Múltiple',
      categories: [snack._id, perros._id],
    });
    expect(multiple.categories.map(String)).toEqual([
      String(snack._id),
      String(perros._id),
    ]);
    expect(String(multiple.category)).toBe(String(snack._id));
  });

  test('permite asignar categorías en lote y valida categorías inexistentes', async () => {
    const perros = await createCategory('Perros', 'perros');
    const snack = await createCategory('Snack', 'snack');
    const ofertas = await createCategory('Ofertas', 'ofertas');

    const p1 = await buildProduct({ name: 'Uno', category: perros._id });
    const p2 = await buildProduct({ name: 'Dos' });
    await buildProduct({ name: 'Tres', category: perros._id });

    const listing = await productService.listProductCategories();
    expect(listing.categories).toHaveLength(3);
    expect(listing.summary).toMatchObject({
      total: 3,
      withoutCategory: 1,
      multiple: 0,
    });
    expect(listing.items.find((item) => item.id === p2.id).categoryIds).toEqual([]);

    const result = await productService.updateProductCategories({
      updates: [
        { id: p1.id, categoryIds: [ofertas._id.toString(), perros._id.toString()] },
        { id: p2.id, categoryIds: [snack._id.toString()] },
      ],
    });
    expect(result.modified).toBe(2);
    expect(result.summary).toMatchObject({
      withoutCategory: 0,
      multiple: 1,
    });

    const updated = await Product.findById(p1._id).lean();
    expect(updated.categories.map(String)).toEqual([
      String(ofertas._id),
      String(perros._id),
    ]);
    expect(String(updated.category)).toBe(String(ofertas._id));

    await expect(
      productService.updateProductCategories({
        updates: [
          {
            id: p1.id,
            categoryIds: [new mongoose.Types.ObjectId().toString()],
          },
        ],
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'INVALID_CATEGORY' });
  });

  test('crear y editar producto acepta varias categorías y la primera es la principal', async () => {
    const perros = await createCategory('Perros', 'perros');
    const snack = await createCategory('Snack', 'snack');

    const created = await productService.createProduct({
      name: 'Alimento mixto',
      slug: 'alimento-mixto',
      description: '',
      shortDescription: '',
      categories: [snack._id.toString(), perros._id.toString()],
      category: perros._id.toString(),
      type: 'unit',
      price: 2500,
      stock: 4,
      status: 'activo',
      images: [],
      tags: [],
      relatedProducts: [],
      saleByKg: false,
    });

    expect(created.categories.map((category) => category.id)).toEqual([
      String(snack._id),
      String(perros._id),
    ]);
    expect(created.category.id).toBe(String(snack._id));

    const updated = await productService.updateProduct(created.id, {
      name: 'Alimento mixto',
      description: '',
      shortDescription: '',
      categories: [perros._id.toString()],
      category: null,
      type: 'unit',
      price: 2500,
      stock: 4,
      status: 'activo',
      images: [],
      tags: [],
      relatedProducts: [],
      saleByKg: false,
    });
    expect(updated.categories.map((category) => category.id)).toEqual([
      String(perros._id),
    ]);
    expect(updated.category.id).toBe(String(perros._id));
  });

  test('la tienda filtra, cuenta y serializa productos en todas sus categorías', async () => {
    const perros = await createCategory('Perros', 'perros');
    const snack = await createCategory('Snack', 'snack');

    const p1 = await buildProduct({
      name: 'Snack para perros',
      slug: 'snack-para-perros',
      categories: [perros._id, snack._id],
      category: perros._id,
      images: [
        {
          url: 'https://res.cloudinary.com/demo/image/upload/snack.jpg',
          publicId: 'snack',
          alt: 'Snack',
          isPrimary: true,
        },
      ],
    });
    const p2 = await buildProduct({
      name: 'Snack legado',
      slug: 'snack-legado',
      category: snack._id,
    });
    // Simula un producto viejo donde sólo existía el campo category.
    await Product.collection.updateOne({ _id: p2._id }, { $unset: { categories: 1 } });

    const listPerros = await storefrontService.listProducts({ category: 'perros' });
    expect(listPerros.items.map((item) => item.slug)).toEqual(['snack-para-perros']);

    const listSnack = await storefrontService.listProducts({ category: 'snack' });
    expect(listSnack.items.map((item) => item.slug).sort()).toEqual([
      'snack-legado',
      'snack-para-perros',
    ]);

    const detail = await storefrontService.getProductBySlug(p1.slug);
    expect(detail.product.category.slug).toBe('perros');
    expect(detail.product.categories.map((category) => category.slug)).toEqual([
      'perros',
      'snack',
    ]);

    await createCategory('Vacía', 'vacia');
    const tree = await storefrontService.getCategoryTree();
    const bySlug = new Map(tree.map((category) => [category.slug, category]));
    expect(bySlug.get('perros').productCount).toBe(1);
    expect(bySlug.get('snack').productCount).toBe(2);
    expect(bySlug.has('vacia')).toBe(false);

    const redirects = await storefrontService.listRedirects();
    expect(redirects).toContainEqual({ from: '/vacia', to: '/productos', statusCode: 301 });

    const snackPage = await storefrontService.getCategoryBySlug('snack');
    expect(snackPage.category.productCount).toBe(2);

    const sitemap = await storefrontService.getSitemapData();
    expect(sitemap.categories.map((category) => category.slug).sort()).toEqual([
      'perros',
      'snack',
    ]);

    const adminCats = await taxonomyService.listCategories();
    const adminBySlug = new Map(adminCats.items.map((category) => [category.slug, category]));
    expect(adminBySlug.get('perros').productCount).toBe(1);
    expect(adminBySlug.get('snack').productCount).toBe(2);

    const singleCat = await taxonomyService.getCategory(perros._id);
    expect(singleCat.productCount).toBe(1);
    await expect(taxonomyService.deleteCategory(perros._id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CATEGORY_IN_USE',
    });
  });
});
