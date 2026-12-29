// Sends messages to Telegram with plain HTTP requests (no extra library).
// A Telegram problem must NEVER break the website, so every function here
// returns true/false and never throws.
const config = require('../config');

const TIMEOUT_MS = 5000;
const STATUS_CACHE_MS = 60 * 1000;
let statusCache = { at: 0, value: 'off' };

const enabled = () => Boolean(config.telegram.token);

// Text from users must not be able to add HTML to a message
const esc = (value = '') => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function call(method, payload) {
  if (!enabled()) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${config.telegram.apiBase}/bot${config.telegram.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
      signal: controller.signal
    });
    if (!res.ok) {
      console.error(`Telegram ${method} failed with status ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    // never print the error object: it could contain the bot token
    console.error(`Telegram ${method} error:`, err.name === 'AbortError' ? 'timeout' : 'network problem');
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function sendMessage(chatId, html) {
  if (!chatId) return false;
  return call('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
}

// Photo with a caption. If the photo cannot be sent, send the text alone.
async function sendPhoto(chatId, photoUrl, captionHtml) {
  if (!chatId) return false;
  const ok = await call('sendPhoto', { chat_id: chatId, photo: photoUrl, caption: captionHtml, parse_mode: 'HTML' });
  return ok || sendMessage(chatId, captionHtml);
}

const toAdminGroup = (html, photoUrl) =>
  photoUrl ? sendPhoto(config.telegram.adminChatId, photoUrl, html) : sendMessage(config.telegram.adminChatId, html);

const toChannel = (html, photoUrl) =>
  photoUrl ? sendPhoto(config.telegram.channelId, photoUrl, html) : sendMessage(config.telegram.channelId, html);

// 'connected' | 'error' | 'off'   (checked with getMe, remembered for one minute)
async function getStatus() {
  if (!enabled()) return 'off';
  if (Date.now() - statusCache.at < STATUS_CACHE_MS) return statusCache.value;
  const ok = await call('getMe');
  statusCache = { at: Date.now(), value: ok ? 'connected' : 'error' };
  return statusCache.value;
}

function resetStatusCache() {
  statusCache = { at: 0, value: 'off' };
}

module.exports = { enabled, esc, sendMessage, sendPhoto, toAdminGroup, toChannel, getStatus, resetStatusCache };
