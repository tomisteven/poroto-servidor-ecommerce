const express = require('express');
const controller = require('../controllers/marketing.controller');
const validate = require('../middlewares/validate');
const authorize = require('../middlewares/authorize');
const { ROLES } = require('../config/constants');
const {
  contactStatusSchema,
  testCampaignSchema,
  sendCampaignSchema,
} = require('../validators/marketing.validator');

const router = express.Router();

router.use(authorize(ROLES.ADMIN));
router.get('/marketing/contacts', controller.listContacts);
router.patch('/marketing/contacts', validate(contactStatusSchema), controller.updateContact);
router.post('/marketing/campaigns/test', validate(testCampaignSchema), controller.sendTest);
router.post('/marketing/campaigns/send', validate(sendCampaignSchema), controller.sendCampaign);

module.exports = router;
