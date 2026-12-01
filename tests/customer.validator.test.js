const {
  profileSchema,
  changePasswordSchema,
  addressSchema,
} = require('../src/validators/customer.validator');

describe('validadores de cuenta', () => {
  test('acepta y normaliza un perfil válido', () => {
    const result = profileSchema.safeParse({
      name: '  Ana Pérez ',
      phone: ' 1122334455 ',
      dni: ' 30111222 ',
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      name: 'Ana Pérez',
      phone: '1122334455',
      dni: '30111222',
    });
  });

  test('rechaza un nombre demasiado corto', () => {
    expect(profileSchema.safeParse({ name: 'A' }).success).toBe(false);
  });

  test('valida el cambio de contraseña', () => {
    expect(
      changePasswordSchema.safeParse({
        currentPassword: 'actual123',
        newPassword: 'nueva123',
      }).success
    ).toBe(true);

    expect(
      changePasswordSchema.safeParse({
        currentPassword: 'actual123',
        newPassword: 'corta',
      }).success
    ).toBe(false);
  });

  test('acepta una dirección completa con valores por defecto', () => {
    const result = addressSchema.safeParse({
      street: 'Av. Siempre Viva',
      number: '742',
      city: 'Springfield',
      province: 'Buenos Aires',
      postalCode: '1234',
    });

    expect(result.success).toBe(true);
    expect(result.data.label).toBe('Casa');
    expect(result.data.isDefault).toBe(false);
    expect(result.data.lat).toBeNull();
  });

  test('rechaza direcciones sin calle o código postal', () => {
    const result = addressSchema.safeParse({
      street: '',
      number: '742',
      city: 'Springfield',
      province: 'Buenos Aires',
      postalCode: '',
    });

    expect(result.success).toBe(false);
    const fields = result.error.flatten().fieldErrors;
    expect(fields.street).toBeDefined();
    expect(fields.postalCode).toBeDefined();
  });
});
