const { CATEGORIES, LOCATIONS, ITEM_TYPES, ITEM_STATUSES } = require('../utils/constants');

// GET /api/meta : lists for the website's dropdowns
function getMeta(req, res) {
  res.json({ categories: CATEGORIES, locations: LOCATIONS, types: ITEM_TYPES, statuses: ITEM_STATUSES });
}

module.exports = { getMeta };
