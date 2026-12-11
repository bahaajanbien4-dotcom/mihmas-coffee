// Admin API: login, dashboard, live orders, menu, photo uploads, bookings, settings, CSV export.
// Every route after /login needs a signed-in session.
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { db, rowToItem, itemToRow, rowToOrder, getSetting, setSetting, UPLOAD_DIR } = require('../db');
const { validateItem, ORDER_STATUSES, BOOKING_STATUSES } = require('../validate');
const { checkCredentials, createSession, destroySession, requireAdmin, SESSION_HOURS } = require('../auth');
const { getSiteConfig } = require('../site-config');
const { shopNow, DAYS } = require('../shop-time');
const defaults = require('../defaults');
const { fetchPhotoFor, reject } = require('../commons');

const router = express.Router();
const COOKIE = 'mc_admin';

/* ---------- Auth ---------- */
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, message: { error: 'Too many login attempts. Wait 15 minutes.' } });

router.post('/login', loginLimiter, (req, res) => {
  const { user, password } = req.body || {};
  if (!checkCredentials(user, password)) return res.status(401).json({ error: 'Wrong username or password' });
  res.cookie(COOKIE, createSession(user), {
    httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_HOURS * 3600 * 1000, path: '/'
  });
  res.json({ ok: true, user });
});

