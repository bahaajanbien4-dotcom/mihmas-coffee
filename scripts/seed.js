// Loads the sample menu into the database.
//   npm run seed         -> only if the menu is empty
//   npm run seed:reset   -> deletes ALL menu items and reloads the samples (orders and bookings are kept)
require('dotenv').config();
const { db, itemToRow, transaction } = require('../server/db');
const SEED = require('../server/seed-menu.json');

function insertAll() {
  transaction(() => {
    for (const item of SEED) {
      const row = itemToRow(item);
      const cols = Object.keys(row);
      db.prepare(`INSERT INTO items (${cols.join(',')}) VALUES (${cols.map(k => '@' + k).join(',')})`).run(row);
    }
  });
}

function seedIfEmpty() {
  if (db.prepare('SELECT COUNT(*) n FROM items').get().n === 0) {
    insertAll();
    console.log(`Loaded ${SEED.length} sample menu items.`);
  }
}

if (require.main === module) {
  if (process.argv.includes('--reset')) {
    transaction(() => {
      db.prepare('DELETE FROM items').run();
      db.prepare("DELETE FROM sqlite_sequence WHERE name = 'items'").run();
    });
    insertAll();
    console.log(`Reset: loaded ${SEED.length} sample menu items.`);
  } else {
    seedIfEmpty();
    console.log('Done.');
  }
}

module.exports = { seedIfEmpty };
