const { toSlug, uniqueSlug } = require('../src/utils/slug');

describe('slug', () => {
  test('normaliza acentos y espacios', () => {
    expect(toSlug('Alimento para Gatos Ñandú')).toBe('alimento-para-gatos-nandu');
  });

  test('agrega sufijo cuando el slug ya existe', async () => {
    const Model = {
      exists: jest
        .fn()
        .mockResolvedValueOnce({ _id: '1' })
        .mockResolvedValueOnce({ _id: '2' })
        .mockResolvedValueOnce(null),
    };

    await expect(uniqueSlug(Model, 'Oferta')).resolves.toBe('oferta-3');
  });

  test('usa un slug base cuando el valor queda vacío', async () => {
    const Model = { exists: jest.fn().mockResolvedValue(null) };
    await expect(uniqueSlug(Model, '***')).resolves.toBe('item');
  });
});
