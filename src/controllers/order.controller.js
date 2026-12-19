const asyncHandler = require('../utils/asyncHandler');
const orderService = require('../services/order.service');
const env = require('../config/env');

function getSiteUrl() {
  return String(env.CLIENT_URL || '').split(',')[0].trim().replace(/\/$/, '');
}

const create = asyncHandler(async (req, res) => {
  const notificationUrl = `${req.protocol}://${req.get('host')}/api/payments/mercadopago/webhook`;
  const data = await orderService.createOrder(req.body, {
    user: req.user || null,
    siteUrl: getSiteUrl(),
    notificationUrl,
  });
  res.status(201).json({ success: true, data });
});

const get = asyncHandler(async (req, res) => {
  const data = await orderService.getOrderForCustomer({
    orderNumber: req.params.orderNumber,
    email: req.query.email,
    verification: req.query.verification,
    user: req.user || null,
  });
  res.json({ success: true, data: { order: data } });
});

const payWithCard = asyncHandler(async (req, res) => {
  const notificationUrl = `${req.protocol}://${req.get('host')}/api/payments/mercadopago/webhook`;
  const data = await orderService.payOrderWithCard({
    orderNumber: req.params.orderNumber,
    email: req.body?.email || '',
    verification: req.body?.verification || '',
    user: req.user || null,
    paymentData: req.body?.payment || {},
    notificationUrl,
  });
  res.json({ success: true, data });
});

const mine = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await orderService.listCustomerOrders(req.user, req.query) });
});

const cancel = asyncHandler(async (req, res) => {
  const order = await orderService.cancelOrderForCustomer({
    orderNumber: req.params.orderNumber,
    email: req.body?.email,
    verification: req.body?.verification,
    user: req.user || null,
  });
  res.json({ success: true, data: { order } });
});

const uploadReceipt = asyncHandler(async (req, res) => {
  const order = await orderService.uploadOrderReceipt({
    orderNumber: req.params.orderNumber,
    email: req.body?.email,
    verification: req.body?.verification,
    user: req.user || null,
    file: req.file,
  });
  res.json({ success: true, data: { order } });
});

module.exports = { create, get, payWithCard, mine, cancel, uploadReceipt };
