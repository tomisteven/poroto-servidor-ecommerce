const SiteSettings = require('../models/SiteSettings');
const AppError = require('../utils/AppError');
const env = require('../config/env');

const EARTH_RADIUS_KM = 6371;

function roundMoney(value) {
  return Math.max(Math.round(Number(value) || 0), 0);
}

function toRadians(value) {
  return (Number(value) * Math.PI) / 180;
}

function haversineKm(origin, destination) {
  if (!origin || !destination) return null;
  const lat1 = Number(origin.lat);
  const lng1 = Number(origin.lng);
  const lat2 = Number(destination.lat);
  const lng2 = Number(destination.lng);
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;

  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;

  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function getShippingConfig() {
  const settings = await SiteSettings.findOne({ key: 'site' }).lean();
  return settings?.shipping || {};
}

async function searchNominatimQuery(query) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');
  url.searchParams.set('countrycodes', 'ar');
  url.searchParams.set('q', query);

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': env.NOMINATIM_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) return null;
    const results = await response.json();
    const first = Array.isArray(results) ? results[0] : null;
    if (!first) return null;
    return { lat: Number(first.lat), lng: Number(first.lon), label: first.display_name || '' };
  } catch (error) {
    return null;
  }
}

async function geocodeAddress(address) {
  const streetLine = [address?.street, address?.number].filter(Boolean).join(' ');
  const city = address?.city;
  const province = address?.province;
  const postalCode = address?.postalCode;

  const queries = [
    [streetLine, city, province, postalCode],
    [streetLine, province, postalCode],
    [streetLine, city, province],
  ]
    .map((parts) => parts.filter(Boolean).join(', '))
    .filter((query, index, list) => query && list.indexOf(query) === index);

  if (!queries.length) return null;

  for (let index = 0; index < queries.length; index += 1) {
    if (index > 0) {
      // Nominatim permite como máximo una consulta por segundo.
      await new Promise((resolve) => setTimeout(resolve, 1050));
    }
    const result = await searchNominatimQuery(queries[index]);
    if (result) return result;
  }

  return null;
}

function pickAddressPart(address, keys) {
  for (const key of keys) {
    const value = address?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

async function reverseGeocode(input = {}) {
  const lat = Number(input.lat);
  const lng = Number(input.lng);

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new AppError('Las coordenadas no son válidas.', 422, 'INVALID_COORDINATES');
  }

  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lng));
  url.searchParams.set('zoom', '18');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('accept-language', 'es');

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': env.NOMINATIM_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new AppError(
        'No pudimos obtener la dirección de esa ubicación.',
        422,
        'REVERSE_GEOCODE_FAILED'
      );
    }

    const result = await response.json();
    const address = result?.address || {};
    const street = pickAddressPart(address, [
      'road',
      'pedestrian',
      'footway',
      'path',
      'residential',
      'cycleway',
    ]);

    if (!result || !result.display_name) {
      throw new AppError(
        'No pudimos obtener la dirección de esa ubicación.',
        422,
        'REVERSE_GEOCODE_FAILED'
      );
    }

    return {
      lat,
      lng,
      street,
      number: address.house_number || '',
      city: pickAddressPart(address, [
        'city',
        'town',
        'village',
        'municipality',
        'county',
        'suburb',
        'neighbourhood',
      ]),
      province: pickAddressPart(address, ['state', 'region', 'state_district']),
      postalCode: address.postcode || '',
      displayName: result.display_name,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      'No pudimos obtener la dirección de esa ubicación.',
      422,
      'REVERSE_GEOCODE_FAILED'
    );
  }
}

function findZone(zones, postalCode) {
  if (!postalCode) return null;
  const normalized = String(postalCode).replace(/\s+/g, '').toUpperCase();
  return (zones || []).find(
    (zone) =>
      zone.isActive !== false &&
      (zone.postalCodes || []).some(
        (code) => String(code).replace(/\s+/g, '').toUpperCase() === normalized
      )
  );
}

