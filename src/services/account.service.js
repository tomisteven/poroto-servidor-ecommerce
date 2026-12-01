const User = require('../models/User');
const AppError = require('../utils/AppError');
const { issueSession } = require('../utils/tokens');
const { sanitizeUser } = require('./auth.service');
const { logAudit } = require('./audit.service');

const MAX_ADDRESSES = 10;

function serializeAddress(address) {
  const data = address.toObject ? address.toObject() : address;
  const { _id, ...rest } = data;
  return { id: String(_id), ...rest };
}

function listAddresses(user) {
  return (user.addresses || []).map(serializeAddress);
}

function findAddress(user, addressId) {
  const address = (user.addresses || []).find(
    (item) => String(item._id) === String(addressId)
  );

  if (!address) {
    throw new AppError('La dirección no existe.', 404, 'ADDRESS_NOT_FOUND');
  }

  return address;
}

function clearDefaultAddresses(user) {
  (user.addresses || []).forEach((address) => {
    address.isDefault = false;
  });
}

function ensureDefaultAddress(user) {
  if (!user.addresses?.length) return;
  if (user.addresses.some((address) => address.isDefault)) return;
  user.addresses[0].isDefault = true;
}

function getProfile(user) {
  return sanitizeUser(user);
}

async function updateProfile(user, payload, req) {
  user.name = payload.name;
  user.phone = payload.phone || '';
  user.dni = payload.dni || '';
  await user.save();

  await logAudit({
    req,
    user,
    action: 'account.profile_update',
    moduleName: 'account',
    entity: 'User',
    entityId: user._id,
    changes: { name: user.name, phone: user.phone, dni: user.dni },
  });

  return sanitizeUser(user);
}

async function changePassword(user, payload, req) {
  const dbUser = await User.findById(user._id).select('+password');

  if (!dbUser || !(await dbUser.comparePassword(payload.currentPassword))) {
    throw new AppError(
      'La contraseña actual no es correcta.',
      400,
      'INVALID_CURRENT_PASSWORD'
    );
  }

  dbUser.password = payload.newPassword;
  dbUser.refreshTokens = [];
  await dbUser.save();

  const tokens = await issueSession(dbUser, req);

  await logAudit({
    req,
    user: dbUser,
    action: 'account.password_change',
    moduleName: 'account',
    entity: 'User',
    entityId: dbUser._id,
  });

  return { user: sanitizeUser(dbUser), tokens };
}

async function createAddress(user, payload, req) {
  if ((user.addresses || []).length >= MAX_ADDRESSES) {
    throw new AppError(
      `Podés guardar hasta ${MAX_ADDRESSES} direcciones.`,
      422,
      'ADDRESS_LIMIT'
    );
  }

  const makeDefault = Boolean(payload.isDefault) || !user.addresses?.length;
  if (makeDefault) clearDefaultAddresses(user);

  user.addresses.push({ ...payload, isDefault: makeDefault });
  await user.save();

  const address = user.addresses[user.addresses.length - 1];

  await logAudit({
    req,
    user,
    action: 'account.address_create',
    moduleName: 'account',
    entity: 'Address',
    entityId: address._id,
  });

  return { items: listAddresses(user) };
}

async function updateAddress(user, addressId, payload, req) {
  const address = findAddress(user, addressId);
  const wasDefault = address.isDefault;

  Object.assign(address, payload);

  if (payload.isDefault) {
    clearDefaultAddresses(user);
    address.isDefault = true;
  } else if (wasDefault) {
    address.isDefault = false;
    const fallback = user.addresses.find(
      (item) => String(item._id) !== String(address._id)
    );
    if (fallback) fallback.isDefault = true;
  }

  ensureDefaultAddress(user);
  await user.save();

  await logAudit({
    req,
    user,
    action: 'account.address_update',
    moduleName: 'account',
    entity: 'Address',
    entityId: address._id,
  });

  return { items: listAddresses(user) };
}

async function deleteAddress(user, addressId, req) {
  const address = findAddress(user, addressId);
  const wasDefault = address.isDefault;
  const index = user.addresses.findIndex(
    (item) => String(item._id) === String(address._id)
  );

  user.addresses.splice(index, 1);

  if (wasDefault && user.addresses.length) {
    user.addresses[0].isDefault = true;
  }
  ensureDefaultAddress(user);
  await user.save();

  await logAudit({
    req,
    user,
    action: 'account.address_delete',
    moduleName: 'account',
    entity: 'Address',
    entityId: address._id,
  });

  return { items: listAddresses(user) };
}

module.exports = {
  MAX_ADDRESSES,
  getProfile,
  updateProfile,
  changePassword,
  listAddresses,
  createAddress,
  updateAddress,
  deleteAddress,
};
