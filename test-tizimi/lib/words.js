'use strict';

/**
 * "So'z topish" (Wordle uslubidagi) kunlik o'yin.
 * Kuniga 1 ta so'z, 6 ta urinish. Javob serverda saqlanadi; o'yin tugamaguncha mijozga yuborilmaydi.
 * Coin: faqat Premium foydalanuvchi yutganda (7 - urinishlar soni).
 */
const crypto = require('crypto');
const { todayStr, addDays, awardCoins, capGameCoins } = require('./coins');
const { isPremium } = require('./premium');
const { tokenize, normalize, validWord, seedWords, MIN_TILES, MAX_TILES } = require('./wordlist');

const MAX_TRIES = 6;
const RECENT_DAYS = 200; // shuncha kun ichida ishlatilgan so'z qayta tushmaydi (ro'yxat yetarli bo'lsa)

/** Standart Wordle hisobi: 2 = to'g'ri joyda, 1 = so'zda bor, 0 = yo'q */
function feedback(answerTiles, guessTiles) {
  const res = guessTiles.map(() => 0);
  const left = {};
  answerTiles.forEach((t, i) => { if (guessTiles[i] === t) res[i] = 2; else left[t] = (left[t] || 0) + 1; });
  guessTiles.forEach((t, i) => { if (res[i] !== 2 && left[t] > 0) { res[i] = 1; left[t]--; } });
  return res;
}

const hashInt = (s) => crypto.createHash('sha256').update(s).digest().readUInt32BE(0);

