'use strict';

/* ================================ yordamchilar ============================== */
const app = document.getElementById('app');
const state = { user: null, checked: false, timer: null };
const LETTERS = 'ABCDEF';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  return `${pad(x.getDate())}.${pad(x.getMonth() + 1)}.${x.getFullYear()} ${pad(x.getHours())}:${pad(x.getMinutes())}`;
};
const fmtDur = (s) => (s == null ? '—' : s >= 60 ? `${Math.floor(s / 60)} daq ${s % 60} s` : `${s} s`);
const fmtClock = (s) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

async function api(path, opts = {}) {
  const r = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await r.json(); } catch { /* json emas */ }
  if (!r.ok) {
    if (r.status === 401 && !path.startsWith('/auth/')) { state.user = null; go('#/login'); }
    throw new Error(data.error || 'Xatolik yuz berdi');
  }
  return data;
}

function toast(msg, type = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function modal(title, html, mount, wide) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="modal${wide ? ' wide' : ''}"><div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close type="button">&times;</button></div><div class="modal-body">${html}</div></div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  if (mount) mount($('.modal-body', ov), close);
  return close;
}

function confirmBox(message, okText = "Ha, o'chirish") {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v, close) => { if (!done) { done = true; close(); resolve(v); } };
    modal('Tasdiqlang', `<p>${esc(message)}</p><div class="modal-actions"><button class="btn" data-close>Bekor qilish</button><button class="btn danger" id="cf-ok">${esc(okText)}</button></div>`, (body, close) => {
      $('#cf-ok', body).onclick = () => finish(true, close);
      body.closest('.overlay').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) finish(false, close); });
    });
  });
}

function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
const setBusy = (btn, busy) => { if (btn) btn.disabled = busy; };

/* ================================== maket ================================== */
function layout(content, active) {
  const u = state.user;
  app.innerHTML = `
    <header class="top">
      <a class="brand" href="#/">📝 Test tizimi</a>
      <nav>
        <a href="#/" class="${active === 'home' ? 'on' : ''}">Fanlar</a>
        <a href="#/history" class="${active === 'history' ? 'on' : ''}">Natijalarim</a>
        ${u.role === 'admin' ? `<a href="#/admin" class="${active === 'admin' ? 'on' : ''}">Admin panel</a>` : ''}
      </nav>
      <div class="user"><a href="#/profile">${esc(u.full_name)}</a><button class="btn small ghost" id="logout">Chiqish</button></div>
    </header>
    <main class="wrap">${content}</main>`;
  $('#logout').onclick = async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* e'tiborsiz */ }
    state.user = null; go('#/login');
  };
}

function adminLayout(content, tab) {
  const tabs = [['', 'Boshqaruv'], ['/subjects', 'Fanlar va testlar'], ['/results', 'Natijalar'], ['/users', 'Foydalanuvchilar']];
  layout(`<div class="tabs">${tabs.map(([p, t]) => `<a href="#/admin${p}" class="${tab === p ? 'on' : ''}">${t}</a>`).join('')}</div>${content}`, 'admin');
}

/* ================================== auth =================================== */
function viewAuth(mode) {
  const reg = mode === 'register';
  app.innerHTML = `
    <div class="auth"><div class="card">
      <h2 class="center">📝 Test tizimi</h2>
      <p class="center muted">${reg ? "Yangi hisob yaratish" : 'Tizimga kirish'}</p>
      <form id="af" autocomplete="on">
        ${reg ? '<label>Ism-familiya<input type="text" name="full_name" required maxlength="80" autocomplete="name"></label>' : ''}
        <label>Login<input type="text" name="username" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>
        <label>Parol<input type="password" name="password" required minlength="${reg ? 6 : 1}" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
        <div class="err" id="aerr"></div>
        <button class="btn primary" style="width:100%">${reg ? "Ro'yxatdan o'tish" : 'Kirish'}</button>
      </form>
      <p class="center small muted" style="margin-bottom:0">${reg ? 'Hisobingiz bormi? <a href="#/login">Kirish</a>' : 'Hisobingiz yo\'qmi? <a href="#/register">Ro\'yxatdan o\'tish</a>'}</p>
    </div></div>`;
  $('#af').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target; const btn = $('button', f);
    setBusy(btn, true); $('#aerr').textContent = '';
    try {
      const body = Object.fromEntries(new FormData(f));
      const r = await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body });
      state.user = r.user; go('#/');
    } catch (err) { $('#aerr').textContent = err.message; setBusy(btn, false); }
  };
}

/* ============================ talaba: fanlar ro'yxati ======================= */
async function viewHome() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'home');
  const { subjects } = await api('/subjects');
  const cards = subjects.map((s) => `
    <a class="card subj" href="#/subject/${s.id}">
      <h3>${esc(s.name)}</h3>
      <p class="muted small" style="margin:0">${esc(s.description) || '&nbsp;'}</p>
      <div class="chips">
        <span class="chip">📚 ${s.test_count} ta test</span>
        ${s.attempts ? `<span class="chip">✅ topshirilgan: ${s.attempts}</span>` : ''}
      </div>
      <span class="btn primary">Testlarni ko'rish →</span>
    </a>`).join('');
  layout(`<h1>Fanlar</h1>${subjects.length ? `<div class="grid">${cards}</div>` : '<div class="card muted">Hozircha fanlar yo\'q.</div>'}`, 'home');
}

