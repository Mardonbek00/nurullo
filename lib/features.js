'use strict';

/**
 * ZiyoCoin, reyting, kunlik Challenge va Do'kon marshrutlari.
 * app.js dan registerFeatures({ app, admin, db, auth, h, config }) bilan ulanadi.
 */
const { todayStr, addDays, periodRange, awardCoins, streakOf } = require('./coins');
const { notify, notifyAdmins, normPhone } = require('./notify');
const { isPremium } = require('./premium');

const PERIODS = ['week', 'month', 'all'];
const ADMIN_PERIODS = ['week', 'month', 'prev_week', 'prev_month', 'all'];
const MAX_IMAGE = 500 * 1024; // 500 KB

function detectImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function registerFeatures({ app, admin, db, auth, h, config = {} }) {
  const { httpErr, wrap, check, isUuid, questionFields, loadQuestions, optionOrder, shuffle, clamp, imageView } = h;

  async function rpc(fn, args) {
    const { data, error } = await db.rpc(fn, args);
    check(error);
    return data;
  }
  const balanceOf = async (userId) => Number(await rpc('coin_balance', { p_user: userId })) || 0;

  /* ------------------------------------------------------------ reyting */
  async function leaderboard(period, userId, limit = 50) {
    const r = periodRange(period);
    const rows = (await rpc('coin_leaderboard', { p_from: r.from, p_to: r.to, p_limit: limit })) || [];
    const top = rows.map((x, i) => ({ rank: i + 1, user_id: x.user_id, full_name: x.full_name, coins: Number(x.coins), me: x.user_id === userId }));
    let me = null;
    if (userId) {
      const mine = ((await rpc('coin_rank', { p_user: userId, p_from: r.from, p_to: r.to })) || [])[0];
      me = mine ? { coins: Number(mine.coins) || 0, rank: mine.rank ? Number(mine.rank) : null } : { coins: 0, rank: null };
    }
    return { period: r.period, start: r.start, end: r.end, top, me };
  }

  app.get('/api/leaderboard', auth, wrap(async (req, res) => {
    const period = PERIODS.includes(req.query.period) ? req.query.period : 'week';
    const data = await leaderboard(period, req.user.id);
    data.top = data.top.map(({ user_id, ...rest }) => rest); // boshqa foydalanuvchilar id'si kerak emas
    res.json(data);
  }));

  app.get('/api/coins', auth, wrap(async (req, res) => {
    const { data, error } = await db.from('coin_transactions').select('id,amount,type,note,created_at')
      .eq('user_id', req.user.id).order('created_at', { ascending: false }).limit(50);
    check(error);
    res.json({ balance: await balanceOf(req.user.id), transactions: data });
  }));

  admin.get('/leaderboard', wrap(async (req, res) => {
    const period = ADMIN_PERIODS.includes(req.query.period) ? req.query.period : 'week';
    res.json(await leaderboard(period, null, 100));
  }));

  /* --------------------------------------------------------- Challenge */
  async function challengeOn(date, onlyActive = true) {
    let q = db.from('challenges').select('*').eq('challenge_date', date);
    if (onlyActive) q = q.eq('is_active', true);
    const { data, error } = await q.maybeSingle();
    check(error);
    return data;
  }

  async function questionIdsOf(challengeId) {
    const { data, error } = await db.from('questions').select('id').eq('challenge_id', challengeId);
    check(error);
    return data.map((q) => q.id);
  }

  async function userStreak(userId, today) {
    const { data, error } = await db.from('challenge_attempts').select('challenges(challenge_date)')
      .eq('user_id', userId).eq('status', 'finished').limit(400);
    check(error);
    return streakOf(data.map((a) => a.challenges && a.challenges.challenge_date).filter(Boolean), today);
  }

  const attemptView = (a) => (a ? { id: a.id, status: a.status, score: a.score, total: a.total, coins: a.coins, percent: a.percent } : null);

  app.get('/api/challenge/today', auth, wrap(async (req, res) => {
    const today = todayStr();
    const ch = await challengeOn(today);
    const streak = await userStreak(req.user.id, today);
    if (!ch) return res.json({ challenge: null, attempt: null, streak, today });
    const ids = await questionIdsOf(ch.id);
    if (!ids.length) return res.json({ challenge: null, attempt: null, streak, today });
    const { data: att, error } = await db.from('challenge_attempts').select('*').eq('user_id', req.user.id).eq('challenge_id', ch.id).maybeSingle();
    check(error);
    const { data: all, error: e2 } = await db.from('challenge_attempts').select('id').eq('challenge_id', ch.id).eq('status', 'finished').limit(5000);
    check(e2);
    res.json({
      challenge: {
        id: ch.id, title: ch.title, description: ch.description, coins_per_correct: ch.coins_per_correct,
        time_limit_min: ch.time_limit_min, question_count: ids.length, date: ch.challenge_date, participants: all.length,
      },
      attempt: attemptView(att), streak, today,
    });
  }));

  app.post('/api/challenge/today/start', auth, wrap(async (req, res) => {
    const today = todayStr();
    const ch = await challengeOn(today);
    if (!ch) throw httpErr(404, 'Bugun uchun Challenge yo\'q');
    const limitMs = ch.time_limit_min * 60000;
    const { data: existing, error } = await db.from('challenge_attempts').select('*').eq('user_id', req.user.id).eq('challenge_id', ch.id).maybeSingle();
    check(error);
    let attempt = existing;
    if (attempt && attempt.status !== 'in_progress') throw httpErr(400, "Siz bugungi Challenge'ni allaqachon topshirgansiz. Ertaga yangisi bo'ladi!");
    if (attempt && limitMs && Date.now() - new Date(attempt.started_at).getTime() > limitMs + 60000) {
      await db.from('challenge_attempts').update({ status: 'expired', finished_at: new Date().toISOString() }).eq('id', attempt.id).eq('status', 'in_progress');
      throw httpErr(400, 'Challenge vaqti tugagan. Ertaga yangisi bo\'ladi!');
    }
    if (!attempt) {
      const ids = await questionIdsOf(ch.id);
      if (!ids.length) throw httpErr(400, "Challenge'da hali savollar yo'q");
      const picked = shuffle(ids.slice());
      const { data: created, error: e1 } = await db.from('challenge_attempts').insert({
        user_id: req.user.id, challenge_id: ch.id, status: 'in_progress', question_ids: picked, total: picked.length,
      }).select('*').single();
      if (e1 && e1.code === '23505') throw httpErr(409, 'Challenge allaqachon boshlangan, sahifani yangilang');
      check(e1);
      attempt = created;
    }
    const qs = await loadQuestions(attempt.question_ids);
    const elapsed = Date.now() - new Date(attempt.started_at).getTime();
    res.json({
      result_id: attempt.id,
      subject: { id: null, name: '🔥 Challenge' },
      test: { id: ch.id, name: ch.title },
      remaining_sec: limitMs ? Math.max(1, Math.round((limitMs - elapsed) / 1000)) : null,
      questions: qs.map((q) => {
        const order = optionOrder(attempt.id, q.id, q.options.length);
        return { id: q.id, text: q.text, options: order.map((i) => q.options[i]), ...imageView(q, order) };
      }),
    });
  }));

  app.post('/api/challenge-attempts/:id/submit', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data: a, error } = await db.from('challenge_attempts').select('*').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
    check(error);
    if (!a) throw httpErr(404, 'Topilmadi');
    if (a.status !== 'in_progress') throw httpErr(400, 'Challenge allaqachon yakunlangan');
    const { data: ch, error: e1 } = await db.from('challenges').select('*').eq('id', a.challenge_id).single();
    check(e1);
    const given = req.body && typeof req.body.answers === 'object' && req.body.answers ? req.body.answers : {};
    const qs = await loadQuestions(a.question_ids);
    let score = 0;
    const clean = {};
    for (const q of qs) {
      const shown = given[q.id];
      if (Number.isInteger(shown) && shown >= 0 && shown < q.options.length) {
        const orig = optionOrder(a.id, q.id, q.options.length)[shown];
        clean[q.id] = orig;
        if (orig === q.correct_index) score++;
      }
    }
    const total = qs.length;
    const elapsedMs = Date.now() - new Date(a.started_at).getTime();
    const late = ch.time_limit_min > 0 && elapsedMs > ch.time_limit_min * 60000 + 60000; // 60 soniya imkoniyat
    const coins = late || !isPremium(req.user) ? 0 : score * ch.coins_per_correct; // Free tarifda ZiyoCoin yo'q
    const { data: upd, error: e2 } = await db.from('challenge_attempts').update({
      status: 'finished', score, total, percent: total ? Math.round((score * 100) / total) : 0, coins, answers: clean,
      duration_sec: Math.max(1, Math.round(elapsedMs / 1000)), finished_at: new Date().toISOString(),
    }).eq('id', a.id).eq('status', 'in_progress').select('id');
    check(e2);
    if (!upd || !upd.length) throw httpErr(400, 'Challenge allaqachon yakunlangan');
    await awardCoins(db, { user_id: req.user.id, amount: coins, type: 'challenge', ref_id: a.id, note: ch.title });
    res.json({ id: a.id });
  }));

  app.get('/api/challenge-attempts/:id', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data: a, error } = await db.from('challenge_attempts').select('*,users(full_name)').eq('id', req.params.id).maybeSingle();
    check(error);
    const isAdmin = req.user.role === 'admin';
    if (!a || (a.user_id !== req.user.id && !isAdmin)) throw httpErr(404, 'Topilmadi');
    if (a.status !== 'finished') throw httpErr(400, 'Challenge hali yakunlanmagan');
    const { data: ch, error: e1 } = await db.from('challenges').select('*').eq('id', a.challenge_id).single();
    check(e1);
    const qs = await loadQuestions(a.question_ids);
    const review = qs.map((q) => {
      const order = optionOrder(a.id, q.id, q.options.length);
      const orig = Number.isInteger(a.answers[q.id]) ? a.answers[q.id] : null;
      return {
        id: q.id, text: q.text, options: order.map((i) => q.options[i]), ...imageView(q, order),
        your_index: orig === null ? null : order.indexOf(orig), is_correct: orig === q.correct_index,
        correct_index: order.indexOf(q.correct_index), explanation: q.explanation,
      };
    });
    res.json({
      result: {
        id: a.id, score: a.score, total: a.total, percent: a.percent, passed: a.percent >= 60, duration_sec: a.duration_sec,
        finished_at: a.finished_at, user: a.users ? a.users.full_name : '—', coins: a.coins, coins_per_correct: ch.coins_per_correct,
        missed_coins: a.user_id === req.user.id && !a.coins && a.score > 0 && !isPremium(req.user) ? a.score * ch.coins_per_correct : 0,
      },
      subject: { id: null, name: '🔥 Challenge' },
      test: { id: ch.id, name: ch.title, pass_percent: 60, show_answers: true },
      review,
    });
  }));

  app.get('/api/challenge/today/leaderboard', auth, wrap(async (req, res) => {
    const ch = await challengeOn(todayStr());
    if (!ch) return res.json({ top: [] });
    const { data, error } = await db.from('challenge_attempts').select('score,total,coins,duration_sec,user_id,users(full_name)')
      .eq('challenge_id', ch.id).eq('status', 'finished').limit(5000);
    check(error);
    const top = data
      .sort((a, b) => b.score - a.score || (a.duration_sec ?? 1e9) - (b.duration_sec ?? 1e9))
      .slice(0, 10)
      .map((r) => ({ full_name: r.users ? r.users.full_name : '—', score: r.score, total: r.total, coins: r.coins, duration_sec: r.duration_sec, me: r.user_id === req.user.id }));
    res.json({ top });
  }));

  /* ---- admin: Challenge */
  const dateOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
  function challengeFields(b, partial = false) {
    const f = {};
    if (!partial || b.challenge_date !== undefined) {
      if (!dateOk(b.challenge_date)) throw httpErr(400, "Sana noto'g'ri (YYYY-MM-DD)");
      f.challenge_date = b.challenge_date;
    }
    f.title = String(b.title || '').trim().slice(0, 100) || 'Kunlik Challenge';
    f.description = String(b.description || '').trim().slice(0, 500);
    f.coins_per_correct = clamp(parseInt(b.coins_per_correct, 10) || 2, 1, 1000);
    f.time_limit_min = clamp(parseInt(b.time_limit_min, 10) || 0, 0, 600);
    f.is_active = b.is_active === undefined ? true : !!b.is_active;
    return f;
  }
  const dupDate = (error) => { if (error && error.code === '23505') throw httpErr(400, "Bu sana uchun Challenge allaqachon bor"); };

  admin.get('/challenges', wrap(async (req, res) => {
    const { data, error } = await db.from('challenges').select('*').order('challenge_date', { ascending: false }).limit(200);
    check(error);
    const ids = data.map((c) => c.id);
    const qCount = {}; const aCount = {};
    if (ids.length) {
      const { data: qs, error: e1 } = await db.from('questions').select('challenge_id').in('challenge_id', ids).limit(20000);
      check(e1);
      qs.forEach((q) => { qCount[q.challenge_id] = (qCount[q.challenge_id] || 0) + 1; });
      const { data: as, error: e2 } = await db.from('challenge_attempts').select('challenge_id').in('challenge_id', ids).eq('status', 'finished').limit(20000);
      check(e2);
      as.forEach((a) => { aCount[a.challenge_id] = (aCount[a.challenge_id] || 0) + 1; });
    }
    res.json({ today: todayStr(), challenges: data.map((c) => ({ ...c, question_count: qCount[c.id] || 0, attempts: aCount[c.id] || 0 })) });
  }));

  admin.post('/challenges', wrap(async (req, res) => {
    const { data, error } = await db.from('challenges').insert(challengeFields(req.body)).select('*').single();
    dupDate(error); check(error);
    res.json({ challenge: data });
  }));

  // diqqat: '/challenges/generate' dan oldin '/challenges/:id' bo'lmasligi uchun generate shu yerda
  admin.post('/challenges/generate', wrap(async (req, res) => {
    const date = req.body.challenge_date;
    if (!dateOk(date)) throw httpErr(400, "Sana noto'g'ri");
    const count = clamp(parseInt(req.body.count, 10) || 10, 1, 100);
    let testIds = null;
    if (req.body.test_id) {
      if (!isUuid(req.body.test_id)) throw httpErr(400, "Test noto'g'ri");
      testIds = [req.body.test_id];
    } else if (req.body.subject_id) {
      if (!isUuid(req.body.subject_id)) throw httpErr(400, "Fan noto'g'ri");
      const { data: ts, error } = await db.from('tests').select('id').eq('subject_id', req.body.subject_id);
      check(error);
      testIds = ts.map((t) => t.id);
    }
    let q = db.from('questions').select('*').limit(10000);
    if (testIds) q = q.in('test_id', testIds);
    const { data: all, error: e1 } = await q;
    check(e1);
    const pool = all.filter((x) => x.test_id); // faqat testlardagi savollar (Challenge'dagilar emas)
    if (!pool.length) throw httpErr(400, 'Tanlangan joyda savollar yo\'q');
    let ch = await challengeOn(date, false);
    if (!ch) {
      const { data, error } = await db.from('challenges').insert(challengeFields({ ...req.body, challenge_date: date })).select('*').single();
      dupDate(error); check(error);
      ch = data;
    }
    const picked = shuffle(pool.slice()).slice(0, count);
    const rows = picked.map((p) => ({ text: p.text, options: p.options, correct_index: p.correct_index, explanation: p.explanation, image_id: p.image_id || null, option_images: p.option_images || [], challenge_id: ch.id }));
    const { error: e2 } = await db.from('questions').insert(rows);
    check(e2);
    res.json({ challenge: ch, added: rows.length });
  }));

  admin.get('/challenges/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data, error } = await db.from('challenges').select('*').eq('id', req.params.id).maybeSingle();
    check(error);
    if (!data) throw httpErr(404, 'Challenge topilmadi');
    res.json({ challenge: data });
  }));

  admin.put('/challenges/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data, error } = await db.from('challenges').update(challengeFields(req.body)).eq('id', req.params.id).select('*');
    dupDate(error); check(error);
    if (!data.length) throw httpErr(404, 'Challenge topilmadi');
    res.json({ challenge: data[0] });
  }));

  admin.delete('/challenges/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { error } = await db.from('challenges').delete().eq('id', req.params.id);
    check(error);
    res.json({ ok: true });
  }));

  admin.get('/challenges/:id/questions', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data, error } = await db.from('questions').select('*').eq('challenge_id', req.params.id).order('created_at', { ascending: true }).limit(1000);
    check(error);
    res.json({ questions: data });
  }));

  admin.post('/challenges/:id/questions', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data, error } = await db.from('questions').insert({ ...questionFields(req.body), challenge_id: req.params.id }).select('*').single();
    check(error);
    res.json({ question: data });
  }));

  admin.post('/challenges/:id/questions/bulk', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const list = Array.isArray(req.body.questions) ? req.body.questions : [];
    if (!list.length) throw httpErr(400, "Qo'shiladigan savollar yo'q");
    if (list.length > 500) throw httpErr(400, "Bir martada 500 tadan ko'p savol qo'shib bo'lmaydi");
    const rows = list.map((q, i) => {
      try { return { ...questionFields(q), challenge_id: req.params.id }; } catch (e) { throw httpErr(400, `${i + 1}-savol: ${e.message}`); }
    });
    const { error } = await db.from('questions').insert(rows);
    check(error);
    res.json({ added: rows.length });
  }));

  admin.get('/challenges/:id/attempts', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data, error } = await db.from('challenge_attempts').select('id,score,total,percent,coins,duration_sec,finished_at,users(full_name,username)')
      .eq('challenge_id', req.params.id).eq('status', 'finished').limit(5000);
    check(error);
    res.json({
      attempts: data.sort((a, b) => b.score - a.score || (a.duration_sec ?? 1e9) - (b.duration_sec ?? 1e9)).map((a) => ({
        id: a.id, score: a.score, total: a.total, percent: a.percent, coins: a.coins, duration_sec: a.duration_sec, finished_at: a.finished_at,
        full_name: a.users ? a.users.full_name : '—', username: a.users ? a.users.username : '',
      })),
    });
  }));

  /* ------------------------------------------------------------ Do'kon */
  const ITEM_COLS = 'id,name,description,price,stock,is_active,image_mime,image_ver,created_at';
  const itemView = (i) => ({
    id: i.id, name: i.name, description: i.description, price: i.price, stock: i.stock, is_active: i.is_active,
    has_image: !!i.image_mime, image_ver: i.image_ver,
  });

  app.get('/api/shop', auth, wrap(async (req, res) => {
    const { data, error } = await db.from('shop_items').select(ITEM_COLS).eq('is_active', true).order('price', { ascending: true }).limit(500);
    check(error);
    const { data: orders, error: e1 } = await db.from('shop_orders').select('id,item_name,price,status,created_at')
      .eq('user_id', req.user.id).order('created_at', { ascending: false }).limit(50);
    check(e1);
    res.json({ balance: await balanceOf(req.user.id), items: data.map(itemView), orders });
  }));

  app.get('/api/shop/image/:id', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data, error } = await db.from('shop_items').select('image_mime,image_b64').eq('id', req.params.id).maybeSingle();
    check(error);
    if (!data || !data.image_b64) throw httpErr(404, 'Rasm yo\'q');
    res.setHeader('Content-Type', data.image_mime);
    res.setHeader('Cache-Control', 'private, max-age=86400'); // URL'dagi ?v= o'zgarsa yangilanadi
    res.send(Buffer.from(data.image_b64, 'base64'));
  }));

  app.post('/api/shop/buy', auth, wrap(async (req, res) => {
    const itemId = req.body && req.body.item_id;
    if (!isUuid(itemId)) throw httpErr(400, 'Sovg\'a tanlanmagan');
    const phone = normPhone(req.body.phone);
    if (!phone) throw httpErr(400, "Aloqa uchun telefon raqamingizni to'g'ri kiriting (masalan: +998 90 123 45 67)");
    const r = await rpc('shop_buy', { p_user: req.user.id, p_item: itemId, p_phone: phone });
    if (r && r.error) {
      const msg = {
        not_found: 'Bu sovg\'a topilmadi yoki sotuvdan olingan',
        out_of_stock: 'Afsus, bu sovg\'a tugab qolgan',
        insufficient: `ZiyoCoin yetarli emas (sizda ${r.balance ?? 0} 🪙)`,
      }[r.error] || 'Sotib olib bo\'lmadi';
      throw httpErr(r.error === 'not_found' ? 404 : 400, msg);
    }
    const { data: it } = await db.from('shop_items').select('name').eq('id', itemId).maybeSingle();
    await notifyAdmins(db, { title: '🛍 Yangi buyurtma', body: `${req.user.full_name}: ${it ? it.name : 'sovg\'a'} · ${phone}`, link: '#/admin/orders' });
    res.json({ order_id: r.order_id, balance: Number(r.balance) });
  }));

  /* ---- admin: do'kon */
  function itemFields(b, partial) {
    const name = String(b.name || '').trim();
    if (name.length < 1 || name.length > 100) throw httpErr(400, "Sovg'a nomi 1-100 belgi bo'lsin");
    const price = parseInt(b.price, 10);
    if (!Number.isInteger(price) || price < 1 || price > 10000000) throw httpErr(400, "Narx 1 dan katta butun son bo'lsin");
    let stock = null;
    if (b.stock !== null && b.stock !== undefined && String(b.stock).trim() !== '') {
      stock = parseInt(b.stock, 10);
      if (!Number.isInteger(stock) || stock < 0 || stock > 1000000) throw httpErr(400, "Ombordagi soni noto'g'ri");
    }
    const f = { name, description: String(b.description || '').trim().slice(0, 500), price, stock, is_active: b.is_active === undefined ? true : !!b.is_active };
    if (b.image && typeof b.image === 'object' && typeof b.image.data === 'string') {
      const buf = Buffer.from(b.image.data, 'base64');
      if (!buf.length) throw httpErr(400, "Rasm bo'sh");
      if (buf.length > MAX_IMAGE) throw httpErr(400, 'Rasm 500 KB dan oshmasin');
      const mime = detectImage(buf);
      if (!mime) throw httpErr(400, 'Faqat JPG, PNG yoki WEBP rasm');
      f.image_mime = mime;
      f.image_b64 = buf.toString('base64');
      f.__newImage = true;
    } else if (partial && b.remove_image) {
      f.image_mime = null; f.image_b64 = null; f.__newImage = true;
    }
    return f;
  }

  admin.get('/shop/items', wrap(async (req, res) => {
    const { data, error } = await db.from('shop_items').select(ITEM_COLS).order('created_at', { ascending: false }).limit(500);
    check(error);
    res.json({ items: data.map(itemView) });
  }));

  admin.get('/shop/image/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data, error } = await db.from('shop_items').select('image_mime,image_b64').eq('id', req.params.id).maybeSingle();
    check(error);
    if (!data || !data.image_b64) throw httpErr(404, 'Rasm yo\'q');
    res.setHeader('Content-Type', data.image_mime);
    res.send(Buffer.from(data.image_b64, 'base64'));
  }));

  admin.post('/shop/items', wrap(async (req, res) => {
    const f = itemFields(req.body, false);
    if (f.__newImage) f.image_ver = 1;
    delete f.__newImage;
    const { data, error } = await db.from('shop_items').insert(f).select(ITEM_COLS).single();
    check(error);
    res.json({ item: itemView(data) });
  }));

  admin.put('/shop/items/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const f = itemFields(req.body, true);
    if (f.__newImage) {
      const { data: cur, error: e0 } = await db.from('shop_items').select('image_ver').eq('id', req.params.id).maybeSingle();
      check(e0);
      if (!cur) throw httpErr(404, "Sovg'a topilmadi");
      f.image_ver = (cur.image_ver || 0) + 1;
    }
    delete f.__newImage;
    const { data, error } = await db.from('shop_items').update(f).eq('id', req.params.id).select(ITEM_COLS);
    check(error);
    if (!data.length) throw httpErr(404, "Sovg'a topilmadi");
    res.json({ item: itemView(data[0]) });
  }));

  admin.delete('/shop/items/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { error } = await db.from('shop_items').delete().eq('id', req.params.id); // buyurtmalar saqlanadi (item_id = null)
    check(error);
    res.json({ ok: true });
  }));

  admin.get('/orders', wrap(async (req, res) => {
    let q = db.from('shop_orders').select('id,item_id,item_name,price,phone,status,created_at,updated_at,user_id,users(full_name,username)')
      .order('created_at', { ascending: false }).limit(1000);
    if (['new', 'confirmed', 'delivered', 'cancelled'].includes(req.query.status)) q = q.eq('status', req.query.status);
    const { data, error } = await q;
    check(error);
    res.json({
      orders: data.map((o) => ({
        id: o.id, item_id: o.item_id, item_name: o.item_name, price: o.price, phone: o.phone, status: o.status, created_at: o.created_at, updated_at: o.updated_at,
        user_id: o.user_id, full_name: o.users ? o.users.full_name : '—', username: o.users ? o.users.username : '',
      })),
    });
  }));

  admin.put('/orders/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const status = req.body.status;
    if (!['new', 'confirmed', 'delivered', 'cancelled'].includes(status)) throw httpErr(400, "Holat noto'g'ri");
    const { data: o, error } = await db.from('shop_orders').select('id,status,user_id,item_name').eq('id', req.params.id).maybeSingle();
    check(error);
    if (!o) throw httpErr(404, 'Buyurtma topilmadi');
    if (o.status === 'cancelled') throw httpErr(400, 'Bekor qilingan buyurtmani o\'zgartirib bo\'lmaydi');
    if (status === o.status) return res.json({ ok: true });
    if (status === 'cancelled') {
      const r = await rpc('shop_cancel', { p_order: o.id }); // ZiyoCoin qaytariladi, ombor tiklanadi
      if (r && r.error) throw httpErr(400, 'Bekor qilib bo\'lmadi');
      await notify(db, o.user_id, { title: '❌ Buyurtma bekor qilindi', body: `${o.item_name} — ZiyoCoinlaringiz qaytarildi`, link: '#/shop' });
      return res.json({ ok: true, refunded: true });
    }
    const { error: e1 } = await db.from('shop_orders').update({ status, updated_at: new Date().toISOString() }).eq('id', o.id).neq('status', 'cancelled');
    check(e1);
    await notify(db, o.user_id, status === 'confirmed' ? { title: '✅ Buyurtma tasdiqlandi', body: o.item_name, link: '#/shop' } : status === 'delivered' ? { title: '🎁 Buyurtma topshirildi', body: `${o.item_name} — rahmat!`, link: '#/shop' } : { title: 'Buyurtma holati o\'zgardi', body: o.item_name, link: '#/shop' });
    res.json({ ok: true });
  }));

  /* ---- admin: foydalanuvchi coini */
  admin.post('/users/:id/coins', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Foydalanuvchi topilmadi');
    const amount = parseInt(req.body.amount, 10);
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) throw httpErr(400, "Miqdor noto'g'ri (0 bo'lmasin, 100000 dan oshmasin)");
    const { data: u, error } = await db.from('users').select('id').eq('id', req.params.id).maybeSingle();
    check(error);
    if (!u) throw httpErr(404, 'Foydalanuvchi topilmadi');
    const bal = await balanceOf(u.id);
    if (bal + amount < 0) throw httpErr(400, `Balans manfiy bo'lib qoladi (hozir ${bal} 🪙)`);
    const { error: e1 } = await db.from('coin_transactions').insert({ user_id: u.id, amount, type: 'admin', note: String(req.body.note || '').trim().slice(0, 200) });
    check(e1);
    await notify(db, u.id, { title: amount > 0 ? `🪙 +${amount} ZiyoCoin` : `🪙 ${amount} ZiyoCoin`, body: String(req.body.note || '').trim().slice(0, 100) || 'Admin tomonidan', link: '#/shop' });
    res.json({ balance: bal + amount });
  }));

  /* ------------------------------------------------------- bildirishnomalar */
  app.get('/api/notifications', auth, wrap(async (req, res) => {
    const { data, error } = await db.from('notifications').select('id,title,body,link,is_read,created_at').eq('user_id', req.user.id).order('created_at', { ascending: false }).limit(50);
    check(error);
    res.json({ notifications: data, unread: data.filter((n) => !n.is_read).length });
  }));

  app.get('/api/notifications/count', auth, wrap(async (req, res) => {
    const { data, error } = await db.from('notifications').select('id').eq('user_id', req.user.id).eq('is_read', false).limit(100);
    check(error);
    res.json({ unread: data.length });
  }));

  app.post('/api/notifications/read', auth, wrap(async (req, res) => {
    const { error } = await db.from('notifications').update({ is_read: true }).eq('user_id', req.user.id).eq('is_read', false);
    check(error);
    res.json({ ok: true });
  }));

  return { balanceOf, rpc };
}

module.exports = { registerFeatures, detectImage };
