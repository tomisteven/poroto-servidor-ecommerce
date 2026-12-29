const { themeSettingsSchema } = require('../src/validators/content.validator');
const ThemeSettings = require('../src/models/ThemeSettings');
const {
  normalizeProductDisplay,
  DEFAULT_PRODUCT_DISPLAY,
} = require('../src/services/settings.service');

describe('configuración de tarjetas y columnas de producto', () => {
  test('el validador acepta los 4 modelos y columnas de 2 a 4', () => {
    for (const cardModel of ['classic', 'minimal', 'premium', 'editorial']) {
      const parsed = themeSettingsSchema.safeParse({
        productDisplay: { cardModel, mobileColumns: 2, desktopColumns: 4 },
      });
      expect(parsed.success).toBe(true);
      expect(parsed.data.productDisplay).toEqual({
        cardModel,
        mobileColumns: 2,
        desktopColumns: 4,
      });
    }
  });

  test('el validador rechaza modelos y columnas inválidas', () => {
    expect(
      themeSettingsSchema.safeParse({ productDisplay: { cardModel: 'inventada' } }).success
    ).toBe(false);
    expect(
      themeSettingsSchema.safeParse({ productDisplay: { mobileColumns: 1 } }).success
    ).toBe(false);
    expect(
      themeSettingsSchema.safeParse({ productDisplay: { desktopColumns: 5 } }).success
    ).toBe(false);
  });

  test('normaliza valores faltantes o inválidos con los defaults', () => {
    expect(normalizeProductDisplay(undefined)).toEqual(DEFAULT_PRODUCT_DISPLAY);
    expect(
      normalizeProductDisplay({ cardModel: 'premium', mobileColumns: '3', desktopColumns: 9 })
    ).toEqual({
      cardModel: 'premium',
      mobileColumns: 3,
      desktopColumns: 4,
    });
    expect(normalizeProductDisplay({ cardModel: 'otra', mobileColumns: 1 })).toEqual(
      DEFAULT_PRODUCT_DISPLAY
    );
  });

  test('el modelo ThemeSettings define los valores por defecto', () => {
    expect(ThemeSettings.schema.path('productDisplay.cardModel').options.default).toBe(
      'classic'
    );
    expect(ThemeSettings.schema.path('productDisplay.mobileColumns').options.default).toBe(2);
    expect(ThemeSettings.schema.path('productDisplay.desktopColumns').options.default).toBe(4);
  });
});
