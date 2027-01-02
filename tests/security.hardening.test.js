const { timingSafeEqualStrings } = require('../src/utils/safeCompare');
const sanitizeRequest = require('../src/middlewares/sanitize');
const { detectImageMime, validateImageUpload } = require('../src/middlewares/validateImageUpload');
const { buildIdentityPairs } = require('../src/services/customerLink.service');
const { sanitizeHomeSectionContent, normalizeRedirect } = require('../src/services/adminContent.service');
const { getNotificationUrl } = require('../src/services/payment.service');
const { redirectSchema } = require('../src/validators/content.validator');

describe('endurecimiento de seguridad', () => {
  test('compara secretos en tiempo constante y rechaza vacíos', () => {
    expect(timingSafeEqualStrings('secreto-super-largo', 'secreto-super-largo')).toBe(true);
    expect(timingSafeEqualStrings('secreto-super-largo', 'secreto-super-largx')).toBe(false);
    expect(timingSafeEqualStrings('corto', 'mucho-mas-largo')).toBe(false);
    expect(timingSafeEqualStrings('', '')).toBe(false);
    expect(timingSafeEqualStrings(undefined, null)).toBe(false);
  });

  test('sanitiza operadores de Mongo y claves de prototype pollution', () => {
    const req = {
      body: JSON.parse(
        '{"ok":"yes","$where":"1","email":{"$ne":null},"a.b":1,"__proto__":{"polluted":true},"constructor":{"x":1},"prototype":{"y":2},"nested":{"keep":2,"bad.key":3}}'
      ),
      query: { q: 'hola', 'x.y': 'z' },
      params: { id: '123' },
    };

    sanitizeRequest(req, {}, () => {});

    expect(req.body).toEqual({ ok: 'yes', email: {}, nested: { keep: 2 } });
    expect(req.query).toEqual({ q: 'hola' });
    expect(req.params).toEqual({ id: '123' });
    expect({}.polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(req.body, '__proto__')).toBe(false);
  });

  test('detecta imágenes por firma binaria y rechaza archivos disfrazados', () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(12)]);
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(8),
    ]);
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(4)]);
    const avif = Buffer.alloc(24);
    avif.writeUInt32BE(24, 0);
    avif.write('ftyp', 4);
    avif.write('avif', 8);
    avif.write('mif1', 12);
    avif.write('avif', 16);
    const heicOnly = Buffer.from(avif);
    heicOnly.write('mif1', 8);
    heicOnly.write('heic', 16);
    const html = Buffer.from('<html><script>alert(1)</script></html>');

    expect(detectImageMime(jpeg)).toBe('image/jpeg');
    expect(detectImageMime(png)).toBe('image/png');
    expect(detectImageMime(webp)).toBe('image/webp');
    expect(detectImageMime(avif)).toBe('image/avif');
    expect(detectImageMime(heicOnly)).toBe('');
    expect(detectImageMime(html)).toBe('');
    expect(detectImageMime(Buffer.alloc(0))).toBe('');

    const next = jest.fn();
    validateImageUpload({ file: { buffer: html } }, {}, next);
    expect(next).toHaveBeenCalledTimes(1);
    const error = next.mock.calls[0][0];
    expect(error.statusCode).toBe(422);
    expect(error.code).toBe('INVALID_FILE_TYPE');

    const okNext = jest.fn();
    const file = { buffer: png };
    validateImageUpload({ file }, {}, okNext);
    expect(okNext).toHaveBeenCalledWith();
    expect(file.detectedMime).toBe('image/png');
  });

  test('exige al menos dos identificadores para reclamar registros invitados', () => {
    expect(buildIdentityPairs('customer.', { email: 'a@example.com' })).toEqual([]);
    expect(buildIdentityPairs('customer.', { phone: '1123456789' })).toEqual([]);
    expect(buildIdentityPairs('customer.', {})).toEqual([]);

    expect(
      buildIdentityPairs('customer.', { email: 'a@example.com', phone: '1123456789' })
    ).toEqual([
      { 'customer.email': 'a@example.com', 'customer.phoneNormalized': '1123456789' },
    ]);

    expect(
      buildIdentityPairs('contact.', {
        email: 'a@example.com',
        phone: '1123456789',
        dni: '38456789',
      })
    ).toHaveLength(3);
  });

  test('sanea el HTML de las secciones de home antes de guardar', () => {
    const content = sanitizeHomeSectionContent({
      title: 'Título <sin tocar>',
      text: '<p>Hola</p><script>alert(1)</script><img src="https://res.cloudinary.com/x.jpg" onerror="alert(1)">',
      link: '/productos',
    });

    expect(content.title).toBe('Título <sin tocar>');
    expect(content.link).toBe('/productos');
    expect(content.text).toContain('<p>Hola</p>');
    expect(content.text).not.toMatch(/<script|onerror|alert/i);
    expect(sanitizeHomeSectionContent(null)).toBeNull();
  });

  test('rechaza redirecciones protocol-relative o con esquemas peligrosos', () => {
    expect(redirectSchema.safeParse({ from: '/viejo', to: '/nuevo' }).success).toBe(true);
    expect(redirectSchema.safeParse({ from: '/viejo', to: 'nuevo' }).success).toBe(true);
    expect(redirectSchema.safeParse({ from: '/viejo', to: '//evil.example' }).success).toBe(false);
    expect(redirectSchema.safeParse({ from: '/viejo', to: 'https://evil.example' }).success).toBe(false);
    expect(redirectSchema.safeParse({ from: '/viejo', to: '/\\evil.example' }).success).toBe(false);
    expect(redirectSchema.safeParse({ from: '/viejo', to: '/\t/evil.example' }).success).toBe(false);
    expect(redirectSchema.safeParse({ from: '/viejo', to: '/con espacio' }).success).toBe(false);
    expect(redirectSchema.safeParse({ from: '/viejo', to: '/nuevo\n' }).success).toBe(true);
    expect(normalizeRedirect('/\t/evil.example')).toBe('/evil.example');
    expect(normalizeRedirect(' /productos ')).toBe('/productos');
  });

  test('arma la URL de webhook sin confiar en un Host arbitrario', () => {
    expect(
      getNotificationUrl(null, {
        webhookUrl: 'https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook',
        publicBase: 'https://ignorado.example',
      })
    ).toBe('https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook');

    expect(
      getNotificationUrl(null, { webhookUrl: '', publicBase: 'https://api.porotopetshop.com.ar/' })
    ).toBe('https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook');

    const req = {
      protocol: 'https',
      get: (header) => (header === 'host' ? 'api.porotopetshop.com.ar' : ''),
    };
    expect(getNotificationUrl(req, { webhookUrl: '', publicBase: '' })).toBe(
      'https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook'
    );

    const badReq = {
      protocol: 'https',
      get: () => 'evil.example/ruta',
    };
    expect(() => getNotificationUrl(badReq, { webhookUrl: '', publicBase: '' })).toThrow(
      'No pudimos determinar la URL de notificación de pagos.'
    );
  });
});
