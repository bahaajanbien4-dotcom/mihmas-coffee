// Finds and downloads freely licensed menu photos from Wikimedia Commons.
// Used by `npm run photos` and by the "Find another photo" button in the admin panel.
const fs = require('fs');
const path = require('path');
const { db, UPLOAD_DIR, getSetting, setSetting } = require('./db');

const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'MihmasCoffeeSite/1.0 (menu photo download; small business website)'; // required by Wikimedia
const MIN_WIDTH = 700;

// Search terms per menu item (English name), tried in order. Then the category terms below are tried.
const QUERIES = {
  'Espresso': ['espresso cup', 'espresso crema', 'espresso'],
  'Americano': ['caffè americano', 'americano coffee', 'black coffee cup'],
  'Cortado': ['cortado coffee', 'cortado', 'gibraltar coffee'],
  'Flat White': ['flat white coffee', 'flat white'],
  'Cappuccino': ['cappuccino cup', 'cappuccino'],
  'Latte': ['latte art', 'caffè latte'],
  'Spanish Latte': ['café con leche', 'latte glass', 'latte'],
  'Saffron & Cardamom Latte': ['saffron latte', 'turmeric latte', 'latte art heart'],
  'Mocha': ['caffè mocha', 'mocha coffee', 'mochaccino'],
  'Pistachio Latte': ['pistachio latte', 'pistachio drink', 'latte macchiato'],
  'V60 · Ethiopia Guji': ['Hario V60', 'V60 coffee', 'pour over coffee'],
  'V60 · Colombia Huila': ['pour-over coffee', 'pour over coffee', 'coffee dripper'],
  'Chemex for two': ['Chemex coffee', 'Chemex'],
  'Batch brew of the day': ['filter coffee cup', 'drip coffee', 'cup of coffee'],
  'Iced Latte': ['iced latte', 'iced coffee milk'],
  'Iced Spanish Latte': ['iced coffee glass', 'iced coffee'],
  'Cold Brew': ['cold brew coffee', 'cold brew'],
  'Iced V60': ['iced pour over', 'iced americano', 'iced black coffee'],
  'Cold Brew Tonic': ['espresso tonic', 'coffee tonic', 'tonic water glass'],
  'Iced Matcha Latte': ['iced matcha latte', 'iced matcha'],
  'Lemon Mint': ['limonana', 'mint lemonade', 'lemonade mint', 'lemonade glass', 'lemon juice', 'lemonade'],
  'Saudi Coffee · cup with dates': ['Arabic coffee dates', 'coffee and dates', 'gahwa', 'Arabic coffee cup'],
  'Saudi Coffee · dalla (4–5 people)': ['dallah', 'dallah coffee pot', 'Arabic coffee pot'],
  'Saudi Coffee · large dalla (8–10)': ['Arabic coffee dallah', 'Arabic coffee serving', 'dallah'],
  'Saffron Gahwa': ['Arabic coffee finjan', 'Arabic coffee', 'qahwa'],
  'Karak Tea': ['karak chai', 'masala chai', 'milk tea cup'],
  'Red Tea with Mint': ['tea with mint', 'mint tea glass', 'black tea glass'],
  'Matcha Latte': ['matcha latte', 'matcha'],
  'Hot Chocolate': ['hot chocolate cup', 'hot chocolate'],
  'Moroccan Mint Tea · pot': ['Moroccan mint tea', 'Moroccan tea', 'mint tea pot'],
  'Butter Croissant': ['croissant', 'butter croissant'],
  'Pistachio Croissant': ['pistachio croissant', 'croissant'],
  'Date & Tahini Cookie': ['date cookies', 'cookies plate', 'cookies'],
  'San Sebastián Cheesecake': ['Basque burnt cheesecake', 'Basque cheesecake', 'cheesecake'],
  'Saffron Cake': ['saffron cake', 'sponge cake', 'cake slice'],
  'Halloumi & Zaatar Sandwich': ['halloumi sandwich', 'grilled cheese sandwich', 'sandwich'],
  'Turkey & Cheese Croissant': ['croissant sandwich', 'ham cheese croissant'],
  'Ethiopia Guji · 250 g': ['roasted coffee beans', 'coffee beans'],
  'Colombia Huila · 250 g': ['coffee beans closeup', 'coffee beans macro'],
  'Brazil Cerrado · 250 g': ['coffee beans bag', 'coffee beans sack'],
  'Mihmas House Blend · 1 kg': ['freshly roasted coffee', 'coffee roasting', 'coffee bag'],
  'Saudi Coffee Blend · 250 g': ['light roast coffee beans', 'ground coffee', 'cardamom']
};
// Backup terms per category, so every item ends up with a photo
const CATEGORY_QUERIES = {
  espresso: ['coffee cup', 'cup of coffee', 'coffee'],
  brew: ['filter coffee', 'coffee brewing', 'cup of coffee'],
  cold: ['iced coffee', 'iced drink', 'cold drink glass'],
  saudi: ['Arabic coffee', 'dallah', 'dates fruit plate'],
  tea: ['cup of tea', 'tea glass', 'tea'],
  bakery: ['pastry', 'bakery', 'cake'],
  beans: ['coffee beans', 'roasted coffee', 'coffee bean']
};

