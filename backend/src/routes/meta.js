const router = require('express').Router();
const { getMeta } = require('../controllers/metaController');

router.get('/', getMeta);

module.exports = router;
