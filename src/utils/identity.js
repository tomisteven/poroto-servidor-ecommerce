function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

function normalizeDni(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return '';
  digits = digits.replace(/^0+/, '');
  return digits.slice(0, 12);
}

function normalizePhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('54')) digits = digits.slice(2);
  if (digits.startsWith('9') && digits.length >= 11) digits = digits.slice(1);
  digits = digits.replace(/^0+/, '');

  if (digits.length === 10 && digits.startsWith('15')) {
    // Celular sin código de área: 15 xxxx xxxx -> 11 xxxx xxxx
    digits = `11${digits.slice(2)}`;
  } else if (digits.startsWith('11') && digits.slice(2, 4) === '15' && digits.length > 10) {
    // CABA: 11 15 xxxx xxxx -> 11 xxxx xxxx
    digits = `11${digits.slice(4)}`;
  } else if (digits.length > 10 && !digits.startsWith('11') && digits.slice(3, 5) === '15') {
    // Código de área de 3 dígitos: 221 15 xxx xxxx
    digits = `${digits.slice(0, 3)}${digits.slice(5)}`;
  } else if (digits.length > 10 && !digits.startsWith('11') && digits.slice(4, 6) === '15') {
    // Código de área de 4 dígitos
    digits = `${digits.slice(0, 4)}${digits.slice(6)}`;
  }

  return digits.slice(0, 16);
}

function matchesCustomerIdentity(customer = {}, user) {
  if (!customer || !user) return false;

  const email = normalizeEmail(customer.email);
  if (email && email === normalizeEmail(user.email)) return true;

  const phone = normalizePhone(customer.phone) || customer.phoneNormalized || '';
  const userPhone = normalizePhone(user.phone) || user.phoneNormalized || '';
  if (phone && userPhone && phone === userPhone) return true;

  const dni = normalizeDni(customer.dni) || customer.dniNormalized || '';
  const userDni = normalizeDni(user.dni) || user.dniNormalized || '';
  if (dni && userDni && dni === userDni) return true;

  return false;
}

module.exports = {
  normalizeEmail,
  normalizeDni,
  normalizePhone,
  matchesCustomerIdentity,
};
