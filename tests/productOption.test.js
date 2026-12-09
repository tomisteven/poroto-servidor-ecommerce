const { formatOptionLabel, parseWeightKg } = require('../src/utils/productOption');

describe('productOption helpers', () => {
  test('agrega kg a etiquetas numéricas sueltas', () => {
    expect(formatOptionLabel('1')).toBe('1 kg');
    expect(formatOptionLabel('15')).toBe('15 kg');
    expect(formatOptionLabel('1.5')).toBe('1,5 kg');
    expect(formatOptionLabel('1,5')).toBe('1,5 kg');
  });

  test('normaliza etiquetas con unidad', () => {
    expect(formatOptionLabel('15 KG')).toBe('15 kg');
    expect(formatOptionLabel('2 kilos')).toBe('2 kg');
    expect(formatOptionLabel('400 g')).toBe('400 g');
    expect(formatOptionLabel('Bolsa chica')).toBe('Bolsa chica');
    expect(formatOptionLabel('')).toBe('');
  });

  test('interpreta números sueltos como kilos', () => {
    expect(parseWeightKg('1')).toBe(1);
    expect(parseWeightKg('15')).toBe(15);
    expect(parseWeightKg('1,5 kg')).toBe(1.5);
    expect(parseWeightKg('400 g')).toBe(0.4);
    expect(parseWeightKg('15K')).toBe(15);
    expect(parseWeightKg('Bolsa chica')).toBe(0);
  });
});
