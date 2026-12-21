const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  // ឈ្មោះចៃដន្យ មិនប្រើឈ្មោះដើមរបស់អ្នកប្រើ
  filename: (req, file, cb) =>
    cb(null, crypto.randomBytes(16).toString('hex') + ALLOWED[file.mimetype]),
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED[file.mimetype]) return cb(new Error('INVALID_TYPE'));
    cb(null, true);
  },
});

function uploadImage(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Image must be 5MB or smaller' });
    }
    if (err.message === 'INVALID_TYPE') {
      return res.status(400).json({ error: 'Only JPEG, PNG or WebP images are allowed' });
    }
    console.error(err);
    return res.status(400).json({ error: 'Upload failed' });
  });
}

module.exports = { uploadImage, UPLOAD_DIR };