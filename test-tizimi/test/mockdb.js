'use strict';
const crypto = require('crypto');

/* ------------------------------ soxta Supabase ------------------------------ */
const DEFAULTS = {
  users: () => ({ role: 'student', is_blocked: false }),
  subjects: () => ({ description: '', is_active: true }),
  tests: () => ({ description: '', time_limit_min: 0, questions_per_test: 0, pass_percent: 60, shuffle_questions: true, show_answers: true, is_active: true }),
  questions: () => ({ explanation: '' }),
  results: () => ({ started_at: new Date().toISOString(), status: 'in_progress', question_ids: [], answers: {}, score: 0, total: 0, percent: 0, passed: false, duration_sec: null, finished_at: null }),
};
const FK = { users: 'user_id', subjects: 'subject_id', tests: 'test_id' };
const splitTop = (s) => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };

class Q {
  constructor(db, t) { Object.assign(this, { db, t, op: 'select', filters: [], orders: [], lim: null, cols: '*', opts: {}, mode: 'many' }); }
  select(cols = '*', opts = {}) { this.cols = cols; this.opts = opts; return this; }
  insert(v) { this.op = 'insert'; this.payload = v; return this; }
  update(v) { this.op = 'update'; this.payload = v; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
  in(c, vs) { this.filters.push((r) => vs.includes(r[c])); return this; }
  order(c, { ascending = true } = {}) { this.orders.push([c, ascending]); return this; }
  limit(n) { this.lim = n; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }
  single() { this.mode = 'single'; return this; }
  then(a, b) { return Promise.resolve(this.exec()).then(a, b); }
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
      if (this.t === 'users') this.db.tables.results = this.db.tables.results.filter((r) => !rows.some((s) => s.id === r.user_id));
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
const makeDb = () => ({ seq: 0, tables: { users: [], subjects: [], tests: [], questions: [], results: [] }, from(t) { return new Q(this, t); } });

module.exports = { makeDb };
