const express = require('express');
const orderController = require('../controllers/order.controller');
const accountController = require('../controllers/account.controller');
const validate = require('../middlewares/validate');
const { authenticate } = require('../middlewares/auth');
const {
  profileSchema,
  changePasswordSchema,
  addressSchema,
} = require('../validators/customer.validator');

const router = express.Router();

router.use(authenticate);

router.get('/profile', accountController.getProfile);
router.patch('/profile', validate(profileSchema), accountController.updateProfile);
router.patch(
  '/password',
  validate(changePasswordSchema),
  accountController.changePassword
);

router.get('/addresses', accountController.listAddresses);
router.post('/addresses', validate(addressSchema), accountController.createAddress);
router.patch(
  '/addresses/:addressId',
  validate(addressSchema),
  accountController.updateAddress
);
router.delete('/addresses/:addressId', accountController.deleteAddress);

router.get('/subscriptions', accountController.listSubscriptions);
router.get('/orders', orderController.mine);

module.exports = router;
