// 404 for any URL that does not exist
function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// One place that turns every error into a clean JSON answer
// (Express 5 sends errors from async functions here automatically)
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  // errors from our own code or from multer that carry a status
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON in the request body' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large' });
  if (err.name === 'MulterError') {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'The image is larger than 5 MB' : 'Invalid file upload';
    return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: message });
  }

  // PostgreSQL errors
  if (err.code === '23505') return res.status(409).json({ error: 'This already exists' });
  if (err.code === '23503') return res.status(401).json({ error: 'Your account no longer exists. Please log in again' });
  if (['22001', '22007', '22008', '22P02'].includes(err.code)) return res.status(400).json({ error: 'Some of the data is not valid' });

  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
}

module.exports = { notFound, errorHandler };