/* ============================ talaba: fan ichidagi testlar ================== */
async function viewSubject(id) {
  layout('<p class="muted">Yuklanmoqda…</p>', 'home');
  const { subject, tests } = await api('/subjects/' + id);
  const cards = tests.map((s) => `
    <div class="card">
      <h3>${esc(s.name)}</h3>
      <p class="muted small" style="margin:0">${esc(s.description) || '&nbsp;'}</p>
      <div class="chips">
        <span class="chip">📋 ${s.questions_per_test} ta savol</span>
        <span class="chip">⏱ ${s.time_limit_min ? s.time_limit_min + ' daqiqa' : 'vaqt cheklovsiz'}</span>
        <span class="chip">✅ o'tish: ${s.pass_percent}%</span>
      </div>
      ${s.attempts ? `<p class="small">Eng yaxshi natija: <span class="badge ${s.passed ? 'ok' : 'bad'}">${s.best_percent}%</span> · urinishlar: ${s.attempts}</p>` : '<p class="small muted">Hali topshirilmagan</p>'}
      <div class="row">
        ${s.question_count ? `<a class="btn primary" href="#/test/${s.id}">${s.attempts ? 'Qayta topshirish' : 'Boshlash'}</a>` : '<span class="muted small">Savollar hali qo\'shilmagan</span>'}
        <button class="btn" data-lb="${s.id}" data-name="${esc(s.name)}">🏆 Reyting</button>
      </div>
    </div>`).join('');
  layout(`<p><a href="#/">← Fanlar</a></p><h1>${esc(subject.name)}</h1>
    ${subject.description ? `<p class="muted">${esc(subject.description)}</p>` : ''}
    <h3>Testni tanlang</h3>
    ${tests.length ? `<div class="grid">${cards}</div>` : '<div class="card muted">Bu fanda hozircha testlar yo\'q.</div>'}`, 'home');
  $$('[data-lb]').forEach((b) => (b.onclick = async () => {
    try {
      const { top } = await api(`/tests/${b.dataset.lb}/leaderboard`);
      modal('Reyting: ' + b.dataset.name, top.length
        ? `<div class="table-wrap"><table style="min-width:0"><tr><th>#</th><th>Ism</th><th>Natija</th><th>Vaqt</th></tr>${top.map((t, i) => `<tr${t.me ? ' style="background:#eef2ff"' : ''}><td>${i + 1}</td><td>${esc(t.full_name)}</td><td><b>${t.percent}%</b> <span class="muted small">(${t.score}/${t.total})</span></td><td>${fmtDur(t.duration_sec)}</td></tr>`).join('')}</table></div>`
        : '<p class="muted">Hali natijalar yo\'q.</p>');
    } catch (e) { toast(e.message, 'bad'); }
  }));
}

/* ================================== test =================================== */
async function viewTest(testId) {
  layout('<p class="muted">Test tayyorlanmoqda…</p>', 'home');
  let t;
  try { t = await api(`/tests/${testId}/start`, { method: 'POST' }); }
  catch (e) { layout(`<div class="card error">${esc(e.message)}</div><p><a href="#/">← Fanlarga qaytish</a></p>`, 'home'); return; }

  const key = 'ans_' + t.result_id;
  let answers = {};
  try { answers = JSON.parse(localStorage.getItem(key) || '{}'); } catch { answers = {}; }
  const qs = t.questions;
  let idx = 0, submitting = false;
  const endsAt = t.remaining_sec != null ? Date.now() + t.remaining_sec * 1000 : null;
  const answered = () => qs.filter((q) => answers[q.id] !== undefined).length;
  const save = () => { try { localStorage.setItem(key, JSON.stringify(answers)); } catch { /* to'lgan */ } };

  layout(`
    <div class="test-bar"><div><h2 style="margin:0">${esc(t.subject.name)} — ${esc(t.test.name)}</h2><span class="muted small" id="cnt"></span></div>
      ${endsAt ? '<div class="timer" id="timer">--:--</div>' : ''}</div>
    <div class="progress"><i id="bar"></i></div>
    <div class="card" id="qbox"></div>
    <div class="row between" style="margin-top:14px">
      <button class="btn" id="prev">← Oldingi</button>
      <button class="btn primary" id="finish">Yakunlash</button>
      <button class="btn" id="next">Keyingi →</button>
    </div>
    <div class="nav-grid" id="navgrid"></div>`, 'home');

  const draw = () => {
    const q = qs[idx];
    $('#cnt').textContent = `Savol ${idx + 1} / ${qs.length} · javob berilgan: ${answered()}`;
    $('#bar').style.width = (answered() * 100 / qs.length) + '%';
    $('#qbox').innerHTML = `<div class="qtext">${idx + 1}. ${esc(q.text)}</div>` + q.options.map((o, j) =>
      `<button class="opt ${answers[q.id] === j ? 'sel' : ''}" data-j="${j}"><span class="l">${LETTERS[j]}</span><span>${esc(o)}</span></button>`).join('');
    $$('.opt', $('#qbox')).forEach((b) => (b.onclick = () => { answers[q.id] = Number(b.dataset.j); save(); draw(); }));
    $('#navgrid').innerHTML = qs.map((x, i) => `<button data-i="${i}" class="${answers[x.id] !== undefined ? 'done' : ''} ${i === idx ? 'cur' : ''}">${i + 1}</button>`).join('');
    $$('#navgrid button').forEach((b) => (b.onclick = () => { idx = Number(b.dataset.i); draw(); }));
    $('#prev').disabled = idx === 0;
    $('#next').disabled = idx === qs.length - 1;
  };

  const finish = async (auto) => {
    if (submitting) return;
    if (!auto) {
      const left = qs.length - answered();
      const ok = await confirmBox(left ? `${left} ta savolga javob berilmagan. Testni yakunlaysizmi?` : 'Testni yakunlaysizmi?', 'Yakunlash');
      if (!ok) return;
    }
    submitting = true;
    clearInterval(state.timer);
    try {
      const r = await api(`/results/${t.result_id}/submit`, { method: 'POST', body: { answers } });
      localStorage.removeItem(key);
      window.onbeforeunload = null;
      go('#/result/' + r.id);
    } catch (e) { submitting = false; toast(e.message, 'bad'); }
  };

  $('#prev').onclick = () => { if (idx > 0) { idx--; draw(); } };
  $('#next').onclick = () => { if (idx < qs.length - 1) { idx++; draw(); } };
  $('#finish').onclick = () => finish(false);
  window.onbeforeunload = () => 'Test tugallanmagan!';
  draw();

  if (endsAt) {
    const tick = () => {
      const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
      const el = $('#timer');
      if (!el) return clearInterval(state.timer);
      el.textContent = fmtClock(left);
      el.classList.toggle('warn', left <= 60);
      if (left <= 0) { toast('Vaqt tugadi!', 'bad'); finish(true); }
    };
    tick();
    state.timer = setInterval(tick, 500);
  }
}