// Skip results that are clearly not a photo of the food/drink itself
const BAD = /\b(logo|map|diagram|chart|drawing|illustration|icon|sign|menu|label|poster|advert\w*|packag\w*|machine|factory|plantation|farm|tree|flower|plant|portrait|selfie|people|person|woman|man|girl|boy|hand|hands|statue|museum|street|market|building)\b|\.(svg|gif|tiff?)$/i;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const stripHtml = s => String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

async function get(url, asJson = true) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    if (r.status === 429 || r.status >= 500) { await sleep(2500 * attempt); continue; }
    if (!r.ok) throw new Error(`Wikimedia answered HTTP ${r.status}`);
    return asJson ? r.json() : r;
  }
  throw new Error('Wikimedia is busy – try again in a minute');
}

async function search(query, exclude) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', generator: 'search',
    gsrsearch: `${query} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '30',
    prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1200'
  });
  const j = await get(`${API}?${params}`);
  const pages = ((j.query && j.query.pages) || []).sort((a, b) => a.index - b.index);
  for (const p of pages) {
    const title = p.title.replace(/^File:/, '');
    const ii = p.imageinfo && p.imageinfo[0];
    if (!ii || exclude.has(title) || BAD.test(title)) continue;
    if (!/^image\/(jpeg|png)$/.test(ii.mime) || ii.width < MIN_WIDTH) continue;
    const ratio = ii.width / ii.height;
    if (ratio < 0.55 || ratio > 2.4) continue;
    const m = ii.extmetadata || {};
    const license = stripHtml(m.LicenseShortName && m.LicenseShortName.value);
    if (!license || /fair use|non-free|copyrighted/i.test(license)) continue;
    return { title, url: ii.thumburl || ii.url, mime: ii.mime,
      author: stripHtml(m.Artist && m.Artist.value).slice(0, 120) || 'Unknown', license: license.slice(0, 60) };
  }
  return null;
}

const queriesFor = item => [...new Set([
  ...(QUERIES[item.name] || [item.name, item.name.split(/[·(]/)[0].trim()]),
  ...(CATEGORY_QUERIES[item.cat] || [])
])];

// Photos already used by other items + photos rejected for this item
function excludedFor(itemId) {
  const ex = new Set();
  for (const r of db.prepare("SELECT id, photo_credit FROM items WHERE photo_credit != ''").all()) {
    if (r.id === itemId) continue;
    try { ex.add(JSON.parse(r.photo_credit).title); } catch {}
  }
  for (const t of (getSetting('photoRejected', {})[itemId] || [])) ex.add(t);
  return ex;
}

function reject(itemId, title) {
  const all = getSetting('photoRejected', {});
  all[itemId] = [...new Set([...(all[itemId] || []), title])].slice(-50);
  setSetting('photoRejected', all);
}

// Find + download a photo for one item and save it. Returns the credit, or null if nothing suitable was found.
async function fetchPhotoFor(item) {
  const exclude = excludedFor(item.id);
  let found = null;
  for (const q of queriesFor(item)) { found = await search(q, exclude); if (found) break; await sleep(250); }
  if (!found) return null;
  const res = await get(found.url, false);
  const file = `menu-${item.id}-${Date.now().toString(36)}.${found.mime === 'image/png' ? 'png' : 'jpg'}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, file), Buffer.from(await res.arrayBuffer()));
  const old = db.prepare('SELECT photo, photo_credit FROM items WHERE id = ?').get(item.id);
  const credit = { title: found.title, author: found.author, license: found.license };
  db.prepare("UPDATE items SET photo = ?, photo_credit = ?, updated_at = datetime('now') WHERE id = ?")
    .run(`/uploads/${file}`, JSON.stringify(credit), item.id);
  // delete the previous downloaded file (never your own uploads)
  if (old && old.photo_credit && /^\/uploads\/menu-[\w.-]+$/.test(old.photo)) fs.rm(path.join(UPLOAD_DIR, path.basename(old.photo)), { force: true }, () => {});
  return credit;
}

module.exports = { fetchPhotoFor, reject, queriesFor, sleep };
