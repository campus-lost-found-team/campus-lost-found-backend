const express = require('express');
const {
  createItem,
  listItems,
  getItem,
  uploadItemImage,
} = require('../controllers/itemsController');
const { authenticate } = require('../middleware/auth');
const { uploadImage } = require('../middleware/upload');

const router = express.Router();

router.get('/', listItems);
router.get('/:id', getItem);
router.post('/', authenticate, createItem);
router.post('/:id/image', authenticate, uploadImage, uploadItemImage);

module.exports = router;