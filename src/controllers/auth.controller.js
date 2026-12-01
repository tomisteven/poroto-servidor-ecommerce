const authService = require('../services/auth.service');
const asyncHandler = require('../utils/asyncHandler');
const { setAuthCookies, clearAuthCookies } = require('../utils/cookies');

const register = asyncHandler(async (req, res) => {
  const { user, tokens } = await authService.register(req.body, req);
  setAuthCookies(res, tokens);
  res.status(201).json({ success: true, data: { user } });
});

const login = asyncHandler(async (req, res) => {
  const { user, tokens } = await authService.login(req.body, req);
  setAuthCookies(res, tokens);
  res.json({ success: true, data: { user } });
});

const refresh = asyncHandler(async (req, res) => {
  const { user, tokens } = await authService.refresh(req.cookies?.refreshToken, req);
  setAuthCookies(res, tokens);
  res.json({ success: true, data: { user } });
});

const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.cookies?.refreshToken);
  clearAuthCookies(res);
  res.json({ success: true, data: { message: 'Sesión cerrada.' } });
});

const me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { user: authService.sanitizeUser(req.user) } });
});

const forgotPassword = asyncHandler(async (req, res) => {
  const result = await authService.forgotPassword(req.body.email);
  res.json({ success: true, data: result });
});

const resetPassword = asyncHandler(async (req, res) => {
  const result = await authService.resetPassword(req.body);
  res.json({ success: true, data: result });
});

module.exports = {
  register,
  login,
  refresh,
  logout,
  me,
  forgotPassword,
  resetPassword,
};