router.post('/logout', (req, res) => {
  if (req.cookies[COOKIE]) destroySession(req.cookies[COOKIE]);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

router.use(requireAdmin);
router.get('/me', (req, res) => res.json({ user: req.admin }));

// Start of "today" in the shop time zone, as a UTC string SQLite can compare with created_at
function shopDayStartUtc(daysAgo = 0) {
  const n = shopNow();
  const d = new Date(Date.now() - n.minutes * 60000 - daysAgo * 86400000);
  d.setUTCSeconds(0, 0);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/* ---------- Dashboard ---------- */
router.get('/stats', (req, res) => {
  const today = shopDayStartUtc(0);
  const t = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM orders WHERE created_at >= ? AND status != 'cancelled'").get(today);
  const week = db.prepare("SELECT created_at, lines, total FROM orders WHERE created_at >= ? AND status != 'cancelled'").all(shopDayStartUtc(6));
  // revenue per day for the last 7 days and best sellers
  const days = Array.from({ length: 7 }, (_, i) => ({ start: shopDayStartUtc(6 - i), total: 0, orders: 0 }));
  const top = new Map();
  for (const o of week) {
    const d = [...days].reverse().find(x => o.created_at >= x.start);
    if (d) { d.total += o.total; d.orders++; }
    for (const l of JSON.parse(o.lines)) {
      const k = top.get(l.id) || { id: l.id, name: l.name, nameAr: l.nameAr, qty: 0, total: 0 };
      k.qty += l.qty; k.total += l.total; top.set(l.id, k);
    }
  }
  res.json({
    todayOrders: t.n, todayRevenue: t.s, avgTicket: t.n ? Math.round(t.s / t.n) : 0,
    openOrders: db.prepare("SELECT COUNT(*) n FROM orders WHERE status IN ('new','preparing','ready')").get().n,
    newBookings: db.prepare("SELECT COUNT(*) n FROM bookings WHERE status = 'new'").get().n,
    soldOut: db.prepare('SELECT COUNT(*) n FROM items WHERE available = 0').get().n,
    week: days.map(d => ({ day: d.start, total: d.total, orders: d.orders })),
    topItems: [...top.values()].sort((a, b) => b.qty - a.qty).slice(0, 6)
  });
});

/* ---------- Orders ---------- */
// GET /orders?view=board  -> open orders + today's finished ones (for the live board)
// GET /orders?days=30     -> history
router.get('/orders', (req, res) => {
  let rows;
  if (req.query.view === 'board') {
    rows = db.prepare(`SELECT * FROM orders WHERE status IN ('new','preparing','ready')
      OR (created_at >= ? AND status IN ('completed','cancelled')) ORDER BY id DESC`).all(shopDayStartUtc(0));
  } else {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    rows = db.prepare('SELECT * FROM orders WHERE created_at >= ? ORDER BY id DESC LIMIT 1000').all(shopDayStartUtc(days - 1));
  }
  res.json(rows.map(r => rowToOrder(r, { admin: true })));
});

router.patch('/orders/:id', (req, res) => {
  const { status } = req.body || {};
  if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Status is not valid' });
  const r = db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, Number(req.params.id));
  if (!r.changes) return res.status(404).json({ error: 'Order not found' });
  res.json({ ok: true });
});

router.get('/orders.csv', (req, res) => {
  const rows = db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  const cols = ['ref', 'created_at', 'branch', 'status', 'name', 'mobile', 'pickup', 'items', 'total_sar', 'vat_sar', 'notes'];
  const cell = v => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const out = rows.map(r => {
    const items = JSON.parse(r.lines).map(l => `${l.qty}x ${l.name}${l.size ? ' (' + l.size.id.toUpperCase() + ')' : ''}`).join('; ');
    return [r.ref, r.created_at, r.branch, r.status, r.name, r.mobile, r.pickup, items, (r.total / 100).toFixed(2), (r.vat / 100).toFixed(2), r.notes].map(cell).join(',');
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="mihmas-orders-${shopNow().date}.csv"`);
  res.send('﻿' + [cols.join(','), ...out].join('\r\n'));       // BOM so Excel shows Arabic correctly
});

/* ---------- Menu ---------- */
router.get('/items', (req, res) => {
  res.json(db.prepare('SELECT * FROM items ORDER BY cat, sort, id').all().map(rowToItem));
});

router.post('/items', (req, res) => {
  const { value, errors } = validateItem(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join('. '), errors });
  const row = itemToRow(value);
  const cols = Object.keys(row);
  const info = db.prepare(`INSERT INTO items (${cols.join(',')}) VALUES (${cols.map(c => '@' + c).join(',')})`).run(row);
  res.status(201).json(rowToItem(db.prepare('SELECT * FROM items WHERE id = ?').get(info.lastInsertRowid)));
});

router.put('/items/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM items WHERE id = ?').get(id)) return res.status(404).json({ error: 'Item not found' });
  const { value, errors } = validateItem(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join('. '), errors });
  const row = itemToRow(value);
  db.prepare(`UPDATE items SET ${Object.keys(row).map(c => `${c} = @${c}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`).run({ ...row, id });
  res.json(rowToItem(db.prepare('SELECT * FROM items WHERE id = ?').get(id)));
});

// Quick edits from the menu table: { available } and/or { priceSar }
router.patch('/items/:id', (req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!item) return res.status(404).json({ error: 'Item not found' });
  const b = req.body || {};
  let price = item.price, available = item.available;
  if (b.priceSar !== undefined) {
    const p = Math.round(Number(b.priceSar) * 100);
    if (!Number.isFinite(p) || p < 100 || p > 500000) return res.status(400).json({ error: 'Price must be between SAR 1 and SAR 5,000' });
    price = p;
  }
  if (b.available !== undefined) available = b.available ? 1 : 0;
  db.prepare("UPDATE items SET price = ?, available = ?, updated_at = datetime('now') WHERE id = ?").run(price, available, id);
  res.json(rowToItem(db.prepare('SELECT * FROM items WHERE id = ?').get(id)));
});

// "Another photo": reject the current Commons photo and download the next match
let photoBusy = false;
router.post('/items/:id/next-photo', async (req, res) => {
  const row = db.prepare('SELECT * FROM items WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Item not found' });
  if (photoBusy) return res.status(429).json({ error: 'Already looking for a photo – wait a moment' });
  photoBusy = true;
  try {
    const item = rowToItem(row);
    if (item.photoCredit) reject(item.id, item.photoCredit.title);
    const credit = await fetchPhotoFor(item);
    if (!credit) return res.status(404).json({ error: 'No other suitable free photo found. Upload your own photo instead.' });
    res.json(rowToItem(db.prepare('SELECT * FROM items WHERE id = ?').get(item.id)));
  } catch (e) {
    res.status(502).json({ error: 'Could not reach Wikimedia Commons: ' + e.message });
  } finally { photoBusy = false; }
});

router.delete('/items/:id', (req, res) => {
  const r = db.prepare('DELETE FROM items WHERE id = ?').run(Number(req.params.id));
  if (!r.changes) return res.status(404).json({ error: 'Item not found' });
  res.json({ ok: true });
});

/* ---------- Photo upload ---------- */
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => {
      const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[file.mimetype];
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    }
  }),
  limits: { fileSize: 6 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype))
});

