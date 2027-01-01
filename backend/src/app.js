// Builds the Express app (index.js starts it, the tests use it directly)
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const config = require('./config');
const pool = require('./db');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { UPLOAD_DIR } = require('./middleware/upload');

const app = express();

if (config.trustProxy) app.set('trust proxy', 1);   // behind Render/Heroku: use the real visitor address
app.disable('x-powered-by');

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));  // photos can load on the website
app.use(cors({ origin: config.corsOrigins }));                               // only our website may call the API
app.use(express.json({ limit: '100kb' }));

// uploaded photos
app.use('/uploads', express.static(UPLOAD_DIR, { index: false, dotfiles: 'deny' }));

// is the server (and the database) alive?
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected', time: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
});

app.get('/api/settings', require('./controllers/settingsController').get);
app.use('/api/meta', require('./routes/meta'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/items', require('./routes/items'));
app.use('/api/claims', require('./routes/claims'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/admin', require('./routes/admin'));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
