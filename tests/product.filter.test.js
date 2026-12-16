const { buildFilter } = require('../src/services/product.service');

describe('filtros de contenido de productos', () => {
  test('arma los filtros de productos sin imagen o descripción', () => {
    expect(buildFilter({ content: 'missing-image' }).$and).toEqual([
      { 'images.0': { $exists: false } },
    ]);

    const withStatus = buildFilter({ content: 'missing-any', status: 'activo' });
    expect(withStatus.status).toBe('activo');
    expect(withStatus.$and[0].$or).toHaveLength(2);

    const both = buildFilter({ content: 'missing-both' });
    expect(both.$and[0].$and).toHaveLength(2);

    const description = buildFilter({ content: 'missing-description' });
    expect(description.$and[0].$expr).toBeTruthy();

    expect(buildFilter({ content: '' }).$and).toBeUndefined();
    expect(buildFilter({ content: 'otro' }).$and).toBeUndefined();
  });
});
