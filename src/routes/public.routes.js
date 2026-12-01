const express = require('express');
const publicController = require('../controllers/public.controller');

const router = express.Router();

router.get('/settings', publicController.getSettings);
router.get('/navigation', publicController.getNavigation);

module.exports = router;
