'use strict';

/**
 * Prava (YHQ) bo'limi: biletlar (har birida 20 savol), marafon (hamma savollar ketma-ket)
 * va real imtihon (aralash 20 savol, 20 daqiqa, ko'pi bilan 2 xato).
 * Biletlar `tests` jadvalida kind='bilet' bilan saqlanadi, savollar oddiy `questions`.
 * Har bir javob serverda tekshiriladi: to'g'ri javob faqat javob berilgandan keyin yuboriladi.
 */
const SUBJECT_NAME = 'Prava (YHQ)';
const REAL_COUNT = parseInt(process.env.PRAVA_REAL_COUNT, 10) || 20;
const REAL_MINUTES = parseInt(process.env.PRAVA_REAL_MINUTES, 10) || 20;
const PASS_MAX_WRONG = Number.isFinite(parseInt(process.env.PRAVA_MAX_WRONG, 10)) ? parseInt(process.env.PRAVA_MAX_WRONG, 10) : 2;
const PAGE = 40;      // marafonda bir so'rovda beriladigan savollar soni
const CHUNK = 10;     // bir so'rovda nechta bilet savollarini olish (Supabase 1000 qator chegarasi uchun)

function registerPrava({ app, admin, db, auth, h }) {
  const { httpErr, wrap, check, isUuid, optionOrder, imageView, shuffle } = h;

  /* --------------------------------------------------------- yordamchilar */
  let subjectId = null;
  async function pravaSubject() {
    if (subjectId) return subjectId;
    const { data, error } = await db.from('subjects').select('id').eq('name', SUBJECT_NAME).maybeSingle();
    check(error);
    if (data) return (subjectId = data.id);
    const { data: ins, error: e2 } = await db.from('subjects').insert({ name: SUBJECT_NAME, description: 'Haydovchilik guvohnomasi biletlari (talabalarga alohida bo\'lim sifatida ko\'rinadi)', is_active: false }).select('id');
    check(e2);
    return (subjectId = ins[0].id);
  }

  async function biletlar(activeOnly = true) {
    let q = db.from('tests').select('id,name,number,is_active').eq('kind', 'bilet').order('number', { ascending: true }).limit(1000);
    if (activeOnly) q = q.eq('is_active', true);
    const { data, error } = await q;
    check(error);
    return data;
  }

  /** Bilet(lar) savollari: [{ id, test_id, seq }] (bilet raqami, keyin seq bo'yicha) */
  async function questionRefs(tests) {
    const num = new Map(tests.map((t) => [t.id, t.number]));
    const out = [];
    for (let i = 0; i < tests.length; i += CHUNK) {
      const ids = tests.slice(i, i + CHUNK).map((t) => t.id);
      const { data, error } = await db.from('questions').select('id,test_id,seq').in('test_id', ids).order('seq', { ascending: true }).limit(5000);
      check(error);
      out.push(...data);
    }
    out.sort((a, b) => (num.get(a.test_id) - num.get(b.test_id)) || (a.seq - b.seq));
    return out;
  }

  async function loadQs(ids) {
    const out = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db.from('questions').select('*').in('id', ids.slice(i, i + 100));
      check(error);
      data.forEach((q) => out.set(q.id, q));
    }
    return out;
  }

  async function ownSession(req) {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const { data, error } = await db.from('prava_sessions').select('*').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
    check(error);
    if (!data) throw httpErr(404, 'Topilmadi');
    return data;
  }

  const expired = (s) => s.status === 'playing' && s.expires_at && Date.now() > new Date(s.expires_at).getTime();

  /** Vaqt tugagan yoki "Yakunlash" bosilgan real imtihon: javobsizlar xato hisoblanadi */
  async function finalize(s) {
    if (s.status !== 'playing') return s;
    const total = s.question_ids.length;
    const errors = s.wrong + (s.mode === 'marafon' ? 0 : total - s.answered);
    const patch = { status: 'finished', passed: s.mode === 'marafon' ? null : errors <= PASS_MAX_WRONG, finished_at: new Date(Date.now()).toISOString() };
    const { data, error } = await db.from('prava_sessions').update(patch).eq('id', s.id).eq('status', 'playing').select('*');
    check(error);
    return data[0] || { ...s, ...patch };
  }

  const titleOf = async (s) => {
    if (s.mode === 'real') return 'Real imtihon';
    if (s.mode === 'marafon') return 'Marafon';
    if (!s.test_id) return 'Bilet';
    const { data } = await db.from('tests').select('number,name').eq('id', s.test_id).maybeSingle();
    return data ? (data.number ? `Bilet ${data.number}` : data.name) : 'Bilet';
  };

  function summary(s) {
    const total = s.question_ids.length;
    const unanswered = total - s.answered;
    return {
      id: s.id, mode: s.mode, status: s.status, total, answered: s.answered, wrong: s.wrong, correct: s.answered - s.wrong, unanswered,
      errors: s.status === 'finished' && s.mode !== 'marafon' ? s.wrong + unanswered : s.wrong, // imtihonda javobsiz = xato
      passed: s.passed, max_wrong: PASS_MAX_WRONG,
      remaining_sec: s.expires_at && s.status === 'playing' ? Math.max(0, Math.round((new Date(s.expires_at).getTime() - Date.now()) / 1000)) : null,
    };
  }

  /** [offset, offset+limit) oralig'idagi savollar (javob berilganlariga natija bilan) */
  async function pageOf(s, offset, limit) {
    const ids = s.question_ids.slice(offset, offset + limit);
    const map = await loadQs(ids);
    return ids.map((id) => map.get(id)).filter(Boolean).map((q) => {
      const order = optionOrder(s.id, q.id, q.options.length);
      const item = { id: q.id, text: q.text, options: order.map((i) => q.options[i]), ...imageView(q, order) };
      if (s.answers[q.id] !== undefined) {
        const your = s.answers[q.id];
        item.done = { your: order.indexOf(your), correct: order.indexOf(q.correct_index), ok: your === q.correct_index, explanation: q.explanation || '' };
      }
      return item;
    });
  }

  /* --------------------------------------------------------------- talaba */
  app.get('/api/prava/home', auth, wrap(async (req, res) => {
    const tests = await biletlar(true);
    const refs = await questionRefs(tests);
    const counts = new Map();
    refs.forEach((r) => counts.set(r.test_id, (counts.get(r.test_id) || 0) + 1));
    const { data: ses, error } = await db.from('prava_sessions').select('id,mode,test_id,status,answered,wrong,passed,started_at,expires_at,question_ids').eq('user_id', req.user.id).order('started_at', { ascending: true }).limit(5000);
    check(error);
    const byTest = new Map(); let mar = null; const reals = [];
    for (const s of ses) {
      if (s.mode === 'bilet' && s.test_id && s.status !== 'abandoned') byTest.set(s.test_id, s); // eng oxirgisi qoladi
      else if (s.mode === 'marafon' && s.status === 'playing') mar = s;
      else if (s.mode === 'real' && s.status === 'finished') reals.push(s);
    }
    const list = tests.filter((t) => counts.get(t.id)).map((t) => {
      const s = byTest.get(t.id);
      return { id: t.id, number: t.number, count: counts.get(t.id), session_id: s ? s.id : null, state: !s ? 'new' : s.status === 'playing' ? 'playing' : 'done', answered: s ? s.answered : 0, wrong: s ? s.wrong + (s.status === 'finished' ? s.question_ids.length - s.answered : 0) : 0, passed: s ? s.passed : null };
    });
    const open = ses.filter((s) => s.mode === 'real' && s.status === 'playing' && !expired(s)).pop();
    res.json({
      biletlar: list, total_questions: refs.length,
      marafon: mar ? { answered: mar.answered, wrong: mar.wrong, total: mar.question_ids.length, id: mar.id } : null,
      real: { count: REAL_COUNT, minutes: REAL_MINUTES, max_wrong: PASS_MAX_WRONG, open_id: open ? open.id : null, can_start: refs.length >= REAL_COUNT,
        last: reals.slice(-5).reverse().map((s) => ({ id: s.id, wrong: s.wrong + (s.question_ids.length - s.answered), passed: s.passed, at: s.started_at })) },
    });
  }));

  app.post('/api/prava/start', auth, wrap(async (req, res) => {
    const mode = (req.body || {}).mode;
    const restart = !!(req.body || {}).restart;
    if (!['bilet', 'marafon', 'real'].includes(mode)) throw httpErr(400, "Rejim noto'g'ri");
    let testId = null;
    if (mode === 'bilet') {
      if (!isUuid(req.body.test_id)) throw httpErr(404, 'Bilet topilmadi');
      const { data: t, error } = await db.from('tests').select('id,is_active,kind').eq('id', req.body.test_id).maybeSingle();
      check(error);
      if (!t || t.kind !== 'bilet' || !t.is_active) throw httpErr(404, 'Bilet topilmadi');
      testId = t.id;
    }
    // davom ettiriladigan o'yin
    let q = db.from('prava_sessions').select('*').eq('user_id', req.user.id).eq('mode', mode).eq('status', 'playing');
    if (testId) q = q.eq('test_id', testId);
    const { data: open, error: e1 } = await q.limit(20);
    check(e1);
    const live = open.filter((s) => !expired(s));
    for (const s of open) if (expired(s)) await finalize(s);
    if (live.length && !restart) return res.json({ id: live[live.length - 1].id, resumed: true });
    if (live.length) {
      const { error } = await db.from('prava_sessions').update({ status: 'abandoned' }).in('id', live.map((s) => s.id));
      check(error);
    }
    let ids;
    if (mode === 'bilet') {
      const refs = await questionRefs([{ id: testId, number: 0 }]);
      ids = refs.map((r) => r.id);
    } else {
      const refs = await questionRefs(await biletlar(true));
      ids = refs.map((r) => r.id);
      if (mode === 'real') {
        if (ids.length < REAL_COUNT) throw httpErr(400, `Real imtihon uchun kamida ${REAL_COUNT} ta savol kerak`);
        ids = shuffle(ids.slice()).slice(0, REAL_COUNT);
      }
    }
    if (!ids.length) throw httpErr(400, "Bu biletda savollar yo'q");
    const row = { user_id: req.user.id, mode, test_id: testId, question_ids: ids, started_at: new Date(Date.now()).toISOString() };
    if (mode === 'real') row.expires_at = new Date(Date.now() + REAL_MINUTES * 60000).toISOString();
    const { data, error } = await db.from('prava_sessions').insert(row).select('id');
    check(error);
    res.json({ id: data[0].id, resumed: false });
  }));

  app.get('/api/prava/:id', auth, wrap(async (req, res) => {
    let s = await ownSession(req);
    if (expired(s)) s = await finalize(s);
    const total = s.question_ids.length;
    const limit = total <= 60 ? total : PAGE;
    // davom ettirish joyi: birinchi javobsiz savol
    let start = s.question_ids.findIndex((id) => s.answers[id] === undefined);
    if (start < 0) start = 0;
    const offset = Math.floor(start / limit) * limit;
    res.json({ ...summary(s), title: await titleOf(s), page_size: limit, offset, start, questions: await pageOf(s, offset, limit) });
  }));

  app.get('/api/prava/:id/questions', auth, wrap(async (req, res) => {
    const s = await ownSession(req);
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
    res.json({ offset, questions: await pageOf(s, offset, PAGE) });
  }));

  app.post('/api/prava/:id/answer', auth, wrap(async (req, res) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      let s = await ownSession(req);
      if (expired(s)) { s = await finalize(s); throw Object.assign(httpErr(400, 'Vaqt tugadi'), { finished: true }); }
      if (s.status !== 'playing') throw httpErr(400, 'Bu o\'yin yakunlangan');
      const qid = (req.body || {}).question_id;
      if (!isUuid(qid) || !s.question_ids.includes(qid)) throw httpErr(400, "Savol noto'g'ri");
      const { data: q, error } = await db.from('questions').select('*').eq('id', qid).maybeSingle();
      check(error);
      if (!q) throw httpErr(404, 'Savol topilmadi');
      const order = optionOrder(s.id, q.id, q.options.length);
      const feedback = (your, ok) => ({ done: { your: order.indexOf(your), correct: order.indexOf(q.correct_index), ok, explanation: q.explanation || '' } });
      if (s.answers[qid] !== undefined) return res.json({ ...feedback(s.answers[qid], s.answers[qid] === q.correct_index), ...summary(s) }); // qayta yuborilgan
      const shown = (req.body || {}).index;
      if (!Number.isInteger(shown) || shown < 0 || shown >= q.options.length) throw httpErr(400, 'Variant tanlanmagan');
      const orig = order[shown];
      const ok = orig === q.correct_index;
      const answered = s.answered + 1; const wrong = s.wrong + (ok ? 0 : 1);
      const { data: upd, error: eu } = await db.from('prava_sessions').update({ answers: { ...s.answers, [qid]: orig }, answered, wrong })
        .eq('id', s.id).eq('answered', s.answered).eq('status', 'playing').select('*');
      check(eu);
      if (!upd.length) continue; // boshqa so'rov oldinroq yozdi — qayta urinamiz
      let ns = upd[0];
      if (answered >= ns.question_ids.length) ns = await finalize(ns);
      return res.json({ ...feedback(orig, ok), ...summary(ns) });
    }
    throw httpErr(409, "Qayta urinib ko'ring");
  }));

  app.post('/api/prava/:id/finish', auth, wrap(async (req, res) => {
    let s = await ownSession(req);
    s = await finalize(s);
    res.json(summary(s));
  }));

  /* ---------------------------------------------------------------- admin */
  admin.get('/prava', wrap(async (req, res) => {
    const tests = await biletlar(false);
    const refs = await questionRefs(tests);
    const counts = new Map();
    refs.forEach((r) => counts.set(r.test_id, (counts.get(r.test_id) || 0) + 1));
    res.json({ biletlar: tests.map((t) => ({ id: t.id, number: t.number, name: t.name, is_active: t.is_active, count: counts.get(t.id) || 0 })), total_questions: refs.length, real: { count: REAL_COUNT, minutes: REAL_MINUTES, max_wrong: PASS_MAX_WRONG } });
  }));

  admin.post('/prava/biletlar', wrap(async (req, res) => {
    const from = Math.max(1, parseInt((req.body || {}).from, 10) || 1);
    const to = Math.min(200, parseInt((req.body || {}).to, 10) || from);
    if (to < from) throw httpErr(400, "Oraliq noto'g'ri");
    const sid = await pravaSubject();
    const have = new Set((await biletlar(false)).map((t) => t.number));
    const rows = [];
    for (let n = from; n <= to; n++) if (!have.has(n)) rows.push({ subject_id: sid, name: `Bilet ${n}`, kind: 'bilet', number: n, is_active: true, shuffle_questions: false, show_answers: true });
    if (rows.length) { const { error } = await db.from('tests').insert(rows); check(error); }
    res.json({ added: rows.length });
  }));
}

module.exports = { registerPrava, REAL_COUNT, REAL_MINUTES, PASS_MAX_WRONG };
