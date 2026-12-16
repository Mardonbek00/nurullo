'use strict';
/* Omad g'ildiragi, Duel, Haftalik turnir sinovlari */
const assert = require('assert');
const { createApp, seedAdmin } = require('../lib/app');
const { makeDb } = require('./mockdb');
const { todayStr, addDays } = require('../lib/coins');

const jar = {}; let base;
async function call(who, method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(jar[who] ? { Cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* matn */ }
  return { http: r.status, ...json };
}
const real = Date.now;
const later = (ms, f) => { Date.now = () => real() + ms; return f().finally(() => { Date.now = real; }); };

(async () => {
  const db = makeDb(); await seedAdmin(db, 'admin', 'adminpass');
  const app = createApp({ db, config: { JWT_SECRET: 'test-secret-1234567890', isProd: false, allowRegister: true } });
  const server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  try {
    await call('a', 'POST', '/api/auth/login', { username: 'admin', password: 'adminpass' });
    for (const n of ['prem', 'free', 'third']) await call(n, 'POST', '/api/auth/register', { full_name: n + ' user', username: n, password: '123456' });
    const users = (await call('a', 'GET', '/api/admin/users')).users;
    const uid = (n) => users.find((u) => u.username === n).id;
    await call('a', 'POST', `/api/admin/users/${uid('prem')}/premium`, { days: 30 });

    /* ---------- g'ildirak ---------- */
    assert.strictEqual((await call(null, 'GET', '/api/wheel')).http, 401);
    const w0 = await call('prem', 'GET', '/api/wheel'); assert.strictEqual(w0.slots.length, 8); assert.strictEqual(w0.spun, false);
    const s1 = await call('prem', 'POST', '/api/wheel/spin'); assert.strictEqual(s1.http, 200); assert.ok(s1.slot >= 0 && s1.slot < 8);
    assert.strictEqual((await call('prem', 'POST', '/api/wheel/spin')).http, 409, 'kuniga 1 marta');
    assert.strictEqual((await call('prem', 'GET', '/api/wheel')).spun, true);
    const sf = await call('free', 'POST', '/api/wheel/spin');
    assert.strictEqual(sf.http, 200); assert.strictEqual(sf.coins, 0);
    // tanga yutuqlari faqat Premium'ga
    const me = (await call('free', 'GET', '/api/auth/me')).user; assert.strictEqual(me.coins, 0);
    // taqsimot: ko'p aylantirishda hamma slot chiqadi (server tanlaydi)
    const seen = new Set();
    for (let i = 0; i < 400; i++) { // sinov uchun har bir "kun" uchun yangi foydalanuvchi o'rniga jadvalni tozalaymiz
      db.tables.wheel_spins.length = 0;
      const r = await call('third', 'POST', '/api/wheel/spin'); seen.add(r.slot);
    }
    assert.ok(seen.size >= 7, 'slotlar tasodifiy: ' + [...seen]);
    db.tables.wheel_spins.length = 0;
    console.log("✓ g'ildirak: kuniga 1 marta, Free'ga coin yo'q, taqsimot");

    /* ---------- savollar bazasi ---------- */
    const sub = await call('a', 'POST', '/api/admin/subjects', { name: 'Fan', description: '', is_active: true }); assert.strictEqual(sub.http, 200, JSON.stringify(sub));
    const sid = sub.id || (sub.subject && sub.subject.id);
    const tst = await call('a', 'POST', `/api/admin/subjects/${sid}/tests`, { name: 'T1', is_active: true }); const tid = tst.id || (tst.test && tst.test.id);
    const qs = (n, tag) => Array.from({ length: n }, (_, i) => ({ text: `${tag}${i + 1}`, options: ['T', 'x', 'y', 'z'], correct_index: 0 }));
    assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${tid}/questions/bulk`, { questions: qs(12, 'Q') })).http, 200);

    /* ---------- duel ---------- */
    const base0 = (await call('prem', 'GET', '/api/auth/me')).user.coins;
    const cr = await call('prem', 'POST', '/api/duel', {}); assert.strictEqual(cr.http, 200, JSON.stringify(cr)); assert.strictEqual(cr.code.length, 6);
    // savollar: yaratuvchi raqibsiz ko'rmaydi
    const d0 = await call('prem', 'GET', `/api/duel/${cr.code}`); assert.strictEqual(d0.status, 'waiting'); assert.ok(!d0.questions);
    assert.strictEqual((await call('prem', 'POST', `/api/duel/${cr.code}/join`)).http, 400, "o'zi bilan o'ynamaydi");
    assert.strictEqual((await call('free', 'POST', `/api/duel/${cr.code}/join`)).http, 200);
    assert.strictEqual((await call('third', 'POST', `/api/duel/${cr.code}/join`)).http, 400, 'band');
    assert.strictEqual((await call('third', 'GET', `/api/duel/${cr.code}`)).http, 403);
    let dp = await call('prem', 'GET', `/api/duel/${cr.code}`); assert.strictEqual(dp.status, 'playing'); assert.strictEqual(dp.questions.length, 10);
    assert.ok(!JSON.stringify(dp).includes('correct_index'));
    const play = async (who, nCorrect) => {
      const v = await call(who, 'GET', `/api/duel/${cr.code}`); let last;
      for (let i = 0; i < v.questions.length; i++) {
        const q = v.questions[i]; const want = q.options.indexOf('T');
        const idx = i < nCorrect ? want : (want + 1) % 4;
        last = await call(who, 'POST', `/api/duel/${cr.code}/answer`, { question_id: q.id, index: idx });
        assert.strictEqual(last.ok, i < nCorrect);
      }
      return last;
    };
    await play('free', 4);
    assert.strictEqual((await call('prem', 'GET', `/api/duel/${cr.code}`)).status, 'playing');
    const fin = await play('prem', 8);
    assert.strictEqual(fin.status, 'finished'); assert.strictEqual(fin.result, 'win'); assert.strictEqual(fin.my_score, 8); assert.strictEqual(fin.opp_score, 4); assert.strictEqual(fin.reward, 3);
    assert.strictEqual((await call('prem', 'GET', '/api/auth/me')).user.coins, base0 + 3);
    const lf = await call('free', 'GET', `/api/duel/${cr.code}`); assert.strictEqual(lf.result, 'lose');
    assert.strictEqual((await call('prem', 'POST', `/api/duel/${cr.code}/answer`, { question_id: dp.questions[0].id, index: 0 })).http, 400, 'yakunlangandan keyin javob yo\'q');
    // bir xil juftlik 24 soatda ikkinchi marta mukofot olmaydi
    const cr2 = await call('prem', 'POST', '/api/duel', {}); await call('free', 'POST', `/api/duel/${cr2.code}/join`);
    cr.code = cr2.code; await play('free', 1); const fin2 = await play('prem', 9);
    assert.strictEqual(fin2.result, 'win'); assert.strictEqual(fin2.reward, 0, 'bir juftlik uchun takror mukofot yo\'q');
    assert.strictEqual((await call('prem', 'GET', '/api/auth/me')).user.coins, base0 + 3);
    // Free g'olib: coin yo'q, "missed_coins"
    const cr3 = await call('free', 'POST', '/api/duel', {}); await call('third', 'POST', `/api/duel/${cr3.code}/join`);
    cr.code = cr3.code; await play('third', 2); const f3 = await play('free', 9); assert.strictEqual(f3.result, 'win');
    const f3v = await call('free', 'GET', `/api/duel/${cr3.code}`); assert.strictEqual(f3v.reward, 0); assert.ok(f3v.missed_coins > 0);
    assert.strictEqual((await call('free', 'GET', '/api/auth/me')).user.coins, 0);
    // vaqt tugashi: javob bermagan raqib yutqazadi, durang yo'q
    const cr4 = await call('third', 'POST', '/api/duel', {}); await call('free', 'POST', `/api/duel/${cr4.code}/join`);
    cr.code = cr4.code; await play('third', 3);
    const timed = await later(6 * 60000, () => call('free', 'GET', `/api/duel/${cr4.code}`));
    assert.strictEqual(timed.status, 'finished'); assert.strictEqual(timed.result, 'lose');
    // kutish muddati o'tsa bekor bo'ladi
    const cr5 = await call('third', 'POST', '/api/duel', {});
    assert.strictEqual((await later(31 * 60000, () => call('third', 'GET', `/api/duel/${cr5.code}`))).status, 'cancelled');
    const home = await call('prem', 'GET', '/api/duel/home'); assert.strictEqual(home.stats.won, 2);
    console.log('✓ duel: qo\'shilish, javoblar yashirin, g\'olib, mukofot cheklovlari, vaqt tugashi');

    /* ---------- turnir ---------- */
    const today = todayStr();
    assert.strictEqual((await call('free', 'POST', '/api/admin/tournaments', {})).http, 403);
    assert.strictEqual((await call('a', 'POST', '/api/admin/tournaments', { title: '', starts_on: today, ends_on: today })).http, 400);
    const t = await call('a', 'POST', '/api/admin/tournaments', { title: 'Hafta turniri', starts_on: today, ends_on: today, time_limit_min: 5, prize_text: 'Sovg\'a', prize_coins: [10, 6, 3] });
    assert.strictEqual(t.http, 200, JSON.stringify(t));
    // savol yo'q — boshlab bo'lmaydi
    assert.strictEqual((await call('free', 'POST', `/api/tournaments/${t.id}/start`)).http, 400);
    assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${t.test_id}/questions/bulk`, { questions: qs(6, 'T') })).http, 200);
    // yashirin fan oddiy fanlarda ko'rinmaydi
    assert.ok(!JSON.stringify(await call('free', 'GET', '/api/subjects')).includes('Turnir'));
    const lst = await call('free', 'GET', '/api/tournaments'); assert.strictEqual(lst.active.length, 1); assert.strictEqual(lst.active[0].mine, null);
    const answerAll = (st, nOk) => Object.fromEntries(st.questions.map((q, i) => { const w = q.options.indexOf('T'); return [q.id, i < nOk ? w : (w + 1) % 4]; }));
    const run = async (who, nOk, delayMs = 0) => {
      const st = await call(who, 'POST', `/api/tournaments/${t.id}/start`); assert.strictEqual(st.http, 200, JSON.stringify(st));
      assert.ok(!JSON.stringify(st).includes('correct_index'));
      return later(delayMs, () => call(who, 'POST', `/api/tournaments/${t.id}/submit`, { answers: answerAll(st, nOk) }));
    };
    const rf = await run('free', 4); assert.strictEqual(rf.score, 4); assert.strictEqual(rf.rank, 1);
    assert.strictEqual((await call('free', 'POST', `/api/tournaments/${t.id}/start`)).http, 409, 'bir marta');
    assert.strictEqual((await call('free', 'POST', `/api/tournaments/${t.id}/submit`, { answers: {} })).http, 409);
    const rp = await run('prem', 6); assert.strictEqual(rp.score, 6); assert.strictEqual(rp.rank, 1);
    const rt = await run('third', 6, 6 * 60000); assert.strictEqual(rt.late, true); assert.strictEqual(rt.score, 0); assert.strictEqual(rt.rank, null);
    const b = await call('free', 'GET', `/api/tournaments/${t.id}/board`); assert.strictEqual(b.top.length, 2); assert.strictEqual(b.top[0].name, 'prem user'); assert.strictEqual(b.my_rank, 2);
    assert.strictEqual((await call('prem', 'GET', '/api/auth/me')).user.coins, base0 + 3, 'tugamaguncha mukofot yo\'q');
    // yakunlash: ertasi kuni hisoblanadi, Premium g'olib 10 coin, Free'ga coin yo'q — faqat bir marta
    db.tables.tournaments[0].ends_on = addDays(today, -1); db.tables.tournaments[0].starts_on = addDays(today, -7);
    const lst2 = await call('prem', 'GET', '/api/tournaments'); assert.strictEqual(lst2.active.length, 0); assert.strictEqual(lst2.past[0].top[0].name, 'prem user');
    await call('prem', 'GET', '/api/tournaments'); await call('free', 'GET', `/api/tournaments/${t.id}/board`);
    assert.strictEqual((await call('prem', 'GET', '/api/auth/me')).user.coins, base0 + 13);
    assert.strictEqual((await call('free', 'GET', '/api/auth/me')).user.coins, 0);
    assert.strictEqual(db.tables.coin_transactions.filter((c) => c.type === 'tournament').length, 1);
    assert.strictEqual((await call('third', 'POST', `/api/tournaments/${t.id}/start`)).http, 400, 'tugagan turnir');
    // turnir coini reytingga kirmaydi
    const lb = await call('prem', 'GET', '/api/leaderboard?period=all'); assert.ok(!JSON.stringify(lb).includes('"coins":13'));
    // o'chirish yashirin testni ham o'chiradi
    assert.strictEqual((await call('a', 'DELETE', `/api/admin/tournaments/${t.id}`)).http, 200);
    assert.ok(!db.tables.tests.some((x) => x.id === t.test_id));
    console.log('✓ turnir: admin, savollar yashirin, kech topshirish, reyting, bir martalik hisob-kitob');

    const ex = await call('free', 'GET', '/api/extras/home'); assert.strictEqual(ex.http, 200);
    console.log("\nIJTIMOIY O'YINLAR SINOVLARI O'TDI");
  } finally { server.close(); }
})().catch((e) => { console.error('✗', e); process.exit(1); });
