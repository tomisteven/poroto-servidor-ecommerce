const { bannerSchema } = require('../src/validators/content.validator');

function baseBanner(overrides = {}) {
  return {
    name: 'Portada test',
    position: 'hero',
    ...overrides,
  };
}

describe('validador de banners', () => {
  test('acepta una plantilla de portada con textos y beneficios', () => {
    const result = bannerSchema.safeParse(
      baseBanner({
        template: 'editorial',
        title: 'Alimento de calidad',
        titleHighlight: 'para tu mejor amigo',
        subtitle: 'TODO PARA TU MASCOTA',
        badgeText: 'CALIDAD POROTO',
        highlights: [
          { title: 'Envío gratis', text: 'En compras desde $200.000' },
          { title: 'Retiro sin costo', text: 'En Caballito' },
        ],
      })
    );
    expect(result.success).toBe(true);
    expect(result.data.template).toBe('editorial');
    expect(result.data.titleHighlight).toBe('para tu mejor amigo');
    expect(result.data.highlights).toHaveLength(2);
  });

  test('usa la plantilla Onda por defecto', () => {
    const result = bannerSchema.safeParse(baseBanner());
    expect(result.success).toBe(true);
    expect(result.data.template).toBe('onda');
    expect(result.data.highlights).toEqual([]);
  });

  test('acepta las plantillas para PNG sin fondo', () => {
    for (const template of ['animal-onda', 'animal-circulo', 'animal-escenario']) {
      const result = bannerSchema.safeParse(baseBanner({ template }));
      expect(result.success).toBe(true);
      expect(result.data.template).toBe(template);
    }
  });

  test('rechaza una plantilla inexistente', () => {
    const result = bannerSchema.safeParse(baseBanner({ template: 'inventada' }));
    expect(result.success).toBe(false);
  });

  test('permite como máximo 3 beneficios destacados', () => {
    const highlights = Array.from({ length: 4 }, (_, index) => ({
      title: `Beneficio ${index + 1}`,
      text: 'Texto',
    }));
    const result = bannerSchema.safeParse(baseBanner({ highlights }));
    expect(result.success).toBe(false);
  });

  test('acepta la configuración del popup y conserva frecuencia 0 y no descartable', () => {
    const result = bannerSchema.safeParse(
      baseBanner({
        position: 'popup',
        title: 'Ofertas y descuentos',
        popupFrequencyDays: 0,
        isDismissible: false,
      })
    );
    expect(result.success).toBe(true);
    expect(result.data.position).toBe('popup');
    expect(result.data.popupFrequencyDays).toBe(0);
    expect(result.data.isDismissible).toBe(false);

    const withTemplate = bannerSchema.safeParse(
      baseBanner({
        position: 'popup',
        popupTemplate: 'ticket',
        popupOffer: '25% OFF',
        popupOfferNote: 'todos los meses',
      })
    );
    expect(withTemplate.success).toBe(true);
    expect(withTemplate.data.popupTemplate).toBe('ticket');
    expect(withTemplate.data.popupOffer).toBe('25% OFF');
    expect(withTemplate.data.popupOfferNote).toBe('todos los meses');

    const invalidTemplate = bannerSchema.safeParse(
      baseBanner({ position: 'popup', popupTemplate: 'inventada' })
    );
    expect(invalidTemplate.success).toBe(false);

    const negative = bannerSchema.safeParse(
      baseBanner({ position: 'popup', popupFrequencyDays: -1 })
    );
    expect(negative.success).toBe(false);
  });
});
