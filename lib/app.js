'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { rateLimit } = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { parseQuestions, parseLoose } = require('./parser');
const { extractText, ImportError } = require('./importer');
const { buildDocx, buildPdf } = require('./exporter');
const { awardCoins } = require('./coins');
const { registerFeatures } = require('./features');
const { registerWords } = require('./words');
const { registerMath } = require('./math');
const { registerSocial } = require('./social');
const { registerXo } = require('./xo');
const { registerImages } = require('./images');
const { registerPrava } = require('./prava');
const { registerPremium, isPremium } = require('./premium');

/* ------------------------------- yordamchilar ------------------------------ */
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s));

function check(error) {
  if (error) {
    console.error('[db]', error.message || error);
    throw httpErr(500, "Ma'lumotlar bazasida xatolik");
  }
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Variantlar tartibi: har bir urinish (result_id) va savol uchun alohida, lekin barqaror
 * (sahifa yangilansa yoki natija ko'rilganda ham o'sha tartib). Qaytadi: ko'rsatiladigan
 * o'rin -> asl variant indeksi.
 */
function optionOrder(resultId, questionId, n) {
  const h = crypto.createHash('sha256').update(`${resultId}:${questionId}`).digest();
  let seed = h.readUInt32LE(0);
  const rnd = () => { // mulberry32
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // CSV/Excel formula injection'dan himoya
  return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function contentDisposition(name, ext) {
  const safe = name.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || 'test';
  const enc = encodeURIComponent(safe).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="test.${ext}"; filename*=UTF-8''${enc}.${ext}`;
}

function subjectFields(b) {
  const name = String(b.name || '').trim();
  if (name.length < 2 || name.length > 100) throw httpErr(400, "Fan nomi 2-100 belgidan iborat bo'lishi kerak");
  return { name, description: String(b.description || '').trim().slice(0, 500), is_active: !!b.is_active };
}

function testFields(b) {
  const name = String(b.name || '').trim();
  if (name.length < 1 || name.length > 100) throw httpErr(400, "Test nomi 1-100 belgidan iborat bo'lishi kerak");
  return {
    name,
    description: String(b.description || '').trim().slice(0, 500),
    time_limit_min: clamp(parseInt(b.time_limit_min, 10) || 0, 0, 600),
    questions_per_test: clamp(parseInt(b.questions_per_test, 10) || 0, 0, 1000),
    pass_percent: clamp(parseInt(b.pass_percent, 10) || 60, 1, 100),
    coins_per_correct: clamp(Number.isNaN(parseInt(b.coins_per_correct, 10)) ? 1 : parseInt(b.coins_per_correct, 10), 0, 100),
    shuffle_questions: !!b.shuffle_questions,
    show_answers: !!b.show_answers,
    is_active: !!b.is_active,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function questionFields(b) {
  const imgId = (v) => (v === null || v === undefined || v === '' ? null : (UUID_RE.test(String(v)) ? String(v) : (() => { throw httpErr(400, "Rasm noto'g'ri"); })()));
  const image_id = imgId(b.image_id);
  const text = String(b.text || '').trim();
  if (!text && !image_id) throw httpErr(400, 'Savol matni yoki rasmi bo\'lsin');
  if (text.length > 2000) throw httpErr(400, 'Savol matni juda uzun');
  const options = Array.isArray(b.options) ? b.options.map((o) => String(o ?? '').trim()) : [];
  if (options.length < 2 || options.length > 6) throw httpErr(400, 'Variantlar soni 2 dan 6 gacha bo\'lsin');
  const oimgs = Array.from({ length: options.length }, (_, i) => imgId(Array.isArray(b.option_images) ? b.option_images[i] : null));
  if (options.some((o, i) => !o && !oimgs[i])) throw httpErr(400, "Variantlar bo'sh bo'lmasin (matn yoki rasm kerak)");
  if (options.some((o) => o.length > 500)) throw httpErr(400, 'Variant juda uzun');
  const correct = Number(b.correct_index);
  if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) throw httpErr(400, "To'g'ri javob tanlanmagan");
  return { text, options, correct_index: correct, explanation: String(b.explanation || '').trim().slice(0, 1000), image_id, option_images: oimgs };
}

/** Talabaga ko'rinadigan rasm maydonlari (variantlar aralashtirilgan tartibda) */
function imageView(q, order) {
  const oi = Array.isArray(q.option_images) ? q.option_images : [];
  return { image: q.image_id || null, option_images: order.map((i) => oi[i] || null) };
}

/* ------------------------------- ilova yaratish ---------------------------- */
function createApp({ db, config }) {
  const { JWT_SECRET, isProd, allowRegister = true } = config;
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  const smallJson = express.json({ limit: '1mb' });
  const bigJson = express.json({ limit: '14mb' }); // Word/PDF fayllar base64 ko'rinishida yuboriladi
  app.use((req, res, next) => (req.path === '/api/admin/import/parse' ? next() : smallJson(req, res, next)));
  app.use(cookieParser());

  app.get('/healthz', (req, res) => res.send('ok'));

  /* ------------------------------ autentifikatsiya ------------------------- */
  const cookieOpts = { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 7 * 24 * 3600 * 1000, path: '/' };
  const setToken = (res, user) =>
    res.cookie('token', jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' }), cookieOpts);
  const publicUser = (u) => ({ id: u.id, full_name: u.full_name, username: u.username, role: u.role, is_premium: isPremium(u), premium_until: u.premium_until || null });

  async function auth(req, res, next) {
    try {
      const token = req.cookies && req.cookies.token;
      if (!token) throw httpErr(401, 'Tizimga kiring');
      let payload;
      try { payload = jwt.verify(token, JWT_SECRET); } catch { throw httpErr(401, 'Sessiya tugagan, qayta kiring'); }
      const { data, error } = await db.from('users').select('id,full_name,username,role,is_blocked,premium_until').eq('id', payload.id).maybeSingle();
      check(error);
      if (!data) throw httpErr(401, 'Foydalanuvchi topilmadi');
      if (data.is_blocked) throw httpErr(403, 'Hisobingiz bloklangan');
      req.user = data;
      next();
    } catch (e) { next(e); }
  }
  const adminOnly = (req, res, next) =>
    req.user && req.user.role === 'admin' ? next() : next(httpErr(403, 'Faqat admin uchun'));

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
    message: { error: "Juda ko'p urinish. Bir necha daqiqadan so'ng qayta urinib ko'ring" },
  });

  app.post('/api/auth/register', loginLimiter, wrap(async (req, res) => {
    if (!allowRegister) throw httpErr(403, "Ro'yxatdan o'tish yopilgan. Admin bilan bog'laning");
    const full_name = String(req.body.full_name || '').trim();
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (full_name.length < 2 || full_name.length > 80) throw httpErr(400, 'Ism-familiya 2-80 belgi bo\'lsin');
    if (!/^[a-z0-9_.]{3,30}$/.test(username)) throw httpErr(400, 'Login 3-30 ta lotin harf, raqam, _ yoki . dan iborat bo\'lsin');
    if (password.length < 6 || password.length > 100) throw httpErr(400, 'Parol kamida 6 belgi bo\'lsin');
    const { data: exists, error: e1 } = await db.from('users').select('id').eq('username', username).maybeSingle();
    check(e1);
    if (exists) throw httpErr(409, 'Bu login band');
    const password_hash = await bcrypt.hash(password, 10);
    const { data, error } = await db.from('users').insert({ full_name, username, password_hash }).select('id,full_name,username,role').single();
    check(error);
    setToken(res, data);
    res.json({ user: publicUser(data) });
  }));

  app.post('/api/auth/login', loginLimiter, wrap(async (req, res) => {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const { data, error } = await db.from('users').select('*').eq('username', username).maybeSingle();
    check(error);
    const ok = data && (await bcrypt.compare(password, data.password_hash));
    if (!ok) throw httpErr(401, "Login yoki parol noto'g'ri");
    if (data.is_blocked) throw httpErr(403, 'Hisobingiz bloklangan');
    setToken(res, data);
    res.json({ user: publicUser(data) });
  }));

  app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('token', { ...cookieOpts, maxAge: undefined });
    res.json({ ok: true });
  });

  app.get('/api/auth/me', auth, wrap(async (req, res) => {
    const { data, error } = await db.rpc('coin_balance', { p_user: req.user.id });
    check(error);
    const { data: un } = await db.from('notifications').select('id').eq('user_id', req.user.id).eq('is_read', false).limit(100);
    res.json({ user: { ...publicUser(req.user), coins: Number(data) || 0, unread: un ? un.length : 0 } });
  }));

  app.post('/api/auth/change-password', auth, wrap(async (req, res) => {
    const { old_password = '', new_password = '' } = req.body;
    if (String(new_password).length < 6) throw httpErr(400, 'Yangi parol kamida 6 belgi bo\'lsin');
    const { data, error } = await db.from('users').select('password_hash').eq('id', req.user.id).single();
    check(error);
    if (!(await bcrypt.compare(String(old_password), data.password_hash))) throw httpErr(400, "Joriy parol noto'g'ri");
    const { error: e2 } = await db.from('users').update({ password_hash: await bcrypt.hash(String(new_password), 10) }).eq('id', req.user.id);
    check(e2);
    res.json({ ok: true });
  }));

  /* ------------------------------ talaba: fanlar --------------------------- */
  async function countQuestions(testId) {
    const { count, error } = await db.from('questions').select('id', { count: 'exact', head: true }).eq('test_id', testId);
    check(error);
    return count || 0;
  }

  app.get('/api/subjects', auth, wrap(async (req, res) => {
    const { data: subjects, error } = await db.from('subjects').select('id,name,description').eq('is_active', true).order('name');
    check(error);
    const { data: tests, error: e1 } = await db.from('tests').select('id,subject_id').eq('is_active', true).limit(5000);
    check(e1);
    const { data: mine, error: e2 } = await db.from('results').select('subject_id,test_id,passed').eq('user_id', req.user.id).eq('status', 'finished').limit(1000);
    check(e2);
    res.json({
      subjects: subjects.map((s) => ({
        ...s,
        test_count: tests.filter((t) => t.subject_id === s.id).length,
        attempts: mine.filter((r) => r.subject_id === s.id).length,
        passed_tests: new Set(mine.filter((r) => r.subject_id === s.id && r.passed).map((r) => r.test_id)).size,
      })),
    });
  }));

  // Fan ichidagi testlar ro'yxati
  app.get('/api/subjects/:id', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Fan topilmadi');
    const { data: subject, error } = await db.from('subjects').select('id,name,description').eq('id', req.params.id).eq('is_active', true).maybeSingle();
    check(error);
    if (!subject) throw httpErr(404, 'Fan topilmadi');
    const { data: tests, error: e1 } = await db.from('tests').select('*').eq('subject_id', subject.id).eq('is_active', true).order('created_at', { ascending: true });
    check(e1);
    const { data: mine, error: e2 } = await db.from('results').select('test_id,percent,passed').eq('user_id', req.user.id).eq('subject_id', subject.id).eq('status', 'finished').limit(1000);
    check(e2);
    const out = await Promise.all(tests.map(async (t) => {
      const rs = mine.filter((r) => r.test_id === t.id);
      const qc = await countQuestions(t.id);
      return {
        id: t.id, name: t.name, description: t.description, time_limit_min: t.time_limit_min, pass_percent: t.pass_percent,
        question_count: qc, questions_per_test: t.questions_per_test > 0 ? Math.min(t.questions_per_test, qc) : qc,
        coins_per_correct: t.coins_per_correct, attempts: rs.length, best_percent: rs.length ? Math.max(...rs.map((r) => r.percent)) : null, passed: rs.some((r) => r.passed),
      };
    }));
    res.json({ subject, tests: out });
  }));

  app.get('/api/tests/:id/leaderboard', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data, error } = await db.from('results')
      .select('percent,score,total,duration_sec,user_id,users(full_name)')
      .eq('test_id', req.params.id).eq('status', 'finished').order('percent', { ascending: false }).limit(1000);
    check(error);
    const best = new Map();
    for (const r of data) {
      const cur = best.get(r.user_id);
      if (!cur || r.percent > cur.percent || (r.percent === cur.percent && (r.duration_sec ?? 1e9) < (cur.duration_sec ?? 1e9))) best.set(r.user_id, r);
    }
    const top = [...best.values()]
      .sort((a, b) => b.percent - a.percent || (a.duration_sec ?? 1e9) - (b.duration_sec ?? 1e9))
      .slice(0, 10)
      .map((r) => ({ full_name: r.users ? r.users.full_name : '—', percent: r.percent, score: r.score, total: r.total, duration_sec: r.duration_sec, me: r.user_id === req.user.id }));
    res.json({ top });
  }));

  /* ------------------------------ talaba: test ----------------------------- */
  async function loadQuestions(ids) {
    if (!ids.length) return [];
    const { data, error } = await db.from('questions').select('*').in('id', ids);
    check(error);
    const map = new Map(data.map((q) => [q.id, q]));
    return ids.map((id) => map.get(id)).filter(Boolean);
  }

  app.post('/api/tests/:id/start', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Test topilmadi');
    const { data: test, error } = await db.from('tests').select('*').eq('id', req.params.id).eq('is_active', true).maybeSingle();
    check(error);
    if (!test) throw httpErr(404, 'Test topilmadi');
    const { data: subj, error: es } = await db.from('subjects').select('id,name').eq('id', test.subject_id).eq('is_active', true).maybeSingle();
    check(es);
    if (!subj) throw httpErr(404, 'Fan topilmadi');

    const limitMs = test.time_limit_min * 60000;
    const { data: open, error: e1 } = await db.from('results').select('*').eq('user_id', req.user.id).eq('test_id', test.id).eq('status', 'in_progress').order('started_at', { ascending: false }).limit(1);
    check(e1);
    let attempt = open && open[0];
    if (attempt) {
      const age = Date.now() - new Date(attempt.started_at).getTime();
      const expired = limitMs ? age > limitMs : age > 6 * 3600 * 1000;
      if (expired) {
        const { error: e2 } = await db.from('results').update({ status: 'expired' }).eq('id', attempt.id);
        check(e2);
        attempt = null;
      }
    }
    if (!attempt) {
      const { data: all, error: e3 } = await db.from('questions').select('id').eq('test_id', test.id);
      check(e3);
      if (!all.length) throw httpErr(400, "Bu testda hali savollar yo'q");
      const ids = all.map((q) => q.id);
      const n = test.questions_per_test;
      let picked = ids;
      if (test.shuffle_questions || (n > 0 && n < ids.length)) shuffle(picked);
      if (n > 0 && n < picked.length) picked = picked.slice(0, n);
      const { data: created, error: e4 } = await db.from('results').insert({
        user_id: req.user.id, subject_id: subj.id, test_id: test.id, status: 'in_progress', question_ids: picked, total: picked.length,
      }).select('*').single();
      check(e4);
      attempt = created;
    }

    const qs = await loadQuestions(attempt.question_ids);
    const elapsedMs = Date.now() - new Date(attempt.started_at).getTime();
    res.json({
      result_id: attempt.id,
      subject: { id: subj.id, name: subj.name },
      test: { id: test.id, name: test.name },
      remaining_sec: limitMs ? Math.max(1, Math.round((limitMs - elapsedMs) / 1000)) : null,
      questions: qs.map((q) => {
        const order = optionOrder(attempt.id, q.id, q.options.length);
        return { id: q.id, text: q.text, options: order.map((i) => q.options[i]), ...imageView(q, order) };
      }),
    });
  }));

  async function buildReview(result, test, isAdmin) {
    const qs = await loadQuestions(result.question_ids);
    const reveal = isAdmin || test.show_answers;
    return qs.map((q) => {
      const order = optionOrder(result.id, q.id, q.options.length); // ko'rsatilgan tartib
      const orig = Number.isInteger(result.answers[q.id]) ? result.answers[q.id] : null; // asl indeks
      return {
        id: q.id, text: q.text, options: order.map((i) => q.options[i]), ...imageView(q, order),
        your_index: orig === null ? null : order.indexOf(orig),
        is_correct: orig === q.correct_index,
        correct_index: reveal ? order.indexOf(q.correct_index) : null,
        explanation: reveal ? q.explanation : '',
      };
    });
  }

  app.post('/api/results/:id/submit', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Natija topilmadi');
    const { data: r, error } = await db.from('results').select('*').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
    check(error);
    if (!r) throw httpErr(404, 'Natija topilmadi');
    if (r.status !== 'in_progress') throw httpErr(400, 'Bu test allaqachon yakunlangan');
    const { data: test, error: e1 } = await db.from('tests').select('*').eq('id', r.test_id).single();
    check(e1);

    const given = req.body && typeof req.body.answers === 'object' && req.body.answers ? req.body.answers : {};
    const qs = await loadQuestions(r.question_ids);
    let score = 0;
    const clean = {};
    for (const q of qs) {
      const shown = given[q.id]; // talaba ko'rgan tartibdagi indeks
      if (Number.isInteger(shown) && shown >= 0 && shown < q.options.length) {
        const orig = optionOrder(r.id, q.id, q.options.length)[shown]; // asl indeksga o'tkazamiz
        clean[q.id] = orig;
        if (orig === q.correct_index) score++;
      }
    }
    const total = qs.length;
    const percent = total ? Math.round((score * 100) / total) : 0;
    const duration = Math.max(1, Math.round((Date.now() - new Date(r.started_at).getTime()) / 1000));
    // ZiyoCoin faqat shu testning BIRINCHI yakunlangan urinishi uchun: har bir to'g'ri javob = 1 ZiyoCoin
    const { data: prior, error: ep } = await db.from('results').select('id').eq('user_id', req.user.id).eq('test_id', r.test_id).eq('status', 'finished').neq('id', r.id).limit(1);
    check(ep);
    const first = !prior.length;
    const coins = first && isPremium(req.user) ? score * test.coins_per_correct : 0; // Free tarifda ZiyoCoin yo'q
    const { data: upd, error: e2 } = await db.from('results').update({
      status: 'finished', score, total, percent, passed: percent >= test.pass_percent,
      answers: clean, duration_sec: duration, finished_at: new Date().toISOString(), first_attempt: first, coins,
    }).eq('id', r.id).eq('status', 'in_progress').select('id');
    check(e2);
    if (!upd || !upd.length) throw httpErr(400, 'Bu test allaqachon yakunlangan');
    await awardCoins(db, { user_id: req.user.id, amount: coins, type: 'test', ref_id: r.id, note: test.name });
    res.json({ id: r.id });
  }));

  app.get('/api/results/mine', auth, wrap(async (req, res) => {
    const { data, error } = await db.from('results')
      .select('id,score,total,percent,passed,duration_sec,finished_at,coins,first_attempt,subjects(name),tests(name)')
      .eq('user_id', req.user.id).eq('status', 'finished').order('finished_at', { ascending: false }).limit(500);
    check(error);
    res.json({
      results: data.map((r) => ({
        id: r.id, score: r.score, total: r.total, percent: r.percent, passed: r.passed, duration_sec: r.duration_sec, coins: r.coins,
        finished_at: r.finished_at, subject_name: r.subjects ? r.subjects.name : '—', test_name: r.tests ? r.tests.name : '—',
      })),
    });
  }));

  app.get('/api/results/:id', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Natija topilmadi');
    const { data: r, error } = await db.from('results').select('*,users(full_name,username)').eq('id', req.params.id).maybeSingle();
    check(error);
    const isAdmin = req.user.role === 'admin';
    if (!r || (r.user_id !== req.user.id && !isAdmin)) throw httpErr(404, 'Natija topilmadi');
    if (r.status !== 'finished') throw httpErr(400, 'Test hali yakunlanmagan');
    const { data: test, error: e1 } = await db.from('tests').select('*').eq('id', r.test_id).single();
    check(e1);
    const { data: subj, error: e2 } = await db.from('subjects').select('id,name').eq('id', r.subject_id).single();
    check(e2);
    res.json({
      result: {
        id: r.id, score: r.score, total: r.total, percent: r.percent, passed: r.passed, duration_sec: r.duration_sec,
        finished_at: r.finished_at, user: r.users ? r.users.full_name : '—', coins: r.coins, first_attempt: r.first_attempt,
        missed_coins: r.first_attempt && !r.coins && r.score > 0 && test.coins_per_correct > 0 && r.user_id === req.user.id ? r.score * test.coins_per_correct : 0,
      },
      subject: { id: subj.id, name: subj.name },
      test: { id: test.id, name: test.name, pass_percent: test.pass_percent, show_answers: test.show_answers },
      review: await buildReview(r, test, isAdmin),
    });
  }));

  /* --------------------------------- ADMIN --------------------------------- */
  const admin = express.Router();
  admin.use(auth, adminOnly);
  app.use('/api/admin', admin);

  admin.get('/stats', wrap(async (req, res) => {
    const count = async (table, f) => {
      let q = db.from(table).select('id', { count: 'exact', head: true });
      if (f) q = f(q);
      const { count: c, error } = await q;
      check(error);
      return c || 0;
    };
    const [users, subjects, tests, questions, finished, passed] = await Promise.all([
      count('users', (q) => q.eq('role', 'student')),
      count('subjects'),
      count('tests'),
      count('questions', (q) => q.not('test_id', 'is', null)),
      count('results', (q) => q.eq('status', 'finished')),
      count('results', (q) => q.eq('status', 'finished').eq('passed', true)),
    ]);
    const { data: recent, error } = await db.from('results')
      .select('id,score,total,percent,passed,subject_id,finished_at,users(full_name),subjects(name),tests(name)')
      .eq('status', 'finished').order('finished_at', { ascending: false }).limit(1000);
    check(error);
    const { data: subs, error: e2 } = await db.from('subjects').select('id,name');
    check(e2);
    const per = subs.map((s) => {
      const rs = recent.filter((r) => r.subject_id === s.id);
      return {
        id: s.id, name: s.name, attempts: rs.length,
        avg_percent: rs.length ? Math.round(rs.reduce((a, r) => a + r.percent, 0) / rs.length) : null,
        pass_rate: rs.length ? Math.round((rs.filter((r) => r.passed).length * 100) / rs.length) : null,
      };
    });
    const avg = recent.length ? Math.round(recent.reduce((a, r) => a + r.percent, 0) / recent.length) : 0;
    res.json({
      totals: { students: users, subjects, tests, questions, finished, passed, avg_percent: avg },
      per_subject: per,
      recent: recent.slice(0, 8).map((r) => ({
        id: r.id, user: r.users ? r.users.full_name : '—', subject: r.subjects ? r.subjects.name : '—',
        test: r.tests ? r.tests.name : '—', percent: r.percent, passed: r.passed, finished_at: r.finished_at,
      })),
    });
  }));

  /* fanlar */
  admin.get('/subjects', wrap(async (req, res) => {
    const { data, error } = await db.from('subjects').select('*').order('created_at', { ascending: false });
    check(error);
    const { data: tests, error: e1 } = await db.from('tests').select('id,subject_id').limit(5000);
    check(e1);
    res.json({ subjects: data.map((s) => ({ ...s, test_count: tests.filter((t) => t.subject_id === s.id).length })) });
  }));

  admin.get('/subjects/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Fan topilmadi');
    const { data, error } = await db.from('subjects').select('*').eq('id', req.params.id).maybeSingle();
    check(error);
    if (!data) throw httpErr(404, 'Fan topilmadi');
    res.json({ subject: data });
  }));

  admin.post('/subjects', wrap(async (req, res) => {
    const { data, error } = await db.from('subjects').insert(subjectFields(req.body)).select('*').single();
    check(error);
    res.json({ subject: data });
  }));

  admin.put('/subjects/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Fan topilmadi');
    const { data, error } = await db.from('subjects').update(subjectFields(req.body)).eq('id', req.params.id).select('*');
    check(error);
    if (!data.length) throw httpErr(404, 'Fan topilmadi');
    res.json({ subject: data[0] });
  }));

  admin.delete('/subjects/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Fan topilmadi');
    const { error } = await db.from('subjects').delete().eq('id', req.params.id);
    check(error);
    res.json({ ok: true });
  }));

  /* testlar (fan ichida) */
  admin.get('/subjects/:id/tests', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Fan topilmadi');
    const { data, error } = await db.from('tests').select('*').eq('subject_id', req.params.id).order('created_at', { ascending: true });
    check(error);
    res.json({ tests: await Promise.all(data.map(async (t) => ({ ...t, question_count: await countQuestions(t.id) }))) });
  }));

  admin.post('/subjects/:id/tests', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Fan topilmadi');
    const { data: subj, error: e0 } = await db.from('subjects').select('id').eq('id', req.params.id).maybeSingle();
    check(e0);
    if (!subj) throw httpErr(404, 'Fan topilmadi');
    const { data, error } = await db.from('tests').insert({ ...testFields(req.body), subject_id: req.params.id }).select('*').single();
    check(error);
    res.json({ test: data });
  }));

  admin.get('/tests/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Test topilmadi');
    const { data, error } = await db.from('tests').select('*').eq('id', req.params.id).maybeSingle();
    check(error);
    if (!data) throw httpErr(404, 'Test topilmadi');
    const { data: subject, error: e1 } = await db.from('subjects').select('id,name').eq('id', data.subject_id).single();
    check(e1);
    res.json({ test: data, subject });
  }));

  admin.put('/tests/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Test topilmadi');
    const { data, error } = await db.from('tests').update(testFields(req.body)).eq('id', req.params.id).select('*');
    check(error);
    if (!data.length) throw httpErr(404, 'Test topilmadi');
    res.json({ test: data[0] });
  }));

  admin.delete('/tests/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Test topilmadi');
    const { error } = await db.from('tests').delete().eq('id', req.params.id);
    check(error);
    res.json({ ok: true });
  }));

  /* savollar */
  admin.get('/tests/:id/questions', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Test topilmadi');
    const { data, error } = await db.from('questions').select('*').eq('test_id', req.params.id).order('seq', { ascending: true }).limit(5000);
    check(error);
    res.json({ questions: data });
  }));

  admin.post('/tests/:id/questions', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Test topilmadi');
    const { data, error } = await db.from('questions').insert({ ...questionFields(req.body), test_id: req.params.id }).select('*').single();
    check(error);
    res.json({ question: data });
  }));

  admin.post('/tests/:id/questions/import', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Test topilmadi');
    const { questions, errors } = parseQuestions(req.body.text);
    if (questions.length > 500) throw httpErr(400, 'Bir martada 500 tadan ko\'p savol import qilib bo\'lmaydi');
    if (questions.length) {
      const { error } = await db.from('questions').insert(questions.map((q) => ({ ...q, test_id: req.params.id })));
      check(error);
    }
    res.json({ added: questions.length, errors });
  }));

  /* Word / PDF / matndan import: 1-qadam — faylni o'qib, savollarni ajratib qaytaradi (bazaga yozmaydi) */
  admin.post('/import/parse', bigJson, wrap(async (req, res) => {
    const body = req.body || {};
    let text = '';
    if (typeof body.data === 'string' && body.data) {
      const buffer = Buffer.from(body.data, 'base64');
      if (!buffer.length) throw httpErr(400, "Fayl bo'sh");
      if (buffer.length > 8 * 1024 * 1024) throw httpErr(400, "Fayl 8 MB dan oshmasin");
      try { text = await extractText(body.filename, buffer); } catch (e) {
        if (e instanceof ImportError) throw httpErr(400, e.message);
        throw e;
      }
    } else {
      text = String(body.text || '');
    }
    if (text.length > 3 * 1024 * 1024) throw httpErr(400, 'Matn juda katta');
    if (!text.trim()) throw httpErr(400, "Matn topilmadi. Agar PDF skaner qilingan (rasm) bo'lsa, matnni o'qib bo'lmaydi");
    const { questions, warnings } = parseLoose(text);
    res.json({ questions, warnings, preview: questions.length ? '' : text.slice(0, 600) });
  }));

  /* 2-qadam — tekshirilgan savollarni bazaga qo'shadi */
  admin.post('/tests/:id/questions/bulk', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Test topilmadi');
    const list = Array.isArray(req.body.questions) ? req.body.questions : [];
    if (!list.length) throw httpErr(400, "Qo'shiladigan savollar yo'q");
    if (list.length > 1000) throw httpErr(400, "Bir martada 1000 tadan ko'p savol qo'shib bo'lmaydi");
    const rows = list.map((q, i) => {
      try { return { ...questionFields(q), test_id: req.params.id }; } catch (e) { throw httpErr(400, `${i + 1}-savol: ${e.message}`); }
    });
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await db.from('questions').insert(rows.slice(i, i + 200));
      check(error);
    }
    res.json({ added: rows.length });
  }));

  admin.put('/questions/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Savol topilmadi');
    const { data, error } = await db.from('questions').update(questionFields(req.body)).eq('id', req.params.id).select('*');
    check(error);
    if (!data.length) throw httpErr(404, 'Savol topilmadi');
    res.json({ question: data[0] });
  }));

  admin.delete('/questions/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Savol topilmadi');
    const { error } = await db.from('questions').delete().eq('id', req.params.id);
    check(error);
    res.json({ ok: true });
  }));

  /* testni Word / PDF ga eksport */
  admin.get('/tests/:id/export', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Test topilmadi');
    const format = req.query.format === 'pdf' ? 'pdf' : 'docx';
    const withAnswers = req.query.answers === '1';
    const { data: test, error } = await db.from('tests').select('*').eq('id', req.params.id).maybeSingle();
    check(error);
    if (!test) throw httpErr(404, 'Test topilmadi');
    const { data: subj, error: e0 } = await db.from('subjects').select('name').eq('id', test.subject_id).single();
    check(e0);
    const { data: qs, error: e1 } = await db.from('questions').select('*').eq('test_id', test.id).order('seq', { ascending: true }).limit(5000);
    check(e1);
    if (!qs.length) throw httpErr(400, "Bu testda savollar yo'q");
    const doc = { name: `${subj.name} — ${test.name}`, description: test.description };
    const title = doc.name + (withAnswers ? ' (javoblar bilan)' : '');
    res.setHeader('Content-Disposition', contentDisposition(title, format));
    if (format === 'pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      buildPdf(doc, qs, withAnswers, res);
    } else {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.send(await buildDocx(doc, qs, withAnswers));
    }
  }));

  /* natijalar */
  async function fetchResults(query) {
    let q = db.from('results')
      .select('id,score,total,percent,passed,duration_sec,finished_at,subject_id,test_id,users(full_name,username),subjects(name),tests(name)')
      .eq('status', 'finished').order('finished_at', { ascending: false }).limit(1000);
    if (query.subject_id && isUuid(query.subject_id)) q = q.eq('subject_id', query.subject_id);
    if (query.test_id && isUuid(query.test_id)) q = q.eq('test_id', query.test_id);
    const { data, error } = await q;
    check(error);
    const needle = String(query.q || '').trim().toLowerCase();
    return data
      .map((r) => ({
        id: r.id, score: r.score, total: r.total, percent: r.percent, passed: r.passed, duration_sec: r.duration_sec,
        finished_at: r.finished_at, subject_id: r.subject_id,
        full_name: r.users ? r.users.full_name : '—', username: r.users ? r.users.username : '',
        subject: r.subjects ? r.subjects.name : '—', test: r.tests ? r.tests.name : '—',
      }))
      .filter((r) => !needle || r.full_name.toLowerCase().includes(needle) || r.username.includes(needle));
  }

  admin.get('/results', wrap(async (req, res) => res.json({ results: await fetchResults(req.query) })));

  admin.get('/results/export', wrap(async (req, res) => {
    const rows = await fetchResults(req.query);
    const head = ['Ism-familiya', 'Login', 'Fan', 'Test', "To'g'ri javoblar", 'Jami', 'Foiz', 'Natija', 'Davomiyligi (soniya)', 'Sana'];
    const lines = [head.map(csvCell).join(';')];
    for (const r of rows) {
      lines.push([r.full_name, r.username, r.subject, r.test, r.score, r.total, r.percent + '%', r.passed ? "O'tdi" : "O'tmadi", r.duration_sec ?? '', r.finished_at ? new Date(r.finished_at).toISOString().replace('T', ' ').slice(0, 19) : ''].map(csvCell).join(';'));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', contentDisposition('natijalar', 'csv'));
    res.send('﻿' + lines.join('\r\n'));
  }));

  admin.delete('/results/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Natija topilmadi');
    const { error } = await db.from('results').delete().eq('id', req.params.id);
    check(error);
    res.json({ ok: true });
  }));

  /* foydalanuvchilar */
  admin.get('/users', wrap(async (req, res) => {
    const { data, error } = await db.from('users').select('id,full_name,username,role,is_blocked,premium_until,created_at').order('created_at', { ascending: false }).limit(2000);
    check(error);
    const { data: bals, error: eb } = await db.rpc('coin_balances_all');
    check(eb);
    const bm = new Map((bals || []).map((b) => [b.user_id, Number(b.balance)]));
    res.json({ users: data.map((u) => ({ ...u, coins: bm.get(u.id) || 0 })) });
  }));

  admin.put('/users/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Foydalanuvchi topilmadi');
    if (req.params.id === req.user.id) throw httpErr(400, "O'zingizning hisobingizni o'zgartira olmaysiz");
    const patch = {};
    if (req.body.role !== undefined) {
      if (!['student', 'admin'].includes(req.body.role)) throw httpErr(400, 'Noto\'g\'ri rol');
      patch.role = req.body.role;
    }
    if (req.body.is_blocked !== undefined) patch.is_blocked = !!req.body.is_blocked;
    if (!Object.keys(patch).length) throw httpErr(400, "O'zgartirish yo'q");
    const { data, error } = await db.from('users').update(patch).eq('id', req.params.id).select('id');
    check(error);
    if (!data.length) throw httpErr(404, 'Foydalanuvchi topilmadi');
    res.json({ ok: true });
  }));

  admin.post('/users/:id/reset-password', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Foydalanuvchi topilmadi');
    const password = String(req.body.password || '');
    if (password.length < 6) throw httpErr(400, 'Parol kamida 6 belgi bo\'lsin');
    const { data, error } = await db.from('users').update({ password_hash: await bcrypt.hash(password, 10) }).eq('id', req.params.id).select('id');
    check(error);
    if (!data.length) throw httpErr(404, 'Foydalanuvchi topilmadi');
    res.json({ ok: true });
  }));

  admin.delete('/users/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Foydalanuvchi topilmadi');
    if (req.params.id === req.user.id) throw httpErr(400, "O'zingizni o'chira olmaysiz");
    const { error } = await db.from('users').delete().eq('id', req.params.id);
    check(error);
    res.json({ ok: true });
  }));

  registerPremium({ app, admin, db, auth, h: { httpErr, wrap, check, isUuid } });
  registerFeatures({
    app, admin, db, auth, config,
    h: { httpErr, wrap, check, isUuid, questionFields, loadQuestions, optionOrder, shuffle, clamp, imageView },
  });

  registerWords({ app, admin, db, auth, h: { httpErr, wrap, check, isUuid } });
  registerImages({ app, admin, db, auth, h: { httpErr, wrap, check, isUuid } });
  registerPrava({ app, admin, db, auth, h: { httpErr, wrap, check, isUuid, optionOrder, imageView, shuffle } });
  registerMath({ app, admin, db, auth, h: { httpErr, wrap, check, isUuid } });
  registerXo({ app, db, auth, h: { httpErr, wrap, check } });
  registerSocial({ app, admin, db, auth, h: { httpErr, wrap, check, isUuid, optionOrder, imageView, shuffle } });

  /* ------------------------------ statik fayllar --------------------------- */
  app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: 0, etag: true, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Topilmadi' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status === 500) console.error(err);
    if (res.headersSent) return res.end();
    res.status(status).json({ error: status === 500 ? 'Server xatosi' : err.message });
  });

  return app;
}

/* birinchi adminni yaratish (ADMIN_USERNAME / ADMIN_PASSWORD) */
async function seedAdmin(db, username, password) {
  if (!username || !password) {
    console.warn('[seed] ADMIN_USERNAME/ADMIN_PASSWORD berilmagan — admin yaratilmadi');
    return;
  }
  username = username.trim().toLowerCase();
  const { data, error } = await db.from('users').select('id,role').eq('username', username).maybeSingle();
  check(error);
  if (!data) {
    const { error: e2 } = await db.from('users').insert({
      full_name: 'Administrator', username, password_hash: await bcrypt.hash(password, 10), role: 'admin',
    });
    check(e2);
    console.log(`[seed] admin yaratildi: ${username}`);
  } else if (data.role !== 'admin') {
    const { error: e3 } = await db.from('users').update({ role: 'admin' }).eq('id', data.id);
    check(e3);
    console.log(`[seed] ${username} admin qilindi`);
  }
}

module.exports = { createApp, seedAdmin };
