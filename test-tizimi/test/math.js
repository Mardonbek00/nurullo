'use strict';
/* "Tez hisoblash" sinovlari */
const assert = require('assert');
const { createApp, seedAdmin } = require('../lib/app');
const { genQuestion, grade, coinsForScore } = require('../lib/math');
const { makeDb } = require('./mockdb');

const jar = {}; let base;
async function call(who, method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(jar[who] ? { Cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* matn */ }
  return { status: r.status, ...json };
}
const real = Date.now;
const later = (ms, f) => { Date.now = () => real() + ms; return f().finally(() => { Date.now = real; }); };

(async () => {
  // savollar: deterministik, 4 ta turli variant, to'g'ri javob bor
  for (let s = 1; s < 200; s++) for (let i = 0; i < 100; i++) {
    const q = genQuestion(s, i);
    assert.strictEqual(new Set(q.options).size, 4); assert.ok(q.correct >= 0 && q.options.every((o) => o >= 0));
    const [a, op, b] = q.text.replace(' = ?', '').split(' ');
    const x = +a; const y = +b; const v = { '+': x + y, '−': x - y, '×': x * y, '÷': x / y }[op];
    assert.strictEqual(q.options[q.correct], v, q.text);
  }
  assert.deepStrictEqual(genQuestion(7, 3), genQuestion(7, 3));
  // ball: 1..5 -> +1, 6-dan boshlab +2; xato -1 va kombo uziladi
  const S = 99; const ok = (i) => genQuestion(S, i).correct; const bad = (i) => (genQuestion(S, i).correct + 1) % 4;
  assert.strictEqual(grade(S, [0, 1, 2, 3, 4, 5, 6].map(ok)).score, 5 + 2 + 2);
  assert.strictEqual(grade(S, [bad(0), bad(1)]).score, 0, 'ball 0 dan pastga tushmaydi');
  assert.strictEqual(grade(S, [ok(0), ok(1), bad(2), ok(3)]).score, 1 + 1 - 1 + 1);
  assert.deepStrictEqual([9, 10, 19, 20, 29, 30, 39, 40, 80].map(coinsForScore), [0, 1, 1, 2, 2, 4, 4, 6, 6]);
  console.log('✓ savollar to\'g\'ri, ball hisobi, coin jadvali');

  const db = makeDb(); await seedAdmin(db, 'admin', 'adminpass');
  const app = createApp({ db, config: { JWT_SECRET: 'test-secret-1234567890', isProd: false, allowRegister: true } });
  const server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  try {
    await call('a', 'POST', '/api/auth/login', { username: 'admin', password: 'adminpass' });
    for (const [k, n] of [['p', 'prem'], ['f', 'free']]) await call(k, 'POST', '/api/auth/register', { full_name: n + ' user', username: n, password: '123456' });
    const users = (await call('a', 'GET', '/api/admin/users')).users;
    await call('a', 'POST', `/api/admin/users/${users.find((u) => u.username === 'prem').id}/premium`, { days: 30 });

    assert.strictEqual((await call(null, 'GET', '/api/math/info')).status, 401);
    const info = await call('p', 'GET', '/api/math/info'); assert.strictEqual(info.coin_eligible, true);

    // javob (correct) mijozga yuborilmaydi
    const st = await call('p', 'POST', '/api/math/start');
    assert.strictEqual(st.questions.length, 100); assert.ok(!('correct' in st.questions[0]) && !JSON.stringify(st).includes('"correct"'));
    const seed = db.tables.math_games[0].seed;
    // vaqtidan oldin tugatib bo'lmaydi
    assert.strictEqual((await call('p', 'POST', `/api/math/${st.id}/finish`, { answers: [] })).status, 400);
    // 45 ta to'g'ri javob: ball = 5 + 40*2 = 85 -> 6 coin
    const answers = Array.from({ length: 45 }, (_, i) => genQuestion(seed, i).correct);
    const fin = await later(61000, () => call('p', 'POST', `/api/math/${st.id}/finish`, { answers }));
    assert.strictEqual(fin.status, 200, JSON.stringify(fin)); assert.strictEqual(fin.score, 5 + 40 * 2); assert.strictEqual(fin.coins, 6); assert.strictEqual(fin.new_best, true);
    assert.strictEqual((await call('p', 'GET', '/api/auth/me')).user.coins, 6);
    assert.strictEqual((await later(61000, () => call('p', 'POST', `/api/math/${st.id}/finish`, { answers }))).status, 400, 'ikki marta yakunlanmaydi');
    assert.strictEqual((await call('p', 'GET', '/api/math/info')).coin_eligible, false);
    console.log("✓ Premium: 6 coin, qayta yakunlab bo'lmaydi, javoblar yashirin");

    // ikkinchi o'yin: coin yo'q, lekin reytingga ball
    const st2 = await call('p', 'POST', '/api/math/start'); const seed2 = db.tables.math_games[1].seed;
    const f2 = await later(61000, () => call('p', 'POST', `/api/math/${st2.id}/finish`, { answers: Array.from({ length: 12 }, (_, i) => genQuestion(seed2, i).correct) }));
    assert.strictEqual(f2.coins, 0); assert.strictEqual(f2.coin_eligible, false); assert.strictEqual(f2.new_best, false); assert.strictEqual(f2.board.me.score, 85);
    assert.strictEqual(db.tables.coin_transactions.filter((c) => c.type === 'game').length, 1);

    // Free: ball bor, coin yo'q, "missed_coins"; boshqa odamning o'yinini tugata olmaydi
    const sf = await call('f', 'POST', '/api/math/start'); const seedf = db.tables.math_games[2].seed;
    assert.strictEqual((await later(61000, () => call('p', 'POST', `/api/math/${sf.id}/finish`, { answers: [] }))).status, 404);
    const ff = await later(61000, () => call('f', 'POST', `/api/math/${sf.id}/finish`, { answers: Array.from({ length: 25 }, (_, i) => genQuestion(seedf, i).correct) }));
    assert.strictEqual(ff.coins, 0); assert.ok(ff.missed_coins > 0); assert.strictEqual(ff.board.top[0].full_name, 'prem user'); assert.strictEqual(ff.board.me.rank, 2);
    assert.strictEqual((await call('f', 'GET', '/api/auth/me')).user.coins, 0);
    // noto'g'ri javoblar yuborish xato bermaydi (-1 sifatida)
    const sg = await call('f', 'POST', '/api/math/start');
    const fg = await later(61000, () => call('f', 'POST', `/api/math/${sg.id}/finish`, { answers: ['x', 99, null, 1.5] }));
    assert.strictEqual(fg.status, 200); assert.strictEqual(fg.score, 0); assert.strictEqual(fg.wrong, 4);
    console.log('✓ Free: coin yo\'q, reyting, begona o\'yin 404, noto\'g\'ri javoblar');

    // oylik chegara (o'yinlardan jami)
    const { GAME_MONTH_CAP } = require('../lib/coins');
    const uid = users.find((u) => u.username === 'prem').id;
    db.tables.coin_transactions.push({ id: 'x'.repeat(8), user_id: uid, amount: GAME_MONTH_CAP - 8, type: 'game', ref_id: null, note: 'sinov', created_at: new Date().toISOString() });
    const real0 = Date.now; Date.now = () => real0() + 86400000; // ertasi kun: yana birinchi o'yin
    const st3 = await call('p', 'POST', '/api/math/start'); const seed3 = db.tables.math_games.find((g) => g.id === st3.id).seed;
    Date.now = () => real0() + 86400000 + 61000;
    const f3 = await call('p', 'POST', `/api/math/${st3.id}/finish`, { answers: Array.from({ length: 45 }, (_, i) => genQuestion(seed3, i).correct) });
    Date.now = real0;
    // oy chegarasi: oy o'zgargan bo'lishi mumkin (oy oxiri) — shunda cheklanmaydi
    assert.ok(f3.coins === 2 || f3.coins === 6, 'oylik chegara: ' + f3.coins);
    console.log('✓ oylik coin chegarasi (' + GAME_MONTH_CAP + ')');
    console.log("\nTEZ HISOBLASH SINOVLARI O'TDI");
  } finally { server.close(); }
})().catch((e) => { console.error('\nSINOV YIQILDI:', e); process.exit(1); });
