const { geocodeAddress, calculateCost } = require('../src/services/shipping.service');

describe('shipping', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('reintenta la geocodificación sin ciudad cuando la consulta completa no devuelve resultados', async () => {
    const queries = [];
    global.fetch = jest.fn(async (url) => {
      queries.push(url.searchParams.get('q'));
      if (queries.length === 1) {
        return { ok: true, json: async () => [] };
      }
      return {
        ok: true,
        json: async () => [
          { lat: '-34.6025', lon: '-58.4554', display_name: 'Avenida Juan Bautista Justo, Buenos Aires' },
        ],
      };
    });

    const result = await geocodeAddress({
      street: 'Av. Juan B. Justo',
      number: '4394',
      city: 'Caballito',
      province: 'CABA',
      postalCode: '1405',
    });

    expect(result).toEqual({
      lat: -34.6025,
      lng: -58.4554,
      label: 'Avenida Juan Bautista Justo, Buenos Aires',
    });
    expect(queries).toHaveLength(2);
    expect(queries[1]).toBe('Av. Juan B. Justo 4394, CABA, 1405');
  });

  test('calcula envío gratis dentro del radio y cobra por distancia fuera del radio', () => {
    const config = {
      freeRadiusKm: 5,
      freeShippingMin: 200000,
      maxDistanceKm: 15,
      baseFee: 1500,
      pricePerKm: 450,
      useTiers: false,
    };
    expect(calculateCost({ config, distanceKm: 3, subtotal: 10000, weightKg: 1 }).cost).toBe(0);
    expect(calculateCost({ config, distanceKm: 10, subtotal: 10000, weightKg: 1 }).cost).toBe(3750);
    expect(calculateCost({ config, distanceKm: 10, subtotal: 200000, weightKg: 1 }).cost).toBe(0);
  });
});