/* ================================= natija ================================== */
async function viewResult(id) {
  layout('<p class="muted">Yuklanmoqda…</p>', 'history');
  const { result: r, subject, test, review } = await api('/results/' + id);
  const rows = review.map((q, i) => {
    const opts = q.options.map((o, j) => {
      let cls = '';
      if (q.correct_index !== null) {
        if (j === q.correct_index) cls = 'right';
        else if (j === q.your_index) cls = 'wrong';
      } else if (j === q.your_index) cls = q.is_correct ? 'right' : 'wrong';
      return `<div class="opt ${cls}"><span class="l">${LETTERS[j]}</span><span>${esc(o)}</span></div>`;
    }).join('');
    return `<div class="card"><div class="row between"><b>${i + 1}. ${esc(q.text)}</b>${q.is_correct ? '<span class="badge ok">To\'g\'ri</span>' : q.your_index === null ? '<span class="badge gray">Javobsiz</span>' : '<span class="badge bad">Noto\'g\'ri</span>'}</div><div style="margin-top:10px">${opts}</div>${q.explanation ? `<div class="expl">💡 ${esc(q.explanation)}</div>` : ''}</div>`;
  }).join('');
  layout(`
    <div class="card score ${r.passed ? 'ok' : 'bad'}">
      <div class="muted">${esc(subject.name)} — ${esc(test.name)}${r.user ? ' · ' + esc(r.user) : ''}</div>
      <div class="big">${r.percent}%</div>
      <p style="margin:.4em 0"><span class="badge ${r.passed ? 'ok' : 'bad'}">${r.passed ? "✓ Testdan o'tdingiz" : "✗ Testdan o'tmadingiz"}</span> <span class="muted small">(o'tish bali: ${test.pass_percent}%)</span></p>
      <p class="muted">To'g'ri javoblar: <b>${r.score}</b> / ${r.total} · Vaqt: ${fmtDur(r.duration_sec)} · ${fmtDate(r.finished_at)}</p>
      <div class="row" style="justify-content:center"><a class="btn primary" href="#/test/${test.id}">Qayta topshirish</a><a class="btn" href="#/">Fanlar</a><a class="btn" href="#/history">Natijalarim</a></div>
    </div>
    <h3 style="margin-top:22px">Javoblar tahlili</h3>
    ${test.show_answers || state.user.role === 'admin' ? '' : '<p class="muted small">Bu fan uchun to\'g\'ri javoblar ko\'rsatilmaydi.</p>'}
    <div class="review">${rows}</div>`, 'history');
}

async function viewHistory() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'history');
  const { results } = await api('/results/mine');
  layout(`<h1>Natijalarim</h1>${results.length ? `<div class="table-wrap"><table>
    <tr><th>Fan / Test</th><th>Natija</th><th>To'g'ri</th><th>Vaqt</th><th>Sana</th><th></th></tr>
    ${results.map((r) => `<tr><td>${esc(r.subject_name)} <span class="muted">— ${esc(r.test_name)}</span></td><td><span class="badge ${r.passed ? 'ok' : 'bad'}">${r.percent}%</span></td><td>${r.score}/${r.total}</td><td>${fmtDur(r.duration_sec)}</td><td>${fmtDate(r.finished_at)}</td><td class="actions"><a class="btn small" href="#/result/${r.id}">Ko'rish</a></td></tr>`).join('')}
  </table></div>` : '<div class="card muted">Siz hali test topshirmagansiz.</div>'}`, 'history');
}

function viewProfile() {
  const u = state.user;
  layout(`<h1>Profil</h1><div class="card" style="max-width:440px">
    <p><b>${esc(u.full_name)}</b><br><span class="muted">@${esc(u.username)} · ${u.role === 'admin' ? 'Administrator' : 'Talaba'}</span></p>
    <h3>Parolni o'zgartirish</h3>
    <form id="pf"><label>Joriy parol<input type="password" name="old_password" required autocomplete="current-password"></label>
    <label>Yangi parol<input type="password" name="new_password" required minlength="6" autocomplete="new-password"></label>
    <button class="btn primary">Saqlash</button></form></div>`, '');
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/auth/change-password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); e.target.reset(); toast("Parol o'zgartirildi", 'ok'); }
    catch (err) { toast(err.message, 'bad'); }
  };
}