router.post('/upload', upload.single('photo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG or WebP image up to 6 MB' });
  res.status(201).json({ url: '/uploads/' + path.basename(req.file.path) });
});

/* ---------- Bookings ---------- */
router.get('/bookings', (req, res) => {
  const { status } = req.query;
  const rows = BOOKING_STATUSES.includes(status)
    ? db.prepare('SELECT * FROM bookings WHERE status = ? ORDER BY date, time LIMIT 500').all(status)
    : db.prepare('SELECT * FROM bookings ORDER BY id DESC LIMIT 500').all();
  res.json(rows);
});

router.patch('/bookings/:id', (req, res) => {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(req.params.id));
  if (!b) return res.status(404).json({ error: 'Booking not found' });
  const { status, notes } = req.body || {};
  db.prepare('UPDATE bookings SET status = ?, notes = ? WHERE id = ?').run(
    BOOKING_STATUSES.includes(status) ? status : b.status,
    typeof notes === 'string' ? notes.slice(0, 2000) : b.notes, b.id);
  res.json({ ok: true });
});

router.delete('/bookings/:id', (req, res) => {
  db.prepare('DELETE FROM bookings WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

/* ---------- Settings ---------- */
router.get('/settings', (req, res) => res.json(getSiteConfig()));

router.put('/settings', (req, res) => {
  const b = req.body || {};
  const s = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
  const saved = getSetting('site', {});
  const next = { ...saved };
  for (const k of ['unifiedNumber', 'email', 'instagram', 'cr', 'vat']) if (s(b[k]) !== undefined) next[k] = s(b[k]);
  if (next.vat && !/^3\d{13}3$/.test(next.vat)) return res.status(400).json({ error: 'VAT number must be 15 digits, starting and ending with 3' });
  if (b.prepMinutes !== undefined) {
    const n = Number(b.prepMinutes);
    if (!Number.isInteger(n) || n < 3 || n > 60) return res.status(400).json({ error: 'Preparation time must be 3–60 minutes' });
    next.prepMinutes = n;
  }
  if (b.branches && typeof b.branches === 'object') {
    next.branches = { ...(saved.branches || {}) };
    const time = /^([01]\d|2[0-3]):[0-5]\d$/;
    for (const br of defaults.branches) {
      const x = b.branches[br.id]; if (!x) continue;
      const cur = { ...(next.branches[br.id] || {}) };
      if (x.whatsapp !== undefined) {
        const wa = String(x.whatsapp || '').replace(/\D/g, '');
        if (wa && !/^9665\d{8}$/.test(wa)) return res.status(400).json({ error: `WhatsApp for ${br.city.en} must look like 9665XXXXXXXX` });
        cur.whatsapp = wa;
      }
      if (x.phone !== undefined) cur.phone = s(x.phone, 30) || '';
      if (x.maps !== undefined) {
        const m = s(x.maps, 300) || '';
        if (m && !/^https:\/\//.test(m)) return res.status(400).json({ error: 'Map link must start with https://' });
        cur.maps = m;
      }
      if (x.paused !== undefined) cur.paused = !!x.paused;
      if (x.hours && typeof x.hours === 'object') {
        const h = {};
        for (const [day, v] of Object.entries(x.hours)) {
          if (day !== 'all' && !DAYS.includes(day)) continue;
          if (v === null) continue;                                   // null = use "all"
          if (!Array.isArray(v) || !time.test(v[0]) || !time.test(v[1])) return res.status(400).json({ error: `Opening hours for ${br.city.en} are not valid (use HH:MM)` });
          h[day] = [v[0], v[1]];
        }
        if (!h.all) return res.status(400).json({ error: `Set the daily opening hours for ${br.city.en}` });
        cur.hours = h;
      }
      next.branches[br.id] = cur;
    }
  }
  setSetting('site', next);
  res.json(getSiteConfig());
});

module.exports = router;
