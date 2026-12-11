// Merges factory defaults (defaults.js) with settings saved from the admin panel.
const defaults = require('./defaults');
const { getSetting } = require('./db');

const BRANCH_EDITABLE = ['phone', 'whatsapp', 'hours', 'paused', 'maps'];

function getSiteConfig() {
  const saved = getSetting('site', {});
  const branches = defaults.branches.map(b => {
    const s = (saved.branches || {})[b.id] || {};
    return { ...b, ...pick(s, BRANCH_EDITABLE) };
  });
  return {
    ...defaults,
    ...pick(saved, ['unifiedNumber', 'email', 'instagram', 'cr', 'vat', 'prepMinutes']),
    branches,
    tz: process.env.SHOP_TZ || 'Asia/Riyadh'
  };
}

const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));

module.exports = { getSiteConfig, BRANCH_EDITABLE };