/* ============================== ADMIN: boshqaruv ============================ */
async function viewAdminHome() {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '');
  const s = await api('/admin/stats');
  const t = s.totals;
  adminLayout(`
    <div class="stats">
      <div class="stat"><b>${t.students}</b><span>Talabalar</span></div>
      <div class="stat"><b>${t.subjects}</b><span>Fanlar</span></div>
      <div class="stat"><b>${t.tests}</b><span>Testlar</span></div>
      <div class="stat"><b>${t.questions}</b><span>Savollar</span></div>
      <div class="stat"><b>${t.finished}</b><span>Topshirilgan testlar</span></div>
      <div class="stat"><b>${t.finished ? Math.round(t.passed * 100 / t.finished) + '%' : '—'}</b><span>O'tish ko'rsatkichi</span></div>
      <div class="stat"><b>${t.avg_percent}%</b><span>O'rtacha ball</span></div>
    </div>
    <h3>Fanlar bo'yicha</h3>
    <div class="table-wrap" style="margin-bottom:22px"><table><tr><th>Fan</th><th>Urinishlar</th><th>O'rtacha ball</th><th>O'tganlar</th></tr>
    ${s.per_subject.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.attempts}</td><td>${p.avg_percent ?? '—'}${p.avg_percent != null ? '%' : ''}</td><td>${p.pass_rate ?? '—'}${p.pass_rate != null ? '%' : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Ma\'lumot yo\'q</td></tr>'}</table></div>
    <h3>So'nggi natijalar</h3>
    <div class="table-wrap"><table><tr><th>Talaba</th><th>Fan / Test</th><th>Natija</th><th>Sana</th><th></th></tr>
    ${s.recent.map((r) => `<tr><td>${esc(r.user)}</td><td>${esc(r.subject)} — ${esc(r.test)}</td><td><span class="badge ${r.passed ? 'ok' : 'bad'}">${r.percent}%</span></td><td>${fmtDate(r.finished_at)}</td><td class="actions"><a class="btn small" href="#/result/${r.id}">Ko'rish</a></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Hali natijalar yo\'q</td></tr>'}</table></div>`, '');
}

/* ============================== ADMIN: fanlar =============================== */
function openSubjectModal(subject, after) {
  const v = { name: '', description: '', is_active: true, ...(subject || {}) };
  modal(subject ? 'Fanni tahrirlash' : 'Yangi fan', `<form id="sf">
    <label>Fan nomi<input type="text" name="name" required maxlength="100" value="${esc(v.name)}"></label>
    <label>Tavsif (ixtiyoriy)<textarea name="description" rows="2" maxlength="500">${esc(v.description)}</textarea></label>
    <label class="check"><input type="checkbox" name="is_active" ${v.is_active ? 'checked' : ''}> Faol (talabalarga ko'rinadi)</label>
    <div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Saqlash</button></div></form>`, (body, close) => {
    $('#sf', body).onsubmit = async (e) => {
      e.preventDefault();
      const el = e.target.elements;
      try {
        await api(subject ? `/admin/subjects/${subject.id}` : '/admin/subjects', {
          method: subject ? 'PUT' : 'POST', body: { name: el.name.value, description: el.description.value, is_active: el.is_active.checked },
        });
        close(); toast('Saqlandi', 'ok'); after();
      } catch (err) { toast(err.message, 'bad'); }
    };
  });
}

async function viewAdminSubjects() {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/subjects');
  const { subjects } = await api('/admin/subjects');
  const byId = Object.fromEntries(subjects.map((s) => [s.id, s]));
  adminLayout(`
    <div class="toolbar"><h2 class="grow" style="margin:0">Fanlar</h2><button class="btn primary" id="newsub">+ Yangi fan</button></div>
    <div class="table-wrap"><table><tr><th>Fan</th><th>Testlar</th><th>Holat</th><th></th></tr>
    ${subjects.map((s) => `<tr>
      <td><b>${esc(s.name)}</b><div class="muted small">${esc(s.description)}</div></td><td>${s.test_count}</td>
      <td>${s.is_active ? '<span class="badge ok">Faol</span>' : '<span class="badge gray">Yashirin</span>'}</td>
      <td class="actions">
        <a class="btn small primary" href="#/admin/subject/${s.id}">Testlar</a>
        <button class="btn small" data-edit="${s.id}">Tahrirlash</button>
        <button class="btn small danger" data-del="${s.id}">O'chirish</button>
      </td></tr>`).join('') || '<tr><td colspan="4" class="muted">Hali fan qo\'shilmagan</td></tr>'}</table></div>`, '/subjects');
  $('#newsub').onclick = () => openSubjectModal(null, viewAdminSubjects);
  $$('[data-edit]').forEach((b) => (b.onclick = () => openSubjectModal(byId[b.dataset.edit], viewAdminSubjects)));
  $$('[data-del]').forEach((b) => (b.onclick = async () => {
    const s = byId[b.dataset.del];
    if (!(await confirmBox(`"${s.name}" fani, uning barcha testlari, savollari va natijalari o'chiriladi. Davom etasizmi?`))) return;
    try { await api('/admin/subjects/' + s.id, { method: 'DELETE' }); toast("O'chirildi", 'ok'); viewAdminSubjects(); } catch (e) { toast(e.message, 'bad'); }
  }));
}

/* ======================== ADMIN: fan ichidagi testlar ======================= */
function openTestModal(subjectId, test, after) {
  const v = { name: '', description: '', time_limit_min: 0, questions_per_test: 0, pass_percent: 60, shuffle_questions: true, show_answers: true, is_active: true, ...(test || {}) };
  modal(test ? 'Testni tahrirlash' : 'Yangi test', `<form id="tf">
    <label>Test nomi (masalan: 1-test)<input type="text" name="name" required maxlength="100" value="${esc(v.name)}"></label>
    <label>Tavsif (ixtiyoriy)<textarea name="description" rows="2" maxlength="500">${esc(v.description)}</textarea></label>
    <div class="row" style="align-items:flex-start">
      <label style="flex:1;min-width:140px">Vaqt (daqiqa, 0 = cheksiz)<input type="number" name="time_limit_min" min="0" max="600" value="${v.time_limit_min}"></label>
      <label style="flex:1;min-width:140px">Testdagi savollar (0 = hammasi)<input type="number" name="questions_per_test" min="0" max="1000" value="${v.questions_per_test}"></label>
      <label style="flex:1;min-width:140px">O'tish bali (%)<input type="number" name="pass_percent" min="1" max="100" value="${v.pass_percent}"></label>
    </div>
    <label class="check"><input type="checkbox" name="shuffle_questions" ${v.shuffle_questions ? 'checked' : ''}> Savollar tartibini aralashtirish</label>
    <label class="check"><input type="checkbox" name="show_answers" ${v.show_answers ? 'checked' : ''}> Test tugagach to'g'ri javoblarni ko'rsatish</label>
    <label class="check"><input type="checkbox" name="is_active" ${v.is_active ? 'checked' : ''}> Faol (talabalarga ko'rinadi)</label>
    <div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Saqlash</button></div></form>`, (body, close) => {
    $('#tf', body).onsubmit = async (e) => {
      e.preventDefault();
      const el = e.target.elements;
      const payload = {
        name: el.name.value, description: el.description.value, time_limit_min: el.time_limit_min.value,
        questions_per_test: el.questions_per_test.value, pass_percent: el.pass_percent.value,
        shuffle_questions: el.shuffle_questions.checked, show_answers: el.show_answers.checked, is_active: el.is_active.checked,
      };
      try {
        await api(test ? `/admin/tests/${test.id}` : `/admin/subjects/${subjectId}/tests`, { method: test ? 'PUT' : 'POST', body: payload });
        close(); toast('Saqlandi', 'ok'); after();
      } catch (err) { toast(err.message, 'bad'); }
    };
  });
}

