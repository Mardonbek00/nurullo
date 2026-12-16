'use strict';
/* Prava (YHQ): biletlar, marafon, real imtihon */
const assert = require('assert');
const { createApp, seedAdmin } = require('../lib/app');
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
  const db = makeDb(); await seedAdmin(db, 'admin', 'adminpass');
  const app = createApp({ db, config: { JWT_SECRET: 'test-secret-1234567890', isProd: false, allowRegister: true } });
  const server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  try {
    await call('a', 'POST', '/api/auth/login', { username: 'admin', password: 'adminpass' });
    await call('s', 'POST', '/api/auth/register', { full_name: 'Ali', username: 'ali', password: '123456' });
    await call('t', 'POST', '/api/auth/register', { full_name: 'Vali', username: 'vali', password: '123456' });
    assert.strictEqual((await call('s', 'GET', '/api/admin/prava')).status, 403);
    assert.strictEqual((await call('s', 'POST', '/api/admin/prava/biletlar', { from: 1, to: 3 })).status, 403);

    // admin: 3 ta bilet yaratish (takror yaratilmaydi)
    assert.strictEqual((await call('a', 'POST', '/api/admin/prava/biletlar', { from: 1, to: 3 })).added, 3);
    assert.strictEqual((await call('a', 'POST', '/api/admin/prava/biletlar', { from: 2, to: 4 })).added, 1);
    let ad = await call('a', 'GET', '/api/admin/prava'); assert.strictEqual(ad.biletlar.length, 4);
    const T = Object.fromEntries(ad.biletlar.map((b) => [b.number, b.id]));
    // 1- va 2-bilet: 20 tadan, 3-bilet: 5 ta, 4-bilet: bo'sh. To'g'ri javob har doim 0-variant ('T')
    const qs = (n, tag) => Array.from({ length: n }, (_, i) => ({ text: `${tag} savol ${i + 1}`, options: ['T', 'x', 'y', 'z'], correct_index: 0, explanation: `izoh ${tag}${i + 1}` }));
    for (const [n, c] of [[1, 20], [2, 20], [3, 5]]) assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${T[n]}/questions/bulk`, { questions: qs(c, 'B' + n) })).status, 200);
    ad = await call('a', 'GET', '/api/admin/prava'); assert.strictEqual(ad.total_questions, 45);
    // oddiy talaba ro'yxatida Prava fani ko'rinmaydi
    const subj = await call('s', 'GET', '/api/subjects'); assert.ok(!JSON.stringify(subj).includes('Prava'), 'Prava fani oddiy fanlarda yo\'q');
    console.log('✓ admin: biletlar yaratish, savol qo\'shish; oddiy fanlarda ko\'rinmaydi');

    // home: bo'sh bilet (4) ko'rinmaydi
    let home = await call('s', 'GET', '/api/prava/home');
    assert.deepStrictEqual(home.biletlar.map((b) => [b.number, b.count, b.state]), [[1, 20, 'new'], [2, 20, 'new'], [3, 5, 'new']]);
    assert.strictEqual(home.total_questions, 45); assert.strictEqual(home.real.can_start, true);

    // ---- BILET 1 ----
    const st = await call('s', 'POST', '/api/prava/start', { mode: 'bilet', test_id: T[1] });
    assert.strictEqual(st.status, 200); assert.strictEqual(st.resumed, false);
    assert.strictEqual((await call('s', 'POST', '/api/prava/start', { mode: 'bilet', test_id: T[1] })).id, st.id, 'davom ettiriladi');
    let g = await call('s', 'GET', `/api/prava/${st.id}`);
    assert.strictEqual(g.title, 'Bilet 1'); assert.strictEqual(g.total, 20); assert.strictEqual(g.questions.length, 20);
    assert.deepStrictEqual(g.questions.map((q) => q.text), qs(20, 'B1').map((q) => q.text), 'tartib saqlanadi');
    assert.ok(!JSON.stringify(g).includes('correct_index') && !JSON.stringify(g).includes('izoh'), "to'g'ri javob yashirin");
    assert.strictEqual((await call('t', 'GET', `/api/prava/${st.id}`)).status, 404, 'begona o\'yin');
    const Q = g.questions;
    const right = (q) => q.options.indexOf('T');
    // 1-savol: to'g'ri
    let a = await call('s', 'POST', `/api/prava/${st.id}/answer`, { question_id: Q[0].id, index: right(Q[0]) });
    assert.strictEqual(a.done.ok, true); assert.strictEqual(a.done.correct, right(Q[0])); assert.strictEqual(a.answered, 1); assert.strictEqual(a.wrong, 0); assert.match(a.done.explanation, /izoh B11/);
    // qayta yuborish (boshqa variant bilan) — birinchi javob saqlanadi
    a = await call('s', 'POST', `/api/prava/${st.id}/answer`, { question_id: Q[0].id, index: (right(Q[0]) + 1) % 4 });
    assert.strictEqual(a.done.ok, true); assert.strictEqual(a.answered, 1);
    // 2-savol: xato
    a = await call('s', 'POST', `/api/prava/${st.id}/answer`, { question_id: Q[1].id, index: (right(Q[1]) + 1) % 4 });
    assert.strictEqual(a.done.ok, false); assert.strictEqual(a.wrong, 1); assert.strictEqual(a.done.correct, right(Q[1]));
    // noto'g'ri kiritishlar
    assert.strictEqual((await call('s', 'POST', `/api/prava/${st.id}/answer`, { question_id: Q[2].id, index: 9 })).status, 400);
    assert.strictEqual((await call('s', 'POST', `/api/prava/${st.id}/answer`, { question_id: 'zzz', index: 0 })).status, 400);
    // boshqa bilet savoli bu o'yinda yo'q
    const other = db.tables.questions.find((q) => q.test_id === T[2]);
    assert.strictEqual((await call('s', 'POST', `/api/prava/${st.id}/answer`, { question_id: other.id, index: 0 })).status, 400);
    // davom ettirish: javob berilgan savollar natijasi bilan, boshlanish joyi 3-savol
    g = await call('s', 'GET', `/api/prava/${st.id}`);
    assert.strictEqual(g.start, 2); assert.strictEqual(g.questions[0].done.ok, true); assert.strictEqual(g.questions[1].done.ok, false); assert.strictEqual(g.questions[2].done, undefined);
    home = await call('s', 'GET', '/api/prava/home'); const b1 = home.biletlar[0];
    assert.deepStrictEqual([b1.state, b1.answered, b1.wrong], ['playing', 2, 1]);
    // bir vaqtda ikkita javob — ikkalasi ham hisoblanadi
    const par = await Promise.all([2, 3].map((i) => call('s', 'POST', `/api/prava/${st.id}/answer`, { question_id: Q[i].id, index: right(Q[i]) })));
    assert.ok(par.every((x) => x.answered >= 3 && !x.error), JSON.stringify(par)); assert.strictEqual((await call('s', 'GET', `/api/prava/${st.id}`)).answered, 4);
    // qolganini: 1 ta xato qo'shamiz (jami 2 ta) -> o'tadi
    for (let i = 4; i < 20; i++) a = await call('s', 'POST', `/api/prava/${st.id}/answer`, { question_id: Q[i].id, index: i === 4 ? (right(Q[i]) + 1) % 4 : right(Q[i]) });
    assert.strictEqual(a.status, 'finished'); assert.strictEqual(a.wrong, 2); assert.strictEqual(a.passed, true); assert.strictEqual(a.answered, 20);
    assert.strictEqual((await call('s', 'POST', `/api/prava/${st.id}/answer`, { question_id: Q[0].id, index: 0 })).status, 400, 'tugagan o\'yinga javob yo\'q');
    home = await call('s', 'GET', '/api/prava/home'); assert.deepStrictEqual([home.biletlar[0].state, home.biletlar[0].wrong, home.biletlar[0].passed], ['done', 2, true]);
    // qayta yechish: yangi o'yin; 3 ta xato -> o'tmaydi
    const st2 = await call('s', 'POST', '/api/prava/start', { mode: 'bilet', test_id: T[1] }); assert.notStrictEqual(st2.id, st.id);
    const g2 = await call('s', 'GET', `/api/prava/${st2.id}`); let a2;
    for (let i = 0; i < 20; i++) a2 = await call('s', 'POST', `/api/prava/${st2.id}/answer`, { question_id: g2.questions[i].id, index: (right(g2.questions[i]) + (i < 3 ? 1 : 0)) % 4 });
    assert.strictEqual(a2.wrong, 3); assert.strictEqual(a2.passed, false);
    // variantlar tartibi o'yin bo'yicha doimiy
    assert.deepStrictEqual((await call('s', 'GET', `/api/prava/${st2.id}`)).questions.map((q) => q.options), g2.questions.map((q) => q.options));
    console.log('✓ bilet: tartib, yashirin javob, javob/izoh, qayta yuborish, davom ettirish, poyga, o\'tish/yiqilish, qayta yechish');

    // ---- MARAFON: hamma savollar (45) ----
    const mr = await call('s', 'POST', '/api/prava/start', { mode: 'marafon' });
    let m = await call('s', 'GET', `/api/prava/${mr.id}`);
    assert.strictEqual(m.total, 45); assert.strictEqual(m.questions.length, 45); assert.strictEqual(m.questions[0].text, 'B1 savol 1'); assert.strictEqual(m.questions[44].text, 'B3 savol 5');
    await call('s', 'POST', `/api/prava/${mr.id}/answer`, { question_id: m.questions[0].id, index: (right(m.questions[0]) + 1) % 4 });
    home = await call('s', 'GET', '/api/prava/home'); assert.deepStrictEqual([home.marafon.answered, home.marafon.wrong, home.marafon.total], [1, 1, 45]);
    assert.strictEqual((await call('s', 'POST', '/api/prava/start', { mode: 'marafon' })).id, mr.id, 'marafon davom etadi');
    assert.notStrictEqual((await call('s', 'POST', '/api/prava/start', { mode: 'marafon', restart: true })).id, mr.id, 'yangidan');
    assert.strictEqual(db.tables.prava_sessions.find((x) => x.id === mr.id).status, 'abandoned');
    console.log('✓ marafon: hamma savollar tartib bilan, davom etish, qayta boshlash');

    // ---- REAL IMTIHON ----
    const rl = await call('s', 'POST', '/api/prava/start', { mode: 'real' });
    let r = await call('s', 'GET', `/api/prava/${rl.id}`);
    assert.strictEqual(r.total, 20); assert.ok(r.remaining_sec > 1100 && r.remaining_sec <= 1200); assert.strictEqual(new Set(r.questions.map((q) => q.id)).size, 20);
    assert.ok(new Set(r.questions.map((q) => q.text.split(' ')[0])).size >= 2, 'aralash');
    // 18 ta javob (1 ta xato), 2 tasi javobsiz -> vaqt tugagach: xato = 1 + 2 = 3 -> o'tmaydi
    for (let i = 0; i < 18; i++) await call('s', 'POST', `/api/prava/${rl.id}/answer`, { question_id: r.questions[i].id, index: (right(r.questions[i]) + (i === 0 ? 1 : 0)) % 4 });
    const late = await later(21 * 60000, () => call('s', 'POST', `/api/prava/${rl.id}/answer`, { question_id: r.questions[18].id, index: 0 }));
    assert.strictEqual(late.status, 400); assert.match(late.error || '', /Vaqt tugadi/);
    const fin = await call('s', 'GET', `/api/prava/${rl.id}`);
    assert.strictEqual(fin.status, 'finished'); assert.strictEqual(fin.errors, 3); assert.strictEqual(fin.passed, false); assert.strictEqual(fin.unanswered, 2);
    // yaxshi urinish: hammasi to'g'ri, oldinroq "Yakunlash" -> 2 ta javobsiz = 2 xato -> o'tadi
    const rl2 = await call('s', 'POST', '/api/prava/start', { mode: 'real' }); const r2 = await call('s', 'GET', `/api/prava/${rl2.id}`);
    for (let i = 0; i < 18; i++) await call('s', 'POST', `/api/prava/${rl2.id}/answer`, { question_id: r2.questions[i].id, index: right(r2.questions[i]) });
    const f2 = await call('s', 'POST', `/api/prava/${rl2.id}/finish`); assert.strictEqual(f2.errors, 2); assert.strictEqual(f2.passed, true);
    home = await call('s', 'GET', '/api/prava/home'); assert.strictEqual(home.real.last.length, 2); assert.strictEqual(home.real.last[0].passed, true); assert.strictEqual(home.real.last[1].wrong, 3);
    // boshqa foydalanuvchining progressi alohida
    home = await call('t', 'GET', '/api/prava/home'); assert.ok(home.biletlar.every((b) => b.state === 'new') && home.marafon === null && home.real.last.length === 0);
    console.log("✓ real imtihon: 20 savol, 20 daqiqa, vaqt tugashi, javobsiz = xato, 2 xatogacha o'tadi");
    console.log("\nPRAVA SINOVLARI O'TDI");
  } finally { server.close(); }
})().catch((e) => { console.error('\nSINOV YIQILDI:', e); process.exit(1); });
