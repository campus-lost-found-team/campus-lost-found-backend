const express = require('express');
const {
  createItem,
  listItems,
  getItem,
  updateItem,
  deleteItem,
  uploadItemImage,
} = require('../controllers/itemsController');
const { authenticate } = require('../middleware/auth');
const { uploadImage } = require('../middleware/upload');

const router = express.Router();

router.get('/', listItems);
router.get('/:id', getItem);
router.post('/', authenticate, createItem);
router.post('/:id/image', authenticate, uploadImage, uploadItemImage);
router.put('/:id', authenticate, updateItem);
router.delete('/:id', authenticate, deleteItem);

module.exports = router;