function calculateCost({ config, distanceKm, subtotal, weightKg, zone }) {
  const freeRadiusKm = Number(config.freeRadiusKm) || 0;
  const freeShippingMin = Number(config.freeShippingMin) || 0;

  if (freeShippingMin > 0 && subtotal >= freeShippingMin) {
    return { cost: 0, freeShippingApplied: true, zoneLabel: zone?.name || '' };
  }

  if (zone) {
    return { cost: roundMoney(zone.price), freeShippingApplied: false, zoneLabel: zone.name || '' };
  }

  if (distanceKm <= freeRadiusKm) {
    return { cost: 0, freeShippingApplied: true, zoneLabel: '' };
  }

  let base = 0;

  if (config.useTiers && Array.isArray(config.tiers) && config.tiers.length > 0) {
    const tier = [...config.tiers]
      .sort((a, b) => a.fromKm - b.fromKm)
      .find((item) => distanceKm >= item.fromKm && distanceKm <= item.toKm);
    base = tier ? Number(tier.price) || 0 : 0;
  } else {
    base =
      (Number(config.baseFee) || 0) +
      (Number(config.pricePerKm) || 0) * Math.max(distanceKm - freeRadiusKm, 0);
  }

  const weightSurcharge = (Number(config.weightSurchargePerKg) || 0) * (Number(weightKg) || 0);

  return {
    cost: roundMoney(base + weightSurcharge),
    freeShippingApplied: false,
    zoneLabel: '',
  };
}

async function quoteShipping(input = {}) {
  const config = await getShippingConfig();
  const deliveryMethod = input.deliveryMethod === 'pickup' ? 'pickup' : 'delivery';

  if (deliveryMethod === 'pickup') {
    if (config.pickupEnabled === false) {
      throw new AppError('El retiro en el local no está disponible.', 422, 'PICKUP_DISABLED');
    }
    return {
      deliveryMethod,
      distanceKm: null,
      cost: 0,
      freeShippingApplied: true,
      zoneLabel: '',
      estimatedDeliveryText: 'Te avisamos cuando el pedido esté listo para retirar.',
      origin: { lat: config.originLat, lng: config.originLng },
    };
  }

  if (config.deliveryEnabled === false) {
    throw new AppError('El envío a domicilio no está disponible.', 422, 'DELIVERY_DISABLED');
  }

  const zone = findZone(config.zones, input.postalCode);
  let distanceKm = Number(input.distanceKm);
  let coordinates = null;

  if (Number.isFinite(input.lat) && Number.isFinite(input.lng)) {
    coordinates = { lat: Number(input.lat), lng: Number(input.lng) };
  } else if (!zone) {
    coordinates = await geocodeAddress(input.address || input);
  }

  if (coordinates) {
    const origin = { lat: config.originLat, lng: config.originLng };
    const calculated = haversineKm(origin, coordinates);
    if (calculated != null) distanceKm = calculated;
  }

  if (!Number.isFinite(distanceKm) && !zone) {
    throw new AppError(
      'No pudimos calcular la distancia. Indicá una dirección válida o elegí retiro en el local.',
      422,
      'SHIPPING_REQUIRES_ADDRESS'
    );
  }

  const maxDistanceKm = Number(config.maxDistanceKm) || 0;
  if (!zone && maxDistanceKm > 0 && distanceKm > maxDistanceKm) {
    throw new AppError(
      config.outOfCoverageMessage || 'No llegamos a esa zona.',
      422,
      'OUT_OF_COVERAGE',
      { distanceKm, maxDistanceKm }
    );
  }

  const roundedDistance = Number.isFinite(distanceKm) ? Math.round(distanceKm * 10) / 10 : null;
  const result = calculateCost({
    config,
    distanceKm: roundedDistance || 0,
    subtotal: Number(input.subtotal) || 0,
    weightKg: Number(input.weightKg) || 0,
    zone,
  });

  return {
    deliveryMethod,
    distanceKm: roundedDistance,
    cost: result.cost,
    freeShippingApplied: result.freeShippingApplied,
    zoneLabel: result.zoneLabel,
    estimatedDeliveryText: config.estimatedDeliveryText || '',
    outOfCoverageMessage: config.outOfCoverageMessage || '',
    origin: { lat: config.originLat, lng: config.originLng },
    destination: coordinates,
  };
}

module.exports = {
  quoteShipping,
  reverseGeocode,
  getShippingConfig,
  geocodeAddress,
  haversineKm,
  calculateCost,
  roundMoney,
};
