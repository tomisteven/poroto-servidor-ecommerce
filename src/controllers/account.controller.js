const asyncHandler = require('../utils/asyncHandler');
const { setAuthCookies } = require('../utils/cookies');
const accountService = require('../services/account.service');

const getProfile = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { user: accountService.getProfile(req.user) } });
});

const updateProfile = asyncHandler(async (req, res) => {
  const user = await accountService.updateProfile(req.user, req.body, req);
  res.json({ success: true, data: { user } });
});

const changePassword = asyncHandler(async (req, res) => {
  const { user, tokens } = await accountService.changePassword(req.user, req.body, req);
  setAuthCookies(res, tokens);
  res.json({
    success: true,
    data: {
      user,
      message: 'Contraseña actualizada. Cerramos las demás sesiones.',
    },
  });
});

const listAddresses = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { items: accountService.listAddresses(req.user) } });
});

const createAddress = asyncHandler(async (req, res) => {
  const data = await accountService.createAddress(req.user, req.body, req);
  res.status(201).json({ success: true, data });
});

const updateAddress = asyncHandler(async (req, res) => {
  const data = await accountService.updateAddress(
    req.user,
    req.params.addressId,
    req.body,
    req
  );
  res.json({ success: true, data });
});

const deleteAddress = asyncHandler(async (req, res) => {
  const data = await accountService.deleteAddress(req.user, req.params.addressId, req);
  res.json({ success: true, data });
});

const listSubscriptions = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: { items: await accountService.listSubscriptions(req.user) },
  });
});

module.exports = {
  getProfile,
  updateProfile,
  changePassword,
  listAddresses,
  createAddress,
  updateAddress,
  deleteAddress,
  listSubscriptions,
};