async function viewAdminSubject(id) {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/subjects');
  const [{ subject }, { tests }] = await Promise.all([api('/admin/subjects/' + id), api(`/admin/subjects/${id}/tests`)]);
  const byId = Object.fromEntries(tests.map((t) => [t.id, t]));
  adminLayout(`
    <p><a href="#/admin/subjects">← Fanlar</a></p>
    <div class="toolbar"><h2 class="grow" style="margin:0">${esc(subject.name)} <span class="muted small">(${tests.length} ta test)</span></h2><button class="btn primary" id="newtest">+ Yangi test</button></div>
    <div class="table-wrap"><table><tr><th>Test</th><th>Savollar</th><th>Sozlamalar</th><th>Holat</th><th></th></tr>
    ${tests.map((t) => `<tr>
      <td><b>${esc(t.name)}</b><div class="muted small">${esc(t.description)}</div></td><td>${t.question_count}</td>
      <td class="small muted">${t.time_limit_min ? t.time_limit_min + ' daq' : 'vaqtsiz'} · ${t.questions_per_test || 'hamma'} savol · ${t.pass_percent}%</td>
      <td>${t.is_active ? '<span class="badge ok">Faol</span>' : '<span class="badge gray">Yashirin</span>'}</td>
      <td class="actions">
        <a class="btn small primary" href="#/admin/test/${t.id}">Savollar</a>
        <a class="btn small" href="/api/admin/tests/${t.id}/export?format=docx&answers=0">Word</a>
        <a class="btn small" href="/api/admin/tests/${t.id}/export?format=pdf&answers=0">PDF</a>
        <button class="btn small" data-edit="${t.id}">Tahrirlash</button>
        <button class="btn small danger" data-del="${t.id}">O'chirish</button>
      </td></tr>`).join('') || '<tr><td colspan="5" class="muted">Bu fanda hali test yo\'q. "+ Yangi test" tugmasini bosing.</td></tr>'}</table></div>`, '/subjects');
  const reload = () => viewAdminSubject(id);
  $('#newtest').onclick = () => openTestModal(id, null, reload);
  $$('[data-edit]').forEach((b) => (b.onclick = () => openTestModal(id, byId[b.dataset.edit], reload)));
  $$('[data-del]').forEach((b) => (b.onclick = async () => {
    const t = byId[b.dataset.del];
    if (!(await confirmBox(`"${t.name}" testi, uning savollari va natijalari o'chiriladi. Davom etasizmi?`))) return;
    try { await api('/admin/tests/' + t.id, { method: 'DELETE' }); toast("O'chirildi", 'ok'); reload(); } catch (e) { toast(e.message, 'bad'); }
  }));
}

/* ============================ ADMIN: savollar ============================== */
function openQuestionModal(subjectId, q, after) {
  let opts = q ? [...q.options] : ['', '', '', ''];
  let correct = q ? q.correct_index : 0;
  modal(q ? 'Savolni tahrirlash' : "Yangi savol", `<form id="qf">
    <label>Savol matni<textarea name="text" rows="3" required maxlength="2000">${esc(q ? q.text : '')}</textarea></label>
    <div class="muted small" style="margin-bottom:6px">Variantlar (to'g'ri javobni belgilang):</div>
    <div id="opts"></div>
    <button type="button" class="btn small ghost" id="addopt">+ Variant qo'shish</button>
    <label style="margin-top:12px">Izoh (ixtiyoriy, test tugagach ko'rsatiladi)<textarea name="explanation" rows="2" maxlength="1000">${esc(q ? q.explanation : '')}</textarea></label>
    <div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Saqlash</button></div></form>`, (body, close) => {
    const box = $('#opts', body);
    const sync = () => { opts = $$('input[type=text]', box).map((i) => i.value); const r = $('input[type=radio]:checked', box); if (r) correct = Number(r.value); };
    const render = () => {
      box.innerHTML = opts.map((o, i) => `<div class="optrow"><input type="radio" name="correct" value="${i}" ${i === correct ? 'checked' : ''} title="To'g'ri javob"><input type="text" value="${esc(o)}" placeholder="${LETTERS[i]} variant" maxlength="500" required>${opts.length > 2 ? `<button type="button" class="btn small danger" data-rm="${i}">×</button>` : ''}</div>`).join('');
      $$('[data-rm]', box).forEach((b) => (b.onclick = () => { sync(); const i = Number(b.dataset.rm); opts.splice(i, 1); if (correct === i) correct = 0; else if (correct > i) correct--; render(); }));
      $('#addopt', body).style.display = opts.length >= 6 ? 'none' : '';
    };
    $('#addopt', body).onclick = () => { sync(); if (opts.length < 6) { opts.push(''); render(); } };
    render();
    $('#qf', body).onsubmit = async (e) => {
      e.preventDefault(); sync();
      const payload = { text: e.target.elements.text.value, options: opts, correct_index: correct, explanation: e.target.elements.explanation.value };
      try {
        await api(q ? `/admin/questions/${q.id}` : `/admin/tests/${subjectId}/questions`, { method: q ? 'PUT' : 'POST', body: payload });
        close(); toast('Saqlandi', 'ok'); after();
      } catch (err) { toast(err.message, 'bad'); }
    };
  });
}

/* ==================== IMPORT: Word / PDF / matn (2 bosqichli) ================= */
const toBase64 = (file) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
  fr.onerror = () => reject(new Error("Faylni o'qib bo'lmadi"));
  fr.readAsDataURL(file);
});

function openImportModal(testId, after) {
  modal('Savollarni import qilish', `
    <p class="muted small">Word (.docx), PDF yoki matn faylni yuklang, yoki matnni quyiga joylang. Avval <b>hamma savollar o'qiladi</b>, javobi topilmaganlariga keyingi oynada o'zingiz javob belgilaysiz, so'ng <b>bazaga qo'shiladi</b>.</p>
    <form id="imf">
      <label>Fayl (.docx, .pdf, .txt — 8 MB gacha)<input type="file" name="file" accept=".docx,.pdf,.txt"></label>
      <div class="muted small center" style="margin:-4px 0 8px">yoki</div>
      <label>Matn<textarea name="text" rows="6" placeholder="Savollarni shu yerga joylang…"></textarea></label>
      <details class="small" style="margin-bottom:10px"><summary>Qanday format o'qiladi?</summary>
<pre class="card small" style="white-space:pre-wrap;margin:8px 0">1. O'zbekiston poytaxti qaysi shahar?
A) Samarqand
B) Toshkent
C) Buxoro
Javob: B</pre>
        <ul style="margin:0;padding-left:18px">
          <li>Savol raqamli yoki raqamsiz bo'lishi mumkin; variantlar <code>A)</code>, <code>A.</code> yoki <code>a)</code>.</li>
          <li>To'g'ri javob: <code>Javob: B</code> qatori, variant oldiga <code>*</code> yoki <code>+</code>, yoki Word'da <b>qalin</b> yozilgan variant.</li>
          <li>Hujjat oxiridagi kalit ham o'qiladi: <code>Javoblar: 1-B 2-A 3-C</code></li>
          <li>Javobi yo'q savollar ham olinadi — keyingi oynada belgilaysiz.</li>
          <li>Word'ning avtomatik raqamlashi (1., A)) ba'zan o'qilmaydi. Shunda matnni Word'dan nusxalab yuqoridagi maydonga joylang.</li>
        </ul></details>
      <div class="err" id="imerr"></div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Yopish</button><button class="btn primary" id="imgo">Tahlil qilish</button></div>
    </form>`, (body, close) => {
    $('#imf', body).onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#imgo', body);
      const err = $('#imerr', body);
      err.textContent = '';
      const file = e.target.elements.file.files[0];
      const text = e.target.elements.text.value;
      if (!file && !text.trim()) { err.textContent = 'Fayl tanlang yoki matn joylang'; return; }
      if (file && file.size > 8 * 1024 * 1024) { err.textContent = 'Fayl 8 MB dan oshmasin'; return; }
      setBusy(btn, true); btn.textContent = "O'qilmoqda…";
      try {
        const payload = file ? { filename: file.name, data: await toBase64(file) } : { text };
        const parsed = await api('/admin/import/parse', { method: 'POST', body: payload });
        if (!parsed.questions.length) {
          err.innerHTML = `Savollar topilmadi. Format yuqoridagidek ekanini tekshiring.${parsed.preview ? `<details><summary>Fayldan o'qilgan matn</summary><pre class="small" style="white-space:pre-wrap;color:var(--text)">${esc(parsed.preview)}</pre></details>` : ''}${parsed.warnings.length ? '<br>' + parsed.warnings.map(esc).join('<br>') : ''}`;
        } else {
          renderImportReview(body, close, testId, parsed, after);
          return;
        }
      } catch (ex) { err.textContent = ex.message; }
      setBusy(btn, false); btn.textContent = 'Tahlil qilish';
    };
  }, true);
}

