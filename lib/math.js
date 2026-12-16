'use strict';

/**
 * "Tez hisoblash": 60 soniya, 4 variantli arifmetik misollar.
 * Savollar serverda `seed` dan qayta hosil qilinadi: mijoz faqat tanlangan variant raqamlarini yuboradi,
 * ball va ZiyoCoin serverda hisoblanadi. Coin: faqat Premium, kunning birinchi o'yini uchun.
 */
const crypto = require('crypto');
const { todayStr, weekStart, awardCoins, capGameCoins } = require('./coins');
const { isPremium } = require('./premium');

const DURATION = 60;          // soniya
const MIN_ELAPSED_MS = 55000; // shundan oldin tugatib bo'lmaydi
const MAX_QUESTIONS = 100;
const COMBO_AT = 5;
const COIN_TABLE = [[40, 6], [30, 4], [20, 2], [10, 1]]; // [kamida ball, coin]

const coinsForScore = (score) => (COIN_TABLE.find(([min]) => score >= min) || [0, 0])[1];

function rng(seed, i) { // mulberry32
  let a = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** i-savol: { text, options[4], correct } — qiyinlik i bilan oshadi */
function genQuestion(seed, i) {
  const r = rng(seed, i);
  const ri = (a, b) => a + Math.floor(r() * (b - a + 1));
  let text; let ans;
  const lvl = i < 8 ? 0 : i < 20 ? 1 : 2;
  const kind = lvl === 0 ? ri(0, 1) : lvl === 1 ? ri(0, 2) : ri(0, 3);
  if (kind === 0) { const a = ri(lvl ? 20 : 5, lvl === 2 ? 99 : 60); const b = ri(lvl ? 20 : 5, lvl === 2 ? 99 : 60); text = `${a} + ${b}`; ans = a + b; }
  else if (kind === 1) { let a = ri(lvl ? 30 : 10, lvl === 2 ? 150 : 90); let b = ri(5, Math.min(a - 1, lvl === 2 ? 99 : 60)); text = `${a} − ${b}`; ans = a - b; }
  else if (kind === 2) { const a = ri(2, lvl === 2 ? 15 : 9); const b = ri(2, lvl === 2 ? 15 : 9); text = `${a} × ${b}`; ans = a * b; }
  else { const b = ri(3, 12); const q = ri(3, 15); text = `${b * q} ÷ ${b}`; ans = q; }
  const opts = new Set([ans]);
  const spread = Math.max(3, Math.round(Math.abs(ans) * 0.15));
  let guard = 0;
  while (opts.size < 4 && guard++ < 100) {
    const d = ri(1, spread) * (r() < 0.5 ? -1 : 1);
    const v = ans + d;
    if (v >= 0) opts.add(v);
  }
  let fill = 1; while (opts.size < 4) opts.add(ans + fill++);
  const arr = [...opts];
  for (let k = arr.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [arr[k], arr[j]] = [arr[j], arr[k]]; }
  return { text: text + ' = ?', options: arr, correct: arr.indexOf(ans) };
}

/** Javoblar ro'yxatidan ball: to'g'ri +1 (ketma-ket 5 tadan keyin +2), xato -1 va kombo uziladi */
function grade(seed, answers) {
  let score = 0; let combo = 0; let correct = 0; let wrong = 0; let best = 0;
  answers.forEach((a, i) => {
    const q = genQuestion(seed, i);
    if (a === q.correct) { correct++; combo++; best = Math.max(best, combo); score += combo > COMBO_AT ? 2 : 1; }
    else { wrong++; combo = 0; score = Math.max(0, score - 1); }
  });
  return { score, correct, wrong, best_combo: best };
}

function registerMath({ app, db, auth, h }) {
  const { httpErr, wrap, check, isUuid } = h;

  async function weekBoard(meId) {
    const start = weekStart(todayStr());
    const { data, error } = await db.from('math_games').select('user_id,score,users(full_name)').eq('status', 'finished').gte('game_date', start).limit(5000);
    check(error);
    const best = new Map();
    for (const g of data) { if (!g.users) continue; const b = best.get(g.user_id); if (!b || g.score > b.score) best.set(g.user_id, { user_id: g.user_id, full_name: g.users.full_name, score: g.score }); }
    const all = [...best.values()].filter((b) => b.score > 0).sort((a, b) => b.score - a.score || (a.full_name > b.full_name ? 1 : -1));
    const rows = all.map((b, i) => ({ rank: i + 1, full_name: b.full_name, score: b.score, me: b.user_id === meId }));
    const me = rows.find((r) => r.me) || null;
    return { top: rows.slice(0, 20), me: me ? { rank: me.rank, score: me.score } : null };
  }

  async function myToday(userId) {
    const { data, error } = await db.from('math_games').select('score,coins,status').eq('user_id', userId).eq('game_date', todayStr()).limit(200);
    check(error);
    const done = data.filter((g) => g.status === 'finished');
    return { played: done.length, best: done.reduce((m, g) => Math.max(m, g.score), 0), first_done: done.length > 0 };
  }

  app.get('/api/math/info', auth, wrap(async (req, res) => {
    const prem = isPremium(req.user);
    const t = await myToday(req.user.id);
    res.json({ duration: DURATION, is_premium: prem, coin_table: COIN_TABLE, today: t, coin_eligible: prem && !t.first_done, board: await weekBoard(req.user.id) });
  }));

  app.post('/api/math/start', auth, wrap(async (req, res) => {
    // yarim tashlab ketilgan eski o'yinlar hisobga olinmaydi, lekin yangi boshlash mumkin
    const seed = crypto.randomInt(1, 2 ** 31 - 1);
    const { data, error } = await db.from('math_games').insert({ user_id: req.user.id, game_date: todayStr(), seed, status: 'playing', started_at: new Date(Date.now()).toISOString() }).select('id');
    check(error);
    const questions = Array.from({ length: MAX_QUESTIONS }, (_, i) => { const q = genQuestion(seed, i); return { text: q.text, options: q.options }; });
    res.json({ id: data[0].id, duration: DURATION, questions });
  }));

  app.post('/api/math/:id/finish', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, "O'yin topilmadi");
    const { data: g, error } = await db.from('math_games').select('*').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
    check(error);
    if (!g) throw httpErr(404, "O'yin topilmadi");
    if (g.status !== 'playing') throw httpErr(400, "O'yin allaqachon yakunlangan");
    if (Date.now() - new Date(g.started_at).getTime() < MIN_ELAPSED_MS) throw httpErr(400, 'Vaqt hali tugamagan');
    const a = (req.body || {}).answers;
    if (!Array.isArray(a) || a.length > MAX_QUESTIONS) throw httpErr(400, "Javoblar noto'g'ri");
    const answers = a.map((v) => (Number.isInteger(v) && v >= 0 && v <= 3 ? v : -1));
    const r = grade(g.seed, answers);

    const prem = isPremium(req.user);
    const t = await myToday(req.user.id);
    const eligible = !t.first_done; // kunning birinchi yakunlangan o'yini
    const want = eligible ? coinsForScore(r.score) : 0;
    const coins = prem ? await capGameCoins(db, req.user.id, want) : 0;
    const { data: upd, error: eu } = await db.from('math_games').update({
      status: 'finished', score: r.score, correct: r.correct, wrong: r.wrong, coins, finished_at: new Date(Date.now()).toISOString(),
    }).eq('id', g.id).eq('status', 'playing').select('id');
    check(eu);
    if (!upd || !upd.length) throw httpErr(409, "O'yin allaqachon yakunlangan");
    if (coins > 0) await awardCoins(db, { user_id: req.user.id, amount: coins, type: 'game', ref_id: g.id, note: 'Tez hisoblash' });
    const board = await weekBoard(req.user.id);
    res.json({ ...r, coins, is_premium: prem, missed_coins: !prem ? want : 0, coin_eligible: eligible,
      best_today: Math.max(t.best, r.score), new_best: r.score > t.best && r.score > 0, board });
  }));
}

module.exports = { registerMath, genQuestion, grade, coinsForScore };
