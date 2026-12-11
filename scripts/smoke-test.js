// End-to-end check of the API using a temporary database. Run: npm run check
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mihmas-test-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_USER = 'admin';
process.env.ADMIN_PASSWORD = 'test-password-123';
process.env.ORDER_WEBHOOK_URL = '';

const app = require('../server/index');
const { db } = require('../server/db');
const { shopNow, checkPickup, isOpenAt } = require('../server/shop-time');
let passed = 0, failed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.log('  ✗ ' + msg); } };

// Make every branch open 24 hours so the test does not depend on the time it runs
db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('site', JSON.stringify({
  branches: Object.fromEntries(['ruh', 'jed', 'khb'].map(id => [id, { hours: { all: ['00:00', '00:00'] } }]))
}));

const server = app.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const req = async (method, url, body) => {
    const res = await fetch(base + url, {
      method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text(), headers: res.headers };
  };
  try {
    console.log('Opening hours');
    const b = { hours: { all: ['06:00', '01:00'], fri: ['13:00', '01:00'] } };
    ok(isOpenAt(b, 1, 7 * 60) && isOpenAt(b, 1, 30) && !isOpenAt(b, 1, 3 * 60), 'open after midnight, closed at 3 AM');
    ok(!isOpenAt(b, 5, 9 * 60) && isOpenAt(b, 5, 14 * 60), 'Friday opens at 1 PM');
    ok(checkPickup({ ...b, paused: true }, 'asap', 10) !== null, 'paused branch refuses orders');
    const now = shopNow();
    ok(/^\d{4}-\d{2}-\d{2}$/.test(now.date) && now.dayIndex >= 0, 'shop time zone works');

    console.log('Public site');
    let r = await req('GET', '/');
    ok(r.status === 200 && r.data.includes('Mihmas'), 'home page served');
    ok(r.headers.get('content-security-policy')?.includes("default-src 'self'"), 'security headers set');
    r = await req('GET', '/admin');
    ok(r.status === 200 && r.data.includes('Admin sign in'), 'admin page served');
    r = await req('GET', '/api/menu');
    ok(r.status === 200 && r.data.length === 42, '42 sample menu items');
    const latte = r.data.find(i => i.name === 'Latte');
    r = await req('GET', '/api/config');
    ok(r.data.branches.length === 3 && r.data.branches.every(x => x.openNow), 'config with 3 open branches');

    console.log('Orders');
    r = await req('POST', '/api/orders', { branch: 'ruh', name: 'Loay Test', mobile: '0551234567', pickup: 'asap',
      lines: [{ id: latte.id, qty: 2, size: 'l', milk: 'oat', extras: ['shot', 'vanilla'], price: 1 }] });
    // Latte 18 + Large 6 + Oat 4 + shot 4 + vanilla 3 = 35 per cup, 70 for two. Browser price is ignored.
    ok(r.status === 201 && r.data.total === 7000, 'order priced by the server (SAR 70)');
    ok(r.data.vat === Math.round(7000 * 15 / 115), 'VAT part calculated (15% included)');
    ok(/^M-\d{4}$/.test(r.data.ref), 'short order number');
    const { ref, token } = r.data;
    r = await req('GET', `/api/orders/${ref}?t=${token}`);
    ok(r.status === 200 && r.data.status === 'new' && r.data.name === 'Loay' && !r.data.mobile, 'tracking works, hides mobile');
    r = await req('GET', `/api/orders/${ref}?t=wrong`);
    ok(r.status === 404, 'tracking needs the secret token');
    r = await req('POST', '/api/orders', { branch: 'ruh', name: 'A', mobile: '123', lines: [] });
    ok(r.status === 400, 'invalid order rejected');

    console.log('Bookings');
    const d = new Date(now.date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 3);
    r = await req('POST', '/api/bookings', { type: 'table', branch: 'jed', name: 'Loay', mobile: '0551234567', date: d.toISOString().slice(0, 10), time: '20:00', guests: 4 });
    ok(r.status === 201 && /^TB-\d{5}$/.test(r.data.ref), 'table booking accepted');
    r = await req('POST', '/api/bookings', { type: 'table', branch: 'jed', name: 'Loay', mobile: '0551234567', date: d.toISOString().slice(0, 10), time: '20:00', guests: 30 });
    ok(r.status === 400, 'table for 30 rejected (needs private event)');

    console.log('Admin');
    r = await req('GET', '/api/admin/orders?view=board');
    ok(r.status === 401, 'admin API blocked without login');
    r = await req('POST', '/api/admin/login', { user: 'admin', password: 'wrong' });
    ok(r.status === 401, 'wrong password rejected');
    r = await req('POST', '/api/admin/login', { user: 'admin', password: 'test-password-123' });
    ok(r.status === 200 && cookie.startsWith('mc_admin='), 'login sets session cookie');
    r = await req('GET', '/api/admin/orders?view=board');
    ok(r.status === 200 && r.data.length === 1 && r.data[0].mobile === '0551234567', 'order on the live board');
    const oid = r.data[0].id;
    for (const st of ['preparing', 'ready']) await req('PATCH', `/api/admin/orders/${oid}`, { status: st });
    r = await req('GET', `/api/orders/${ref}?t=${token}`);
    ok(r.data.status === 'ready', 'customer sees "ready"');
    r = await req('GET', '/api/admin/stats');
    ok(r.status === 200 && r.data.todayOrders === 1 && r.data.todayRevenue === 7000 && r.data.topItems[0].qty === 2, 'sales stats');

    r = await req('PATCH', `/api/admin/items/${latte.id}`, { available: false });
    ok(r.status === 200 && r.data.available === false, 'item marked sold out');
    r = await req('POST', '/api/orders', { branch: 'ruh', name: 'Loay Test', mobile: '0551234567', pickup: 'asap', lines: [{ id: latte.id, qty: 1 }] });
    ok(r.status === 400, 'sold-out item cannot be ordered');
    r = await req('PATCH', `/api/admin/items/${latte.id}`, { priceSar: 19.5 });
    ok(r.data.price === 1950, 'price changed');
    r = await req('POST', '/api/admin/items', { cat: 'cold', name: 'Test Drink', nameAr: 'مشروب', priceSar: 15, kcal: 100 });
    ok(r.status === 201, 'item created');
    r = await req('DELETE', `/api/admin/items/${r.data.id}`);
    ok(r.status === 200, 'item deleted');
    r = await req('POST', '/api/admin/items', { cat: 'cold', name: 'No calories', nameAr: 'x', priceSar: 15 });
    ok(r.status === 400, 'calories required (SFDA)');

    const fd = new FormData();
    fd.append('photo', new Blob([Buffer.from('/9j/4AAQSkZJRgABAQ==', 'base64')], { type: 'image/jpeg' }), 'x.jpg');
    const up = await fetch(base + '/api/admin/upload', { method: 'POST', body: fd, headers: { Cookie: cookie } });
    const upData = await up.json();
    ok(up.status === 201 && (await fetch(base + upData.url)).status === 200, 'photo upload works');

    r = await req('GET', '/api/admin/bookings');
    ok(r.data.length === 1, 'booking visible to admin');
    r = await req('PATCH', `/api/admin/bookings/${r.data[0].id}`, { status: 'confirmed', notes: 'Window table' });
    ok(r.status === 200, 'booking confirmed');

    r = await req('PUT', '/api/admin/settings', { vat: '123' });
    ok(r.status === 400, 'invalid VAT number rejected');
    r = await req('PUT', '/api/admin/settings', { cr: '1010123456', vat: '300000000000003', branches: { khb: { paused: true, whatsapp: '966500000000' } } });
    ok(r.status === 200 && r.data.cr === '1010123456', 'settings saved');
    r = await req('POST', '/api/orders', { branch: 'khb', name: 'Loay Test', mobile: '0551234567', pickup: 'asap', lines: [{ id: latte.id + 1, qty: 1 }] });
    ok(r.status === 400 && /not taking/.test(r.data.error), 'paused branch refuses online orders');

    r = await req('GET', '/api/admin/orders.csv');
    ok(r.status === 200 && r.data.includes(ref), 'CSV export');
    await req('POST', '/api/admin/logout');
    r = await req('GET', '/api/admin/stats');
    ok(r.status === 401, 'logout ends session');
  } catch (err) {
    failed++; console.error(err);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
});