function registerWords({ app, admin, db, auth, h }) {
  const { httpErr, wrap, check } = h;
  let seeded = false;

  async function ensureSeed() {
    if (seeded) return;
    const { data, error } = await db.from('word_words').select('id').limit(1);
    check(error);
    if (!data.length) {
      const { error: e2 } = await db.from('word_words').insert(seedWords());
      if (e2 && e2.code !== '23505') check(e2);
    }
    seeded = true;
  }

  /** Bugungi so'z: bir marta tanlanadi va word_daily ga yoziladi (keyin so'z o'chsa ham o'zgarmaydi) */
  async function dailyWord(date) {
    await ensureSeed();
    const { data: ex, error } = await db.from('word_daily').select('game_date,word,category').eq('game_date', date).maybeSingle();
    check(error);
    if (ex) return ex;
    const { data: all, error: e1 } = await db.from('word_words').select('word,category').eq('is_active', true).limit(5000);
    check(e1);
    const pool = all.filter((w) => validWord(w.word));
    if (!pool.length) throw httpErr(503, "So'zlar ro'yxati bo'sh — admin so'z qo'shishi kerak");
    const { data: recent, error: e2 } = await db.from('word_daily').select('word').order('game_date', { ascending: false }).limit(RECENT_DAYS);
    check(e2);
    const used = new Set(recent.map((r) => r.word));
    let cand = pool.filter((w) => !used.has(w.word));
    if (!cand.length) cand = pool;
    cand.sort((a, b) => (a.word > b.word ? 1 : -1));
    const pick = cand[hashInt('ziyotest-word-' + date) % cand.length];
    const { error: e3 } = await db.from('word_daily').insert({ game_date: date, word: pick.word, category: pick.category || '' });
    if (e3 && e3.code !== '23505') check(e3);
    const { data: fin, error: e4 } = await db.from('word_daily').select('game_date,word,category').eq('game_date', date).maybeSingle();
    check(e4);
    return fin || { game_date: date, word: pick.word, category: pick.category || '' };
  }

  async function userStats(userId, today) {
    const { data, error } = await db.from('word_games').select('game_date,status,attempts').eq('user_id', userId)
      .order('game_date', { ascending: false }).limit(400);
    check(error);
    const done = data.filter((g) => g.status !== 'playing');
    const won = done.filter((g) => g.status === 'won');
    const dist = [0, 0, 0, 0, 0, 0];
    won.forEach((g) => { if (g.attempts >= 1 && g.attempts <= MAX_TRIES) dist[g.attempts - 1]++; });
    // seriya: ketma-ket kunlarda yutilgan o'yinlar (bugun hali yutilmagan bo'lsa kechadan boshlanadi)
    const winDays = new Set(won.map((g) => g.game_date));
    let d = winDays.has(today) ? today : addDays(today, -1); let streak = 0;
    while (winDays.has(d)) { streak++; d = addDays(d, -1); }
    return { played: done.length, won: won.length, streak, dist };
  }

  async function loadGame(userId, date) {
    const { data, error } = await db.from('word_games').select('*').eq('user_id', userId).eq('game_date', date).maybeSingle();
    check(error);
    return data;
  }

  async function payload(req, daily, game) {
    const ansTiles = tokenize(daily.word);
    const finished = !!game && game.status !== 'playing';
    const guesses = (game ? game.guesses : []).map((g) => ({ guess: g, tiles: tokenize(g), result: feedback(ansTiles, tokenize(g)) }));
    const prem = isPremium(req.user);
    const attempts = game ? game.attempts : 0;
    return {
      date: daily.game_date, length: ansTiles.length, category: daily.category || '', max_tries: MAX_TRIES,
      state: game ? game.status : 'playing', attempts, guesses,
      answer: finished ? daily.word : null, answer_tiles: finished ? ansTiles : null,
      coins: game ? game.coins : 0, is_premium: prem,
      missed_coins: game && game.status === 'won' && !prem ? 7 - attempts : 0,
      max_coins: prem ? 6 : 0,
      stats: await userStats(req.user.id, daily.game_date),
    };
  }

  app.get('/api/word/today', auth, wrap(async (req, res) => {
    const date = todayStr();
    const daily = await dailyWord(date);
    res.json(await payload(req, daily, await loadGame(req.user.id, date)));
  }));

  app.post('/api/word/guess', auth, wrap(async (req, res) => {
    const date = todayStr();
    const daily = await dailyWord(date);
    const ansTiles = tokenize(daily.word);
    const raw = String((req.body || {}).guess || '');
    const tiles = tokenize(raw);
    if (!tiles) throw httpErr(400, "So'zda noto'g'ri belgi bor");
    if (tiles.length !== ansTiles.length) throw httpErr(400, `So'z ${ansTiles.length} ta harfdan iborat bo'lishi kerak`);
    const guess = tiles.join('');

    let game = await loadGame(req.user.id, date);
    if (!game) {
      const { error } = await db.from('word_games').insert({ user_id: req.user.id, game_date: date, guesses: [], status: 'playing', attempts: 0 });
      if (error && error.code !== '23505') check(error);
      game = await loadGame(req.user.id, date);
    }
    if (game.status !== 'playing') throw httpErr(400, "Bugungi o'yin tugagan. Ertaga yangi so'z!");
    if (game.guesses.includes(guess)) throw httpErr(400, "Bu so'zni allaqachon kiritgansiz");

    const won = guess === daily.word;
    const attempts = game.attempts + 1;
    const status = won ? 'won' : attempts >= MAX_TRIES ? 'lost' : 'playing';
    const prem = isPremium(req.user);
    const coins = won && prem ? await capGameCoins(db, req.user.id, MAX_TRIES + 1 - attempts) : 0;
    // poyga (bir vaqtda ikki so'rov) bo'lmasligi uchun: attempts hali o'zgarmagan bo'lsa yozamiz
    const { data: upd, error: eu } = await db.from('word_games').update({
      guesses: [...game.guesses, guess], attempts, status, coins,
      finished_at: status === 'playing' ? null : new Date().toISOString(),
    }).eq('id', game.id).eq('attempts', game.attempts).eq('status', 'playing').select('id');
    check(eu);
    if (!upd || !upd.length) throw httpErr(409, "Qayta urinib ko'ring");
    if (coins > 0) await awardCoins(db, { user_id: req.user.id, amount: coins, type: 'game', ref_id: game.id, note: "So'z topish" });

    const out = await payload(req, daily, await loadGame(req.user.id, date));
    out.last = out.guesses[out.guesses.length - 1];
    res.json(out);
  }));

  /* ------------------------------------------------------------ admin */
  admin.get('/words', wrap(async (req, res) => {
    await ensureSeed();
    const { data, error } = await db.from('word_words').select('id,word,category,is_active').order('word', { ascending: true }).limit(5000);
    check(error);
    const q = String(req.query.q || '').trim().toLowerCase();
    const rows = (q ? data.filter((w) => w.word.includes(q) || (w.category || '').toLowerCase().includes(q)) : data)
      .map((w) => ({ ...w, tiles: (tokenize(w.word) || []).length }));
    res.json({ total: data.length, active: data.filter((w) => w.is_active).length, words: rows });
  }));

  const catOf = (v) => String(v || '').trim().slice(0, 40);

  admin.post('/words', wrap(async (req, res) => {
    const word = normalize((req.body || {}).word);
    if (!word || !validWord(word)) throw httpErr(400, `So'z faqat lotin harflaridan, ${MIN_TILES}–${MAX_TILES} ta harfdan iborat bo'lishi kerak (sh, ch, o', g' — bitta harf)`);
    const { data, error } = await db.from('word_words').insert({ word, category: catOf(req.body.category) }).select('id,word,category,is_active');
    if (error && error.code === '23505') throw httpErr(409, "Bu so'z ro'yxatda bor");
    check(error);
    res.json(data[0]);
  }));

  // "so'z - kategoriya" yoki "so'z" qatorlari (bo'sh joy/vergul/qator bilan ajratilgan)
  admin.post('/words/bulk', wrap(async (req, res) => {
    const text = String((req.body || {}).text || '').slice(0, 200000);
    const defCat = catOf((req.body || {}).category);
    const { data: ex, error } = await db.from('word_words').select('word').limit(5000);
    check(error);
    const have = new Set(ex.map((w) => w.word));
    const add = []; let skipped = 0; let invalid = 0;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const m = line.split(/\s+[-–:]\s+/);
      const cat = m.length > 1 ? catOf(m.slice(1).join(' ')) : defCat;
      const words = m[0].split(/[\s,;]+/).filter(Boolean);
      for (const w of words) {
        const n = normalize(w);
        if (!n || !validWord(n)) { invalid++; continue; }
        if (have.has(n)) { skipped++; continue; }
        have.add(n); add.push({ word: n, category: cat });
      }
    }
    if (add.length) { const { error: e2 } = await db.from('word_words').insert(add); check(e2); }
    res.json({ added: add.length, skipped, invalid });
  }));

  admin.put('/words/:id', wrap(async (req, res) => {
    if (!h.isUuid(req.params.id)) throw httpErr(404, "So'z topilmadi");
    const patch = {};
    if (typeof req.body.is_active === 'boolean') patch.is_active = req.body.is_active;
    if (req.body.category !== undefined) patch.category = catOf(req.body.category);
    if (!Object.keys(patch).length) throw httpErr(400, "O'zgartirish yo'q");
    const { data, error } = await db.from('word_words').update(patch).eq('id', req.params.id).select('id');
    check(error);
    if (!data.length) throw httpErr(404, "So'z topilmadi");
    res.json({ ok: true });
  }));

  admin.delete('/words/:id', wrap(async (req, res) => {
    if (!h.isUuid(req.params.id)) throw httpErr(404, "So'z topilmadi");
    const { error } = await db.from('word_words').delete().eq('id', req.params.id);
    check(error);
    res.json({ ok: true });
  }));
}

module.exports = { registerWords, feedback };
