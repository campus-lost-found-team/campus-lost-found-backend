const config = require('./config');

try {
  config.assertConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const app = require('./app');
const pool = require('./db');
const telegram = require('./services/telegram');

const server = app.listen(config.port, () => {
  console.log(`Campus Lost & Found API is running on port ${config.port}`);
  telegram.getStatus().then((s) => console.log(`Telegram alerts: ${s}`));
});

// stop cleanly when the host restarts the server
function shutdown() {
  server.close(() => pool.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
