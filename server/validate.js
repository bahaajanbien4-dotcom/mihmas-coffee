// Input checks for menu items, orders and bookings. Order prices are always worked out here,
// on the server, from the database – never trusted from the browser.
const { shopNow, isOpenAt, checkPickup, toMin } = require('./shop-time');

const CATS = ['espresso', 'brew', 'cold', 'saudi', 'tea', 'bakery', 'beans'];
const TAGS = ['signature', 'new', 'vegan', 'iced', 'seasonal', 'decaf'];
const ORDER_STATUSES = ['new', 'preparing', 'ready', 'completed', 'cancelled'];
const BOOKING_STATUSES = ['new', 'confirmed', 'done', 'cancelled'];
const MOBILE = /^(05\d{8}|\+?9665\d{8})$/;

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const cleanMobile = m => String(m || '').replace(/[\s-]/g, '');

/* ---------- Menu item (admin) ---------- */
function validateItem(input = {}) {
  const e = [];
  const sar = Number(input.priceSar ?? (input.price != null ? input.price / 100 : NaN));
  const i = {
    cat: str(input.cat, 20), name: str(input.name, 80), nameAr: str(input.nameAr, 80),
    desc: str(input.desc, 300), descAr: str(input.descAr, 300),
    price: Number.isFinite(sar) ? Math.round(sar * 100) : null,
    kcal: input.kcal === '' || input.kcal == null ? null : int(input.kcal, 0, 3000),
    caffeine: input.caffeine === '' || input.caffeine == null ? null : int(input.caffeine, 0, 1000),
    sizes: !!input.sizes, milk: !!input.milk, extras: !!input.extras,
    tags: Array.isArray(input.tags) ? [...new Set(input.tags.filter(t => TAGS.includes(t)))] : [],
    tone: /^#[0-9a-fA-F]{6}$/.test(input.tone || '') ? input.tone : '#8B5A3C',
    photo: str(input.photo, 300),
    photoCredit: input.photoCredit && typeof input.photoCredit === 'object'
      ? { title: str(input.photoCredit.title, 300), author: str(input.photoCredit.author, 120), license: str(input.photoCredit.license, 60) } : null,
    available: input.available !== false, sort: int(input.sort, -9999, 9999) ?? 0
  };
  if (!CATS.includes(i.cat)) e.push('Category is not valid');
  if (!i.name) e.push('English name is required');
  if (!i.nameAr) e.push('Arabic name is required');
  if (i.price == null || i.price < 100 || i.price > 500000) e.push('Price must be between SAR 1 and SAR 5,000');
  if (i.kcal == null && i.cat !== 'beans') e.push('Calories are required on menus in Saudi Arabia (SFDA)');
  if (i.photo && !/^\/uploads\/[\w.-]+$/.test(i.photo)) e.push('Photo must be an uploaded file');
  return { value: i, errors: e };
}

