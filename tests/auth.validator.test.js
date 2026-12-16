const {
  registerSchema,
  loginSchema,
  resetPasswordSchema,
} = require('../src/validators/auth.validator');

describe('validadores de autenticación', () => {
  test('acepta un registro válido y normaliza el email', () => {
    const result = registerSchema.safeParse({
      name: 'Ana Pérez',
      email: '  ANA@EJEMPLO.COM ',
      password: 'segura123',
    });

    expect(result.success).toBe(true);
    expect(result.data.email).toBe('ana@ejemplo.com');
  });

  test('rechaza emails inválidos y contraseñas débiles', () => {
    const result = registerSchema.safeParse({
      name: 'A',
      email: 'no-es-email',
      password: 'corta',
    });

    expect(result.success).toBe(false);
    const fields = result.error.flatten().fieldErrors;
    expect(fields.email).toBeDefined();
    expect(fields.password).toBeDefined();
    expect(fields.name).toBeDefined();
  });

  test('login exige email y contraseña', () => {
    expect(loginSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 'x' }).success).toBe(true);
  });

  test('reset exige un token mínimo', () => {
    expect(resetPasswordSchema.safeParse({ token: 'corto', password: 'segura123' }).success).toBe(
      false
    );
  });

  test('registro acepta DNI o teléfono sin email y exige al menos un dato de ingreso', () => {
    const withDni = registerSchema.safeParse({
      name: 'Ana Pérez',
      dni: '38.456.789',
      password: 'segura123',
    });
    expect(withDni.success).toBe(true);
    expect(withDni.data.email).toBe('');

    expect(
      registerSchema.safeParse({ name: 'Ana Pérez', password: 'segura123' }).success
    ).toBe(false);
    expect(
      registerSchema.safeParse({
        name: 'Ana Pérez',
        email: 'ana@ejemplo.com',
        phone: 'no-es-telefono',
        password: 'segura123',
      }).success
    ).toBe(false);
  });

  test('login acepta DNI, teléfono o email como identificador', () => {
    expect(loginSchema.safeParse({ identifier: '38.456.789', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ identifier: '11 2345-6789', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ identifier: 'ana@ejemplo.com', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ identifier: '12', password: 'x' }).success).toBe(false);
    expect(loginSchema.safeParse({ password: 'x' }).success).toBe(false);
  });
});
