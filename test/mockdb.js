'use strict';
const crypto = require('crypto');

/* ------------------------------ soxta Supabase ------------------------------ */
const DEFAULTS = {
  users: () => ({ role: 'student', is_blocked: false, premium_until: null }),
  app_settings: () => ({}),
  premium_payments: () => ({ status: 'pending', amount: 0, days: 30, note: '', processed_at: null }),
  subjects: () => ({ description: '', is_active: true }),
  prava_sessions: () => ({ test_id: null, question_ids: [], answers: {}, answered: 0, wrong: 0, status: 'playing', passed: null, started_at: new Date(Date.now()).toISOString(), expires_at: null, finished_at: null }),
  tests: () => ({ kind: 'test', number: null, description: '', time_limit_min: 0, questions_per_test: 0, pass_percent: 60, shuffle_questions: true, show_answers: true, is_active: true, coins_per_correct: 1 }),
  questions: () => ({ seq: ++SEQ.n, explanation: '', test_id: null, challenge_id: null, image_id: null, option_images: [] }),
  question_images: () => ({}),
  results: () => ({ started_at: new Date().toISOString(), status: 'in_progress', question_ids: [], answers: {}, score: 0, total: 0, percent: 0, passed: false, duration_sec: null, finished_at: null, first_attempt: false, coins: 0 }),
  challenges: () => ({ title: 'Kunlik Challenge', description: '', coins_per_correct: 2, time_limit_min: 0, is_active: true }),
  challenge_attempts: () => ({ started_at: new Date().toISOString(), status: 'in_progress', question_ids: [], answers: {}, score: 0, total: 0, percent: 0, coins: 0, duration_sec: null, finished_at: null }),
  coin_transactions: () => ({ ref_id: null, note: '' }),
  shop_items: () => ({ description: '', stock: null, image_mime: null, image_b64: null, image_ver: 0, is_active: true }),
  shop_orders: () => ({ status: 'new', phone: '', updated_at: new Date().toISOString() }),
  notifications: () => ({ body: '', link: '', is_read: false }),
  word_words: () => ({ category: '', is_active: true }),
  word_daily: () => ({ category: '' }),
  math_games: () => ({ status: 'playing', score: 0, correct: 0, wrong: 0, coins: 0, finished_at: null, started_at: new Date(Date.now()).toISOString() }),
  word_games: () => ({ guesses: [], status: 'playing', attempts: 0, coins: 0, finished_at: null }),
};
DEFAULTS.xo_games = () => ({ o_id: null, board: '.........', turn: 'X', status: 'waiting', winner: null, moves: 0, rematch_code: null, last_move_at: null, finished_at: null });
DEFAULTS.wheel_spins = () => ({ slot: 0, coins: 0, days: 0 });
DEFAULTS.duels = () => ({ opponent_id: null, subject_id: null, question_ids: [], status: 'waiting', started_at: null, finished_at: null, creator_score: null, opponent_score: null, winner_id: null, reward: 0 });
DEFAULTS.duel_answers = () => ({ answered_at: new Date(Date.now()).toISOString() });
DEFAULTS.tournaments = () => ({ time_limit_min: 20, prize_text: '', prize_coins: [10, 6, 3], settled_at: null });
DEFAULTS.tournament_entries = () => ({ question_ids: [], status: 'playing', started_at: new Date(Date.now()).toISOString(), finished_at: null, score: 0, total: 0, duration_ms: null, late: false });
const SEQ = { n: 0 };
const FK = { users: 'user_id', subjects: 'subject_id', tests: 'test_id', challenges: 'challenge_id' };
const splitTop = (s) => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };

