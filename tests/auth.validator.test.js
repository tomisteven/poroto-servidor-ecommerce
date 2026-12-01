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
});
