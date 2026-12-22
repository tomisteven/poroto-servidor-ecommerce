process.env.CLIENT_REVALIDATE_URL = '';

const os = require('os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Banner = require('../src/models/Banner');
const storefrontService = require('../src/services/storefront.service');
const adminContentService = require('../src/services/adminContent.service');

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-popup-banner'), {
    runtimeAdapters: { os },
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Banner.deleteMany({});
});

describe('banner popup de ofertas', () => {
  test('expone el popup activo con su frecuencia y si se puede cerrar', async () => {
    await Banner.create({
      name: 'Popup ofertas',
      position: 'popup',
      isActive: true,
      title: 'Ofertas y descuentos',
      titleHighlight: 'directo a tu email',
      subtitle: 'Sumate a la lista',
      text: 'Recibí promociones y novedades.',
      badgeText: 'Ofertas',
      buttonText: 'Ver ofertas',
      link: '/ofertas',
      order: 2,
      popupFrequencyDays: 0,
      isDismissible: false,
      popupTemplate: 'ticket',
      popupOffer: '25% OFF',
      popupOfferNote: 'todos los meses.\nEn la caja a medida.',
    });
    await Banner.create({
      name: 'Popup inactivo',
      position: 'popup',
      isActive: false,
    });

    const items = await storefrontService.listBanners('popup');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'Popup ofertas',
      position: 'popup',
      popupTemplate: 'ticket',
      popupOffer: '25% OFF',
      popupOfferNote: 'todos los meses.\nEn la caja a medida.',
      title: 'Ofertas y descuentos',
      titleHighlight: 'directo a tu email',
      subtitle: 'Sumate a la lista',
      text: 'Recibí promociones y novedades.',
      badgeText: 'Ofertas',
      buttonText: 'Ver ofertas',
      link: '/ofertas',
      popupFrequencyDays: 0,
      isDismissible: false,
    });
  });

  test('usa Oferta Club por defecto si el banner no tiene plantilla guardada', async () => {
    await mongoose.connection.db.collection('banners').insertOne({
      name: 'Popup legado',
      position: 'popup',
      isActive: true,
      title: 'Ofertas',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const items = await storefrontService.listBanners('popup');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'Popup legado',
      popupTemplate: 'club',
      popupOffer: '',
      popupOfferNote: '',
    });
  });

  test('mantiene un solo popup activo a la vez', async () => {
    const first = await adminContentService.createBanner({
      name: 'Popup A',
      position: 'popup',
      title: 'Ofertas A',
      isActive: true,
      popupFrequencyDays: 3,
    });
    const second = await adminContentService.createBanner({
      name: 'Popup B',
      position: 'popup',
      title: 'Ofertas B',
      isActive: true,
    });

    let active = await Banner.find({ position: 'popup', isActive: true }).lean();
    expect(active).toHaveLength(1);
    expect(active[0].name).toBe('Popup B');

    await adminContentService.updateBanner(first.id, {
      name: 'Popup A',
      position: 'popup',
      title: 'Ofertas A',
      isActive: true,
      popupFrequencyDays: 5,
    });

    active = await Banner.find({ position: 'popup', isActive: true }).lean();
    expect(active).toHaveLength(1);
    expect(active[0].name).toBe('Popup A');
    expect(active[0].popupFrequencyDays).toBe(5);
    expect(active[0]._id.toString()).toBe(first.id);
    expect(second.name).toBe('Popup B');
  });
});
