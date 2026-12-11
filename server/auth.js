// Simple, secure session login for the admin panel.
// Sessions live in memory (fine for one server). Restarting the server logs everyone out.
const crypto = require('crypto');

const SESSION_HOURS = 12;
const sessions = new Map(); // token -> { user, expires }

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function checkCredentials(user, password) {
  const okUser = safeEqual(user || '', process.env.ADMIN_USER || 'admin');
  const okPass = safeEqual(password || '', process.env.ADMIN_PASSWORD || '');
  return okUser && okPass && Boolean(process.env.ADMIN_PASSWORD);
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { user, expires: Date.now() + SESSION_HOURS * 3600 * 1000 });
  return token;
}

function destroySession(token) { sessions.delete(token); }

function requireAdmin(req, res, next) {
  const token = req.cookies && req.cookies.mc_admin;
  const s = token && sessions.get(token);
  if (!s || s.expires < Date.now()) {
    if (s) sessions.delete(token);
    return res.status(401).json({ error: 'Please sign in' });
  }
  req.admin = s.user;
  next();
}

// Clean expired sessions every hour
setInterval(() => { const now = Date.now(); for (const [t, s] of sessions) if (s.expires < now) sessions.delete(t); }, 3600 * 1000).unref();

module.exports = { checkCredentials, createSession, destroySession, requireAdmin, SESSION_HOURS };