/* ---------- Order (public) ---------- */
// itemsById: Map of id -> item (from the database). opts: config.options. Returns { value, errors }.
function validateOrder(input = {}, { itemsById, config }) {
  const e = [];
  const branch = config.branches.find(b => b.id === input.branch);
  const o = {
    branch: branch ? branch.id : '', name: str(input.name, 60), mobile: cleanMobile(input.mobile),
    pickup: str(input.pickup, 5) || 'asap', notes: str(input.notes, 300), lang: input.lang === 'ar' ? 'ar' : 'en'
  };
  if (!branch) e.push('Choose a branch');
  if (o.name.length < 2) e.push('Please enter your name');
  if (!MOBILE.test(o.mobile)) e.push('Mobile must be a Saudi number like 05XXXXXXXX');
  if (branch) { const err = checkPickup(branch, o.pickup, config.prepMinutes); if (err) e.push(err); }

  const raw = Array.isArray(input.lines) ? input.lines : [];
  if (!raw.length) e.push('Your cart is empty');
  if (raw.length > 30) e.push('Too many lines in one order');
  const { sizes, milk, extras } = config.options;
  const lines = [];
  let count = 0;
  for (const l of raw.slice(0, 30)) {
    const item = itemsById.get(Number(l && l.id));
    if (!item) { e.push('An item in your cart no longer exists – please remove it'); continue; }
    if (!item.available) { e.push(`${item.name} is sold out right now`); continue; }
    const qty = int(l.qty, 1, 20);
    if (!qty) { e.push(`Quantity for ${item.name} must be 1–20`); continue; }
    count += qty;
    const size = item.sizes ? sizes.find(s => s.id === l.size) || sizes[0] : null;
    const mk = item.milk ? milk.find(m => m.id === l.milk) || milk[0] : null;
    const ex = item.extras && Array.isArray(l.extras)
      ? [...new Set(l.extras)].slice(0, 5).map(id => extras.find(x => x.id === id)).filter(Boolean) : [];
    const unit = item.price + (size ? size.add : 0) + (mk ? mk.add : 0) + ex.reduce((s, x) => s + x.add, 0);
    const kcal = item.kcal == null ? null : Math.round(item.kcal * (size ? size.kcal : 1) + ex.reduce((s, x) => s + x.kcal, 0));
    const cafBase = item.caffeine == null ? 0 : item.caffeine * (size ? size.caf : 1);
    const caf = Math.round(cafBase + ex.reduce((s, x) => s + x.caf, 0));
    lines.push({
      id: item.id, name: item.name, nameAr: item.nameAr, qty, unit, total: unit * qty, kcal,
      caffeine: item.caffeine == null && !caf ? null : caf,
      size: size && { id: size.id, en: size.en, ar: size.ar },
      milk: mk && { id: mk.id, en: mk.en, ar: mk.ar },
      extras: ex.map(x => ({ id: x.id, en: x.en, ar: x.ar })),
      note: str(l.note, 100)
    });
  }
  if (count > 40) e.push('For more than 40 items please call the branch (catering)');
  const total = lines.reduce((s, l) => s + l.total, 0);
  if (total > config.maxOrderSar * 100) e.push(`Online orders are limited to SAR ${config.maxOrderSar}. Please call us for larger orders`);
  const vat = Math.round(total * config.vatRate / (100 + config.vatRate));
  return { value: { ...o, lines, total, vat }, errors: [...new Set(e)] };
}

/* ---------- Booking (public) ---------- */
function validateBooking(input = {}, config) {
  const e = [];
  const branch = config.branches.find(b => b.id === input.branch);
  const b = {
    type: input.type === 'event' ? 'event' : 'table', branch: branch ? branch.id : '',
    name: str(input.name, 60), mobile: cleanMobile(input.mobile), date: str(input.date, 10), time: str(input.time, 5),
    guests: int(input.guests, 1, 300), message: str(input.message, 1000), lang: input.lang === 'ar' ? 'ar' : 'en'
  };
  if (!branch) e.push('Choose a branch');
  if (b.name.length < 2) e.push('Please enter your name');
  if (!MOBILE.test(b.mobile)) e.push('Mobile must be a Saudi number like 05XXXXXXXX');
  const today = shopNow().date;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? new Date(b.date + 'T12:00:00Z') : null;
  if (!d || isNaN(d)) e.push('Choose a date');
  else {
    const days = Math.round((d - new Date(today + 'T12:00:00Z')) / 86400000);
    if (days < 0) e.push('The date is in the past');
    if (days > 90) e.push('Bookings open up to 90 days ahead');
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) e.push('Choose a time');
  if (b.type === 'table' && (b.guests == null || b.guests > 12)) e.push('Tables are for 1–12 guests. For bigger groups choose "Private event"');
  if (b.type === 'event' && (b.guests == null || b.guests < 10)) e.push('Private events are for 10 guests or more');
  if (branch && d && !isNaN(d) && /^\d\d:\d\d$/.test(b.time) && !isOpenAt(branch, d.getUTCDay(), toMin(b.time))) {
    e.push('The branch is closed at that time');
  }
  if (b.date === today && /^\d\d:\d\d$/.test(b.time) && toMin(b.time) < shopNow().minutes + 30) {
    e.push('Please book at least 30 minutes ahead');
  }
  return { value: b, errors: e };
}

module.exports = { validateItem, validateOrder, validateBooking, CATS, TAGS, ORDER_STATUSES, BOOKING_STATUSES, MOBILE };
