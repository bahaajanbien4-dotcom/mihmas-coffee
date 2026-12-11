// SQLite database (built into Node.js 22.13+, no build tools needed): schema and helpers.
// Money is stored in halalas (1 SAR = 100 halalas) as integers, so totals never have rounding errors.
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'mihmas.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  cat         TEXT NOT NULL,                 -- espresso | brew | cold | tea | saudi | bakery | beans
  name        TEXT NOT NULL,
  name_ar     TEXT NOT NULL DEFAULT '',
  descr       TEXT NOT NULL DEFAULT '',
  descr_ar    TEXT NOT NULL DEFAULT '',
  price       INTEGER NOT NULL,              -- halalas, VAT included
  kcal        INTEGER,                       -- calories (SFDA menu requirement)
  caffeine    INTEGER,                       -- mg per serving (null = none)
  sizes       INTEGER NOT NULL DEFAULT 0,    -- 1 = offer Small/Medium/Large
  milk        INTEGER NOT NULL DEFAULT 0,    -- 1 = offer milk choice
  extras      INTEGER NOT NULL DEFAULT 0,    -- 1 = offer extra shot / syrups
  tags        TEXT NOT NULL DEFAULT '[]',    -- JSON: signature, new, vegan, hot, iced
  tone        TEXT NOT NULL DEFAULT '#8B5A3C', -- drink colour for the drawn illustration
  photo       TEXT NOT NULL DEFAULT '',      -- /uploads/... (optional)
  available   INTEGER NOT NULL DEFAULT 1,
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ref         TEXT NOT NULL UNIQUE,
  token       TEXT NOT NULL,                 -- secret for the public tracking link
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  branch      TEXT NOT NULL,
  name        TEXT NOT NULL,
  mobile      TEXT NOT NULL,
  pickup      TEXT NOT NULL,                 -- 'asap' or 'HH:MM'
  notes       TEXT NOT NULL DEFAULT '',
  lines       TEXT NOT NULL,                 -- JSON, priced by the server
  total       INTEGER NOT NULL,              -- halalas incl. VAT
  vat         INTEGER NOT NULL,              -- VAT part of total
  status      TEXT NOT NULL DEFAULT 'new',   -- new | preparing | ready | completed | cancelled
  lang        TEXT NOT NULL DEFAULT 'en',
  ip          TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS orders_created ON orders(created_at);

CREATE TABLE IF NOT EXISTS bookings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ref         TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  type        TEXT NOT NULL,                 -- table | event
  branch      TEXT NOT NULL,
  name        TEXT NOT NULL,
  mobile      TEXT NOT NULL,
  date        TEXT NOT NULL,                 -- YYYY-MM-DD
  time        TEXT NOT NULL,                 -- HH:MM
  guests      INTEGER NOT NULL,
  message     TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'new',   -- new | confirmed | done | cancelled
  notes       TEXT NOT NULL DEFAULT '',
  lang        TEXT NOT NULL DEFAULT 'en',
  ip          TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// Upgrade older databases: photo credit (author/licence of a Wikimedia Commons photo)
if (!db.prepare('PRAGMA table_info(items)').all().some(c => c.name === 'photo_credit')) {
  db.exec("ALTER TABLE items ADD COLUMN photo_credit TEXT NOT NULL DEFAULT ''");
}

const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

// Database row -> object used by the API and the website
function rowToItem(r) {
  return {
    id: r.id, cat: r.cat, name: r.name, nameAr: r.name_ar, desc: r.descr, descAr: r.descr_ar,
    price: r.price, kcal: r.kcal, caffeine: r.caffeine,
    sizes: !!r.sizes, milk: !!r.milk, extras: !!r.extras,
    tags: parse(r.tags, []), tone: r.tone, photo: r.photo, photoCredit: parse(r.photo_credit, null), available: !!r.available, sort: r.sort
  };
}

function itemToRow(i) {
  return {
    cat: i.cat, name: i.name, name_ar: i.nameAr || '', descr: i.desc || '', descr_ar: i.descAr || '',
    price: i.price, kcal: i.kcal ?? null, caffeine: i.caffeine ?? null,
    sizes: i.sizes ? 1 : 0, milk: i.milk ? 1 : 0, extras: i.extras ? 1 : 0,
    tags: JSON.stringify(i.tags || []), tone: i.tone || '#8B5A3C', photo: i.photo || '', photo_credit: i.photo && i.photoCredit ? JSON.stringify(i.photoCredit) : '',
    available: i.available === false ? 0 : 1, sort: i.sort || 0
  };
}

function rowToOrder(r, { admin = false } = {}) {
  const o = {
    ref: r.ref, createdAt: r.created_at + 'Z', branch: r.branch, pickup: r.pickup,
    lines: parse(r.lines, []), total: r.total, vat: r.vat, status: r.status, updatedAt: r.updated_at + 'Z',
    name: r.name.split(' ')[0]                                  // public view: first name only
  };
  if (admin) Object.assign(o, { id: r.id, name: r.name, mobile: r.mobile, notes: r.notes, lang: r.lang });
  return o;
}

function getSetting(key, fallback) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return r ? parse(r.value, fallback) : fallback;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

// Run several statements as one all-or-nothing transaction
function transaction(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { db, rowToItem, itemToRow, rowToOrder, getSetting, setSetting, transaction, DATA_DIR, UPLOAD_DIR };
