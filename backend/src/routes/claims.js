const express = require('express');
const { myClaims } = require('../controllers/claimsController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/mine', authenticate, myClaims);

module.exports = router;