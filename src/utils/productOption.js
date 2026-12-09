// Normaliza etiquetas de presentaciones: "1" o "1.5" se muestran como
// "1 kg" y "1,5 kg". También interpreta números sueltos como kilos para
// calcular peso, stock y envíos.
function formatOptionLabel(label = '') {
  const text = String(label || '').trim();
  if (!text) return '';

  const bare = text.match(/^(\d+(?:[.,]\d+)?)$/);
  if (bare) return `${bare[1].replace('.', ',')} kg`;

  const kg = text.match(/^(\d+(?:[.,]\d+)?)\s*(?:k|kg|kgs|kilos?|kilogramos?)$/i);
  if (kg) return `${kg[1].replace('.', ',')} kg`;

  return text;
}

function parseWeightKg(label = '') {
  const text = String(label || '')
    .toLowerCase()
    .replace(/,/g, '.')
    .trim();
  if (!text) return 0;

  const kg = text.match(/(\d+(?:\.\d+)?)\s*(?:kg|kgs|kilos?|kilogramos?|k)\b/);
  if (kg) return Number(kg[1]);

  const grams = text.match(/(\d+(?:\.\d+)?)\s*(?:g|gr|grs|gramos?)\b/);
  if (grams) return Number(grams[1]) / 1000;

  // Un número suelto en una presentación se interpreta como kilos.
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);

  return 0;
}

module.exports = { formatOptionLabel, parseWeightKg };
