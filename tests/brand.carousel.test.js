const os = require('os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../src/services/revalidate.service', () => ({
  revalidate: jest.fn().mockResolvedValue({ ok: true }),
}));

const { brandSchema } = require('../src/validators/taxonomy.validator');

let mongod;
let Brand;
let HomeSection;
let taxonomyService;
let storefrontService;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-brand-carousel'), {
    runtimeAdapters: { os },
  });
  Brand = require('../src/models/Brand');
  HomeSection = require('../src/models/HomeSection');
  taxonomyService = require('../src/services/taxonomy.service');
  storefrontService = require('../src/services/storefront.service');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Brand.deleteMany({});
  await HomeSection.deleteMany({});
});

describe('carrusel de marcas del home', () => {
  test('el validador admite hideInHomeCarousel con valor por defecto falso', () => {
    const normal = brandSchema.safeParse({ name: 'Genérica' });
    expect(normal.success).toBe(true);
    expect(normal.data.hideInHomeCarousel).toBe(false);

    const hidden = brandSchema.safeParse({
      name: 'Genérica',
      hideInHomeCarousel: true,
    });
    expect(hidden.success).toBe(true);
    expect(hidden.data.hideInHomeCarousel).toBe(true);
  });

  test('oculta la marca solo en el carrusel del home y mantiene el listado general', async () => {
    const visible = await Brand.create({
      name: 'Marca Visible',
      slug: 'marca-visible',
      isActive: true,
    });
    const hidden = await Brand.create({
      name: 'Genérica',
      slug: 'generica',
      isActive: true,
      hideInHomeCarousel: true,
    });
    await Brand.create({
      name: 'Inactiva',
      slug: 'inactiva',
      isActive: false,
    });
    await HomeSection.create({
      name: 'Marcas',
      type: 'brands',
      content: { title: 'Marcas que trabajamos', text: '' },
      isActive: true,
      status: 'publicado',
      order: 1,
    });

    const allActive = await storefrontService.listBrands();
    expect(allActive.map((brand) => brand.slug).sort()).toEqual([
      'generica',
      'marca-visible',
    ]);
    expect(allActive.find((brand) => brand.slug === 'generica').hideInHomeCarousel).toBe(true);

    const forCarousel = await storefrontService.listBrands({ forHomeCarousel: true });
    expect(forCarousel.map((brand) => brand.slug)).toEqual(['marca-visible']);

    const home = await storefrontService.getHome();
    const brandsSection = home.sections.find((section) => section.type === 'brands');
    expect(brandsSection.data.brands.map((brand) => brand.slug)).toEqual([
      'marca-visible',
    ]);

    // Al editar la marca desde el panel se persiste la preferencia.
    const updated = await taxonomyService.updateBrand(visible._id, {
      name: visible.name,
      slug: visible.slug,
      logo: null,
      description: '',
      website: '',
      order: 0,
      isActive: true,
      hideInHomeCarousel: true,
      seo: {},
    });
    expect(updated.hideInHomeCarousel).toBe(true);

    const homeAfter = await storefrontService.getHome();
    expect(
      homeAfter.sections.find((section) => section.type === 'brands').data.brands
    ).toHaveLength(0);
    expect((await Brand.findById(hidden._id).lean()).hideInHomeCarousel).toBe(true);
  });
});