/** 2-bosqich: topilgan savollarni ko'rib chiqish, javob belgilash, tahrirlash va saqlash */
function renderImportReview(body, close, testId, parsed, after) {
  const drafts = parsed.questions.map((q) => ({ text: q.text, options: [...q.options], correct: q.correct_index, explanation: q.explanation || '' }));
  let onlyMissing = false;
  const isMissing = (d) => d.correct === null || d.correct === undefined;
  const missingCount = () => drafts.filter(isMissing).length;

  const summary = () => {
    const miss = missingCount();
    return `<b>${drafts.length}</b> ta savol · <span style="color:${miss ? 'var(--bad)' : 'var(--ok)'}"><b>${miss}</b> tasida javob belgilanmagan</span>`;
  };
  const updateBar = () => {
    $('#rvsum', body).innerHTML = summary();
    const ready = drafts.length - missingCount();
    const go = $('#rvsave', body);
    go.textContent = `Bazaga qo'shish (${ready})`;
    go.disabled = ready === 0;
  };
  const cardHtml = (d, i) => `
    <div class="draft ${isMissing(d) ? 'miss' : ''}" data-card="${i}">
      <div class="row between" style="margin-bottom:8px">
        <b>${i + 1}-savol</b>
        <span class="row"><span class="badge ${isMissing(d) ? 'bad' : 'ok'}" data-badge="${i}">${isMissing(d) ? 'Javob belgilanmagan' : 'Javob bor'}</span>
        <button type="button" class="btn small danger" data-rmd="${i}">O'chirish</button></span>
      </div>
      <textarea data-q="${i}" rows="2">${esc(d.text)}</textarea>
      <div style="margin-top:8px">${d.options.map((o, j) => `
        <div class="optrow"><input type="radio" name="rc${i}" value="${j}" data-c="${i}" ${d.correct === j ? 'checked' : ''} title="To'g'ri javob">
          <span class="l2">${LETTERS[j]}</span><input type="text" data-o="${i}:${j}" value="${esc(o)}">
          ${d.options.length > 2 ? `<button type="button" class="btn small danger" data-rmo="${i}:${j}">×</button>` : ''}</div>`).join('')}</div>
      <input type="text" data-e="${i}" value="${esc(d.explanation)}" placeholder="Izoh (ixtiyoriy)" style="margin-top:4px">
    </div>`;

  const draw = () => {
    const list = drafts.map((d, i) => ({ d, i })).filter(({ d }) => !onlyMissing || isMissing(d));
    $('#rvlist', body).innerHTML = list.map(({ d, i }) => cardHtml(d, i)).join('')
      || '<div class="card muted">Barcha savollarda javob belgilangan 🎉 Endi "Bazaga qo\'shish" ni bosing.</div>';
    updateBar();
  };

  body.innerHTML = `
    <div class="sumbar">
      <div class="row between">
        <div id="rvsum"></div>
        <label class="check" style="margin:0"><input type="checkbox" id="rvmiss"> Faqat javobsizlarni ko'rsat</label>
      </div>
      <div class="row between" style="margin-top:8px">
        <button type="button" class="btn" id="rvback">← Orqaga</button>
        <button type="button" class="btn primary" id="rvsave">Bazaga qo'shish</button>
      </div>
    </div>
    ${parsed.warnings.length ? `<details class="small" style="margin:10px 0"><summary style="color:var(--warn)">⚠ Ogohlantirishlar (${parsed.warnings.length}) — shu savollar olinmadi</summary><ul style="margin:6px 0;padding-left:18px">${parsed.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}
    <p class="muted small" style="margin:10px 0">To'g'ri javob yonidagi doirachani belgilang. Matnlarni shu yerning o'zida tahrirlashingiz mumkin.</p>
    <div id="rvlist"></div>`;

  const refreshCard = (i) => {
    const card = $(`[data-card="${i}"]`, body);
    if (!card) return;
    const miss = isMissing(drafts[i]);
    card.classList.toggle('miss', !miss ? false : true);
    const badge = $(`[data-badge="${i}"]`, card);
    badge.className = 'badge ' + (miss ? 'bad' : 'ok');
    badge.textContent = miss ? 'Javob belgilanmagan' : 'Javob bor';
    updateBar();
  };

  body.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.q !== undefined) drafts[+t.dataset.q].text = t.value;
    else if (t.dataset.o !== undefined) { const [i, j] = t.dataset.o.split(':').map(Number); drafts[i].options[j] = t.value; }
    else if (t.dataset.e !== undefined) drafts[+t.dataset.e].explanation = t.value;
  });
  body.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.c !== undefined) { const i = +t.dataset.c; drafts[i].correct = +t.value; refreshCard(i); if (onlyMissing) draw(); }
    if (t.id === 'rvmiss') { onlyMissing = t.checked; draw(); }
  });
  body.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.rmd !== undefined) { drafts.splice(+b.dataset.rmd, 1); draw(); }
    else if (b.dataset.rmo !== undefined) {
      const [i, j] = b.dataset.rmo.split(':').map(Number);
      const d = drafts[i];
      d.options.splice(j, 1);
      if (d.correct === j) d.correct = null; else if (d.correct > j) d.correct--;
      draw();
    }
  });
  $('#rvback', body).onclick = () => { close(); openImportModal(testId, after); };
  $('#rvsave', body).onclick = async () => {
    const ready = drafts.filter((d) => !isMissing(d));
    for (const [k, d] of ready.entries()) {
      if (!d.text.trim() || d.options.some((o) => !o.trim())) {
        toast(`Savol matni yoki variant bo'sh qolgan (${drafts.indexOf(d) + 1}-savol)`, 'bad');
        return;
      }
      void k;
    }
    const miss = missingCount();
    if (miss && !(await confirmBox(`${miss} ta savolda javob belgilanmagan — ular qo'shilmaydi. Qolgan ${ready.length} tasini qo'shaymi?`, "Ha, qo'shish"))) return;
    const btn = $('#rvsave', body);
    setBusy(btn, true);
    try {
      const r = await api(`/admin/tests/${testId}/questions/bulk`, {
        method: 'POST',
        body: { questions: ready.map((d) => ({ text: d.text, options: d.options, correct_index: d.correct, explanation: d.explanation })) },
      });
      close();
      toast(`${r.added} ta savol qo'shildi`, 'ok');
      after();
    } catch (err) { toast(err.message, 'bad'); setBusy(btn, false); }
  };
  draw();
}

