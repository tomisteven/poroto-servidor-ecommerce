const {
  normalizeEmail,
  normalizeDni,
  normalizePhone,
  matchesCustomerIdentity,
} = require('../src/utils/identity');

describe('identidad de clientes', () => {
  test('normaliza DNI con puntos y espacios', () => {
    expect(normalizeDni(' 38.456.789 ')).toBe('38456789');
    expect(normalizeDni('0030.111.222')).toBe('30111222');
    expect(normalizeDni('')).toBe('');
  });

  test('normaliza teléfonos argentinos en distintos formatos', () => {
    expect(normalizePhone('11 2345 6789')).toBe('1123456789');
    expect(normalizePhone('+54 9 11 2345-6789')).toBe('1123456789');
    expect(normalizePhone('011 15 2345 6789')).toBe('1123456789');
    expect(normalizePhone('15 2345 6789')).toBe('1123456789');
    expect(normalizePhone('221 15 555 5555')).toBe('2215555555');
    expect(normalizePhone('54 221 555 5555')).toBe('2215555555');
    expect(normalizePhone('')).toBe('');
  });

  test('normaliza emails', () => {
    expect(normalizeEmail('  Cliente@Ejemplo.COM ')).toBe('cliente@ejemplo.com');
    expect(normalizeEmail(undefined)).toBe('');
  });

  test('empareja cliente con usuario por email, DNI o teléfono normalizado', () => {
    const user = {
      email: 'cliente@ejemplo.com',
      dni: '38.456.789',
      phone: '11 2345-6789',
    };

    expect(matchesCustomerIdentity({ email: 'CLIENTE@ejemplo.com' }, user)).toBe(true);
    expect(matchesCustomerIdentity({ phone: '+54 9 11 2345 6789' }, user)).toBe(true);
    expect(matchesCustomerIdentity({ dni: '38456789' }, user)).toBe(true);
    expect(matchesCustomerIdentity({ email: 'otro@ejemplo.com', phone: '1199999999' }, user)).toBe(
      false
    );
    expect(matchesCustomerIdentity({ email: '', phone: '', dni: '' }, user)).toBe(false);
  });
});
