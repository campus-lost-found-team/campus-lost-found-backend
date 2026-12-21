const express = require('express');
const { createItem, listItems, getItem } = require('../controllers/itemsController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/', listItems);
router.get('/:id', getItem);
router.post('/', authenticate, createItem);

module.exports = router;