'use strict';
/* Rasmli savollar sinovlari */
const assert = require('assert');
const { createApp, seedAdmin } = require('../lib/app');
const { makeDb } = require('./mockdb');

const jar = {}; let base;
async function call(who, method, url, body, raw) {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(jar[who] ? { Cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  if (raw) return r;
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* matn */ }
  return { status: r.status, ...json };
}
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

(async () => {
  const db = makeDb(); await seedAdmin(db, 'admin', 'adminpass');
  const app = createApp({ db, config: { JWT_SECRET: 'test-secret-1234567890', isProd: false, allowRegister: true } });
  const server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  try {
    await call('a', 'POST', '/api/auth/login', { username: 'admin', password: 'adminpass' });
    await call('s', 'POST', '/api/auth/register', { full_name: 'Ali', username: 'ali', password: '123456' });
    // yuklash
    assert.strictEqual((await call('s', 'POST', '/api/admin/images', { data: PNG })).status, 403, 'talaba yuklay olmaydi');
    assert.strictEqual((await call('a', 'POST', '/api/admin/images', { data: 'aGVsbG8=' })).status, 400, 'rasm emas');
    assert.strictEqual((await call('a', 'POST', '/api/admin/images', { data: '<script>' })).status, 400);
    assert.strictEqual((await call('a', 'POST', '/api/admin/images', { data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(401 * 1024)]).toString('base64') })).status, 400, 'katta');
    const i1 = (await call('a', 'POST', '/api/admin/images', { data: 'data:image/png;base64,' + PNG })).id;
    const i2 = (await call('a', 'POST', '/api/admin/images', { data: PNG })).id;
    const i3 = (await call('a', 'POST', '/api/admin/images', { data: PNG })).id;
    assert.ok(i1 && i2 && i3);
    // yuklab olish
    const g = await call('s', 'GET', `/api/qimg/${i1}`, null, true);
    assert.strictEqual(g.status, 200); assert.strictEqual(g.headers.get('content-type'), 'image/png'); assert.ok(Buffer.from(await g.arrayBuffer()).length > 50);
    assert.strictEqual((await call(null, 'GET', `/api/qimg/${i1}`, null, true)).status, 401, 'login kerak');
    assert.strictEqual((await call('s', 'GET', '/api/qimg/xyz', null, true)).status, 404);
    console.log('✓ rasm yuklash/yuklab olish, tekshiruvlar');

    // savol: rasmli savol (matnsiz), rasmli variantlar
    const sub = (await call('a', 'POST', '/api/admin/subjects', { name: 'Geometriya', is_active: true })).subject;
    const tst = (await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: 'Shakllar', is_active: true, shuffle_questions: false, show_answers: true })).test;
    const bad = await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: '', options: ['a', 'b'], correct_index: 0 });
    assert.strictEqual(bad.status, 400, 'matn ham rasm ham yo\'q');
    assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: 'x', options: ['a', ''], correct_index: 0 })).status, 400, 'bo\'sh variant');
    assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: 'x', options: ['a', 'b'], correct_index: 0, image_id: 'nope' })).status, 400);
    const q1 = (await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: '', image_id: i1, options: ['Doira', '', ''], option_images: [null, i2, i3], correct_index: 1 })).question;
    assert.ok(q1.id && q1.image_id === i1);
    await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: 'Oddiy savol', options: ['1', '2'], correct_index: 0 });
    // talaba ko'radi: rasmlar variantlar bilan birga aralashadi
    const st = await call('s', 'POST', `/api/tests/${tst.id}/start`);
    const sq = st.questions.find((q) => q.id === q1.id);
    assert.strictEqual(sq.image, i1); assert.strictEqual(sq.options.length, 3); assert.ok(!('correct_index' in sq));
    const mapping = sq.options.map((o, i) => `${o}|${sq.option_images[i]}`).sort();
    assert.deepStrictEqual(mapping, [`Doira|null`, `|${i2}`, `|${i3}`].sort(), 'rasm o\'z varianti bilan qoladi');
    const plain = st.questions.find((q) => q.id !== q1.id); assert.strictEqual(plain.image, null); assert.deepStrictEqual(plain.option_images, [null, null]);
    // to'g'ri javob (i2 rasmli variant) = aralashtirilgan tartibdagi indeks
    const correctShown = sq.option_images.indexOf(i2);
    const sb = await call('s', 'POST', `/api/results/${st.result_id}/submit`, { answers: { [sq.id]: correctShown, [plain.id]: plain.options.indexOf('1') } });
    const res = await call('s', 'GET', `/api/results/${sb.id}`);
    assert.strictEqual(res.result.score, 2, JSON.stringify(res.result));
    const rv = res.review.find((q) => q.id === q1.id); assert.strictEqual(rv.image, i1); assert.strictEqual(rv.option_images[rv.correct_index], i2);
    console.log('✓ rasmli savol/variantlar: aralashganda rasm variant bilan qoladi, baholash to\'g\'ri');

    // tahrirlash: rasm olib tashlash
    const up = await call('a', 'PUT', `/api/admin/questions/${q1.id}`, { text: 'Endi matn', image_id: null, options: ['A', 'B'], correct_index: 0 });
    assert.strictEqual(up.status, 200); assert.strictEqual(up.question.image_id, null); assert.deepStrictEqual(up.question.option_images, [null, null]);
    // tozalash: hech narsada ishlatilmayotgan rasmlar (yangilari 1 soat saqlanadi)
    assert.strictEqual((await call('a', 'POST', '/api/admin/images/cleanup')).removed, 0, 'yangi rasmlar darhol o\'chirilmaydi');
    db.tables.question_images.forEach((i) => { i.created_at = new Date(Date.now() - 2 * 3600000).toISOString(); });
    const cl = await call('a', 'POST', '/api/admin/images/cleanup'); assert.strictEqual(cl.removed, 3); assert.strictEqual(db.tables.question_images.length, 0);
    // Challenge'ga nusxalash rasmni saqlaydi
    const i4 = (await call('a', 'POST', '/api/admin/images', { data: PNG })).id;
    await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: 'Rasmli', image_id: i4, options: ['a', 'b'], correct_index: 0 });
    const gen = await call('a', 'POST', '/api/admin/challenges/generate', { challenge_date: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10), count: 10, test_id: tst.id });
    assert.strictEqual(gen.status, 200); assert.ok(db.tables.questions.some((q) => q.challenge_id && q.image_id === i4), 'Challenge savolida rasm bor');
    // eksport rasmli (matnsiz) savol bilan ishlaydi
    await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: '', image_id: i4, options: ['', 'x'], option_images: [i4, null], correct_index: 0 });
    for (const f of ['docx', 'pdf']) { const r = await call('a', 'GET', `/api/admin/tests/${tst.id}/export?format=${f}`, null, true); assert.strictEqual(r.status, 200, f); }
    console.log('✓ tahrirlash, tozalash, Challenge nusxasi, eksport');
    console.log("\nRASM SINOVLARI O'TDI");
  } finally { server.close(); }
})().catch((e) => { console.error('\nSINOV YIQILDI:', e); process.exit(1); });
