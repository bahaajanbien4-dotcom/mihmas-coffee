// Public API used by the website: settings, menu, orders (create + track) and bookings.
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { db, rowToItem, rowToOrder } = require('../db');
const { validateOrder, validateBooking } = require('../validate');
const { getSiteConfig } = require('../site-config');
const { isOpenNow, shopNow } = require('../shop-time');

const router = express.Router();

// GET /api/config – public settings + which branches are open right now
router.get('/config', (req, res) => {
  const cfg = getSiteConfig();
  const now = shopNow();
  cfg.branches = cfg.branches.map(b => ({ ...b, openNow: isOpenNow(b, now) }));
  res.json(cfg);
});

// GET /api/menu – all items (sold-out items are included and marked, so the menu stays complete)
router.get('/menu', (req, res) => {
  res.json(db.prepare('SELECT * FROM items ORDER BY cat, sort, id').all().map(rowToItem));
});

const writeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a few minutes or call the branch.' } });

// POST /api/orders – place a pickup order. Prices are calculated here from the database.
router.post('/orders', writeLimiter, (req, res) => {
  const config = getSiteConfig();
  const itemsById = new Map(db.prepare('SELECT * FROM items').all().map(r => [r.id, rowToItem(r)]));
  const { value: o, errors } = validateOrder(req.body, { itemsById, config });
  if (errors.length) return res.status(400).json({ error: errors[0], errors });

  const token = crypto.randomBytes(12).toString('hex');
  const ref = newRef();
  const info = db.prepare(`INSERT INTO orders (ref, token, branch, name, mobile, pickup, notes, lines, total, vat, lang, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(ref, token, o.branch, o.name, o.mobile, o.pickup, o.notes, JSON.stringify(o.lines), o.total, o.vat, o.lang, req.ip || '');
  forward('order', { id: Number(info.lastInsertRowid), ref, ...o });
  res.status(201).json({ ok: true, ref, token, total: o.total, vat: o.vat, lines: o.lines });
});

// GET /api/orders/:ref?t=token – order status for the tracking page (token required)
router.get('/orders/:ref', (req, res) => {
  const r = db.prepare('SELECT * FROM orders WHERE ref = ?').get(String(req.params.ref));
  const t = String(req.query.t || '');
  if (!r || t.length !== r.token.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(r.token))) {
    return res.status(404).json({ error: 'Order not found' });
  }
  res.json(rowToOrder(r));
});

// POST /api/bookings – table reservation or private event request
router.post('/bookings', writeLimiter, (req, res) => {
  const { value: b, errors } = validateBooking(req.body, getSiteConfig());
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  const ref = (b.type === 'event' ? 'EV-' : 'TB-') + crypto.randomInt(10000, 100000);
  db.prepare(`INSERT INTO bookings (ref, type, branch, name, mobile, date, time, guests, message, lang, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(ref, b.type, b.branch, b.name, b.mobile, b.date, b.time, b.guests, b.message, b.lang, req.ip || '');
  forward('booking', { ref, ...b });
  res.status(201).json({ ok: true, ref });
});

// Short, easy-to-say order number (M-4821). Grows to 5+ digits only if 4-digit numbers keep colliding.
function newRef() {
  const exists = db.prepare('SELECT 1 FROM orders WHERE ref = ?');
  for (let digits = 4; ; digits++) {
    for (let i = 0; i < 8; i++) {
      const ref = 'M-' + crypto.randomInt(10 ** (digits - 1), 10 ** digits);
      if (!exists.get(ref)) return ref;
    }
  }
}

// Optional: send new orders/bookings to a webhook (Zapier/Make/POS/Slack). Failures are logged, never shown to customers.
function forward(kind, data) {
  const url = process.env.ORDER_WEBHOOK_URL;
  if (!url) return;
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, ...data, createdAt: new Date().toISOString() }), signal: AbortSignal.timeout(5000) })
    .catch(err => console.warn('Webhook failed:', err.message));
}

module.exports = router;
