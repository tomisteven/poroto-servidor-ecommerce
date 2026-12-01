const express = require('express');
const paymentController = require('../controllers/payment.controller');

const router = express.Router();

router.post('/mercadopago/webhook', paymentController.webhook);

module.exports = router;
