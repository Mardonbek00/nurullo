'use strict';
/* "So'z topish" o'yini sinovlari (soxta baza bilan) */
const assert = require('assert');
const { createApp, seedAdmin } = require('../lib/app');
const { feedback } = require('../lib/words');
const { tokenize, normalize, validWord, seedWords } = require('../lib/wordlist');
const { makeDb } = require('./mockdb');

const jar = {};
let base;
async function call(who, method, url, body) {
  const r = await fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json', ...(jar[who] ? { Cookie: jar[who] } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* matn */ }
  return { status: r.status, ...json };
}

(async () => {
  /* katak (tile) ajratish */
  assert.deepStrictEqual(tokenize("O'rdak"), ["o'", 'r', 'd', 'a', 'k']);
  assert.deepStrictEqual(tokenize('mushuk'), ['m', 'u', 'sh', 'u', 'k']);
  assert.deepStrictEqual(tokenize('ʻqarg‘a'.replace('ʻ', '')), ['q', 'a', 'r', "g'", 'a']);
  assert.deepStrictEqual(tokenize("bo‘ri"), ['b', "o'", 'r', 'i']);
  assert.strictEqual(tokenize('hello1'), null);
  assert.strictEqual(tokenize('wolf'), null, 'w yo\'q');
  assert.ok(validWord('ayiq') && validWord("o'rdak") && !validWord('ota') && !validWord('maktab'));
  assert.strictEqual(normalize('Qarg`a'), "qarg'a");
  const seed = seedWords();
  assert.ok(seed.length > 200 && seed.every((s) => validWord(s.word)));
  assert.strictEqual(new Set(seed.map((s) => s.word)).size, seed.length, 'takror yo\'q');
  /* Wordle hisobi: takroriy harflar */
  const A = (w) => tokenize(w);
  assert.deepStrictEqual(feedback(A('olma'), A('olma')), [2, 2, 2, 2]);
  assert.deepStrictEqual(feedback(A('anor'), A('aaaa')), [2, 0, 0, 0], 'bitta a bor');
  assert.deepStrictEqual(feedback(A('kitob'), A('bokit')), [1, 1, 1, 1, 1].map((x, i) => (i === 3 ? 1 : x)));
  assert.deepStrictEqual(feedback(A('oqim'), A('mooq')), [1, 1, 0, 1]);
  assert.deepStrictEqual(feedback(A("o'rdak"), A("o'rmon")), [2, 2, 0, 0, 0]);
  console.log("✓ katak ajratish, so'zlar ro'yxati, Wordle hisobi");

  const db = makeDb();
  await seedAdmin(db, 'admin', 'adminpass');
  const app = createApp({ db, config: { JWT_SECRET: 'test-secret-1234567890', isProd: false, allowRegister: true } });
  const server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  try {
    await call('a', 'POST', '/api/auth/login', { username: 'admin', password: 'adminpass' });
    await call('p', 'POST', '/api/auth/register', { full_name: 'Prem User', username: 'prem', password: '123456' });
    await call('f', 'POST', '/api/auth/register', { full_name: 'Free User', username: 'free', password: '123456' });
    const users = (await call('a', 'GET', '/api/admin/users')).users;
    await call('a', 'POST', `/api/admin/users/${users.find((u) => u.username === 'prem').id}/premium`, { days: 30 });

    assert.strictEqual((await call(null, 'GET', '/api/word/today')).status, 401);
    const t = await call('p', 'GET', '/api/word/today');
    assert.strictEqual(t.status, 200);
    assert.ok(t.length >= 4 && t.length <= 5 && t.category);
    assert.strictEqual(t.answer, null, 'javob yashirin'); assert.strictEqual(t.attempts, 0);
    assert.ok(!JSON.stringify(t).includes(db.tables.word_daily[0].word), 'javob javobda yo\'q');
    // bir kun uchun bitta so'z (ikki foydalanuvchi uchun bir xil)
    const t2 = await call('f', 'GET', '/api/word/today');
    assert.strictEqual(t2.length, t.length); assert.strictEqual(db.tables.word_daily.length, 1);
    const answer = db.tables.word_daily[0].word; const L = t.length;
    console.log("✓ bugungi so'z: yashirin, hamma uchun bir xil");

    // noto'g'ri kiritishlar
    assert.strictEqual((await call('p', 'POST', '/api/word/guess', { guess: 'a1b2' })).status, 400);
    assert.strictEqual((await call('p', 'POST', '/api/word/guess', { guess: 'ab' })).status, 400, 'uzunlik');
    assert.strictEqual((await call('p', 'POST', '/api/word/guess', {})).status, 400);

    // Premium: 3-urinishda yutadi -> 7-3 = 4 coin
    const wrong = (n) => { // javobdan farqli, to'g'ri uzunlikdagi so'zlar
      const pool = seed.map((s) => s.word).filter((w) => w !== answer && tokenize(w).length === L);
      return pool[n];
    };
    let g = await call('p', 'POST', '/api/word/guess', { guess: wrong(0) });
    assert.strictEqual(g.status, 200); assert.strictEqual(g.attempts, 1); assert.strictEqual(g.state, 'playing');
    assert.strictEqual(g.last.result.length, L);
    assert.strictEqual((await call('p', 'POST', '/api/word/guess', { guess: wrong(0) })).status, 400, 'takroriy taxmin');
    g = await call('p', 'POST', '/api/word/guess', { guess: wrong(1) }); assert.strictEqual(g.attempts, 2);
    g = await call('p', 'POST', '/api/word/guess', { guess: answer.toUpperCase() });
    assert.strictEqual(g.attempts, 3); assert.strictEqual(g.answer, answer); assert.deepStrictEqual(g.last.result, Array(L).fill(2));
    assert.strictEqual(g.coins, 4); assert.strictEqual(g.stats.won, 1); assert.strictEqual(g.stats.streak, 1);
    assert.strictEqual((await call('p', 'GET', '/api/auth/me')).user.coins, 4);
    assert.strictEqual((await call('p', 'POST', '/api/word/guess', { guess: wrong(2) })).status, 400, "o'yin tugagan");
    const tt = await call('p', 'GET', '/api/word/today'); assert.strictEqual(tt.state, 'won'); assert.strictEqual(tt.guesses.length, 3);
    assert.strictEqual(db.tables.coin_transactions.filter((c) => c.type === 'game').length, 1);
    // reytingga kiradi
    const lb = await call('p', 'GET', '/api/leaderboard?period=week');
    assert.ok(JSON.stringify(lb).includes('Prem User'), "o'yin coini reytingda");
    console.log("✓ Premium yutuq: 3-urinish = 4 coin, takrorlanmaydi, reytingga kiradi");

    // Free: yutadi, lekin coin yo'q
    for (let i = 0; i < 1; i++) await call('f', 'POST', '/api/word/guess', { guess: wrong(0) });
    g = await call('f', 'POST', '/api/word/guess', { guess: answer });
    assert.strictEqual(g.coins, 0); assert.strictEqual(g.missed_coins, 5); assert.strictEqual(g.is_premium, false);
    assert.strictEqual((await call('f', 'GET', '/api/auth/me')).user.coins, 0);
    console.log("✓ Free yutadi, coin yo'q, 'missed_coins' ko'rsatiladi");

    // yutqazish: 6 ta xato -> javob ochiladi, coin yo'q
    await call('l', 'POST', '/api/auth/register', { full_name: 'Lost User', username: 'lost', password: '123456' });
    const uid = (await call('a', 'GET', '/api/admin/users')).users.find((u) => u.username === 'lost').id;
    await call('a', 'POST', `/api/admin/users/${uid}/premium`, { days: 30 });
    let last;
    for (let i = 0; i < 6; i++) { last = await call('l', 'POST', '/api/word/guess', { guess: wrong(i) }); assert.strictEqual(last.status, 200); }
    assert.strictEqual(last.attempts, 6); assert.strictEqual(last.answer, answer); assert.strictEqual(last.coins, 0);
    assert.strictEqual((await call('l', 'GET', '/api/word/today')).state, 'lost');
    assert.strictEqual(last.stats.won, 0); assert.strictEqual(last.stats.played, 1);
    console.log("✓ yutqazish: javob ochiladi, coin yo'q");

    // 6-urinishda yutish = 1 coin
    await call('q', 'POST', '/api/auth/register', { full_name: 'Q User', username: 'quser', password: '123456' });
    const qid = (await call('a', 'GET', '/api/admin/users')).users.find((u) => u.username === 'quser').id;
    await call('a', 'POST', `/api/admin/users/${qid}/premium`, { days: 30 });
    for (let i = 0; i < 5; i++) await call('q', 'POST', '/api/word/guess', { guess: wrong(i) });
    g = await call('q', 'POST', '/api/word/guess', { guess: answer }); assert.strictEqual(g.coins, 1);

    // poyga: bir vaqtda ikki so'rov -> bitta urinish hisoblanadi yoki 409/400
    await call('r', 'POST', '/api/auth/register', { full_name: 'R User', username: 'ruser', password: '123456' });
    const rs = await Promise.all([call('r', 'POST', '/api/word/guess', { guess: wrong(0) }), call('r', 'POST', '/api/word/guess', { guess: wrong(1) })]);
    assert.ok(rs.some((x) => x.status === 200));
    assert.strictEqual(db.tables.word_games.find((x) => x.user_id === db.tables.users.find((u) => u.username === 'ruser').id).attempts, rs.filter((x) => x.status === 200).length);
    console.log("✓ 6-urinish = 1 coin, bir vaqtdagi so'rovlar");

    // ertangi so'z: so'zlar takrorlanmaydi (bugungisi chetlanadi)
    const realNow = Date.now; Date.now = () => realNow() + 86400000;
    const tm = await call('p', 'GET', '/api/word/today');
    Date.now = realNow;
    assert.strictEqual(tm.state, 'playing'); assert.strictEqual(tm.attempts, 0);
    assert.strictEqual(db.tables.word_daily.length, 2); assert.notStrictEqual(db.tables.word_daily[1].word, answer);
    // seriya: ertaga ham yutsa 2
    Date.now = () => realNow() + 86400000;
    const ans2 = db.tables.word_daily[1].word;
    const w2 = await call('p', 'POST', '/api/word/guess', { guess: ans2 });
    Date.now = realNow;
    assert.strictEqual(w2.stats.streak, 2); assert.strictEqual(w2.coins, 6);
    console.log("✓ ertaga yangi so'z, seriya (streak) = 2");

    // admin: so'zlar boshqaruvi
    assert.strictEqual((await call('p', 'GET', '/api/admin/words')).status, 403);
    const list = await call('a', 'GET', '/api/admin/words'); assert.ok(list.total > 200 && list.words[0].tiles >= 4);
    assert.strictEqual((await call('a', 'POST', '/api/admin/words', { word: 'ota' })).status, 400, 'qisqa');
    assert.strictEqual((await call('a', 'POST', '/api/admin/words', { word: 'maktab' })).status, 400, 'uzun');
    assert.strictEqual((await call('a', 'POST', '/api/admin/words', { word: 'ayiq' })).status, 409, 'takror');
    const nw = await call('a', 'POST', '/api/admin/words', { word: "Ko‘prik".slice(0, 0) + 'tikuv', category: 'Kasb' });
    assert.strictEqual(nw.status, 200, JSON.stringify(nw));
    const bulk = await call('a', 'POST', '/api/admin/words/bulk', { text: "tog'li - Tabiat\nyulduz, sayyor\nolma\nxxx1\nshoyi", category: 'Boshqa' });
    assert.strictEqual(bulk.status, 200); assert.strictEqual(bulk.skipped, 1, 'olma bor'); assert.ok(bulk.added >= 2 && bulk.invalid >= 2, JSON.stringify(bulk));
    assert.ok((await call('a', 'GET', '/api/admin/words?q=tog')).words.some((x) => x.word === "tog'li" && x.category === 'Tabiat'));
    await call('a', 'PUT', `/api/admin/words/${nw.id}`, { is_active: false });
    assert.strictEqual(db.tables.word_words.find((x) => x.id === nw.id).is_active, false);
    assert.strictEqual((await call('a', 'DELETE', `/api/admin/words/${nw.id}`)).status, 200);
    // kunlik so'z o'zgarmaydi, hatto ro'yxatdan o'chirilsa ham
    db.tables.word_words = db.tables.word_words.filter((x) => x.word !== answer);
    assert.strictEqual((await call('f', 'GET', '/api/word/today')).length, L);
    console.log("✓ admin: so'z qo'shish/ommaviy/o'chirish/faolsizlantirish");
    console.log("\nSO'Z TOPISH SINOVLARI O'TDI");
  } finally { server.close(); }
})().catch((e) => { console.error('\nSINOV YIQILDI:', e); process.exit(1); });
