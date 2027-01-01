// Lists shared by the API and the website (the website gets them from GET /api/meta).
const CATEGORIES = ['Bags', 'Electronics', 'Books', 'Keys', 'Wallet', 'Clothing', 'Documents', 'Phone', 'Laptop', 'ID card', 'Money', 'Accessories', 'Jewelry', 'Glasses', 'Water bottle', 'Umbrella', 'Stationery', 'Sports', 'Other'];

// Suggestions only: the website shows them as a list, but any place name is accepted.
const LOCATIONS = ['Library', 'Cafeteria', 'Main gate', 'Computer lab', 'Classroom', 'Gym', 'Office', 'Parking', 'Restroom', 'Other'];

const ITEM_TYPES = ['lost', 'found'];
const ITEM_STATUSES = ['open', 'claimed', 'returned'];
const CLAIM_STATUSES = ['pending', 'approved', 'rejected'];

module.exports = { CATEGORIES, LOCATIONS, ITEM_TYPES, ITEM_STATUSES, CLAIM_STATUSES };
