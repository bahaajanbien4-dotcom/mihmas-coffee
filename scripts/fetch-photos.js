// Finds a real, freely licensed photo for every menu item on Wikimedia Commons,
// downloads it into data/uploads and saves the photographer + licence (shown on the Photo credits page).
//
//   npm run photos                         -> items that have no photo yet
//   npm run photos -- --redo "Cortado"     -> replace the photo of one (or more) items with the next match
//   npm run photos -- --force              -> look again for every downloaded photo
//
// Easier: in Admin → Menu & prices, click "Another photo" next to any item.
// Photos you uploaded yourself in the admin panel are NEVER replaced.
require('dotenv').config();
const { db, rowToItem } = require('../server/db');
const { fetchPhotoFor, reject, sleep } = require('../server/commons');

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const REDO = args.includes('--redo') ? args.filter(a => !a.startsWith('--')).map(a => a.toLowerCase()) : [];

async function main() {
  const items = db.prepare('SELECT * FROM items ORDER BY cat, sort, id').all().map(rowToItem);
  const log = { ok: 0, skipped: 0, failed: [] };
  if (REDO.length && !items.some(i => REDO.some(r => i.name.toLowerCase().startsWith(r)))) {
    console.log('No menu item starts with: ' + REDO.join(', ')); return;
  }
  for (const item of items) {
    const mine = item.photo && !item.photoCredit;                     // uploaded by you → never touch
    const redo = REDO.some(r => item.name.toLowerCase().startsWith(r));
    if (REDO.length && !redo) continue;
    if (mine || (item.photo && !FORCE && !redo)) { log.skipped++; continue; }
    try {
      if (item.photoCredit && (redo || FORCE)) reject(item.id, item.photoCredit.title);
      const credit = await fetchPhotoFor(item);
      if (!credit) throw new Error('no suitable free photo found');
      log.ok++; console.log(`✓ ${item.name}  ←  ${credit.title}`);
    } catch (e) {
      log.failed.push(`${item.name}: ${e.message}`); console.log(`✗ ${item.name}: ${e.message}`);
    }
    await sleep(400);                                                 // be polite to Wikimedia
  }
  console.log(`\nDownloaded ${log.ok} photo(s).${log.skipped ? ` Skipped ${log.skipped} item(s) that already have a photo.` : ''}`);
  if (log.failed.length) console.log('\nNo photo found (these keep the drawn picture – upload your own in the admin panel):\n  ' + log.failed.join('\n  '));
  if (log.ok) console.log('\nCheck the menu. To swap a photo, click "Another photo" in Admin → Menu & prices.');
}

main().catch(e => {
  console.error('\nCould not reach Wikimedia Commons:', e.message);
  console.error('Check your internet connection (or VPN/firewall) and try again.');
  process.exit(1);
});
