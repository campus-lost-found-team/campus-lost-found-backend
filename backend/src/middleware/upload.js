const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const EXTENSIONS = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  // random name: nobody can guess it and two files never collide
  filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + EXTENSIONS[file.mimetype])
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (EXTENSIONS[file.mimetype]) return cb(null, true);
    const err = new Error('Only JPEG, PNG or WebP images are allowed');
    err.status = 400;
    cb(err);
  }
});

// Look at the first bytes of the file. The "type" sent by the browser can be faked,
// the real file cannot.
function detectExtension(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(12);
  fs.readSync(fd, buf, 0, 12, 0);
  fs.closeSync(fd);
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return '.webp';
  return null;
}

function removeFile(filePath) {
  if (filePath) fs.unlink(filePath, () => {});
}

// Use on a route: reads an optional file called "image" from a multipart form.
// With a normal JSON request it does nothing.
function uploadImage(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (err) return next(err);
    if (req.file && detectExtension(req.file.path) !== path.extname(req.file.filename)) {
      removeFile(req.file.path);
      req.file = undefined;
      return res.status(400).json({ error: 'The file is not a real JPEG, PNG or WebP image' });
    }
    next();
  });
}

const imageUrlFor = (file) => '/uploads/' + file.filename;
const removeStoredImage = (imageUrl) => {
  if (imageUrl && imageUrl.startsWith('/uploads/')) removeFile(path.join(UPLOAD_DIR, path.basename(imageUrl)));
};

module.exports = { uploadImage, imageUrlFor, removeFile, removeStoredImage, UPLOAD_DIR };