async function viewAdminTest(id) {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/subjects');
  const [{ test, subject }, { questions }] = await Promise.all([api('/admin/tests/' + id), api(`/admin/tests/${id}/questions`)]);
  let filter = '';
  const byId = Object.fromEntries(questions.map((q) => [q.id, q]));
  adminLayout(`
    <p><a href="#/admin/subject/${subject.id}">← ${esc(subject.name)}</a></p>
    <div class="toolbar"><h2 class="grow" style="margin:0">${esc(subject.name)} — ${esc(test.name)} <span class="muted small">(${questions.length} ta savol)</span></h2></div>
    <div class="toolbar">
      <button class="btn primary" id="addq">+ Savol qo'shish</button>
      <button class="btn" id="impq">📥 Import (Word / PDF / matn)</button>
      <span class="grow"></span>
      <div class="row" style="gap:6px"><span class="muted small">Eksport:</span>
        <a class="btn small" href="/api/admin/tests/${id}/export?format=docx&answers=0">Word</a>
        <a class="btn small" href="/api/admin/tests/${id}/export?format=pdf&answers=0">PDF</a>
        <a class="btn small" href="/api/admin/tests/${id}/export?format=docx&answers=1">Word + javoblar</a>
        <a class="btn small" href="/api/admin/tests/${id}/export?format=pdf&answers=1">PDF + javoblar</a></div>
    </div>
    <input type="search" id="qsearch" placeholder="Savollar ichidan qidirish…" style="margin-bottom:12px">
    <div id="qlist"></div>`, '/subjects');

  const list = () => {
    const f = filter.toLowerCase();
    const items = questions.map((q, i) => ({ q, i })).filter(({ q }) => !f || q.text.toLowerCase().includes(f) || q.options.some((o) => o.toLowerCase().includes(f)));
    $('#qlist').innerHTML = items.map(({ q, i }) => `<div class="card qitem" style="margin-bottom:10px"><div><b>${i + 1}. ${esc(q.text)}</b>
      <ol>${q.options.map((o, j) => `<li class="${j === q.correct_index ? 'c' : ''}">${esc(o)}</li>`).join('')}</ol>
      ${q.explanation ? `<div class="muted small" style="margin-top:6px">💡 ${esc(q.explanation)}</div>` : ''}</div>
      <div class="row" style="flex:none"><button class="btn small" data-eq="${q.id}">Tahrirlash</button><button class="btn small danger" data-dq="${q.id}">O'chirish</button></div></div>`).join('')
      || '<div class="card muted">Savollar topilmadi.</div>';
    $$('[data-eq]').forEach((b) => (b.onclick = () => openQuestionModal(id, byId[b.dataset.eq], () => viewAdminTest(id))));
    $$('[data-dq]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Bu savol o'chirilsinmi?"))) return;
      try { await api('/admin/questions/' + b.dataset.dq, { method: 'DELETE' }); toast("O'chirildi", 'ok'); viewAdminTest(id); } catch (e) { toast(e.message, 'bad'); }
    }));
  };
  list();
  $('#qsearch').oninput = (e) => { filter = e.target.value; list(); };
  $('#addq').onclick = () => openQuestionModal(id, null, () => viewAdminTest(id));
  $('#impq').onclick = () => openImportModal(id, () => viewAdminTest(id));
}

/* ============================ ADMIN: natijalar ============================== */
async function viewAdminResults() {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/results');
  const { subjects } = await api('/admin/subjects');
  let subj = '', q = '';
  adminLayout(`
    <div class="toolbar">
      <select id="fs"><option value="">Barcha fanlar</option>${subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <input type="search" id="fq" placeholder="Ism yoki login bo'yicha…">
      <span class="grow"></span><a class="btn" id="csv" href="#">📊 Excel (CSV) ga eksport</a>
    </div><div id="rt"></div>`, '/results');
  const qs = () => `subject_id=${encodeURIComponent(subj)}&q=${encodeURIComponent(q)}`;
  const load = async () => {
    $('#csv').href = '/api/admin/results/export?' + qs();
    try {
      const { results } = await api('/admin/results?' + qs());
      $('#rt').innerHTML = `<div class="table-wrap"><table><tr><th>Talaba</th><th>Fan / Test</th><th>Natija</th><th>To'g'ri</th><th>Vaqt</th><th>Sana</th><th></th></tr>
      ${results.map((r) => `<tr><td>${esc(r.full_name)}<div class="muted small">@${esc(r.username)}</div></td><td>${esc(r.subject)}<div class="muted small">${esc(r.test)}</div></td><td><span class="badge ${r.passed ? 'ok' : 'bad'}">${r.percent}%</span></td><td>${r.score}/${r.total}</td><td>${fmtDur(r.duration_sec)}</td><td>${fmtDate(r.finished_at)}</td>
      <td class="actions"><a class="btn small" href="#/result/${r.id}">Ko'rish</a><button class="btn small danger" data-dr="${r.id}">O'chirish</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Natijalar topilmadi</td></tr>'}</table></div>`;
      $$('[data-dr]').forEach((b) => (b.onclick = async () => {
        if (!(await confirmBox("Bu natija o'chirilsinmi?"))) return;
        try { await api('/admin/results/' + b.dataset.dr, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, 'bad'); }
      }));
    } catch (e) { toast(e.message, 'bad'); }
  };
  let tm;
  $('#fs').onchange = (e) => { subj = e.target.value; load(); };
  $('#fq').oninput = (e) => { q = e.target.value; clearTimeout(tm); tm = setTimeout(load, 300); };
  load();
}

