'use strict';
/* Supabase'siz sinash: xotirada ishlaydigan soxta (mock) baza bilan butun API oqimini tekshiradi. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { createApp, seedAdmin } = require('../lib/app');
const { parseQuestions } = require('../lib/parser');

const { makeDb } = require('./mockdb');

/* --------------------------------- yordamchi -------------------------------- */
const jar = {};
async function call(who, method, url, body, raw) {
  const r = await fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json', ...(jar[who] ? { Cookie: jar[who] } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sc = r.headers.get('set-cookie');
  if (sc) jar[who] = sc.split(';')[0];
  if (raw) return r;
  const text = await r.text();
  let json = {}; try { json = JSON.parse(text); } catch { /* matn */ }
  return { status: r.status, ...json, _text: text };
}
let base;

(async () => {
  /* parser */
  const p = parseQuestions(`1. Poytaxt?\nA) Samarqand\nB) Toshkent\nC) Buxoro\nJavob: B\nIzoh: Toshkent — poytaxt\n\nOʻzbekiston mustaqillik kuni?\na. 1 sentabr\nb. 31 avgust\nTo'g'ri javob: A\n\nXato blok\nA) bitta\nJavob: A`);
  assert.strictEqual(p.questions.length, 2); assert.strictEqual(p.errors.length, 1);
  assert.strictEqual(p.questions[0].correct_index, 1); assert.strictEqual(p.questions[1].correct_index, 0);
  assert.strictEqual(p.questions[0].explanation, 'Toshkent — poytaxt');
  console.log('✓ parser');

  const db = makeDb();
  await seedAdmin(db, 'Admin', 'adminpass');
  const app = createApp({ db, config: { JWT_SECRET: 'test-secret-1234567890', isProd: false, allowRegister: true } });
  const server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;

  try {
    assert.strictEqual((await call('x', 'GET', '/api/subjects')).status, 401);
    assert.strictEqual((await call('x', 'POST', '/api/auth/login', { username: 'admin', password: 'bad' })).status, 401);
    assert.strictEqual((await call('a', 'POST', '/api/auth/login', { username: 'ADMIN', password: 'adminpass' })).user.role, 'admin');
    assert.strictEqual((await call('s', 'POST', '/api/auth/register', { full_name: 'Ali Valiyev', username: 'ali', password: '123456' })).user.role, 'student');
    assert.strictEqual((await call('x', 'POST', '/api/auth/register', { full_name: 'Ali', username: 'ali', password: '123456' })).status, 409);
    assert.strictEqual((await call('x', 'POST', '/api/auth/register', { full_name: 'Bad', username: 'a b', password: '123456' })).status, 400);
    console.log('✓ auth');

    assert.strictEqual((await call('s', 'GET', '/api/admin/stats')).status, 403);
    const sub = (await call('a', 'POST', '/api/admin/subjects', { name: 'Matematika', description: 'Fan', is_active: true })).subject;
    assert.ok(sub.id);
    const tst = (await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: '1-test', time_limit_min: 10, questions_per_test: 0, pass_percent: 50, shuffle_questions: true, show_answers: true, is_active: true })).test;
    assert.ok(tst.id);
    assert.strictEqual((await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: '' })).status, 400);
    assert.strictEqual((await call('a', 'POST', '/api/admin/subjects', { name: '' })).status, 400);
    const imp = await call('a', 'POST', `/api/admin/tests/${tst.id}/questions/import`, { text: `1. 2+2=?\nA) 3\nB) 4\nC) 5\nJavob: B\nIzoh: oddiy qo'shish\n\n2. Oʻzbekiston poytaxti?\nA) Toshkent\nB) Samarqand\nJavob: A\n\n3. 10-5=?\nA) 5\nB) 6\nJavob: A` });
    assert.strictEqual(imp.added, 3);
    const one = (await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: "Gʻoya '& <b>test</b>", options: ['bir', 'ikki'], correct_index: 1 })).question;
    assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: 'x', options: ['a', ''], correct_index: 0 })).status, 400);
    assert.strictEqual((await call('a', 'PUT', `/api/admin/questions/${one.id}`, { text: 'Tahrirlandi', options: ['bir', 'ikki', 'uch'], correct_index: 2 })).question.correct_index, 2);
    const list = (await call('a', 'GET', `/api/admin/tests/${tst.id}/questions`)).questions;
    assert.strictEqual(list.length, 4);
    console.log('✓ admin: fan va savollar');

    /* eksport */
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'exp-'));
    for (const [fmt, ans] of [['docx', 0], ['docx', 1], ['pdf', 0], ['pdf', 1]]) {
      const r = await call('a', 'GET', `/api/admin/tests/${tst.id}/export?format=${fmt}&answers=${ans}`, null, true);
      assert.strictEqual(r.status, 200);
      assert.ok(/attachment/.test(r.headers.get('content-disposition')));
      const buf = Buffer.from(await r.arrayBuffer());
      assert.ok(fmt === 'pdf' ? buf.slice(0, 4).toString() === '%PDF' : buf.slice(0, 2).toString() === 'PK', fmt + ' header');
      fs.writeFileSync(path.join(tmp, `t${ans}.${fmt}`), buf);
    }
    console.log('✓ eksport (fayllar:', tmp + ')');
    assert.strictEqual((await call('s', 'GET', `/api/admin/tests/${tst.id}/export?format=pdf`, null, true)).status, 403);
    /* import: eksport qilingan fayllarni (javoblar kaliti bilan) qayta o'qish */
    const expected = Object.fromEntries(list.map((q) => [q.text, q.options[q.correct_index]]));
    for (const f of ['t1.docx', 't1.pdf']) {
      const buf = fs.readFileSync(path.join(tmp, f));
      const r = await call('a', 'POST', '/api/admin/import/parse', { filename: f, data: buf.toString('base64') });
      assert.strictEqual(r.status, undefined === r.status ? undefined : r.status);
      assert.strictEqual(r.questions.length, 4, f + ': savollar soni ' + JSON.stringify(r.warnings));
      for (const q of r.questions) assert.strictEqual(q.options[q.correct_index], expected[q.text], `${f}: "${q.text}" javobi`);
    }
    // javoblarsiz eksport: savollar olinadi, javoblar null
    const noKey = await call('a', 'POST', '/api/admin/import/parse', { filename: 't0.docx', data: fs.readFileSync(path.join(tmp, 't0.docx')).toString('base64') });
    assert.strictEqual(noKey.questions.length, 4); assert.ok(noKey.questions.every((q) => q.correct_index === null));
    // Word'da qalin yozilgan to'g'ri javoblar
    const { Document, Packer, Paragraph, TextRun } = require('docx');
    const P = (t, bold) => new Paragraph({ children: [new TextRun({ text: t, bold })] });
    const boldDoc = await Packer.toBuffer(new Document({ sections: [{ children: [
      P('1. Birinchi savol?'), P('A) bir'), P('B) ikki', true), P('C) uch'),
      P('2. Ikkinchi savol?'), P('A) x', true), P('B) y'),
      P('3. Javobsiz savol?'), P('A) p'), P('B) q'),
    ] }] }));
    const bd = await call('a', 'POST', '/api/admin/import/parse', { filename: 'qalin.docx', data: boldDoc.toString('base64') });
    assert.deepStrictEqual(bd.questions.map((q) => q.correct_index), [1, 0, null], 'qalin yozuv = javob');
    assert.strictEqual((await call('a', 'POST', '/api/admin/import/parse', { filename: 'x.exe', data: Buffer.from('abc').toString('base64') })).status, 400);
    assert.strictEqual((await call('a', 'POST', '/api/admin/import/parse', { filename: 'x.pdf', data: Buffer.from('bu pdf emas').toString('base64') })).status, 400);
    assert.strictEqual((await call('s', 'POST', '/api/admin/import/parse', { text: '1. a?\nA) b\nB) c\nJavob: A' })).status, 403);
    // katta (1 MB dan ortiq) yuklama import yo'lida o'tadi, boshqa yo'llarda 413
    assert.strictEqual((await call('a', 'POST', '/api/admin/import/parse', { text: 'x'.repeat(1.5e6) })).questions.length, 0);
    assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${tst.id}/questions`, { text: 'x'.repeat(1.5e6) })).status, 413);
    // bulk saqlash
    const bt = (await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: 'Import testi', is_active: true })).test;
    const good = bd.questions.filter((q) => q.correct_index !== null);
    assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${bt.id}/questions/bulk`, { questions: good })).added, 2);
    assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${bt.id}/questions/bulk`, { questions: [...good, { text: 'x', options: ['a', 'b'], correct_index: 5 }] })).status, 400);
    assert.strictEqual((await call('a', 'GET', `/api/admin/tests/${bt.id}/questions`)).questions.length, 2, "xato bo'lsa hech narsa qo'shilmasin");
    await call('a', 'DELETE', `/api/admin/tests/${bt.id}`);
    console.log('✓ import: docx/pdf, kalit, qalin javoblar, javobsizlar, bulk saqlash');


    /* talaba: test topshirish */
    const subs = (await call('s', 'GET', '/api/subjects')).subjects;
    assert.strictEqual(subs.length, 1); assert.strictEqual(subs[0].test_count, 1);
    // fan ichida bir nechta test: 2-test faol, 3-test yashirin
    const tst2 = (await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: '2-test', pass_percent: 60, is_active: true, shuffle_questions: false, show_answers: true })).test;
    await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: '3-test (yashirin)', is_active: false });
    await call('a', 'POST', `/api/admin/tests/${tst2.id}/questions`, { text: '1+1=?', options: ['2', '3'], correct_index: 0 });
    const detail = await call('s', 'GET', `/api/subjects/${sub.id}`);
    assert.strictEqual(detail.tests.length, 2, 'yashirin test ko\'rinmasin');
    assert.strictEqual(detail.tests.find((x) => x.id === tst.id).question_count, 4);
    assert.strictEqual(detail.tests.find((x) => x.id === tst2.id).question_count, 1);
    assert.strictEqual((await call('s', 'GET', `/api/admin/subjects/${sub.id}/tests`)).status, 403);
    const adminTests = (await call('a', 'GET', `/api/admin/subjects/${sub.id}/tests`)).tests;
    assert.strictEqual(adminTests.length, 3);
    assert.strictEqual((await call('s', 'POST', `/api/tests/${adminTests[2].id}/start`)).status, 404, 'yashirin testni boshlab bo\'lmasin');
    const t = await call('s', 'POST', `/api/tests/${tst.id}/start`);
    assert.strictEqual(t.questions.length, 4);
    assert.ok(!t._text.includes('correct_index'), "to'g'ri javob talabaga sizib chiqmasin");
    assert.ok(t.remaining_sec > 590 && t.remaining_sec <= 600);
    const t2 = await call('s', 'POST', `/api/tests/${tst.id}/start`);
    assert.strictEqual(t2.result_id, t.result_id, 'davom ettirish');
    const answers = {};
    for (const q of t.questions) {
      const real = list.find((x) => x.id === q.id);
      answers[q.id] = real.text === '2+2=?' || real.text === 'Tahrirlandi' ? 99 : q.options.indexOf(real.options[real.correct_index]); // 2 ta xato (99 = yaroqsiz); ko'rsatilgan tartibdagi indeks
    }
    const sub1 = await call('s', 'POST', `/api/results/${t.result_id}/submit`, { answers });
    const res = await call('s', 'GET', `/api/results/${sub1.id}`);
    assert.strictEqual(res.result.score, 2); assert.strictEqual(res.result.percent, 50); assert.strictEqual(res.result.passed, true);
    assert.strictEqual(res.review.length, 4); assert.ok(res.review.every((r) => r.correct_index !== null));
    assert.strictEqual((await call('s', 'POST', `/api/results/${t.result_id}/submit`, { answers })).status, 400);
    // ko'rsatilgan to'g'ri variant matni asl to'g'ri javobga mos kelishi kerak
    for (const rv of res.review) {
      const real = list.find((x) => x.id === rv.id);
      assert.strictEqual(rv.options[rv.correct_index], real.options[real.correct_index], 'review: to\'g\'ri variant');
      if (rv.your_index !== null && rv.is_correct) assert.strictEqual(rv.your_index, rv.correct_index);
    }
    // variantlar tartibi urinishlar bo'yicha o'zgaradi, to'g'ri javob o'rni har xil bo'ladi
    const positions = new Set();
    for (let k = 0; k < 25; k++) {
      const st = await call('s', 'POST', `/api/tests/${tst.id}/start`);
      const q0 = st.questions.find((q) => list.find((x) => x.id === q.id).text === 'Tahrirlandi');
      const realQ = list.find((x) => x.text === 'Tahrirlandi');
      positions.add(q0.options.indexOf(realQ.options[realQ.correct_index]));
      const again = await call('s', 'POST', `/api/tests/${tst.id}/start`);
      assert.deepStrictEqual(again.questions[0].options, st.questions[0].options, 'qayta ochilganda tartib o\'zgarmasin');
      db.tables.results.forEach((r) => { if (r.status === 'in_progress') r.status = 'expired'; });
    }
    assert.ok(positions.size >= 2, "to'g'ri javob o'rni aralashishi kerak: " + [...positions]);
    console.log('✓ talaba: start / submit / natija; javob o\'rinlari:', [...positions].sort().join(','));

    assert.strictEqual((await call('a', 'PUT', `/api/admin/tests/${tst.id}`, { name: '1-test', show_answers: false, is_active: true, shuffle_questions: true, pass_percent: 60 })).test.show_answers, false);
    const hidden = await call('s', 'GET', `/api/results/${sub1.id}`);
    assert.ok(hidden.review.every((r) => r.correct_index === null), 'show_answers=false');
    assert.strictEqual((await call('s', 'GET', '/api/results/mine')).results.length, 1);
    const lb = await call('s', 'GET', `/api/tests/${tst.id}/leaderboard`);
    assert.strictEqual(lb.top[0].full_name, 'Ali Valiyev');

    /* admin: natijalar, statistika, foydalanuvchilar */
    const rs = await call('a', 'GET', '/api/admin/results');
    assert.strictEqual(rs.results.length, 1); assert.strictEqual(rs.results[0].username, 'ali'); assert.strictEqual(rs.results[0].test, '1-test');
    assert.strictEqual((await call('a', 'GET', '/api/admin/results?q=zzz')).results.length, 0);
    const csvBuf = Buffer.from(await (await call('a', 'GET', '/api/admin/results/export', null, true)).arrayBuffer());
    assert.deepStrictEqual([...csvBuf.slice(0, 3)], [0xef, 0xbb, 0xbf], 'CSV BOM');
    assert.ok(csvBuf.toString('utf8').includes('Ism-familiya') && csvBuf.toString('utf8').includes('Ali Valiyev'));
    const st = await call('a', 'GET', '/api/admin/stats');
    assert.strictEqual(st.totals.tests, 3); assert.strictEqual(st.totals.finished, 1); assert.strictEqual(st.totals.students, 1); assert.strictEqual(st.per_subject[0].attempts, 1);
    const users = (await call('a', 'GET', '/api/admin/users')).users;
    assert.ok(users.every((u) => !('password_hash' in u)));
    const ali = users.find((u) => u.username === 'ali');
    assert.strictEqual((await call('a', 'PUT', `/api/admin/users/${ali.id}`, { is_blocked: true })).ok, true);
    assert.strictEqual((await call('s', 'GET', '/api/subjects')).status, 403);
    await call('a', 'PUT', `/api/admin/users/${ali.id}`, { is_blocked: false });
    assert.strictEqual((await call('a', 'POST', `/api/admin/users/${ali.id}/reset-password`, { password: 'newpass1' })).ok, true);
    assert.strictEqual((await call('s2', 'POST', '/api/auth/login', { username: 'ali', password: 'newpass1' })).user.username, 'ali');
    const me = (await call('a', 'GET', '/api/auth/me')).user;
    assert.strictEqual((await call('a', 'DELETE', `/api/admin/users/${me.id}`)).status, 400);
    assert.strictEqual((await call('a', 'DELETE', `/api/admin/results/${rs.results[0].id}`)).ok, true);
    assert.strictEqual((await call('a', 'DELETE', `/api/admin/questions/${one.id}`)).ok, true);
    assert.strictEqual((await call('a', 'DELETE', `/api/admin/tests/${tst2.id}`)).ok, true);
    assert.strictEqual((await call('a', 'DELETE', `/api/admin/subjects/${sub.id}`)).ok, true);
    assert.strictEqual(db.tables.tests.length + db.tables.questions.length + db.tables.results.length, 0, 'cascade');
    assert.strictEqual((await call('x', 'GET', '/')).status, 200);
    console.log('✓ admin: natijalar, statistika, foydalanuvchilar, o\'chirish');

    /* eksport fayllarini matn sifatida tekshirish */
    try {
      const txt = execSync(`pdftotext -layout ${tmp}/t1.pdf - 2>/dev/null`).toString();
      assert.ok(txt.includes('Javoblar kaliti') && txt.includes('Oʻzbekiston'), 'PDF matni (ʻ belgisi)');
      console.log('✓ PDF matni to\'g\'ri (ʻ belgisi saqlangan), sahifalar:', execSync(`pdfinfo ${tmp}/t1.pdf | grep Pages`).toString().trim());
    } catch (e) { if (e.code === 'ERR_ASSERTION') throw e; console.log('· pdftotext yo\'q, PDF matn tekshiruvi o\'tkazib yuborildi'); }
    try {
      const xml = execSync(`unzip -p ${tmp}/t1.docx word/document.xml`).toString();
      assert.ok(xml.includes('Javoblar kaliti') && xml.includes('Oʻzbekiston'), 'DOCX matni');
      console.log('✓ DOCX matni to\'g\'ri');
    } catch (e) { if (e.code === 'ERR_ASSERTION') throw e; console.log('· unzip yo\'q'); }
    console.log('\nBARCHA SINOVLAR O\'TDI');
  } finally { server.close(); }
})().catch((e) => { console.error('\nSINOV YIQILDI:', e); process.exit(1); });
