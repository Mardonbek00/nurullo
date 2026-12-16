'use strict';

/**
 * Omad g'ildiragi, Duel (1 ga 1) va Haftalik turnir.
 * ZiyoCoin qoidasi hamma joyda bir xil: ZiyoCoin faqat Premium foydalanuvchiga beriladi.
 */
const crypto = require('crypto');
const { todayStr, addDays, awardCoins, capGameCoins } = require('./coins');
const { isPremium, grantDays } = require('./premium');
const { notify, notifyAdmins } = require('./notify');

/* ------------------------------------------------------------ g'ildirak */
const SLOTS = [ // tartib g'ildirakdagi bo'laklar tartibi bilan bir xil (mijoz ham shuni ishlatadi)
  { label: "Omad yo'q", w: 10 }, { label: '+1 🪙', coins: 1, w: 28 }, { label: '+2 🪙', coins: 2, w: 22 }, { label: "Omad yo'q", w: 10 },
  { label: '+3 🪙', coins: 3, w: 16 }, { label: '+5 🪙', coins: 5, w: 9 }, { label: '+10 🪙', coins: 10, w: 2 }, { label: '👑 1 kun', days: 1, w: 3 },
];
function pickSlot() {
  const total = SLOTS.reduce((s, x) => s + x.w, 0);
  let r = crypto.randomInt(0, total);
  for (let i = 0; i < SLOTS.length; i++) { if (r < SLOTS[i].w) return i; r -= SLOTS[i].w; }
  return 0;
}

/* ----------------------------------------------------------------- duel */
const DUEL_QUESTIONS = 10;
const DUEL_SECONDS = 300;          // o'yin boshlangach shuncha vaqt ichida tugatish kerak
const DUEL_WAIT_MS = 30 * 60000;   // raqib kutish muddati
const DUEL_WIN_COINS = 3;
const DUEL_MAX_REWARDED_PER_DAY = 3;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)]).join('');

/* --------------------------------------------------------------- turnir */
const LATE_GRACE_MS = 20000;

