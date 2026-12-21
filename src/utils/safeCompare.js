const crypto = require('crypto');

// Compara dos strings en tiempo constante para evitar timing attacks en
// tokens y secretos compartidos (cron, POS, revalidate, etc.).
function timingSafeEqualStrings(left, right) {
  const leftValue = String(left ?? '');
  const rightValue = String(right ?? '');
  if (!leftValue || !rightValue) return false;

  const leftBuffer = Buffer.from(leftValue, 'utf8');
  const rightBuffer = Buffer.from(rightValue, 'utf8');

  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

module.exports = { timingSafeEqualStrings };
