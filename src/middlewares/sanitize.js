const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeValue(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }

  if (value && typeof value === 'object') {
    const clean = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.') || BLOCKED_KEYS.has(key)) continue;
      clean[key] = sanitizeValue(nestedValue);
    }
    return clean;
  }

  return value;
}

// Elimina operadores de MongoDB ($, puntos) y claves de prototype pollution
// para mitigar NoSQL injection y mass assignment.
function sanitizeRequest(req, res, next) {
  if (req.body && typeof req.body === 'object') req.body = sanitizeValue(req.body);
  if (req.query && typeof req.query === 'object') req.query = sanitizeValue(req.query);
  if (req.params && typeof req.params === 'object') req.params = sanitizeValue(req.params);
  return next();
}

module.exports = sanitizeRequest;
module.exports.sanitizeValue = sanitizeValue;
