const os = require('os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../src/services/revalidate.service', () => ({
  revalidate: jest.fn().mockResolvedValue({ ok: true }),
}));

let mongod;
let ThemeSettings;
let adminContentService;
let settingsService;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-theme-display'), {
    runtimeAdapters: { os },
  });
  ThemeSettings = require('../src/models/ThemeSettings');
  adminContentService = require('../src/services/adminContent.service');
  settingsService = require('../src/services/settings.service');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await ThemeSettings.deleteMany({});
});

describe('tema: tarjetas y columnas de producto', () => {
  test('guarda el modelo y las columnas y los expone en la configuración pública', async () => {
    await adminContentService.updateThemeSettings({
      productDisplay: { cardModel: 'premium', mobileColumns: 3, desktopColumns: 2 },
    });

    const publicSettings = await settingsService.getPublicSettings();
    expect(publicSettings.theme.productDisplay).toEqual({
      cardModel: 'premium',
      mobileColumns: 3,
      desktopColumns: 2,
    });
  });

  test('mantiene la selección anterior si una actualización no envía productDisplay', async () => {
    await adminContentService.updateThemeSettings({
      productDisplay: { cardModel: 'editorial', mobileColumns: 4, desktopColumns: 3 },
    });
    await adminContentService.updateThemeSettings({ logoHeight: 60 });

    const theme = await ThemeSettings.findOne({ key: 'theme' }).lean();
    expect(theme.logoHeight).toBe(60);
    expect(theme.productDisplay).toMatchObject({
      cardModel: 'editorial',
      mobileColumns: 4,
      desktopColumns: 3,
    });
  });

  test('si el tema todavía no tiene productDisplay devuelve los valores por defecto', async () => {
    await ThemeSettings.collection.insertOne({ key: 'theme', colors: {}, radius: {} });
    const publicSettings = await settingsService.getPublicSettings();
    expect(publicSettings.theme.productDisplay).toEqual({
      cardModel: 'classic',
      mobileColumns: 2,
      desktopColumns: 4,
    });
  });
});
