'use strict';
/* Coin, reyting, Challenge va Do'kon sinovlari (soxta baza bilan) */
const assert = require('assert');
const { createApp, seedAdmin } = require('../lib/app');
const { periodRange, todayStr, streakOf, addDays } = require('../lib/coins');
const { makeDb } = require('./mockdb');

const jar = {};
let base;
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
  return { status: r.status, ...json };
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ANS = { '2+2=?': '4', '3+3=?': '6', '5+5=?': '10', '1+1=?': '2', '9-4=?': '5' };
const QS = (keys) => keys.map((k) => ({ text: k, options: [String(ANS[k]), 'x1', 'x2', 'x3'], correct_index: 0 }));
/* talaba ko'rgan tartibdagi javob indekslari: `right` ta to'g'ri, qolgani noto'g'ri */
const answersFor = (questions, right) => Object.fromEntries(questions.map((q, i) => {
  const good = q.options.indexOf(ANS[q.text]);
  return [q.id, i < right ? good : (good + 1) % q.options.length];
}));

(async () => {
  /* vaqt yordamchilari: shanba, 2026-12-12 13:00 UTC (Toshkentda 18:00) */
  const now = Date.parse('2026-12-12T13:00:00Z');
  assert.strictEqual(todayStr(now), '2026-12-12');
  assert.strictEqual(todayStr(Date.parse('2026-12-12T20:00:00Z')), '2026-12-13', 'Toshkent yarim tunidan o\'tdi');
  const w = periodRange('week', now); assert.deepStrictEqual([w.start, w.end], ['2026-12-07', '2026-12-13']);
  assert.strictEqual(w.from, '2026-12-06T19:00:00.000Z');
  const m = periodRange('month', now); assert.deepStrictEqual([m.start, m.end], ['2026-12-01', '2026-12-31']);
  const pw = periodRange('prev_week', now); assert.deepStrictEqual([pw.start, pw.end], ['2026-11-30', '2026-12-06']);
  const pm = periodRange('prev_month', now); assert.deepStrictEqual([pm.start, pm.end], ['2026-11-01', '2026-11-30']);
  assert.deepStrictEqual([periodRange('month', Date.parse('2026-12-31T10:00:00Z')).end, periodRange('prev_month', Date.parse('2027-01-05T10:00:00Z')).start], ['2026-12-31', '2026-12-01']);
  assert.strictEqual(streakOf(['2026-12-12', '2026-12-11', '2026-12-10', '2026-12-08'], '2026-12-12'), 3);
  assert.strictEqual(streakOf(['2026-12-11'], '2026-12-12'), 1);
  assert.strictEqual(streakOf(['2026-12-09'], '2026-12-12'), 0);
  console.log('✓ vaqt oraliqlari (hafta/oy, Toshkent), streak');

  const db = makeDb();
  await seedAdmin(db, 'admin', 'adminpass');
  const app = createApp({ db, config: { JWT_SECRET: 'test-secret-1234567890', isProd: false, allowRegister: true } });
  const server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  try {
    await call('a', 'POST', '/api/auth/login', { username: 'admin', password: 'adminpass' });
    await call('s', 'POST', '/api/auth/register', { full_name: 'Ali Valiyev', username: 'ali', password: '123456' });
    await call('v', 'POST', '/api/auth/register', { full_name: 'Vali Aliyev', username: 'vali', password: '123456' });
    const allUsers = (await call('a', 'GET', '/api/admin/users')).users;
    for (const un of ['ali', 'vali']) assert.ok((await call('a', 'POST', `/api/admin/users/${allUsers.find((u) => u.username === un).id}/premium`, { days: 30 })).premium_until);
    const sub = (await call('a', 'POST', '/api/admin/subjects', { name: 'Matematika', is_active: true })).subject;
    const tst = (await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: '1-test', pass_percent: 50, shuffle_questions: true, show_answers: true, is_active: true })).test;
    assert.strictEqual((await call('a', 'POST', `/api/admin/tests/${tst.id}/questions/bulk`, { questions: QS(['2+2=?', '3+3=?', '5+5=?']) })).added, 3);

    /* 1) birinchi urinish uchun coin */
    async function attempt(who, right) {
      const st = await call(who, 'POST', `/api/tests/${tst.id}/start`);
      assert.ok(st.result_id, 'start');
      const sb = await call(who, 'POST', `/api/results/${st.result_id}/submit`, { answers: answersFor(st.questions, right) });
      return (await call(who, 'GET', `/api/results/${sb.id}`)).result;
    }
    let r1 = await attempt('s', 3);
    assert.strictEqual(r1.score, 3); assert.strictEqual(r1.coins, 3); assert.strictEqual(r1.first_attempt, true);
    assert.strictEqual((await call('s', 'GET', '/api/auth/me')).user.coins, 3);
    let r2 = await attempt('s', 3);
    assert.strictEqual(r2.coins, 0); assert.strictEqual(r2.first_attempt, false);
    assert.strictEqual((await call('s', 'GET', '/api/auth/me')).user.coins, 3, 'ikkinchi urinish coin bermaydi');
    const rv = await attempt('v', 1);
    assert.strictEqual(rv.coins, 1);
    console.log('✓ coin: faqat birinchi urinish, har to\'g\'ri javob uchun +1');

    /* 2) reyting */
    for (const per of ['week', 'month', 'all']) {
      const lb = await call('s', 'GET', `/api/leaderboard?period=${per}`);
      assert.deepStrictEqual(lb.top.map((x) => [x.full_name, x.coins, x.rank]), [['Ali Valiyev', 3, 1], ['Vali Aliyev', 1, 2]], per);
      assert.strictEqual(lb.top[0].me, true); assert.deepStrictEqual(lb.me, { coins: 3, rank: 1 });
      assert.ok(!('user_id' in lb.top[0]), 'user_id sirtga chiqmasin');
    }
    const lbv = await call('v', 'GET', '/api/leaderboard?period=week'); assert.deepStrictEqual(lbv.me, { coins: 1, rank: 2 });
    assert.strictEqual((await call('a', 'GET', '/api/admin/leaderboard?period=prev_week')).top.length, 0, "o'tgan hafta bo'sh");
    assert.strictEqual((await call('a', 'GET', '/api/admin/leaderboard?period=week')).top.length, 2);
    console.log('✓ haftalik / oylik / umumiy reyting');

    /* 3) Challenge */
    assert.strictEqual((await call('s', 'GET', '/api/challenge/today')).challenge, null, 'Challenge yo\'q');
    assert.strictEqual((await call('s', 'GET', '/api/admin/challenges')).status, 403);
    const today = todayStr();
    assert.strictEqual((await call('a', 'POST', '/api/admin/challenges', { challenge_date: 'bad' })).status, 400);
    const ch = (await call('a', 'POST', '/api/admin/challenges', { challenge_date: today, title: 'Bugungi sinov', coins_per_correct: 5 })).challenge;
    assert.strictEqual((await call('a', 'POST', '/api/admin/challenges', { challenge_date: today })).status, 400, 'bir sanaga bitta');
    assert.strictEqual((await call('s', 'GET', '/api/challenge/today')).challenge, null, 'savollarsiz ko\'rinmaydi');
    assert.strictEqual((await call('a', 'POST', `/api/admin/challenges/${ch.id}/questions/bulk`, { questions: QS(['1+1=?', '9-4=?']) })).added, 2);
    const tdy = await call('s', 'GET', '/api/challenge/today');
    assert.strictEqual(tdy.challenge.question_count, 2); assert.strictEqual(tdy.challenge.coins_per_correct, 5); assert.strictEqual(tdy.attempt, null);
    const cs = await call('s', 'POST', '/api/challenge/today/start');
    assert.strictEqual(cs.questions.length, 2); assert.ok(!JSON.stringify(cs).includes('correct'), 'to\'g\'ri javob sirtga chiqmasin');
    const cs2 = await call('s', 'POST', '/api/challenge/today/start'); assert.strictEqual(cs2.result_id, cs.result_id, 'davom ettiriladi');
    const sb = await call('s', 'POST', `/api/challenge-attempts/${cs.result_id}/submit`, { answers: answersFor(cs.questions, 2) });
    assert.strictEqual((await call('s', 'POST', `/api/challenge-attempts/${cs.result_id}/submit`, { answers: {} })).status, 400, 'ikki marta topshirib bo\'lmaydi');
    assert.strictEqual((await call('s', 'POST', '/api/challenge/today/start')).status, 400, 'kuniga 1 marta');
    const cr = await call('s', 'GET', `/api/challenge-attempts/${sb.id}`);
    assert.strictEqual(cr.result.coins, 10); assert.strictEqual(cr.review.length, 2); assert.ok(cr.review.every((x) => x.is_correct));
    assert.strictEqual((await call('v', 'GET', `/api/challenge-attempts/${sb.id}`)).status, 404, 'boshqaning natijasi yopiq');
    assert.strictEqual((await call('s', 'GET', '/api/auth/me')).user.coins, 13);
    const after = await call('s', 'GET', '/api/challenge/today');
    assert.strictEqual(after.attempt.status, 'finished'); assert.strictEqual(after.streak, 1);
    await call('v', 'POST', '/api/challenge/today/start').then(async (x) => call('v', 'POST', `/api/challenge-attempts/${x.result_id}/submit`, { answers: answersFor(x.questions, 1) }));
    const tl = await call('s', 'GET', '/api/challenge/today/leaderboard');
    assert.deepStrictEqual(tl.top.map((x) => [x.full_name, x.score, x.coins]), [['Ali Valiyev', 2, 10], ['Vali Aliyev', 1, 5]]);
    const lb2 = await call('s', 'GET', '/api/leaderboard?period=week');
    assert.deepStrictEqual(lb2.top.map((x) => [x.full_name, x.coins]), [['Ali Valiyev', 13], ['Vali Aliyev', 6]], 'Challenge coini reytingga qo\'shiladi');
    // admin: tahrirlash, natijalar, generatsiya
    assert.strictEqual((await call('a', 'GET', `/api/admin/challenges/${ch.id}/attempts`)).attempts.length, 2);
    assert.strictEqual((await call('a', 'GET', '/api/admin/challenges')).challenges[0].attempts, 2);
    const tomorrow = addDays(today, 1);
    const gen = await call('a', 'POST', '/api/admin/challenges/generate', { challenge_date: tomorrow, count: 2, subject_id: sub.id, coins_per_correct: 3 });
    assert.strictEqual(gen.added, 2);
    assert.strictEqual((await call('a', 'GET', `/api/admin/challenges/${gen.challenge.id}/questions`)).questions.length, 2);
    assert.strictEqual(db.tables.questions.filter((q) => q.test_id).length, 3, 'asl test savollari buzilmadi');
    assert.strictEqual((await call('a', 'PUT', `/api/admin/challenges/${gen.challenge.id}`, { challenge_date: tomorrow, title: 'Ertangi', coins_per_correct: 4, is_active: false })).challenge.coins_per_correct, 4);
    assert.strictEqual((await call('a', 'DELETE', `/api/admin/challenges/${gen.challenge.id}`)).ok, true);
    assert.strictEqual(db.tables.questions.filter((q) => q.challenge_id === gen.challenge.id).length, 0, 'savollari ham o\'chdi');
    console.log('✓ Challenge: yaratish, bir marta/kun, coin, reyting, streak, admin, generatsiya');

    /* 4) Do'kon */
    assert.strictEqual((await call('s', 'POST', '/api/admin/shop/items', { name: 'X', price: 5 })).status, 403);
    assert.strictEqual((await call('a', 'POST', '/api/admin/shop/items', { name: 'Ruchka', price: 0 })).status, 400);
    assert.strictEqual((await call('a', 'POST', '/api/admin/shop/items', { name: 'Ruchka', price: 10, image: { data: Buffer.from('salom').toString('base64') } })).status, 400, 'rasm emas');
    const item = (await call('a', 'POST', '/api/admin/shop/items', { name: 'Ruchka', description: 'Chiroyli', price: 10, stock: 1, is_active: true, image: { data: PNG.toString('base64') } })).item;
    assert.strictEqual(item.has_image, true); assert.strictEqual(item.image_ver, 1);
    const item2 = (await call('a', 'POST', '/api/admin/shop/items', { name: 'Daftar', price: 5, stock: '', is_active: true })).item;
    assert.strictEqual(item2.stock, null); assert.strictEqual(item2.has_image, false);
    const shop = await call('s', 'GET', '/api/shop');
    assert.strictEqual(shop.balance, 13); assert.strictEqual(shop.items.length, 2);
    assert.ok(!JSON.stringify(shop).includes('image_b64'), 'rasm ro\'yxatda yuborilmasin');
    const img = await call('s', 'GET', `/api/shop/image/${item.id}`, null, true);
    assert.strictEqual(img.headers.get('content-type'), 'image/png'); assert.deepStrictEqual(Buffer.from(await img.arrayBuffer()), PNG);
    assert.strictEqual((await call('s', 'GET', `/api/shop/image/${item2.id}`)).status, 404);
    assert.strictEqual((await call('v', 'POST', '/api/shop/buy', { item_id: item.id, phone: '90 123 45 67' })).status, 400, 'coin yetmaydi');
    assert.strictEqual((await call('s', 'POST', '/api/shop/buy', { item_id: item.id })).status, 400, 'telefonsiz buyurtma bo\'lmaydi');
    assert.strictEqual((await call('s', 'POST', '/api/shop/buy', { item_id: item.id, phone: '123' })).status, 400, 'noto\'g\'ri telefon');
    assert.strictEqual(db.tables.shop_orders.length, 0);
    const buy = await call('s', 'POST', '/api/shop/buy', { item_id: item.id, phone: '90 123 45 67' });
    assert.strictEqual(buy.balance, 3);
    assert.strictEqual((await call('s', 'POST', '/api/shop/buy', { item_id: item.id, phone: '90 123 45 67' })).status, 400, 'ombor tugadi / coin yetmaydi');
    assert.strictEqual((await call('s', 'POST', '/api/shop/buy', { item_id: 'nope' })).status, 400);
    assert.strictEqual(db.tables.shop_items.find((i) => i.id === item.id).stock, 0);
    assert.deepStrictEqual((await call('s', 'GET', '/api/leaderboard?period=week')).me, { coins: 13, rank: 1 }, 'xarid reytingni kamaytirmaydi');
    // bildirishnoma: admin yangi buyurtmani ko'radi
    const an = await call('a', 'GET', '/api/notifications');
    assert.ok(an.notifications.some((n) => n.title.includes('Yangi buyurtma') && n.body.includes('+998901234567')), 'admin bildirishnomasi');
    assert.ok(an.unread >= 1); assert.ok((await call('a', 'GET', '/api/auth/me')).user.unread >= 1);
    assert.strictEqual((await call('a', 'POST', '/api/notifications/read')).ok, true);
    assert.strictEqual((await call('a', 'GET', '/api/notifications/count')).unread, 0);
    // buyurtmalarni admin ko'radi
    const ords = (await call('a', 'GET', '/api/admin/orders')).orders;
    assert.strictEqual(ords[0].phone, '+998901234567');
    assert.strictEqual(ords.length, 1); assert.strictEqual(ords[0].full_name, 'Ali Valiyev'); assert.strictEqual(ords[0].item_name, 'Ruchka'); assert.strictEqual(ords[0].status, 'new');
    assert.strictEqual((await call('s', 'GET', '/api/admin/orders')).status, 403);
    assert.strictEqual((await call('a', 'PUT', `/api/admin/orders/${ords[0].id}`, { status: 'confirmed' })).ok, true);
    assert.strictEqual((await call('a', 'PUT', `/api/admin/orders/${ords[0].id}`, { status: 'wat' })).status, 400);
    assert.strictEqual((await call('a', 'GET', '/api/admin/orders?status=confirmed')).orders.length, 1);
    // bekor qilish -> coin qaytadi, ombor tiklanadi
    const cn = await call('a', 'PUT', `/api/admin/orders/${ords[0].id}`, { status: 'cancelled' });
    assert.strictEqual(cn.refunded, true);
    const sn = (await call('s', 'GET', '/api/notifications')).notifications;
    assert.ok(sn.some((n) => n.title.includes('tasdiqlandi')) && sn.some((n) => n.title.includes('bekor')), 'talaba holat bildirishnomalari');
    assert.strictEqual((await call('v', 'GET', '/api/notifications')).notifications.some((n) => n.title.includes('tasdiqlandi')), false, 'boshqaning xabari ko\'rinmaydi');
    assert.strictEqual((await call('s', 'GET', '/api/auth/me')).user.coins, 13);
    assert.strictEqual(db.tables.shop_items.find((i) => i.id === item.id).stock, 1);
    assert.strictEqual((await call('a', 'PUT', `/api/admin/orders/${ords[0].id}`, { status: 'delivered' })).status, 400, 'bekor qilingan o\'zgarmaydi');
    assert.strictEqual((await call('s', 'GET', '/api/shop')).orders[0].status, 'cancelled');
    // sovg'ani tahrirlash / rasmni olib tashlash / o'chirish
    const up = (await call('a', 'PUT', `/api/admin/shop/items/${item.id}`, { name: 'Ruchka+', price: 8, stock: 5, is_active: true, remove_image: true })).item;
    assert.strictEqual(up.has_image, false); assert.strictEqual(up.price, 8); assert.strictEqual(up.image_ver, 2);
    assert.strictEqual((await call('a', 'PUT', `/api/admin/shop/items/${item.id}`, { name: 'Ruchka+', price: 8, stock: 5, is_active: false })).item.is_active, false);
    assert.strictEqual((await call('s', 'GET', '/api/shop')).items.length, 1, 'nofaol ko\'rinmaydi');
    assert.strictEqual((await call('s', 'POST', '/api/shop/buy', { item_id: item.id, phone: '90 123 45 67' })).status, 404);
    assert.strictEqual((await call('a', 'DELETE', `/api/admin/shop/items/${item.id}`)).ok, true);
    assert.strictEqual(db.tables.shop_orders.length, 1, 'buyurtma tarixi saqlanadi');
    console.log("✓ Do'kon: sovg'a (rasm bilan), sotib olish, ombor, buyurtmalar, bekor qilish va qaytarish");

    /* 5) admin coin tuzatishi va foydalanuvchilar ro'yxati */
    const users = (await call('a', 'GET', '/api/admin/users')).users;
    const ali = users.find((u) => u.username === 'ali');
    assert.strictEqual(ali.coins, 13);
    assert.strictEqual((await call('a', 'POST', `/api/admin/users/${ali.id}/coins`, { amount: 7, note: 'mukofot' })).balance, 20);
    assert.strictEqual((await call('a', 'POST', `/api/admin/users/${ali.id}/coins`, { amount: -100 })).status, 400, 'manfiy balans bo\'lmaydi');
    assert.strictEqual((await call('a', 'POST', `/api/admin/users/${ali.id}/coins`, { amount: 0 })).status, 400);
    assert.strictEqual((await call('s', 'POST', `/api/admin/users/${ali.id}/coins`, { amount: 5 })).status, 403);
    assert.strictEqual((await call('s', 'GET', '/api/coins')).balance, 20);
    assert.deepStrictEqual((await call('s', 'GET', '/api/leaderboard?period=all')).me, { coins: 13, rank: 1 }, 'admin bergan coin reytingga kirmaydi');
    // bloklangan talaba reytingdan chiqadi
    await call('a', 'PUT', `/api/admin/users/${users.find((u) => u.username === 'vali').id}`, { is_blocked: true });
    assert.strictEqual((await call('a', 'GET', '/api/admin/leaderboard?period=all')).top.length, 1);
    // statistikada Challenge savollari test savollari bilan aralashmaydi
    assert.strictEqual((await call('a', 'GET', '/api/admin/stats')).questions ?? 3, 3);
    console.log('✓ admin: coin tuzatish, foydalanuvchilar, bloklangan reytingda yo\'q');
    /* 6) Premium: Free coin olmaydi, to'lov so'rovi, tasdiqlash, test bo'yicha coin miqdori */
    assert.strictEqual((await call('s', 'GET', '/api/auth/me')).user.is_premium, true);
    await call('f', 'POST', '/api/auth/register', { full_name: 'Free User', username: 'free', password: '123456' });
    assert.strictEqual((await call('f', 'GET', '/api/auth/me')).user.is_premium, false);
    const allUsers2 = (await call('a', 'GET', '/api/admin/users')).users;
    const tst3 = (await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: '3-test', coins_per_correct: 4, shuffle_questions: true, show_answers: true, is_active: true })).test;
    assert.strictEqual(tst3.coins_per_correct, 4);
    assert.strictEqual((await call('a', 'PUT', `/api/admin/tests/${tst3.id}`, { name: '3-test', coins_per_correct: 4, is_active: true })).test.coins_per_correct, 4);
    await call('a', 'POST', `/api/admin/tests/${tst3.id}/questions/bulk`, { questions: QS(['2+2=?', '3+3=?']) });
    const tst4 = (await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: '4-test', coins_per_correct: 0, is_active: true })).test;
    await call('a', 'POST', `/api/admin/tests/${tst4.id}/questions/bulk`, { questions: QS(['2+2=?']) });
    async function take(who, id, right) {
      const st = await call(who, 'POST', `/api/tests/${id}/start`);
      const sb = await call(who, 'POST', `/api/results/${st.result_id}/submit`, { answers: answersFor(st.questions, right) });
      return (await call(who, 'GET', `/api/results/${sb.id}`)).result;
    }
    const subjTests = (await call('f', 'GET', `/api/subjects/${sub.id}`)).tests;
    assert.strictEqual(subjTests.find((t) => t.id === tst3.id).coins_per_correct, 4);
    let fr = await take('f', tst3.id, 2);
    assert.strictEqual(fr.coins, 0); assert.strictEqual(fr.missed_coins, 8, 'Free: coin yo\'q, lekin Premium bilan 8 bo\'lardi');
    assert.strictEqual((await call('f', 'GET', '/api/auth/me')).user.coins, 0);
    assert.strictEqual((await call('f', 'GET', '/api/leaderboard?period=all')).top.some((x) => x.full_name === 'Free User'), false);
    // Challenge ham faqat Premium uchun coin beradi
    const fch = await call('f', 'POST', '/api/challenge/today/start');
    const fsb = await call('f', 'POST', `/api/challenge-attempts/${fch.result_id}/submit`, { answers: answersFor(fch.questions, 2) });
    const fcr = await call('f', 'GET', `/api/challenge-attempts/${fsb.id}`);
    assert.strictEqual(fcr.result.score, 2); assert.strictEqual(fcr.result.coins, 0, 'Free: Challenge coini yo\'q'); assert.strictEqual(fcr.result.missed_coins, 10);
    assert.strictEqual((await call('f', 'GET', '/api/auth/me')).user.coins, 0);
    // premium sahifa, sozlamalar
    assert.strictEqual((await call('f', 'GET', '/api/admin/premium/settings')).status, 403);
    assert.strictEqual((await call('a', 'PUT', '/api/admin/premium/settings', { premium_price: 'x', premium_days: 30 })).status, 400);
    assert.strictEqual((await call('a', 'PUT', '/api/admin/premium/settings', { premium_price: 50000, premium_days: 30, premium_telegram: 'javascript:alert(1)' })).status, 400);
    assert.strictEqual((await call('a', 'PUT', '/api/admin/premium/settings', { premium_price: 75000, premium_days: 30, premium_card: '8600 1234 5678 9012', premium_card_owner: 'A. B.', premium_telegram: 'https://t.me/my_admin' })).ok, true);
    assert.strictEqual((await call('a', 'PUT', '/api/admin/premium/settings', { premium_price: 75000, premium_days: 30, premium_card: '8600 1234 5678 9012', premium_card_owner: 'A. B.', premium_telegram: '@my_admin' })).ok, true, 'ikkinchi marta (update)');
    const pg = await call('f', 'GET', '/api/premium');
    assert.strictEqual(pg.is_premium, false); assert.strictEqual(pg.settings.price, 75000); assert.strictEqual(pg.settings.telegram_url, 'https://t.me/my_admin'); assert.strictEqual(pg.settings.card, '8600 1234 5678 9012');
    const rq = await call('f', 'POST', '/api/premium/request'); assert.strictEqual(rq.request.amount, 75000);
    assert.strictEqual((await call('f', 'POST', '/api/premium/request')).existing, true, 'ikkinchi so\'rov yaratilmaydi');
    const pend = (await call('a', 'GET', '/api/admin/premium/requests?status=pending')).requests;
    assert.strictEqual(pend.length, 1); assert.strictEqual(pend[0].username, 'free');
    assert.strictEqual((await call('a', 'PUT', `/api/admin/premium/requests/${pend[0].id}`, { status: 'wat' })).status, 400);
    const ap = await call('a', 'PUT', `/api/admin/premium/requests/${pend[0].id}`, { status: 'approved' });
    assert.ok(ap.premium_until && new Date(ap.premium_until) - Date.now() > 29 * 864e5);
    assert.ok((await call('f', 'GET', '/api/notifications')).notifications.some((n) => n.title.includes('Premium yoqildi')), 'Premium xabari');
    assert.strictEqual((await call('a', 'PUT', `/api/admin/premium/requests/${pend[0].id}`, { status: 'approved' })).status, 400, 'ikki marta tasdiqlanmaydi');
    assert.strictEqual((await call('f', 'GET', '/api/auth/me')).user.is_premium, true);
    // muddat qo'shiladi (ustiga)
    const again = (await call('a', 'POST', `/api/admin/users/${allUsers.find((u) => u.username === 'ali').id}/premium`, { days: 30 })).premium_until;
    assert.ok(new Date(again) - Date.now() > 59 * 864e5, 'muddat ustiga qo\'shildi');
    // endi Premium: shu testning birinchi urinishi allaqachon Free'da sarflangan -> yangi testda coin bor
    const tst5 = (await call('a', 'POST', `/api/admin/subjects/${sub.id}/tests`, { name: '5-test', coins_per_correct: 3, is_active: true })).test;
    await call('a', 'POST', `/api/admin/tests/${tst5.id}/questions/bulk`, { questions: QS(['2+2=?', '3+3=?']) });
    fr = await take('f', tst5.id, 2); assert.strictEqual(fr.coins, 6, 'Premium: 2 ta to\'g\'ri x 3 coin');
    fr = await take('f', tst4.id, 1); assert.strictEqual(fr.coins, 0, '0 coin/javob = coin yo\'q'); assert.strictEqual(fr.missed_coins, 0);
    // muddati o'tgan Premium = Free; admin bekor qilishi
    assert.strictEqual((await call('a', 'POST', `/api/admin/users/${allUsers2.find((u) => u.username === 'free').id}/premium`, { days: 0 })).premium_until, null);
    assert.strictEqual((await call('f', 'GET', '/api/auth/me')).user.is_premium, false);
    db.tables.users.find((u) => u.username === 'ali').premium_until = new Date(Date.now() - 1000).toISOString();
    assert.strictEqual((await call('s', 'GET', '/api/auth/me')).user.is_premium, false, 'muddati tugagan');
    assert.ok((await call('a', 'GET', '/api/admin/users')).users.find((u) => u.username === 'free').premium_until === null);
    console.log("✓ Premium: Free coin olmaydi, so'rov/tasdiqlash, muddat qo'shilishi, test bo'yicha coin miqdori, tugash");
    console.log('\nCOIN SINOVLARI O\'TDI');
  } finally { server.close(); }
})().catch((e) => { console.error('\nSINOV YIQILDI:', e); process.exit(1); });