class Q {
  constructor(db, t) { Object.assign(this, { db, t, op: 'select', filters: [], orders: [], lim: null, cols: '*', opts: {}, mode: 'many' }); }
  select(cols = '*', opts = {}) { this.cols = cols; this.opts = opts; return this; }
  insert(v) { this.op = 'insert'; this.payload = v; return this; }
  update(v) { this.op = 'update'; this.payload = v; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
  gte(c, v) { this.filters.push((r) => r[c] >= v); return this; }
  is(c, v) { this.filters.push((r) => (r[c] === undefined ? null : r[c]) === v); return this; }
  neq(c, v) { this.filters.push((r) => r[c] !== v); return this; }
  not(c, op, v) { this.filters.push((r) => (op === 'is' && v === null ? r[c] !== null && r[c] !== undefined : true)); return this; }
  in(c, vs) { this.filters.push((r) => vs.includes(r[c])); return this; }
  order(c, { ascending = true } = {}) { this.orders.push([c, ascending]); return this; }
  limit(n) { this.lim = n; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }
  single() { this.mode = 'single'; return this; }
  then(a, b) {
    let out;
    try { out = this.exec(); } catch (e) { out = e.code ? { data: null, error: e } : (() => { throw e; })(); }
    return Promise.resolve(out).then(a, b);
  }
  project(row) {
    const items = splitTop(this.cols);
    if (items.includes('*') && items.length === 1) return { ...row };
    const out = {};
    for (const it of items) {
      if (it === '*') Object.assign(out, row);
      else if (it.includes('(')) {
        const rel = it.slice(0, it.indexOf('('));
        const rc = splitTop(it.slice(it.indexOf('(') + 1, -1));
        const f = this.db.tables[rel].find((x) => x.id === row[FK[rel]]);
        out[rel] = f ? Object.fromEntries(rc.map((c) => [c, f[c]])) : null;
      } else out[it] = row[it];
    }
    return out;
  }
  exec() {
    const tbl = this.db.tables[this.t];
    const match = () => tbl.filter((r) => this.filters.every((f) => f(r)));
    let rows;
    if (this.op === 'insert') {
      const arr = Array.isArray(this.payload) ? this.payload : [this.payload];
      rows = arr.map((p) => {
        const r = { id: crypto.randomUUID(), created_at: new Date(Date.now() + this.db.seq++).toISOString(), ...DEFAULTS[this.t](), ...p };
        if (this.t === 'users' && tbl.some((u) => u.username === r.username)) throw new Error('duplicate');
        const dup = (this.t === 'challenges' && tbl.some((x) => x.challenge_date === r.challenge_date))
          || (this.t === 'challenge_attempts' && tbl.some((x) => x.user_id === r.user_id && x.challenge_id === r.challenge_id))
          || (this.t === 'wheel_spins' && tbl.some((x) => x.user_id === r.user_id && x.spin_date === r.spin_date))
          || (this.t === 'duels' && tbl.some((x) => x.code === r.code))
          || (this.t === 'xo_games' && tbl.some((x) => x.code === r.code))
          || (this.t === 'duel_answers' && tbl.some((x) => x.duel_id === r.duel_id && x.user_id === r.user_id && x.question_id === r.question_id))
          || (this.t === 'tournament_entries' && tbl.some((x) => x.tournament_id === r.tournament_id && x.user_id === r.user_id))
          || (this.t === 'word_words' && tbl.some((x) => x.word === r.word))
          || (this.t === 'word_daily' && tbl.some((x) => x.game_date === r.game_date))
          || (this.t === 'word_games' && tbl.some((x) => x.user_id === r.user_id && x.game_date === r.game_date))
          || (this.t === 'coin_transactions' && r.ref_id && ['test', 'challenge', 'game', 'shop', 'refund'].includes(r.type) && tbl.some((x) => x.type === r.type && x.ref_id === r.ref_id));
        if (dup) { const e = { code: '23505', message: 'duplicate key' }; e.__dup = true; throw e; }
        if (this.t === 'questions' && !!r.test_id === !!r.challenge_id) throw Object.assign(new Error('check violation'), { code: '23514' });
        tbl.push(r); return r;
      });
      if (this.cols === '*' && !this.opts.count && !this._ret) { /* insert() awaited alone */ }
    } else if (this.op === 'update') {
      rows = match(); rows.forEach((r) => Object.assign(r, this.payload));
    } else if (this.op === 'delete') {
      rows = match();
      this.db.tables[this.t] = tbl.filter((r) => !rows.includes(r));
      const gone = (t, pred) => { this.db.tables[t] = this.db.tables[t].filter((r) => !pred(r)); };
      if (this.t === 'subjects') {
        const testIds = this.db.tables.tests.filter((t) => rows.some((s) => s.id === t.subject_id)).map((t) => t.id);
        gone('tests', (t) => testIds.includes(t.id)); gone('questions', (q) => testIds.includes(q.test_id));
        gone('results', (r) => rows.some((s) => s.id === r.subject_id));
      }
      if (this.t === 'tests') { gone('questions', (q) => rows.some((t) => t.id === q.test_id)); gone('results', (r) => rows.some((t) => t.id === r.test_id)); }
      if (this.t === 'users') {
        for (const t of ['results', 'challenge_attempts', 'coin_transactions', 'shop_orders', 'premium_payments', 'notifications', 'word_games', 'math_games', 'prava_sessions', 'wheel_spins', 'duel_answers', 'tournament_entries']) this.db.tables[t] = this.db.tables[t].filter((r) => !rows.some((s) => s.id === r.user_id));
      }
      if (this.t === 'challenges') { gone('questions', (q) => rows.some((c) => c.id === q.challenge_id)); gone('challenge_attempts', (a) => rows.some((c) => c.id === a.challenge_id)); }
      if (this.t === 'shop_items') this.db.tables.shop_orders.forEach((o) => { if (rows.some((i) => i.id === o.item_id)) o.item_id = null; });
    } else {
      rows = match();
      for (const [c, asc] of [...this.orders].reverse()) rows.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
      if (this.lim) rows = rows.slice(0, this.lim);
      if (this.opts.head) return { count: rows.length, error: null };
    }
    const data = this.op === 'select' || this.cols !== '*' || this.mode !== 'many' || this._wantsReturn ? rows.map((r) => this.project(r)) : null;
    if (this.mode === 'single') return rows.length === 1 ? { data: data[0], error: null } : { data: null, error: { message: 'not single' } };
    if (this.mode === 'maybe') return { data: data[0] || null, error: null };
    return { data: this.op === 'select' ? data : rows.map((r) => this.project(r)), error: null };
  }
}
const makeDb = () => ({
  seq: 0,
  tables: { users: [], subjects: [], tests: [], questions: [], results: [], challenges: [], challenge_attempts: [], coin_transactions: [], shop_items: [], shop_orders: [], app_settings: [], premium_payments: [], notifications: [], word_words: [], word_daily: [], word_games: [], math_games: [], question_images: [], prava_sessions: [], wheel_spins: [], duels: [], duel_answers: [], tournaments: [], tournament_entries: [], xo_games: [] },
  from(t) { return new Q(this, t); },
  /* database.sql dagi funksiyalarning JS nusxasi */
  async rpc(fn, a = {}) {
    const T = this.tables;
    const bal = (u) => T.coin_transactions.filter((t) => t.user_id === u).reduce((s, t) => s + t.amount, 0);
    const board = (from, to) => {
      const m = new Map();
      for (const t of T.coin_transactions) {
        const u = T.users.find((x) => x.id === t.user_id);
        if (!u || t.amount <= 0 || !['test', 'challenge', 'game'].includes(t.type) || u.role !== 'student' || u.is_blocked) continue;
        if (!(t.created_at >= from && t.created_at < to)) continue;
        const e = m.get(u.id) || { user_id: u.id, full_name: u.full_name, username: u.username, coins: 0, last: '' };
        e.coins += t.amount; if (t.created_at > e.last) e.last = t.created_at; m.set(u.id, e);
      }
      return [...m.values()].filter((e) => e.coins > 0).sort((x, y) => y.coins - x.coins || (x.last > y.last ? 1 : -1));
    };
    const ok = (data) => ({ data, error: null });
    if (fn === 'coin_balance') return ok(bal(a.p_user));
    if (fn === 'coin_balances_all') { const ids = [...new Set(T.coin_transactions.map((t) => t.user_id))]; return ok(ids.map((u) => ({ user_id: u, balance: bal(u) }))); }
    if (fn === 'coin_leaderboard') return ok(board(a.p_from, a.p_to).slice(0, a.p_limit));
    if (fn === 'coin_rank') { const b = board(a.p_from, a.p_to); const me = b.find((e) => e.user_id === a.p_user); return ok([{ coins: me ? me.coins : 0, rank: me ? b.filter((e) => e.coins > me.coins).length + 1 : null }]); }
    if (fn === 'shop_buy') {
      const it = T.shop_items.find((i) => i.id === a.p_item && i.is_active);
      if (!T.users.find((u) => u.id === a.p_user)) return ok({ error: 'no_user' });
      if (!it) return ok({ error: 'not_found' });
      if (it.stock !== null && it.stock <= 0) return ok({ error: 'out_of_stock' });
      const b = bal(a.p_user);
      if (b < it.price) return ok({ error: 'insufficient', balance: b });
      const o = { id: crypto.randomUUID(), user_id: a.p_user, item_id: it.id, item_name: it.name, price: it.price, phone: a.p_phone || '', status: 'new', created_at: new Date(Date.now() + this.seq++).toISOString(), updated_at: new Date().toISOString() };
      T.shop_orders.push(o);
      T.coin_transactions.push({ id: crypto.randomUUID(), user_id: a.p_user, amount: -it.price, type: 'shop', ref_id: o.id, note: it.name, created_at: new Date(Date.now() + this.seq++).toISOString() });
      if (it.stock !== null) it.stock--;
      return ok({ order_id: o.id, balance: b - it.price });
    }
    if (fn === 'shop_cancel') {
      const o = T.shop_orders.find((x) => x.id === a.p_order);
      if (!o) return ok({ error: 'not_found' });
      if (o.status === 'cancelled') return ok({ error: 'already' });
      o.status = 'cancelled';
      T.coin_transactions.push({ id: crypto.randomUUID(), user_id: o.user_id, amount: o.price, type: 'refund', ref_id: o.id, note: o.item_name, created_at: new Date(Date.now() + this.seq++).toISOString() });
      const it = T.shop_items.find((i) => i.id === o.item_id);
      if (it && it.stock !== null) it.stock++;
      return ok({ ok: true });
    }
    return { data: null, error: { message: 'unknown rpc ' + fn } };
  },
});

module.exports = { makeDb };
