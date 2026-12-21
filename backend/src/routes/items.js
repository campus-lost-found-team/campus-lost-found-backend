const express = require('express');
const { createItem } = require('../controllers/itemsController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.post('/', authenticate, createItem);

module.exports = router;