/* ========================== ADMIN: foydalanuvchilar ========================= */
async function viewAdminUsers() {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/users');
  const { users } = await api('/admin/users');
  let filter = '';
  adminLayout(`<div class="toolbar"><h2 class="grow" style="margin:0">Foydalanuvchilar (${users.length})</h2><input type="search" id="uq" placeholder="Qidirish…"></div><div id="ut"></div>`, '/users');
  const draw = () => {
    const f = filter.toLowerCase();
    const list = users.filter((u) => !f || u.full_name.toLowerCase().includes(f) || u.username.includes(f));
    $('#ut').innerHTML = `<div class="table-wrap"><table><tr><th>Ism</th><th>Login</th><th>Rol</th><th>Holat</th><th>Ro'yxatdan o'tgan</th><th></th></tr>
    ${list.map((u) => { const me = u.id === state.user.id; return `<tr><td>${esc(u.full_name)}</td><td>@${esc(u.username)}</td>
      <td>${u.role === 'admin' ? '<span class="badge ok">Admin</span>' : 'Talaba'}</td>
      <td>${u.is_blocked ? '<span class="badge bad">Bloklangan</span>' : '<span class="badge gray">Faol</span>'}</td><td>${fmtDate(u.created_at)}</td>
      <td class="actions">${me ? '<span class="muted small">(siz)</span>' : `
        <button class="btn small" data-role="${u.id}" data-to="${u.role === 'admin' ? 'student' : 'admin'}">${u.role === 'admin' ? 'Talaba qilish' : 'Admin qilish'}</button>
        <button class="btn small" data-block="${u.id}" data-to="${u.is_blocked ? 0 : 1}">${u.is_blocked ? 'Blokdan chiqarish' : 'Bloklash'}</button>
        <button class="btn small" data-pw="${u.id}" data-name="${esc(u.full_name)}">Parol</button>
        <button class="btn small danger" data-du="${u.id}" data-name="${esc(u.full_name)}">O'chirish</button>`}</td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">Topilmadi</td></tr>'}</table></div>`;
    const upd = async (id, body) => { try { await api('/admin/users/' + id, { method: 'PUT', body }); viewAdminUsers(); } catch (e) { toast(e.message, 'bad'); } };
    $$('[data-role]').forEach((b) => (b.onclick = () => upd(b.dataset.role, { role: b.dataset.to })));
    $$('[data-block]').forEach((b) => (b.onclick = () => upd(b.dataset.block, { is_blocked: b.dataset.to === '1' })));
    $$('[data-pw]').forEach((b) => (b.onclick = () => modal('Yangi parol: ' + b.dataset.name, `<form id="pwf"><label>Yangi parol (kamida 6 belgi)<input type="text" name="password" required minlength="6" autocomplete="off"></label><div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Saqlash</button></div></form>`, (body, close) => {
      $('#pwf', body).onsubmit = async (e) => {
        e.preventDefault();
        try { await api(`/admin/users/${b.dataset.pw}/reset-password`, { method: 'POST', body: { password: e.target.elements.password.value } }); close(); toast("Parol o'zgartirildi", 'ok'); } catch (err) { toast(err.message, 'bad'); }
      };
    })));
    $$('[data-du]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox(`${b.dataset.name} va uning barcha natijalari o'chiriladi. Davom etasizmi?`))) return;
      try { await api('/admin/users/' + b.dataset.du, { method: 'DELETE' }); viewAdminUsers(); } catch (e) { toast(e.message, 'bad'); }
    }));
  };
  draw();
  $('#uq').oninput = (e) => { filter = e.target.value; draw(); };
}

/* ================================== router ================================== */
async function route() {
  clearInterval(state.timer);
  window.onbeforeunload = null;
  if (!state.checked) {
    try { state.user = (await api('/auth/me')).user; } catch { state.user = null; }
    state.checked = true;
  }
  const h = location.hash || '#/';
  if (!state.user) return viewAuth(h === '#/register' ? 'register' : 'login');
  if (h === '#/login' || h === '#/register') return go('#/');

  const p = h.slice(2).split('/');
  const isAdminRoute = p[0] === 'admin';
  try {
    if (isAdminRoute && state.user.role !== 'admin') return go('#/');
    if (h === '#/' || h === '#') return await viewHome();
    if (p[0] === 'subject' && p[1]) return await viewSubject(p[1]);
    if (p[0] === 'test' && p[1]) return await viewTest(p[1]);
    if (p[0] === 'result' && p[1]) return await viewResult(p[1]);
    if (p[0] === 'history') return await viewHistory();
    if (p[0] === 'profile') return viewProfile();
    if (isAdminRoute) {
      if (!p[1]) return await viewAdminHome();
      if (p[1] === 'subjects') return await viewAdminSubjects();
      if (p[1] === 'subject' && p[2]) return await viewAdminSubject(p[2]);
      if (p[1] === 'test' && p[2]) return await viewAdminTest(p[2]);
      if (p[1] === 'results') return await viewAdminResults();
      if (p[1] === 'users') return await viewAdminUsers();
    }
    return go('#/');
  } catch (e) {
    if (state.user) layout(`<div class="card error">${esc(e.message)}</div><p><a href="#/">← Bosh sahifa</a></p>`, '');
  }
}

window.addEventListener('hashchange', route);
route();