function registerSocial({ app, admin, db, auth, h }) {
  const { httpErr, wrap, check, isUuid, optionOrder, shuffle } = h;
  const nowIso = () => new Date(Date.now()).toISOString();
  const nameOf = async (ids) => {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return new Map();
    const { data, error } = await db.from('users').select('id,full_name').in('id', list);
    check(error);
    return new Map(data.map((u) => [u.id, u.full_name]));
  };
  const hiddenSubjects = {};
  async function hiddenSubject(name) {
    if (hiddenSubjects[name]) return hiddenSubjects[name];
    const { data, error } = await db.from('subjects').select('id').eq('name', name).maybeSingle();
    check(error);
    if (data) return (hiddenSubjects[name] = data.id);
    const { data: ins, error: e2 } = await db.from('subjects').insert({ name, description: 'Maxsus bo\'lim (talabalarga alohida ko\'rinadi)', is_active: false }).select('id');
    check(e2);
    return (hiddenSubjects[name] = ins[0].id);
  }

  /* ============================== G'ILDIRAK ============================== */
  app.get('/api/wheel', auth, wrap(async (req, res) => {
    const { data, error } = await db.from('wheel_spins').select('slot,coins,days').eq('user_id', req.user.id).eq('spin_date', todayStr()).maybeSingle();
    check(error);
    res.json({ slots: SLOTS.map((s) => ({ label: s.label })), spun: !!data, slot: data ? data.slot : null, is_premium: isPremium(req.user) });
  }));

  app.post('/api/wheel/spin', auth, wrap(async (req, res) => {
    const slot = pickSlot(); const p = SLOTS[slot];
    const { data, error } = await db.from('wheel_spins').insert({ user_id: req.user.id, spin_date: todayStr(), slot, coins: p.coins || 0, days: p.days || 0 }).select('id');
    if (error && error.code === '23505') throw httpErr(409, 'Bugun g\'ildirakni aylantirgansiz. Ertaga yana urinib ko\'ring!');
    check(error);
    const prem = isPremium(req.user);
    let coins = 0; let premium_until = null;
    if (p.coins && prem) {
      coins = await capGameCoins(db, req.user.id, p.coins);
      if (coins > 0) await awardCoins(db, { user_id: req.user.id, amount: coins, type: 'game', ref_id: data[0].id, note: "Omad g'ildiragi" });
    }
    if (p.days) premium_until = await grantDays(db, req.user.id, p.days);
    res.json({ slot, label: p.label, coins, days: p.days || 0, premium_until, is_premium: prem, missed_coins: p.coins && !prem ? p.coins : 0, capped: !!(p.coins && prem && coins < p.coins) });
  }));

  /* ================================ DUEL ================================= */
  const duelByCode = async (code) => {
    const { data, error } = await db.from('duels').select('*').eq('code', String(code || '').toUpperCase()).maybeSingle();
    check(error);
    if (!data) throw httpErr(404, 'Duel topilmadi');
    return data;
  };

  async function duelAnswers(duelId) {
    const { data, error } = await db.from('duel_answers').select('user_id,question_id,option_idx,ok,answered_at').eq('duel_id', duelId).limit(100);
    check(error);
    return data;
  }

  /** Muddati o'tgan yoki ikkala o'yinchi tugatgan duelni yakunlaydi (g'olib, mukofot) */
  async function settleDuel(d) {
    if (d.status === 'waiting' && Date.now() - new Date(d.created_at).getTime() > DUEL_WAIT_MS) {
      const { data } = await db.from('duels').update({ status: 'cancelled', finished_at: nowIso() }).eq('id', d.id).eq('status', 'waiting').select('*');
      return data && data[0] ? data[0] : d;
    }
    if (d.status !== 'playing') return d;
    const ans = await duelAnswers(d.id);
    const n = d.question_ids.length;
    const mine = (uid) => ans.filter((a) => a.user_id === uid);
    const cnt = (uid) => mine(uid).length;
    const bothDone = cnt(d.creator_id) >= n && cnt(d.opponent_id) >= n;
    const timeUp = Date.now() - new Date(d.started_at).getTime() > DUEL_SECONDS * 1000;
    if (!bothDone && !timeUp) return d;
    const stat = (uid) => {
      const a = mine(uid);
      const last = a.reduce((m, x) => Math.max(m, new Date(x.answered_at).getTime()), 0);
      return { score: a.filter((x) => x.ok).length, done: a.length >= n, ms: a.length >= n ? last - new Date(d.started_at).getTime() : DUEL_SECONDS * 1000 };
    };
    const c = stat(d.creator_id); const o = stat(d.opponent_id);
    let winner = null;
    if (c.score !== o.score) winner = c.score > o.score ? d.creator_id : d.opponent_id;
    else if (c.done && o.done && c.ms !== o.ms) winner = c.ms < o.ms ? d.creator_id : d.opponent_id;
    const { data: upd, error } = await db.from('duels').update({ status: 'finished', finished_at: nowIso(), creator_score: c.score, opponent_score: o.score, winner_id: winner }).eq('id', d.id).eq('status', 'playing').select('*');
    check(error);
    if (!upd.length) return (await duelByCode(d.code));
    let nd = upd[0];
    // mukofot: g'olib Premium bo'lsa; kuniga ko'pi bilan 3 marta; bir juftlik bilan 24 soatda 1 marta
    let reward = 0;
    if (winner) {
      const { data: w } = await db.from('users').select('id,premium_until').eq('id', winner).maybeSingle();
      if (w && isPremium(w)) {
        const loser = winner === d.creator_id ? d.opponent_id : d.creator_id;
        const { data: mine7 } = await db.from('duels').select('id,creator_id,opponent_id,reward,finished_at').eq('winner_id', winner).eq('status', 'finished').limit(200);
        const since = Date.now() - 86400000;
        const recent = (mine7 || []).filter((x) => x.id !== d.id && x.reward > 0 && new Date(x.finished_at).getTime() > since);
        const today = (mine7 || []).filter((x) => x.id !== d.id && x.reward > 0 && todayStr(new Date(x.finished_at).getTime()) === todayStr());
        const samePair = recent.some((x) => x.creator_id === loser || x.opponent_id === loser);
        if (today.length < DUEL_MAX_REWARDED_PER_DAY && !samePair) {
          reward = await capGameCoins(db, winner, DUEL_WIN_COINS);
          if (reward > 0) {
            await awardCoins(db, { user_id: winner, amount: reward, type: 'game', ref_id: d.id, note: 'Duel g\'alabasi' });
            const { data: u2 } = await db.from('duels').update({ reward }).eq('id', d.id).select('*');
            if (u2 && u2[0]) nd = u2[0];
          }
        }
      }
    }
    const names = await nameOf([d.creator_id, d.opponent_id]);
    const text = (me, opp) => (winner === null ? "Duel durang tugadi" : winner === me ? `Siz ${names.get(opp) || 'raqib'} ustidan g'alaba qozondingiz! 🎉` : `${names.get(opp) || 'Raqib'} g'alaba qozondi`);
    await notify(db, d.creator_id, { title: '⚔️ Duel yakunlandi', body: text(d.creator_id, d.opponent_id), link: `#/duel/${d.code}` });
    await notify(db, d.opponent_id, { title: '⚔️ Duel yakunlandi', body: text(d.opponent_id, d.creator_id), link: `#/duel/${d.code}` });
    return nd;
  }

  async function duelQuestionPool(subjectId) {
    let sq = db.from('subjects').select('id').eq('is_active', true).limit(500);
    if (subjectId) sq = sq.eq('id', subjectId);
    const { data: subs, error } = await sq;
    check(error);
    if (!subs.length) return [];
    const { data: tests, error: e2 } = await db.from('tests').select('id,subject_id').in('subject_id', subs.map((s) => s.id)).eq('kind', 'test').eq('is_active', true).limit(2000);
    check(e2);
    const out = [];
    for (let i = 0; i < tests.length; i += 10) {
      const { data, error: e3 } = await db.from('questions').select('id').in('test_id', tests.slice(i, i + 10).map((t) => t.id)).limit(5000);
      check(e3);
      out.push(...data.map((q) => q.id));
    }
    return out;
  }

  app.post('/api/duel', auth, wrap(async (req, res) => {
    const subjectId = (req.body || {}).subject_id || null;
    if (subjectId && !isUuid(subjectId)) throw httpErr(400, "Fan noto'g'ri");
    const { data: open, error: e0 } = await db.from('duels').select('id,created_at').eq('creator_id', req.user.id).eq('status', 'waiting').limit(20);
    check(e0);
    if (open.filter((x) => Date.now() - new Date(x.created_at).getTime() < DUEL_WAIT_MS).length >= 3) throw httpErr(400, "Kutilayotgan duellar ko'p. Avval ularni yakunlang yoki bir oz kuting");
    const pool = await duelQuestionPool(subjectId);
    if (pool.length < DUEL_QUESTIONS) throw httpErr(400, `Duel uchun kamida ${DUEL_QUESTIONS} ta savol kerak (tanlangan bo'limda ${pool.length} ta)`);
    const ids = shuffle(pool.slice()).slice(0, DUEL_QUESTIONS);
    for (let k = 0; k < 5; k++) {
      const code = newCode();
      const { data, error } = await db.from('duels').insert({ code, creator_id: req.user.id, subject_id: subjectId, question_ids: ids }).select('id,code');
      if (error && error.code === '23505') continue;
      check(error);
      return res.json({ id: data[0].id, code: data[0].code });
    }
    throw httpErr(500, 'Kod yaratib bo\'lmadi');
  }));

  app.get('/api/duel/home', auth, wrap(async (req, res) => {
    const uid = req.user.id;
    const { data: a, error } = await db.from('duels').select('*').eq('creator_id', uid).order('created_at', { ascending: false }).limit(30);
    check(error);
    const { data: b, error: e2 } = await db.from('duels').select('*').eq('opponent_id', uid).order('created_at', { ascending: false }).limit(30);
    check(e2);
    let all = [...a, ...b].sort((x, y) => (x.created_at < y.created_at ? 1 : -1)).slice(0, 30);
    all = await Promise.all(all.map((d) => settleDuel(d)));
    const names = await nameOf(all.flatMap((d) => [d.creator_id, d.opponent_id]));
    const view = (d) => {
      const opp = d.creator_id === uid ? d.opponent_id : d.creator_id;
      return { code: d.code, status: d.status, opponent: names.get(opp) || null, result: d.status === 'finished' ? (d.winner_id === null ? 'draw' : d.winner_id === uid ? 'win' : 'lose') : null,
        my_score: d.creator_id === uid ? d.creator_score : d.opponent_score, opp_score: d.creator_id === uid ? d.opponent_score : d.creator_score, reward: d.winner_id === uid ? d.reward : 0, at: d.created_at };
    };
    const fin = all.filter((d) => d.status === 'finished');
    res.json({
      open: all.filter((d) => d.status === 'waiting' || d.status === 'playing').map(view),
      recent: fin.slice(0, 10).map(view),
      stats: { won: fin.filter((d) => d.winner_id === uid).length, lost: fin.filter((d) => d.winner_id && d.winner_id !== uid).length, draw: fin.filter((d) => !d.winner_id).length },
      coin_win: DUEL_WIN_COINS, is_premium: isPremium(req.user),
    });
  }));

  async function duelView(d, uid) {
    const names = await nameOf([d.creator_id, d.opponent_id]);
    const me = d.creator_id === uid ? 'creator' : d.opponent_id === uid ? 'opponent' : null;
    const base = { code: d.code, status: d.status, me, creator: names.get(d.creator_id) || '?', opponent: names.get(d.opponent_id) || null, total: d.question_ids.length, is_premium: undefined };
    if (!me) return { ...base, joinable: d.status === 'waiting' };
    if (d.status === 'waiting' || d.status === 'cancelled') return base;
    const ans = await duelAnswers(d.id);
    const oppId = me === 'creator' ? d.opponent_id : d.creator_id;
    const mine = ans.filter((a) => a.user_id === uid); const theirs = ans.filter((a) => a.user_id === oppId);
    const { data: qs, error } = await db.from('questions').select('*').in('id', d.question_ids);
    check(error);
    const qm = new Map(qs.map((q) => [q.id, q]));
    const questions = d.question_ids.map((id) => qm.get(id)).filter(Boolean).map((q) => {
      const order = optionOrder(d.id, q.id, q.options.length);
      const item = { id: q.id, text: q.text, options: order.map((i) => q.options[i]), ...h.imageView(q, order) };
      const a = mine.find((x) => x.question_id === q.id);
      if (a) item.done = { your: order.indexOf(a.option_idx), correct: order.indexOf(q.correct_index), ok: a.ok };
      return item;
    });
    const out = { ...base, questions, my_answered: mine.length, my_score: mine.filter((x) => x.ok).length, opp_answered: theirs.length,
      remaining_sec: d.status === 'playing' ? Math.max(0, Math.round((DUEL_SECONDS * 1000 - (Date.now() - new Date(d.started_at).getTime())) / 1000)) : null };
    if (d.status === 'finished') {
      const iAmCreator = me === 'creator';
      out.result = d.winner_id === null ? 'draw' : d.winner_id === uid ? 'win' : 'lose';
      out.my_score = iAmCreator ? d.creator_score : d.opponent_score; out.opp_score = iAmCreator ? d.opponent_score : d.creator_score;
      out.reward = d.winner_id === uid ? d.reward : 0;
    }
    return out;
  }

  app.get('/api/duel/:code', auth, wrap(async (req, res) => {
    let d = await duelByCode(req.params.code);
    d = await settleDuel(d);
    const v = await duelView(d, req.user.id);
    if (!v.me && d.status !== 'waiting') throw httpErr(403, 'Bu duel band');
    if (v.me && d.status === 'finished' && d.winner_id === req.user.id && !d.reward) v.missed_coins = isPremium(req.user) ? 0 : DUEL_WIN_COINS;
    res.json(v);
  }));

  app.post('/api/duel/:code/join', auth, wrap(async (req, res) => {
    let d = await duelByCode(req.params.code);
    d = await settleDuel(d);
    if (d.creator_id === req.user.id) throw httpErr(400, "O'zingiz bilan duel o'ynay olmaysiz. Havolani do'stingizga yuboring");
    if (d.opponent_id === req.user.id) return res.json({ code: d.code });
    if (d.status !== 'waiting') throw httpErr(400, 'Bu duel band yoki yakunlangan');
    const { data, error } = await db.from('duels').update({ opponent_id: req.user.id, status: 'playing', started_at: nowIso() }).eq('id', d.id).eq('status', 'waiting').select('id');
    check(error);
    if (!data.length) throw httpErr(409, 'Bu duelga boshqa kishi qo\'shilib bo\'ldi');
    await notify(db, d.creator_id, { title: '⚔️ Raqib topildi!', body: `${req.user.full_name} duelga qo'shildi. Boshlang!`, link: `#/duel/${d.code}` });
    res.json({ code: d.code });
  }));

  app.post('/api/duel/:code/answer', auth, wrap(async (req, res) => {
    let d = await settleDuel(await duelByCode(req.params.code));
    if (d.creator_id !== req.user.id && d.opponent_id !== req.user.id) throw httpErr(403, 'Bu duel band');
    if (d.status !== 'playing') throw httpErr(400, 'Duel yakunlangan');
    const qid = (req.body || {}).question_id;
    if (!isUuid(qid) || !d.question_ids.includes(qid)) throw httpErr(400, "Savol noto'g'ri");
    const { data: q, error } = await db.from('questions').select('*').eq('id', qid).maybeSingle();
    check(error);
    const order = optionOrder(d.id, q.id, q.options.length);
    const shown = (req.body || {}).index;
    if (!Number.isInteger(shown) || shown < 0 || shown >= q.options.length) throw httpErr(400, 'Variant tanlanmagan');
    const orig = order[shown]; const ok = orig === q.correct_index;
    const { error: e1 } = await db.from('duel_answers').insert({ duel_id: d.id, user_id: req.user.id, question_id: qid, option_idx: orig, ok, answered_at: nowIso() });
    if (e1 && e1.code !== '23505') check(e1);
    d = await settleDuel(d);
    const v = await duelView(d, req.user.id);
    res.json({ ok, correct: order.indexOf(q.correct_index), ...v });
  }));

  /* ================================ TURNIR =============================== */
  const isActive = (t, today) => t.starts_on <= today && today <= t.ends_on;
  const parseCoins = (v) => {
    const arr = Array.isArray(v) ? v : [10, 6, 3];
    return [0, 1, 2].map((i) => Math.max(0, Math.min(1000, parseInt(arr[i], 10) || 0)));
  };
  const dateOk = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
  const tfields = (b, partial) => {
    const o = {};
    if (!partial || b.title !== undefined) { o.title = String(b.title || '').trim().slice(0, 120); if (!o.title) throw httpErr(400, 'Turnir nomi kerak'); }
    if (!partial || b.starts_on !== undefined) { if (!dateOk(b.starts_on)) throw httpErr(400, "Boshlanish sanasi noto'g'ri"); o.starts_on = b.starts_on; }
    if (!partial || b.ends_on !== undefined) { if (!dateOk(b.ends_on)) throw httpErr(400, "Tugash sanasi noto'g'ri"); o.ends_on = b.ends_on; }
    if (!partial || b.time_limit_min !== undefined) o.time_limit_min = Math.max(1, Math.min(180, parseInt(b.time_limit_min, 10) || 20));
    if (!partial || b.prize_text !== undefined) o.prize_text = String(b.prize_text || '').trim().slice(0, 300);
    if (!partial || b.prize_coins !== undefined) o.prize_coins = parseCoins(b.prize_coins);
    return o;
  };
  const rank = (a, b) => (b.score - a.score) || (a.duration_ms - b.duration_ms);

  async function finishedEntries(tid) {
    const { data, error } = await db.from('tournament_entries').select('id,user_id,score,total,duration_ms,late,finished_at').eq('tournament_id', tid).eq('status', 'finished').limit(5000);
    check(error);
    return data.filter((e) => !e.late).sort(rank);
  }

  async function settleTournament(t) {
    if (t.settled_at || t.ends_on >= todayStr()) return t;
    const { data: upd, error } = await db.from('tournaments').update({ settled_at: nowIso() }).eq('id', t.id).is('settled_at', null).select('*');
    check(error);
    if (!upd.length) return { ...t, settled_at: nowIso() };
    const list = await finishedEntries(t.id);
    const top = list.slice(0, 3);
    const names = await nameOf(top.map((e) => e.user_id));
    const coins = parseCoins(t.prize_coins);
    for (let i = 0; i < top.length; i++) {
      const e = top[i];
      const { data: u } = await db.from('users').select('id,premium_until').eq('id', e.user_id).maybeSingle();
      let got = 0;
      if (u && isPremium(u) && coins[i] > 0) {
        if (await awardCoins(db, { user_id: e.user_id, amount: coins[i], type: 'tournament', ref_id: e.id, note: `Turnir: ${t.title} (${i + 1}-o'rin)` })) got = coins[i];
      }
      const extra = [got ? `+${got} 🪙` : (coins[i] > 0 ? "ZiyoCoin Premium foydalanuvchilarga beriladi" : ''), t.prize_text || ''].filter(Boolean).join(' · ');
      await notify(db, e.user_id, { title: `🏆 ${t.title}: siz ${i + 1}-o'rindasiz!`, body: `Natija: ${e.score}/${e.total}. ${extra}`, link: '#/tournament' });
    }
    if (top.length) await notifyAdmins(db, { title: `🏆 Turnir yakunlandi: ${t.title}`, body: top.map((e, i) => `${i + 1}. ${names.get(e.user_id)} — ${e.score}/${e.total}`).join('; '), link: '#/admin/tournaments' });
    return upd[0];
  }

  async function allTournaments() {
    const { data, error } = await db.from('tournaments').select('*').order('starts_on', { ascending: false }).limit(200);
    check(error);
    return Promise.all(data.map(settleTournament));
  }

  const rankOf = (list, uid) => { const i = list.findIndex((e) => e.user_id === uid); return i < 0 ? null : i + 1; };

  app.get('/api/tournaments', auth, wrap(async (req, res) => {
    const today = todayStr();
    const all = await allTournaments();
    const { data: mine, error } = await db.from('tournament_entries').select('tournament_id,status,score,total,late,duration_ms').eq('user_id', req.user.id).limit(500);
    check(error);
    const mineBy = new Map(mine.map((e) => [e.tournament_id, e]));
    const view = async (t, withTop) => {
      const e = mineBy.get(t.id);
      const o = { id: t.id, title: t.title, starts_on: t.starts_on, ends_on: t.ends_on, time_limit_min: t.time_limit_min, prize_text: t.prize_text, prize_coins: parseCoins(t.prize_coins),
        state: isActive(t, today) ? 'active' : t.starts_on > today ? 'upcoming' : 'past', mine: e ? { status: e.status, score: e.score, total: e.total, late: e.late } : null };
      if (withTop || o.state !== 'upcoming') {
        const list = await finishedEntries(t.id);
        o.participants = list.length;
        o.rank = e && e.status === 'finished' && !e.late ? rankOf(list, req.user.id) : null;
        if (withTop) {
          const names = await nameOf(list.slice(0, 3).map((x) => x.user_id));
          o.top = list.slice(0, 3).map((x, i) => ({ place: i + 1, name: names.get(x.user_id), score: x.score, total: x.total }));
        }
      }
      return o;
    };
    const active = all.filter((t) => isActive(t, today));
    const upcoming = all.filter((t) => t.starts_on > today).sort((a, b) => (a.starts_on < b.starts_on ? -1 : 1));
    const past = all.filter((t) => t.ends_on < today).slice(0, 8);
    res.json({ today, is_premium: isPremium(req.user), active: await Promise.all(active.map((t) => view(t, true))), upcoming: await Promise.all(upcoming.map((t) => view(t, false))), past: await Promise.all(past.map((t) => view(t, true))) });
  }));

  async function loadTournament(id) {
    if (!isUuid(id)) throw httpErr(404, 'Turnir topilmadi');
    const { data, error } = await db.from('tournaments').select('*').eq('id', id).maybeSingle();
    check(error);
    if (!data) throw httpErr(404, 'Turnir topilmadi');
    return data;
  }

  async function entryQuestions(t, entry) {
    const { data: qs, error } = await db.from('questions').select('*').in('id', entry.question_ids);
    check(error);
    const qm = new Map(qs.map((q) => [q.id, q]));
    return entry.question_ids.map((id) => qm.get(id)).filter(Boolean);
  }
  const remainingSec = (t, entry) => Math.max(0, Math.round((t.time_limit_min * 60000 - (Date.now() - new Date(entry.started_at).getTime())) / 1000));

  app.post('/api/tournaments/:id/start', auth, wrap(async (req, res) => {
    const t = await loadTournament(req.params.id);
    if (!isActive(t, todayStr())) throw httpErr(400, t.starts_on > todayStr() ? 'Turnir hali boshlanmagan' : 'Turnir yakunlangan');
    const { data: ex, error: e0 } = await db.from('tournament_entries').select('*').eq('tournament_id', t.id).eq('user_id', req.user.id).maybeSingle();
    check(e0);
    let entry = ex;
    if (entry && entry.status === 'finished') throw httpErr(409, "Siz bu turnirda allaqachon qatnashgansiz");
    if (!entry) {
      const { data: qs, error } = await db.from('questions').select('id').eq('test_id', t.test_id).limit(1000);
      check(error);
      if (!qs.length) throw httpErr(400, "Turnir savollari hali qo'shilmagan");
      const ids = shuffle(qs.map((q) => q.id));
      const { data, error: e2 } = await db.from('tournament_entries').insert({ tournament_id: t.id, user_id: req.user.id, question_ids: ids, status: 'playing', started_at: nowIso(), total: ids.length }).select('*');
      if (e2 && e2.code === '23505') throw httpErr(409, 'Turnir allaqachon boshlangan, sahifani yangilang');
      check(e2);
      entry = data[0];
    }
    const left = remainingSec(t, entry);
    if (left <= 0) {
      // vaqt tugagan — javobsiz yakunlanadi
      await db.from('tournament_entries').update({ status: 'finished', finished_at: nowIso(), score: 0, late: true, duration_ms: t.time_limit_min * 60000 }).eq('id', entry.id).eq('status', 'playing');
      throw httpErr(409, 'Vaqt tugagan edi');
    }
    const qs = await entryQuestions(t, entry);
    res.json({ title: t.title, remaining_sec: left, questions: qs.map((q) => {
      const order = optionOrder(entry.id, q.id, q.options.length);
      return { id: q.id, text: q.text, options: order.map((i) => q.options[i]), ...h.imageView(q, order) };
    }) });
  }));

  app.post('/api/tournaments/:id/submit', auth, wrap(async (req, res) => {
    const t = await loadTournament(req.params.id);
    const { data: entry, error } = await db.from('tournament_entries').select('*').eq('tournament_id', t.id).eq('user_id', req.user.id).maybeSingle();
    check(error);
    if (!entry) throw httpErr(404, 'Avval turnirni boshlang');
    if (entry.status === 'finished') throw httpErr(409, 'Natija allaqachon saqlangan');
    const qs = await entryQuestions(t, entry);
    const answers = (req.body || {}).answers || {};
    const elapsed = Date.now() - new Date(entry.started_at).getTime();
    const late = elapsed > t.time_limit_min * 60000 + LATE_GRACE_MS;
    let score = 0;
    if (!late) {
      for (const q of qs) {
        const order = optionOrder(entry.id, q.id, q.options.length);
        const shown = answers[q.id];
        if (Number.isInteger(shown) && shown >= 0 && shown < q.options.length && order[shown] === q.correct_index) score++;
      }
    }
    const duration = Math.min(elapsed, t.time_limit_min * 60000);
    const { data: upd, error: e2 } = await db.from('tournament_entries').update({ status: 'finished', finished_at: nowIso(), score, total: qs.length, duration_ms: duration, late }).eq('id', entry.id).eq('status', 'playing').select('id');
    check(e2);
    if (!upd.length) throw httpErr(409, 'Natija allaqachon saqlangan');
    const list = await finishedEntries(t.id);
    res.json({ score, total: qs.length, late, duration_ms: duration, rank: late ? null : rankOf(list, req.user.id), participants: list.length });
  }));

  app.get('/api/tournaments/:id/board', auth, wrap(async (req, res) => {
    const t = await settleTournament(await loadTournament(req.params.id));
    const list = await finishedEntries(t.id);
    const names = await nameOf(list.slice(0, 20).map((e) => e.user_id));
    res.json({ title: t.title, ends_on: t.ends_on, settled: !!t.settled_at, participants: list.length, my_rank: rankOf(list, req.user.id), prize_coins: parseCoins(t.prize_coins), prize_text: t.prize_text,
      top: list.slice(0, 20).map((e, i) => ({ place: i + 1, name: names.get(e.user_id), score: e.score, total: e.total, seconds: Math.round(e.duration_ms / 1000), me: e.user_id === req.user.id })) });
  }));

  /* ---- admin ---- */
  admin.get('/tournaments', wrap(async (req, res) => {
    const all = await allTournaments();
    const counts = await Promise.all(all.map(async (t) => (await finishedEntries(t.id)).length));
    res.json(all.map((t, i) => ({ ...t, prize_coins: parseCoins(t.prize_coins), participants: counts[i] })));
  }));
  admin.post('/tournaments', wrap(async (req, res) => {
    const f = tfields(req.body || {}, false);
    if (f.ends_on < f.starts_on) throw httpErr(400, "Tugash sanasi boshlanishdan oldin bo'lmasin");
    const sid = await hiddenSubject('Turnir (yashirin)');
    const { data: test, error } = await db.from('tests').insert({ subject_id: sid, name: f.title, kind: 'turnir', is_active: true, shuffle_questions: true, show_answers: true }).select('id');
    check(error);
    const { data, error: e2 } = await db.from('tournaments').insert({ ...f, test_id: test[0].id }).select('*');
    check(e2);
    res.json(data[0]);
  }));
  admin.put('/tournaments/:id', wrap(async (req, res) => {
    const t = await loadTournament(req.params.id);
    const f = tfields(req.body || {}, true);
    if ((f.ends_on || t.ends_on) < (f.starts_on || t.starts_on)) throw httpErr(400, "Tugash sanasi boshlanishdan oldin bo'lmasin");
    const { data, error } = await db.from('tournaments').update(f).eq('id', t.id).select('*');
    check(error);
    if (f.title) await db.from('tests').update({ name: f.title }).eq('id', t.test_id);
    res.json(data[0]);
  }));
  admin.delete('/tournaments/:id', wrap(async (req, res) => {
    const t = await loadTournament(req.params.id);
    await db.from('tournament_entries').delete().eq('tournament_id', t.id);
    const { error } = await db.from('tournaments').delete().eq('id', t.id);
    check(error);
    await db.from('tests').delete().eq('id', t.test_id);
    res.json({ ok: true });
  }));

  /* ============================ bosh sahifa ============================== */
  app.get('/api/extras/home', auth, wrap(async (req, res) => {
    const today = todayStr();
    const { data: w } = await db.from('wheel_spins').select('id').eq('user_id', req.user.id).eq('spin_date', today).maybeSingle();
    const { data: ts } = await db.from('tournaments').select('id,title,starts_on,ends_on').limit(100);
    const active = (ts || []).filter((t) => isActive(t, today))[0] || null;
    let joined = false;
    if (active) { const { data: e } = await db.from('tournament_entries').select('id').eq('tournament_id', active.id).eq('user_id', req.user.id).maybeSingle(); joined = !!e; }
    res.json({ wheel_ready: !w, tournament: active ? { id: active.id, title: active.title, ends_on: active.ends_on, joined } : null });
  }));
}

module.exports = { registerSocial, SLOTS };
