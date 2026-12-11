// Opening hours and "now" in the shop's time zone (Asia/Riyadh by default).
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const toMin = hhmm => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
const tz = () => process.env.SHOP_TZ || 'Asia/Riyadh';

// { dayIndex 0-6, minutes since midnight, date 'YYYY-MM-DD' } in the shop time zone
function shopNow(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23'
  }).formatToParts(date).map(x => [x.type, x.value]));
  return {
    dayIndex: DAYS.indexOf(p.weekday.toLowerCase().slice(0, 3)),
    minutes: Number(p.hour) * 60 + Number(p.minute),
    date: `${p.year}-${p.month}-${p.day}`
  };
}

const hoursFor = (branch, dayIndex) => (branch.hours && (branch.hours[DAYS[dayIndex]] || branch.hours.all)) || null;

// Is the branch open on weekday `dayIndex` at minute `m`? Handles closing after midnight.
function isOpenAt(branch, dayIndex, m) {
  const today = hoursFor(branch, dayIndex);
  if (today) {
    const o = toMin(today[0]), c = toMin(today[1]);
    if (o < c ? (m >= o && m < c) : m >= o) return true;
  }
  const y = hoursFor(branch, (dayIndex + 6) % 7);             // yesterday's session running past midnight
  if (y) {
    const o = toMin(y[0]), c = toMin(y[1]);
    if (c <= o && m < c) return true;
  }
  return false;
}

function isOpenNow(branch, now = shopNow()) { return isOpenAt(branch, now.dayIndex, now.minutes); }

// Checks a pickup choice ('asap' or 'HH:MM'). Returns an error message or null.
function checkPickup(branch, pickup, prepMinutes, now = shopNow()) {
  if (branch.paused) return 'This branch is not taking online orders right now';
  if (pickup === 'asap') {
    return isOpenNow(branch, now) ? null : 'This branch is closed now. Choose a pickup time when it is open';
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(pickup)) return 'Pickup time is not valid';
  const t = toMin(pickup);
  const ahead = (t - now.minutes + 1440) % 1440;
  if (ahead < prepMinutes) return `Pickup time must be at least ${prepMinutes} minutes from now`;
  if (ahead > 8 * 60) return 'You can order up to 8 hours ahead';
  const day = t >= now.minutes ? now.dayIndex : (now.dayIndex + 1) % 7;
  return isOpenAt(branch, day, t) ? null : 'The branch is closed at that time';
}

module.exports = { shopNow, isOpenAt, isOpenNow, checkPickup, hoursFor, DAYS, toMin };
