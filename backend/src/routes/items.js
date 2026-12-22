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
const { createClaim, listItemClaims } = require('../controllers/claimsController');

const router = express.Router();

router.get('/', listItems);
router.get('/:id', getItem);
router.post('/', authenticate, createItem);
router.post('/:id/image', authenticate, uploadImage, uploadItemImage);
router.put('/:id', authenticate, updateItem);
router.delete('/:id', authenticate, deleteItem);
router.post('/:id/claims', authenticate, createClaim);
router.get('/:id/claims', authenticate, listItemClaims);

module.exports = router;