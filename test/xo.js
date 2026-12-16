'use strict';
const assert = require('assert');
const { createApp, seedAdmin } = require('../lib/app');
const { makeDb } = require('./mockdb');
const { evaluate } = require('../lib/xo');

const jar = {}; let base;
async function call(who, method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(jar[who] ? { Cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { /* matn */ }
  return { http: r.status, ...j };
}
const real = Date.now;
const later = (ms, f) => { Date.now = () => real() + ms; return f().finally(() => { Date.now = real; }); };

(async () => {
  assert.deepStrictEqual(evaluate('XXX......').winner, 'X'); assert.strictEqual(evaluate('XOXXOOOXX').winner, 'draw'); assert.strictEqual(evaluate('X.O......').winner, null);
  const db = makeDb(); await seedAdmin(db, 'admin', 'adminpass');
  const app = createApp({ db, config: { JWT_SECRET: 'test-secret-1234567890', isProd: false, allowRegister: true } });
  const server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const n of ['ua1', 'ub2', 'uc3']) await call(n, 'POST', '/api/auth/register', { full_name: n, username: n, password: '123456' });
    assert.strictEqual((await call(null, 'POST', '/api/xo/random')).http, 401);

    // do'st bilan
    const f = await call('ua1', 'POST', '/api/xo/friend'); assert.ok(f.code, JSON.stringify(f));
    assert.strictEqual((await call('ua1', 'POST', `/api/xo/${f.code}/join`)).http, 400);
    assert.strictEqual((await call('ub2', 'POST', `/api/xo/${f.code}/join`)).http, 200);
    assert.strictEqual((await call('uc3', 'POST', `/api/xo/${f.code}/join`)).http, 400);
    assert.strictEqual((await call('uc3', 'GET', `/api/xo/${f.code}`)).http, 403);
    const mv = (who, cell) => call(who, 'POST', `/api/xo/${f.code}/move`, { cell });
    assert.strictEqual((await mv('ub2', 0)).http, 400, 'X birinchi yuradi');
    assert.strictEqual((await mv('ua1', 4)).http, 200);
    assert.strictEqual((await mv('ua1', 0)).http, 400, 'navbat');
    assert.strictEqual((await mv('ub2', 4)).http, 400, 'band katak');
    assert.strictEqual((await mv('ub2', 0)).http, 200);
    await mv('ua1', 1); await mv('ub2', 3);
    const w = await mv('ua1', 7); // 1,4,7
    assert.strictEqual(w.status, 'finished'); assert.strictEqual(w.winner, 'X'); assert.strictEqual(w.result, 'win'); assert.deepStrictEqual(w.line, [1, 4, 7]);
    assert.strictEqual((await mv('ub2', 8)).http, 400);
    assert.strictEqual((await call('ub2', 'GET', `/api/xo/${f.code}`)).result, 'lose');
    // qayta o'ynash
    const rm = await call('ub2', 'POST', `/api/xo/${f.code}/rematch`); assert.ok(rm.code && rm.code !== f.code);
    const rm2 = await call('ua1', 'POST', `/api/xo/${f.code}/rematch`); assert.strictEqual(rm2.code, rm.code);
    assert.strictEqual((await call('ua1', 'GET', `/api/xo/${rm.code}`)).status, 'playing');
    // durang
    const d = await call('ua1', 'POST', '/api/xo/friend'); await call('ub2', 'POST', `/api/xo/${d.code}/join`);
    const seq = [['ua1', 0], ['ub2', 1], ['ua1', 2], ['ub2', 4], ['ua1', 3], ['ub2', 5], ['ua1', 7], ['ub2', 6], ['ua1', 8]];
    let last; for (const [who, c] of seq) last = await call(who, 'POST', `/api/xo/${d.code}/move`, { cell: c });
    assert.strictEqual(last.winner, 'draw'); assert.strictEqual(last.result, 'draw');
    // vaqt tugashi
    const t = await call('ua1', 'POST', '/api/xo/friend'); await call('ub2', 'POST', `/api/xo/${t.code}/join`);
    const to = await later(50000, () => call('ub2', 'GET', `/api/xo/${t.code}`));
    assert.strictEqual(to.status, 'finished'); assert.strictEqual(to.winner, 'O'); assert.strictEqual(to.result, 'win');
    // tasodifiy raqib
    const r1 = await call('ua1', 'POST', '/api/xo/random'); assert.strictEqual(r1.matched, false);
    assert.strictEqual((await call('ua1', 'POST', '/api/xo/random')).code, r1.code, 'takror ochmaydi');
    const r2 = await call('uc3', 'POST', '/api/xo/random'); assert.strictEqual(r2.matched, true); assert.strictEqual(r2.code, r1.code);
    assert.strictEqual((await call('ua1', 'GET', `/api/xo/${r1.code}`)).status, 'playing');
    // eskirgan kutish bekor bo'ladi, unga qo'shilmaydi
    const r3 = await call('ua1', 'POST', '/api/xo/random');
    const r4 = await later(4 * 60000, () => call('ub2', 'POST', '/api/xo/random')); assert.strictEqual(r4.matched, false); assert.notStrictEqual(r4.code, r3.code);
    // bosh sahifa
    const home = await call('ua1', 'GET', '/api/xo/home'); assert.strictEqual(home.stats.won, 1); assert.strictEqual(home.stats.draw, 1);
    // bir vaqtda ikki yurish: faqat bittasi o'tadi
    const c = await call('ua1', 'POST', '/api/xo/friend'); await call('ub2', 'POST', `/api/xo/${c.code}/join`);
    const race = await Promise.all([call('ua1', 'POST', `/api/xo/${c.code}/move`, { cell: 0 }), call('ua1', 'POST', `/api/xo/${c.code}/move`, { cell: 1 })]);
    assert.strictEqual(race.filter((x) => x.http === 200).length, 1);
    console.log("\nXO SINOVLARI O'TDI");
  } finally { server.close(); }
})().catch((e) => { console.error('✗', e); process.exit(1); });
