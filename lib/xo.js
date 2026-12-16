'use strict';
/**
 * XO (krestiki-noliki): online — tasodifiy raqib yoki do'st havolasi.
 * Bot bilan o'yin brauzerda (mijozda) o'ynaladi — serverga yuk yo'q.
 * Yurish tartibi, g'alaba va vaqt serverda tekshiriladi.
 */
const crypto = require('crypto');
const { notify } = require('./notify');

const MOVE_SECONDS = 45;               // bir yurish uchun vaqt, undan keyin texnik mag'lubiyat
const FRIEND_WAIT_MS = 30 * 60000;
const RANDOM_WAIT_MS = 3 * 60000;
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)]).join('');

function evaluate(board) {
  for (const [a, b, c] of LINES) if (board[a] !== '.' && board[a] === board[b] && board[a] === board[c]) return { winner: board[a], line: [a, b, c] };
  if (!board.includes('.')) return { winner: 'draw', line: null };
  return { winner: null, line: null };
}

function registerXo({ app, db, auth, h }) {
  const { httpErr, wrap, check } = h;
  const nowIso = () => new Date(Date.now()).toISOString();
  const age = (iso) => Date.now() - new Date(iso).getTime();
  const nameOf = async (ids) => {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return new Map();
    const { data, error } = await db.from('users').select('id,full_name').in('id', list);
    check(error);
    return new Map(data.map((u) => [u.id, u.full_name]));
  };
  const byCode = async (code) => {
    const { data, error } = await db.from('xo_games').select('*').eq('code', String(code || '').toUpperCase()).maybeSingle();
    check(error);
    if (!data) throw httpErr(404, "O'yin topilmadi");
    return data;
  };

  /** Kutish muddati o'tgan yoki vaqti tugagan o'yinni yakunlaydi */
  async function settle(g) {
    if (g.status === 'waiting' && age(g.created_at) > (g.mode === 'random' ? RANDOM_WAIT_MS : FRIEND_WAIT_MS)) {
      const { data } = await db.from('xo_games').update({ status: 'cancelled', finished_at: nowIso() }).eq('id', g.id).eq('status', 'waiting').select('*');
      return data && data[0] ? data[0] : g;
    }
    if (g.status === 'playing' && age(g.last_move_at) > MOVE_SECONDS * 1000) {
      const winner = g.turn === 'X' ? 'O' : 'X'; // yurishi kerak bo'lgan vaqtida yurmadi
      const { data } = await db.from('xo_games').update({ status: 'finished', winner, finished_at: nowIso() }).eq('id', g.id).eq('status', 'playing').eq('moves', g.moves).select('*');
      return data && data[0] ? data[0] : g;
    }
    return g;
  }

  async function view(g, uid) {
    const names = await nameOf([g.x_id, g.o_id]);
    const me = g.x_id === uid ? 'X' : g.o_id === uid ? 'O' : null;
    const ev = evaluate(g.board);
    const out = { code: g.code, mode: g.mode, status: g.status, board: g.board, turn: g.turn, me, x_name: names.get(g.x_id) || '?', o_name: names.get(g.o_id) || null,
      winner: g.winner, line: ev.line, moves: g.moves, rematch_code: g.rematch_code,
      seconds_left: g.status === 'playing' ? Math.max(0, MOVE_SECONDS - Math.floor(age(g.last_move_at) / 1000)) : null, joinable: !me && g.status === 'waiting' };
    if (g.status === 'finished' && me) out.result = g.winner === 'draw' ? 'draw' : g.winner === me ? 'win' : 'lose';
    return out;
  }

  async function createGame(uid, mode) {
    for (let k = 0; k < 5; k++) {
      const { data, error } = await db.from('xo_games').insert({ code: newCode(), mode, x_id: uid }).select('*');
      if (error && error.code === '23505') continue;
      check(error);
      return data[0];
    }
    throw httpErr(500, "Kod yaratib bo'lmadi");
  }

  async function joinGame(g, uid) {
    const { data, error } = await db.from('xo_games').update({ o_id: uid, status: 'playing', last_move_at: nowIso() }).eq('id', g.id).eq('status', 'waiting').select('*');
    check(error);
    return data[0] || null;
  }

  async function limitOpen(uid) {
    const { data, error } = await db.from('xo_games').select('id,status,created_at,mode').eq('x_id', uid).eq('status', 'waiting').limit(20);
    check(error);
    const fresh = data.filter((x) => age(x.created_at) < FRIEND_WAIT_MS);
    if (fresh.length >= 3) throw httpErr(400, "Kutilayotgan o'yinlar ko'p. Avval ularni yakunlang yoki biroz kuting");
  }

  app.post('/api/xo/friend', auth, wrap(async (req, res) => {
    await limitOpen(req.user.id);
    const g = await createGame(req.user.id, 'friend');
    res.json({ code: g.code });
  }));

  /** Tasodifiy raqib: kutayotgan o'yin bo'lsa unga qo'shiladi, bo'lmasa yangisini ochadi */
  app.post('/api/xo/random', auth, wrap(async (req, res) => {
    const uid = req.user.id;
    // avvalgi o'zimning kutayotgan tasodifiy o'yinim bo'lsa — shuni qaytaramiz
    const { data: mine, error: e0 } = await db.from('xo_games').select('*').eq('x_id', uid).eq('mode', 'random').eq('status', 'waiting').limit(5);
    check(e0);
    const own = mine.find((g) => age(g.created_at) < RANDOM_WAIT_MS);
    const { data: wait, error } = await db.from('xo_games').select('*').eq('mode', 'random').eq('status', 'waiting').neq('x_id', uid).order('created_at', { ascending: true }).limit(10);
    check(error);
    for (const g of wait) {
      if (age(g.created_at) > RANDOM_WAIT_MS) continue;
      const j = await joinGame(g, uid);
      if (j) { await notify(db, g.x_id, { title: '❌⭕ Raqib topildi!', body: `${req.user.full_name} bilan XO boshlandi`, link: `#/xo/${g.code}` }); return res.json({ code: g.code, matched: true }); }
    }
    if (own) return res.json({ code: own.code, matched: false });
    await limitOpen(uid);
    const g = await createGame(uid, 'random');
    res.json({ code: g.code, matched: false });
  }));

  app.get('/api/xo/home', auth, wrap(async (req, res) => {
    const uid = req.user.id;
    const { data: a, error } = await db.from('xo_games').select('*').eq('x_id', uid).order('created_at', { ascending: false }).limit(40);
    check(error);
    const { data: b, error: e2 } = await db.from('xo_games').select('*').eq('o_id', uid).order('created_at', { ascending: false }).limit(40);
    check(e2);
    let all = [...a, ...b].sort((x, y) => (x.created_at < y.created_at ? 1 : -1)).slice(0, 40);
    all = await Promise.all(all.map(settle));
    const names = await nameOf(all.flatMap((g) => [g.x_id, g.o_id]));
    const mark = (g) => (g.x_id === uid ? 'X' : 'O');
    const fin = all.filter((g) => g.status === 'finished' && g.o_id);
    const row = (g) => ({ code: g.code, status: g.status, mode: g.mode, opponent: names.get(g.x_id === uid ? g.o_id : g.x_id) || null, result: g.status === 'finished' ? (g.winner === 'draw' ? 'draw' : g.winner === mark(g) ? 'win' : 'lose') : null });
    res.json({
      open: all.filter((g) => g.status === 'waiting' || g.status === 'playing').map(row),
      recent: fin.slice(0, 8).map(row),
      stats: { won: fin.filter((g) => g.winner === mark(g)).length, lost: fin.filter((g) => g.winner !== 'draw' && g.winner !== mark(g)).length, draw: fin.filter((g) => g.winner === 'draw').length },
    });
  }));

  app.get('/api/xo/:code', auth, wrap(async (req, res) => {
    const g = await settle(await byCode(req.params.code));
    if (g.status !== 'waiting' && g.x_id !== req.user.id && g.o_id !== req.user.id) throw httpErr(403, 'Bu o\'yin band');
    res.json(await view(g, req.user.id));
  }));

  app.post('/api/xo/:code/join', auth, wrap(async (req, res) => {
    let g = await settle(await byCode(req.params.code));
    if (g.x_id === req.user.id) throw httpErr(400, "O'zingiz bilan o'ynay olmaysiz. Havolani do'stingizga yuboring");
    if (g.o_id === req.user.id) return res.json({ code: g.code });
    if (g.status !== 'waiting') throw httpErr(400, "Bu o'yin band yoki yakunlangan");
    const j = await joinGame(g, req.user.id);
    if (!j) throw httpErr(409, "Bu o'yinga boshqa kishi qo'shilib bo'ldi");
    await notify(db, g.x_id, { title: '❌⭕ Raqib topildi!', body: `${req.user.full_name} XO o'yiniga qo'shildi`, link: `#/xo/${g.code}` });
    res.json({ code: g.code });
  }));

  app.post('/api/xo/:code/move', auth, wrap(async (req, res) => {
    let g = await settle(await byCode(req.params.code));
    const me = g.x_id === req.user.id ? 'X' : g.o_id === req.user.id ? 'O' : null;
    if (!me) throw httpErr(403, "Bu o'yin band");
    if (g.status !== 'playing') throw httpErr(400, "O'yin yakunlangan yoki boshlanmagan");
    if (g.turn !== me) throw httpErr(400, 'Hozir raqibning navbati');
    const cell = (req.body || {}).cell;
    if (!Number.isInteger(cell) || cell < 0 || cell > 8 || g.board[cell] !== '.') throw httpErr(400, "Bu katak band");
    const board = g.board.slice(0, cell) + me + g.board.slice(cell + 1);
    const ev = evaluate(board);
    const patch = { board, moves: g.moves + 1, turn: me === 'X' ? 'O' : 'X', last_move_at: nowIso() };
    if (ev.winner) { patch.status = 'finished'; patch.winner = ev.winner; patch.finished_at = nowIso(); }
    const { data, error } = await db.from('xo_games').update(patch).eq('id', g.id).eq('moves', g.moves).eq('status', 'playing').select('*');
    check(error);
    if (!data.length) throw httpErr(409, 'Holat o\'zgargan, qayta urinib ko\'ring');
    res.json(await view(data[0], req.user.id));
  }));

  /** Qayta o'ynash: yangi o'yin, tomonlar almashadi; ikkinchi o'yinchi "qo'shilish" tugmasini ko'radi */
  app.post('/api/xo/:code/rematch', auth, wrap(async (req, res) => {
    const g = await byCode(req.params.code);
    if (g.status !== 'finished' || !g.o_id) throw httpErr(400, "Qayta o'ynash uchun o'yin yakunlangan bo'lishi kerak");
    if (g.x_id !== req.user.id && g.o_id !== req.user.id) throw httpErr(403, "Bu o'yin band");
    if (g.rematch_code) {
      const r = await byCode(g.rematch_code);
      if (r.status === 'waiting' && r.x_id !== req.user.id) { const j = await joinGame(r, req.user.id); if (j) return res.json({ code: r.code }); }
      return res.json({ code: r.code });
    }
    const { data, error } = await db.from('xo_games').insert({ code: newCode(), mode: 'friend', x_id: req.user.id, o_id: null }).select('*');
    check(error);
    const ng = data[0];
    const { data: upd } = await db.from('xo_games').update({ rematch_code: ng.code }).eq('id', g.id).is('rematch_code', null).select('id');
    if (!upd.length) { await db.from('xo_games').delete().eq('id', ng.id); return res.json({ code: (await byCode(g.code)).rematch_code }); }
    const other = g.x_id === req.user.id ? g.o_id : g.x_id;
    await notify(db, other, { title: '❌⭕ Qayta o\'ynash', body: `${req.user.full_name} sizni qayta o'ynashga chaqirmoqda`, link: `#/xo/${ng.code}` });
    res.json({ code: ng.code });
  }));
}

module.exports = { registerXo, evaluate, MOVE_SECONDS };
