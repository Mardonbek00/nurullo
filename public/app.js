'use strict';

/* ================================ yordamchilar ============================== */
const app = document.getElementById('app');
const state = { user: null, checked: false, timer: null, meAt: 0, dirty: false };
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
function toggleTheme() {
  const n = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', n);
  try { localStorage.setItem('theme', n); } catch { /* ruxsat yo'q */ }
  $$('.themebtn').forEach((b) => (b.textContent = n === 'dark' ? '☀️' : '🌙'));
}
async function doLogout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* e'tiborsiz */ }
  state.user = null; go('#/login');
}

/** Konfeti (harakatni kamaytirish yoqilgan bo'lsa ko'rsatilmaydi) */
function confetti() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.id = 'confetti'; c.width = innerWidth; c.height = innerHeight;
  document.body.appendChild(c);
  const g = c.getContext('2d');
  const cols = ['#ffd36b', '#ff8a3d', '#12306f', '#3ccf86', '#ff6b6b', '#4cc9f0'];
  const ps = Array.from({ length: 130 }, () => ({
    x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.5, w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
    vx: -2 + Math.random() * 4, vy: 2 + Math.random() * 4, r: Math.random() * 6, vr: -0.2 + Math.random() * 0.4, col: cols[(Math.random() * cols.length) | 0],
  }));
  const t0 = performance.now();
  (function frame(t) {
    g.clearRect(0, 0, c.width, c.height);
    for (const p of ps) {
      p.x += p.vx; p.y += p.vy; p.r += p.vr; p.vy += 0.03;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.col; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
    }
    if (t - t0 < 2800) requestAnimationFrame(frame); else c.remove();
  })(t0);
}

function countUp(el, to, ms = 900) {
  const t0 = performance.now();
  (function step(t) {
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = Math.round(to * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(step);
  })(t0);
}

const SUBJ_ICONS = [[/matem|algebr|geomet/i, '➗'], [/fizik/i, '⚛️'], [/kimyo|chem/i, '🧪'], [/biolog/i, '🧬'], [/tarix|history/i, '🏛️'], [/ingliz|english|rus|nemis|til\b/i, '🔤'],
  [/adabiyot|ona tili|o'qish/i, '📖'], [/informat|dastur|kompyuter|it\b/i, '💻'], [/geograf/i, '🌍'], [/huquq|iqtisod/i, '⚖️'], [/musiqa/i, '🎵'], [/rasm|san'at/i, '🎨']];
function subjIcon(name) {
  const hit = SUBJ_ICONS.find(([re]) => re.test(name));
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<div class="s-ico sc${h % 6}">${hit ? hit[1] : '📘'}</div>`;
}

function layout(content, active) {
  const u = state.user;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  document.body.classList.add('has-nav');
  const cur = ['history', 'premium', 'admin', 'profile'].includes(active) ? 'profile' : active;
  const items = [['home', '#/', '🏠', 'Bosh'], ['challenge', '#/challenge', '🔥', 'Challenge'], ['lb', '#/leaderboard/week', '🏆', 'Reyting'], ['shop', '#/shop', '🛍', "Do'kon"], ['profile', '#/profile', '👤', 'Profil']];
  app.innerHTML = `
    <header class="top">
      <a class="brand" href="#/"><img src="/icon.png" alt=""><span><span class="z1">Ziyo</span><span class="z2">Test</span></span></a>
      <nav>
        <a href="#/challenge" class="chal ${active === 'challenge' ? 'on' : ''}">🔥 Challenge</a>
        <a href="#/" class="${active === 'home' ? 'on' : ''}">Fanlar</a>
        <a href="#/leaderboard/week" class="${active === 'lb' ? 'on' : ''}">🏆 Reyting</a>
        <a href="#/prava" class="${active === 'prava' ? 'on' : ''}">🚗 Prava</a>
        <a href="#/games" class="${['word', 'math', 'games'].includes(active) ? 'on' : ''}">🎮 O'yinlar</a>
        <a href="#/shop" class="${active === 'shop' ? 'on' : ''}">🛍 Do'kon</a>
        <a href="#/premium" class="prem ${active === 'premium' ? 'on' : ''}">👑 Premium</a>
        <a href="#/history" class="${active === 'history' ? 'on' : ''}">Natijalarim</a>
        ${u.role === 'admin' ? `<a href="#/admin" class="${active === 'admin' ? 'on' : ''}">Admin panel</a>` : ''}
      </nav>
      <div class="user"><a class="coinbadge" href="#/shop" title="ZiyoCoin balansi">🪙 <b>${Number(u.coins || 0).toLocaleString('ru-RU')}</b></a>
        <a class="iconbtn bell" href="#/notifications" title="Bildirishnomalar">🔔${u.unread ? `<span class="dot" id="belldot">${u.unread > 9 ? '9+' : u.unread}</span>` : ''}</a>
        <button class="iconbtn themebtn" type="button" title="Tema">${dark ? '☀️' : '🌙'}</button>
        <a class="hide-m" href="#/profile">${u.is_premium ? '👑 ' : ''}${esc(u.full_name)}</a><button class="btn small ghost hide-m" id="logout">Chiqish</button>
        <a class="avatar only-m" href="#/profile">${esc((u.full_name || '?').trim().charAt(0).toUpperCase())}</a></div>
    </header>
    <main class="wrap">${content}</main>
    <nav class="bottomnav">${items.map(([k, h, ic, t]) => `<a href="${h}" class="${k === 'challenge' ? 'chal ' : ''}${cur === k ? 'on' : ''}"><i>${ic}</i>${t}</a>`).join('')}</nav>`;
  $('#logout').onclick = doLogout;
  $('.themebtn').onclick = toggleTheme;
}

function adminLayout(content, tab) {
  const tabs = [['', 'Boshqaruv'], ['/subjects', 'Fanlar va testlar'], ['/challenges', '🔥 Challenge'], ['/leaderboard', '🏆 Reyting'], ['/shop', "🛍 Do'kon"], ['/prava', '🚗 Prava'], ['/words', "🔤 So'zlar"], ['/tournaments', '🏆 Turnir'], ['/premium', '👑 Premium'], ['/orders', '📦 Buyurtmalar'], ['/results', 'Natijalar'], ['/users', 'Foydalanuvchilar']];
  layout(`<div class="tabs">${tabs.map(([p, t]) => `<a href="#/admin${p}" class="${tab === p ? 'on' : ''}">${t}</a>`).join('')}</div>${content}`, 'admin');
}

/* ================================== auth =================================== */
function viewAuth(mode) {
  document.body.classList.remove('has-nav');
  const reg = mode === 'register';
  app.innerHTML = `
    <div class="auth"><div class="card">
      <img class="auth-logo" src="/logo.png" alt="ZiyoTest — Bilimingni sinab ko'r!">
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
      state.user = r.user; state.meAt = 0; go('#/');
    } catch (err) { $('#aerr').textContent = err.message; setBusy(btn, false); }
  };
}

/* ============================ talaba: fanlar ro'yxati ======================= */
function gameCards(u) {
  const c = (href, ic, name, sub) => `<a class="card gcard" href="${href}"><span class="gic">${ic}</span><div><h3 style="margin:0">${name}</h3><p class="muted small" style="margin:2px 0 0">${sub}</p></div></a>`;
  return `<div class="grid games">${c('#/word', '🔤', "So'z topish", `Kunlik so'z · 6 urinish${u.is_premium ? ' · 🪙 yuting' : ''}`)}${c('#/math', '⚡', 'Tez hisoblash', `60 soniya · haftalik reyting${u.is_premium ? ' · 🪙 yuting' : ''}`)}${c('#/xo', '❌⭕', 'XO', 'Bot, tasodifiy raqib yoki do\'st bilan')}${c('#/wheel', '🎡', "Omad g'ildiragi", 'Kuniga 1 marta aylantiring')}${c('#/duel', '⚔️', 'Duel', "Do'st bilan 1 ga 1 bellashuv")}${c('#/tournament', '🏆', 'Haftalik turnir', "Hamma bilan bellashing, sovrin yuting")}</div>`;
}
function viewGames() {
  const u = state.user;
  layout(`<h1>🎮 Mini o'yinlar</h1>${gameCards(u)}${u.is_premium ? '<p class="muted small">👑 Premium: o\'yinlardan oyiga ko\'pi bilan 150 🪙 olish mumkin.</p>' : '<div class="upsell"><div><b>👑 Premium bilan o\'yinlardan ZiyoCoin yuting</b><div style="opacity:.85;font-size:.9rem">Free foydalanuvchi o\'ynay oladi, lekin ZiyoCoin berilmaydi</div></div><a class="btn" href="#/premium">Batafsil</a></div>'}`, 'games');
}

async function viewHome() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'home');
  const [{ subjects }, chal, extras] = await Promise.all([api('/subjects'), api('/challenge/today').catch(() => null), api('/extras/home').catch(() => null)]);
  const cards = subjects.map((s) => `
    <a class="card subj" href="#/subject/${s.id}">
      ${subjIcon(s.name)}<h3>${esc(s.name)}</h3>
      <p class="muted small" style="margin:0">${esc(s.description) || '&nbsp;'}</p>
      <div class="chips">
        <span class="chip">📚 ${s.test_count} ta test</span>
        ${s.attempts ? `<span class="chip">✅ topshirilgan: ${s.attempts}</span>` : ''}
      </div>
      <span class="btn primary">Testlarni ko'rish →</span>
    </a>`).join('');
  const u = state.user;
  const hour = new Date().getHours();
  const hi = hour < 5 ? 'Xayrli tun' : hour < 12 ? 'Xayrli tong' : hour < 18 ? 'Xayrli kun' : 'Xayrli kech';
  const hero = `<div class="hero"><div><div class="hi">${hi}, ${esc(u.full_name.split(' ')[0])}! 👋</div><div class="sub">Bugun nimani o'rganamiz?</div></div>
    <div class="pills">${chal && chal.streak ? `<span class="pill fire">🔥 ${chal.streak} kun</span>` : ''}${u.is_premium ? '<span class="pill vip">👑 Premium</span>' : ''}</div></div>`;
  const upsell = u.is_premium || u.role === 'admin' ? '' : `<div class="upsell"><div><b>👑 Premium bilan ZiyoCoin yig'ing</b><div style="opacity:.85;font-size:.9rem">Testlardagi har to'g'ri javob uchun 🪙 oling va do'kondan sovg'alar yuting</div></div><a class="btn" href="#/premium">Batafsil</a></div>`;
  const prava = `<a class="card gcard pravacard" href="#/prava"><span class="gic">🚗</span><div class="grow"><h3 style="margin:0">Prava (YHQ) testlari</h3><p class="muted small" style="margin:2px 0 0">Biletlar · Marafon · Real imtihon</p></div><span>→</span></a>`;
  const ex = extras ? `${extras.wheel_ready ? '<a class="card gcard" href="#/wheel"><span class="gic">🎡</span><div class="grow"><b>Bugungi omad g\'ildiragi tayyor!</b><div class="muted small">Aylantiring va yuting</div></div><span>→</span></a>' : ''}${extras.tournament ? `<a class="card gcard" href="#/tournament"><span class="gic">🏆</span><div class="grow"><b>${esc(extras.tournament.title)}</b><div class="muted small">${extras.tournament.joined ? 'Reytingni ko\'rish' : 'Qatnashing!'} · ${fmtShort(extras.tournament.ends_on)} gacha</div></div><span>→</span></a>` : ''}` : '';
  const games = `${ex}${prava}<h2>🎮 Mini o'yinlar</h2>${gameCards(u)}`;
  layout(`${hero}${challengeBanner(chal)}${upsell}${games}<h2>Fanlar</h2>${subjects.length ? `<div class="grid">${cards}</div>` : '<div class="card muted">Hozircha fanlar yo\'q.</div>'}`, 'home');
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
        ${s.coins_per_correct ? `<span class="chip">🪙 +${s.coins_per_correct}/javob ${state.user.is_premium ? '' : '(👑 Premium)'}</span>` : ''}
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
        ? `<div class="table-wrap"><table style="min-width:0"><tr><th>#</th><th>Ism</th><th>Natija</th><th>Vaqt</th></tr>${top.map((t, i) => `<tr${t.me ? ' class="me"' : ''}><td>${i + 1}</td><td>${esc(t.full_name)}</td><td><b>${t.percent}%</b> <span class="muted small">(${t.score}/${t.total})</span></td><td>${fmtDur(t.duration_sec)}</td></tr>`).join('')}</table></div>`
        : '<p class="muted">Hali natijalar yo\'q.</p>');
    } catch (e) { toast(e.message, 'bad'); }
  }));
}

/* ================================== test =================================== */
async function viewTest(testId, mode) {
  const isCh = mode === 'challenge';
  layout('<p class="muted">Test tayyorlanmoqda…</p>', 'home');
  let t;
  try { t = await api(isCh ? '/challenge/today/start' : `/tests/${testId}/start`, { method: 'POST' }); }
  catch (e) { layout(`<div class="card error">${esc(e.message)}</div><p><a href="#/">← Fanlarga qaytish</a></p>`, isCh ? 'challenge' : 'home'); return; }

  const key = (isCh ? 'cans_' : 'ans_') + t.result_id;
  let answers = {};
  try { answers = JSON.parse(localStorage.getItem(key) || '{}'); } catch { answers = {}; }
  const qs = t.questions;
  let idx = 0, submitting = false;
  const endsAt = t.remaining_sec != null ? Date.now() + t.remaining_sec * 1000 : null;
  const answered = () => qs.filter((q) => answers[q.id] !== undefined).length;
  const save = () => { try { localStorage.setItem(key, JSON.stringify(answers)); } catch { /* to'lgan */ } };

  layout(`
    <div class="test-bar"><div class="test-head"><div class="ring" id="ring"><b id="ringt">0/0</b></div><div><h2 style="margin:0;font-size:1.05rem">${esc(t.subject.name)} — ${esc(t.test.name)}</h2><span class="muted small" id="cnt"></span></div></div>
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
    $('#ring').style.setProperty('--p', Math.round(answered() * 100 / qs.length));
    $('#ringt').textContent = `${answered()}/${qs.length}`;
    $('#qbox').innerHTML = `<div class="qtext">${idx + 1}. ${esc(q.text)}</div>${imgTag(q.image)}` + q.options.map((o, j) =>
      `<button class="opt ${answers[q.id] === j ? 'sel' : ''}" data-j="${j}"><span class="l">${LETTERS[j]}</span><span>${esc(o)}${imgTag((q.option_images || [])[j], 'oimg')}</span></button>`).join('');
    $$('.opt', $('#qbox')).forEach((b) => (b.onclick = (ev) => {
      if (ev.target.closest('[data-zoom]')) return; answers[q.id] = Number(b.dataset.j); save(); draw(); }));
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
      const r = await api(isCh ? `/challenge-attempts/${t.result_id}/submit` : `/results/${t.result_id}/submit`, { method: 'POST', body: { answers } });
      state.dirty = true;
      localStorage.removeItem(key);
      window.onbeforeunload = null;
      go((isCh ? '#/challenge-result/' : '#/result/') + r.id);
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
async function viewResult(id, mode) {
  const isCh = mode === 'challenge';
  layout('<p class="muted">Yuklanmoqda…</p>', 'history');
  const { result: r, subject, test, review } = await api((isCh ? '/challenge-attempts/' : '/results/') + id);
  const rows = review.map((q, i) => {
    const opts = q.options.map((o, j) => {
      let cls = '';
      if (q.correct_index !== null) {
        if (j === q.correct_index) cls = 'right';
        else if (j === q.your_index) cls = 'wrong';
      } else if (j === q.your_index) cls = q.is_correct ? 'right' : 'wrong';
      return `<div class="opt ${cls}"><span class="l">${LETTERS[j]}</span><span>${esc(o)}${imgTag((q.option_images || [])[j], 'oimg')}</span></div>`;
    }).join('');
    return `<div class="card"><div class="row between"><b>${i + 1}. ${esc(q.text)}</b>${q.is_correct ? '<span class="badge ok">To\'g\'ri</span>' : q.your_index === null ? '<span class="badge gray">Javobsiz</span>' : '<span class="badge bad">Noto\'g\'ri</span>'}</div>${imgTag(q.image)}<div style="margin-top:10px">${opts}</div>${q.explanation ? `<div class="expl">💡 ${esc(q.explanation)}</div>` : ''}</div>`;
  }).join('');
  layout(`
    <div class="card score ${r.passed ? 'ok' : 'bad'}">
      <div class="muted">${esc(subject.name)} — ${esc(test.name)}${r.user ? ' · ' + esc(r.user) : ''}</div>
      <div class="big">${r.percent}%</div>
      <p style="margin:.4em 0"><span class="badge ${r.passed ? 'ok' : 'bad'}">${r.passed ? "✓ Testdan o'tdingiz" : "✗ Testdan o'tmadingiz"}</span> <span class="muted small">(o'tish bali: ${test.pass_percent}%)</span></p>
      <p class="muted">To'g'ri javoblar: <b>${r.score}</b> / ${r.total} · Vaqt: ${fmtDur(r.duration_sec)} · ${fmtDate(r.finished_at)}</p>
      ${r.coins > 0 ? `<div class="coin-win">+<span id="cw">0</span> 🪙 yig'dingiz!</div>` : r.missed_coins > 0 ? `<div class="missed">👑 Premium bo'lganingizda <b>+${r.missed_coins} 🪙</b> olgan bo'lardingiz. <a href="#/premium">Premium olish →</a></div>` : isCh ? '<p class="muted small">Bu safar ZiyoCoin yo\'q.</p>' : r.first_attempt === false ? '<p class="muted small">🪙 ZiyoCoin faqat testning birinchi urinishi uchun beriladi.</p>' : '<p class="muted small">Bu safar to\'g\'ri javob bo\'lmadi — ZiyoCoin yo\'q.</p>'}
      <div class="row" style="justify-content:center">${isCh ? '<a class="btn primary" href="#/leaderboard/week">🏆 Reyting</a><a class="btn" href="#/challenge">Challenge</a>' : `<a class="btn primary" href="#/test/${test.id}">Qayta topshirish</a><a class="btn" href="#/leaderboard/week">🏆 Reyting</a>`}<a class="btn" href="#/">Fanlar</a><a class="btn" href="#/history">Natijalarim</a></div>
    </div>
    <h3 style="margin-top:22px">Javoblar tahlili</h3>
    ${test.show_answers || state.user.role === 'admin' ? '' : '<p class="muted small">Bu fan uchun to\'g\'ri javoblar ko\'rsatilmaydi.</p>'}
    <div class="review">${rows}</div>`, 'history');
  const cw = $('#cw');
  if (cw) countUp(cw, r.coins);
  if (cw || r.passed) setTimeout(confetti, 150);
}

async function viewHistory() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'history');
  const { results } = await api('/results/mine');
  layout(`<h1>Natijalarim</h1>${results.length ? `<div class="table-wrap"><table>
    <tr><th>Fan / Test</th><th>Natija</th><th>To'g'ri</th><th>ZiyoCoin</th><th>Vaqt</th><th>Sana</th><th></th></tr>
    ${results.map((r) => `<tr><td>${esc(r.subject_name)} <span class="muted">— ${esc(r.test_name)}</span></td><td><span class="badge ${r.passed ? 'ok' : 'bad'}">${r.percent}%</span></td><td>${r.score}/${r.total}</td><td>${r.coins ? '+' + r.coins + ' 🪙' : '—'}</td><td>${fmtDur(r.duration_sec)}</td><td>${fmtDate(r.finished_at)}</td><td class="actions"><a class="btn small" href="#/result/${r.id}">Ko'rish</a></td></tr>`).join('')}
  </table></div>` : '<div class="card muted">Siz hali test topshirmagansiz.</div>'}`, 'history');
}

function viewProfile() {
  const u = state.user;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  layout(`<div class="hero"><div><div class="hi">${esc(u.full_name)}</div><div class="sub">@${esc(u.username)} · ${u.role === 'admin' ? 'Administrator' : u.is_premium ? '👑 Premium' : 'Free tarif'}</div></div>
    </div>
    <div class="menu">
      <a href="#/premium"><i>👑</i><span class="grow">Premium</span><span class="muted small">${u.is_premium ? fmtDay(u.premium_until) + ' gacha' : 'Free'}</span></a>
      <a href="#/prava"><i>🚗</i><span class="grow">Prava (YHQ)</span></a>
      <a href="#/games"><i>🎮</i><span class="grow">Mini o'yinlar</span></a>
      <a href="#/history"><i>📊</i><span class="grow">Natijalarim</span></a>
      ${u.role === 'admin' ? '<a href="#/admin"><i>⚙️</i><span class="grow">Admin panel</span></a>' : ''}
      <button type="button" id="themeBtn"><i>${dark ? '☀️' : '🌙'}</i><span class="grow">Tungi / kunduzgi rejim</span></button>
      <button type="button" id="logout2"><i>🚪</i><span class="grow">Chiqish</span></button>
    </div>
    <div class="card" style="max-width:480px">
    <h3>Parolni o'zgartirish</h3>
    <form id="pf"><label>Joriy parol<input type="password" name="old_password" required autocomplete="current-password"></label>
    <label>Yangi parol<input type="password" name="new_password" required minlength="6" autocomplete="new-password"></label>
    <button class="btn primary">Saqlash</button></form></div>`, 'profile');
  $('#logout2').onclick = doLogout;
  $('#themeBtn').onclick = () => { toggleTheme(); viewProfile(); };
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
  const v = { name: '', description: '', time_limit_min: 0, questions_per_test: 0, pass_percent: 60, coins_per_correct: 1, shuffle_questions: true, show_answers: true, is_active: true, ...(test || {}) };
  modal(test ? 'Testni tahrirlash' : 'Yangi test', `<form id="tf">
    <label>Test nomi (masalan: 1-test)<input type="text" name="name" required maxlength="100" value="${esc(v.name)}"></label>
    <label>Tavsif (ixtiyoriy)<textarea name="description" rows="2" maxlength="500">${esc(v.description)}</textarea></label>
    <div class="row" style="align-items:flex-start">
      <label style="flex:1;min-width:140px">Vaqt (daqiqa, 0 = cheksiz)<input type="number" name="time_limit_min" min="0" max="600" value="${v.time_limit_min}"></label>
      <label style="flex:1;min-width:140px">Testdagi savollar (0 = hammasi)<input type="number" name="questions_per_test" min="0" max="1000" value="${v.questions_per_test}"></label>
      <label style="flex:1;min-width:140px">O'tish bali (%)<input type="number" name="pass_percent" min="1" max="100" value="${v.pass_percent}"></label>
      <label style="flex:1;min-width:140px">Har to'g'ri javob uchun 🪙 (0 = ZiyoCoin yo'q)<input type="number" name="coins_per_correct" min="0" max="100" value="${v.coins_per_correct}"></label>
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
        questions_per_test: el.questions_per_test.value, pass_percent: el.pass_percent.value, coins_per_correct: el.coins_per_correct.value,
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
      <td class="small muted">${t.time_limit_min ? t.time_limit_min + ' daq' : 'vaqtsiz'} · ${t.questions_per_test || 'hamma'} savol · ${t.pass_percent}% · 🪙${t.coins_per_correct}</td>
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

/* ---- savol/variant rasmlari ---- */
const qimg = (id) => '/api/qimg/' + id;
const zoomImg = (id) => modal('Rasm', `<img src="${qimg(id)}" alt="" style="max-width:100%;display:block;margin:0 auto;border-radius:10px">`);
const imgTag = (id, cls = 'qimg') => (id ? `<img class="${cls}" src="${qimg(id)}" alt="" loading="lazy" data-zoom="${id}">` : '');
document.addEventListener('click', (e) => { const z = e.target.closest && e.target.closest('[data-zoom]'); if (z) { e.preventDefault(); e.stopPropagation(); zoomImg(z.dataset.zoom); } });
async function uploadQImage(file) {
  if (!file) return null;
  if (!/^image\//.test(file.type)) throw new Error('Faqat rasm fayli');
  const data = await resizeImage(file, 900);
  return (await api('/admin/images', { method: 'POST', body: { data } })).id;
}
const thumbs = (q) => (q.image_id ? imgTag(q.image_id, 'qthumb') : '');

/* ============================ ADMIN: savollar ============================== */
function openQuestionModal(base, q, after) {
  let opts = q ? [...q.options] : ['', '', '', ''];
  let oimgs = q ? opts.map((_, i) => (q.option_images || [])[i] || null) : [null, null, null, null];
  let qimgId = q ? q.image_id || null : null;
  let correct = q ? q.correct_index : 0;
  modal(q ? 'Savolni tahrirlash' : "Yangi savol", `<form id="qf">
    <label>Savol matni (rasm bo'lsa, matn ixtiyoriy)<textarea name="text" rows="3" maxlength="2000">${esc(q ? q.text : '')}</textarea></label>
    <div id="qimgbox" class="imgpick"></div>
    <div class="muted small" style="margin:10px 0 6px">Variantlar (to'g'ri javobni belgilang; har biriga matn va/yoki rasm):</div>
    <div id="opts"></div>
    <button type="button" class="btn small ghost" id="addopt">+ Variant qo'shish</button>
    <label style="margin-top:12px">Izoh (ixtiyoriy, test tugagach ko'rsatiladi)<textarea name="explanation" rows="2" maxlength="1000">${esc(q ? q.explanation : '')}</textarea></label>
    <input type="file" id="qfile" accept="image/*" hidden>
    <div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Saqlash</button></div></form>`, (body, close) => {
    const box = $('#opts', body);
    const fileInp = $('#qfile', body);
    let pickFor; // 'q' yoki variant indeksi
    const sync = () => { opts = $$('input[type=text]', box).map((i) => i.value); const r = $('input[type=radio]:checked', box); if (r) correct = Number(r.value); };
    const drawQ = () => {
      $('#qimgbox', body).innerHTML = qimgId
        ? `<div class="imgrow">${imgTag(qimgId, 'qthumb')}<button type="button" class="btn small" id="qchg">Almashtirish</button><button type="button" class="btn small danger" id="qrm">× Rasmni olib tashlash</button></div>`
        : '<button type="button" class="btn small" id="qchg">🖼 Savolga rasm qo\'shish</button>';
      $('#qchg', body).onclick = () => { pickFor = 'q'; fileInp.click(); };
      const rm = $('#qrm', body); if (rm) rm.onclick = () => { qimgId = null; drawQ(); };
    };
    const render = () => {
      box.innerHTML = opts.map((o, i) => `<div class="optrow"><input type="radio" name="correct" value="${i}" ${i === correct ? 'checked' : ''} title="To'g'ri javob"><input type="text" value="${esc(o)}" placeholder="${LETTERS[i]} variant" maxlength="500">
        ${oimgs[i] ? `${imgTag(oimgs[i], 'othumb')}<button type="button" class="btn small danger" data-ri="${i}" title="Rasmni olib tashlash">🖼×</button>` : `<button type="button" class="btn small" data-pi="${i}" title="Rasm qo'shish">🖼</button>`}
        ${opts.length > 2 ? `<button type="button" class="btn small danger" data-rm="${i}">×</button>` : ''}</div>`).join('');
      $$('[data-rm]', box).forEach((b) => (b.onclick = () => { sync(); const i = Number(b.dataset.rm); opts.splice(i, 1); oimgs.splice(i, 1); if (correct === i) correct = 0; else if (correct > i) correct--; render(); }));
      $$('[data-pi]', box).forEach((b) => (b.onclick = () => { sync(); pickFor = Number(b.dataset.pi); fileInp.click(); }));
      $$('[data-ri]', box).forEach((b) => (b.onclick = () => { sync(); oimgs[Number(b.dataset.ri)] = null; render(); }));
      $('#addopt', body).style.display = opts.length >= 6 ? 'none' : '';
    };
    fileInp.onchange = async () => {
      const f = fileInp.files[0]; fileInp.value = '';
      if (!f) return;
      try {
        toast('Rasm yuklanmoqda…');
        const id = await uploadQImage(f);
        if (pickFor === 'q') { qimgId = id; drawQ(); } else { sync(); oimgs[pickFor] = id; render(); }
      } catch (err) { toast(err.message, 'bad'); }
    };
    $('#addopt', body).onclick = () => { sync(); if (opts.length < 6) { opts.push(''); oimgs.push(null); render(); } };
    drawQ(); render();
    $('#qf', body).onsubmit = async (e) => {
      e.preventDefault(); sync();
      if (!e.target.elements.text.value.trim() && !qimgId) { toast("Savol matni yoki rasmini kiriting", 'bad'); return; }
      if (opts.some((o, i) => !o.trim() && !oimgs[i])) { toast("Har bir variantga matn yoki rasm kiriting", 'bad'); return; }
      const payload = { text: e.target.elements.text.value, image_id: qimgId, options: opts, option_images: oimgs, correct_index: correct, explanation: e.target.elements.explanation.value };
      try {
        await api(q ? `/admin/questions/${q.id}` : `${base}/questions`, { method: q ? 'PUT' : 'POST', body: payload });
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

function openImportModal(base, after) {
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
          renderImportReview(body, close, base, parsed, after);
          return;
        }
      } catch (ex) { err.textContent = ex.message; }
      setBusy(btn, false); btn.textContent = 'Tahlil qilish';
    };
  }, true);
}

/** 2-bosqich: topilgan savollarni ko'rib chiqish, javob belgilash, tahrirlash va saqlash */
function renderImportReview(body, close, base, parsed, after) {
  const drafts = parsed.questions.map((q) => ({ text: q.text, options: [...q.options], correct: q.correct_index, explanation: q.explanation || '', image: null, oimgs: q.options.map(() => null) }));
  let pick = null; // rasm tanlanayotgan joy: { i, j } (j yo'q bo'lsa savol rasmi)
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
      <textarea data-q="${i}" rows="2" placeholder="Savol matni (rasm bo'lsa ixtiyoriy)">${esc(d.text)}</textarea>
      <div class="imgrow" style="margin-top:6px">${d.image ? `${imgTag(d.image, 'qthumb')}<button type="button" class="btn small" data-pq="${i}">Almashtirish</button><button type="button" class="btn small danger" data-rq="${i}">× Rasm</button>` : `<button type="button" class="btn small" data-pq="${i}" title="Rasm tanlang yoki shu kartaga Ctrl+V bilan joylang">🖼 Savolga rasm</button>`}</div>
      <div style="margin-top:8px">${d.options.map((o, j) => `
        <div class="optrow"><input type="radio" name="rc${i}" value="${j}" data-c="${i}" ${d.correct === j ? 'checked' : ''} title="To'g'ri javob">
          <span class="l2">${LETTERS[j]}</span><input type="text" data-o="${i}:${j}" value="${esc(o)}">
          ${d.oimgs[j] ? `${imgTag(d.oimgs[j], 'othumb')}<button type="button" class="btn small danger" data-ro="${i}:${j}" title="Rasmni olib tashlash">🖼×</button>` : `<button type="button" class="btn small" data-po="${i}:${j}" title="Variantga rasm">🖼</button>`}
          ${d.options.length > 2 ? `<button type="button" class="btn small danger" data-rmo="${i}:${j}">×</button>` : ''}</div>`).join('')}</div>
      ${d.options.length < 6 ? `<button type="button" class="btn small ghost" data-addo="${i}" style="margin-top:2px">+ Variant qo'shish</button>` : ''}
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
    <input type="file" id="rvfile" accept="image/*" hidden>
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
    else if (b.dataset.pq !== undefined) { pick = { i: +b.dataset.pq }; $('#rvfile', body).click(); }
    else if (b.dataset.rq !== undefined) { drafts[+b.dataset.rq].image = null; draw(); }
    else if (b.dataset.po !== undefined) { const [i, j] = b.dataset.po.split(':').map(Number); pick = { i, j }; $('#rvfile', body).click(); }
    else if (b.dataset.ro !== undefined) { const [i, j] = b.dataset.ro.split(':').map(Number); drafts[i].oimgs[j] = null; draw(); }
    else if (b.dataset.addo !== undefined) {
      const i = +b.dataset.addo;
      if (drafts[i].options.length < 6) {
        drafts[i].options.push(''); drafts[i].oimgs.push(null);
        draw();
        const inp = $(`[data-o="${i}:${drafts[i].options.length - 1}"]`, body);
        if (inp) inp.focus();
      }
    }
    else if (b.dataset.rmo !== undefined) {
      const [i, j] = b.dataset.rmo.split(':').map(Number);
      const d = drafts[i];
      d.options.splice(j, 1); d.oimgs.splice(j, 1);
      if (d.correct === j) d.correct = null; else if (d.correct > j) d.correct--;
      draw();
    }
  });
  const attach = async (file, target) => {
    if (!file || !target || !drafts[target.i]) return;
    try {
      toast('Rasm yuklanmoqda…');
      const id = await uploadQImage(file);
      if (target.j === undefined) drafts[target.i].image = id; else drafts[target.i].oimgs[target.j] = id;
      draw();
    } catch (err) { toast(err.message, 'bad'); }
  };
  $('#rvfile', body).onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; const t = pick; pick = null; attach(f, t); };
  // Word/PDF'dan nusxalangan rasmni kartaga Ctrl+V bilan joylash
  body.addEventListener('paste', (e) => {
    const card = e.target.closest && e.target.closest('[data-card]');
    const f = [...((e.clipboardData && e.clipboardData.items) || [])].find((it) => it.type.startsWith('image/'));
    if (card && f) { e.preventDefault(); attach(f.getAsFile(), { i: +card.dataset.card }); }
  });
  $('#rvback', body).onclick = () => { close(); openImportModal(base, after); };
  $('#rvsave', body).onclick = async () => {
    const ready = drafts.filter((d) => !isMissing(d));
    for (const [k, d] of ready.entries()) {
      if ((!d.text.trim() && !d.image) || d.options.some((o, j) => !o.trim() && !d.oimgs[j])) {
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
      const r = await api(`${base}/questions/bulk`, {
        method: 'POST',
        body: { questions: ready.map((d) => ({ text: d.text, image_id: d.image, options: d.options, option_images: d.oimgs, correct_index: d.correct, explanation: d.explanation })) },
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
      <button class="btn ghost" id="imgclean" title="Hech qaysi savolda ishlatilmayotgan rasmlarni o'chiradi">🧹 Rasmlarni tozalash</button>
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
    const items = questions.map((q, i) => ({ q, i })).filter(({ q }) => !f || (q.text || '').toLowerCase().includes(f) || q.options.some((o) => (o || '').toLowerCase().includes(f)));
    $('#qlist').innerHTML = items.map(({ q, i }) => `<div class="card qitem" style="margin-bottom:10px"><div><b>${i + 1}. ${esc(q.text) || '<span class="muted">(rasmli savol)</span>'}</b>${thumbs(q)}
      <ol>${q.options.map((o, j) => `<li class="${j === q.correct_index ? 'c' : ''}">${esc(o)}${(q.option_images || [])[j] ? imgTag(q.option_images[j], 'othumb') : ''}</li>`).join('')}</ol>
      ${q.explanation ? `<div class="muted small" style="margin-top:6px">💡 ${esc(q.explanation)}</div>` : ''}</div>
      <div class="row" style="flex:none"><button class="btn small" data-eq="${q.id}">Tahrirlash</button><button class="btn small danger" data-dq="${q.id}">O'chirish</button></div></div>`).join('')
      || '<div class="card muted">Savollar topilmadi.</div>';
    $$('[data-eq]').forEach((b) => (b.onclick = () => openQuestionModal(`/admin/tests/${id}`, byId[b.dataset.eq], () => viewAdminTest(id))));
    $$('[data-dq]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Bu savol o'chirilsinmi?"))) return;
      try { await api('/admin/questions/' + b.dataset.dq, { method: 'DELETE' }); toast("O'chirildi", 'ok'); viewAdminTest(id); } catch (e) { toast(e.message, 'bad'); }
    }));
  };
  list();
  $('#qsearch').oninput = (e) => { filter = e.target.value; list(); };
  $('#addq').onclick = () => openQuestionModal(`/admin/tests/${id}`, null, () => viewAdminTest(id));
  $('#impq').onclick = () => openImportModal(`/admin/tests/${id}`, () => viewAdminTest(id));
  $('#imgclean').onclick = async () => { try { const r = await api('/admin/images/cleanup', { method: 'POST' }); toast(`O'chirildi: ${r.removed} · qoldi: ${r.kept}`, 'ok'); } catch (e) { toast(e.message, 'bad'); } };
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
    $('#ut').innerHTML = `<div class="table-wrap"><table><tr><th>Ism</th><th>Login</th><th>Rol</th><th>Holat</th><th>Premium</th><th>ZiyoCoin</th><th>Ro'yxatdan o'tgan</th><th></th></tr>
    ${list.map((u) => { const me = u.id === state.user.id; return `<tr><td>${esc(u.full_name)}</td><td>@${esc(u.username)}</td>
      <td>${u.role === 'admin' ? '<span class="badge ok">Admin</span>' : 'Talaba'}</td>
      <td>${u.is_blocked ? '<span class="badge bad">Bloklangan</span>' : '<span class="badge gray">Faol</span>'}</td><td>${u.premium_until && new Date(u.premium_until) > new Date() ? '<span class="badge ok">👑 ' + fmtDay(u.premium_until) + '</span>' : '<span class="muted small">Free</span>'}</td><td>${coinsTxt(u.coins)}</td><td>${fmtDate(u.created_at)}</td>
      <td class="actions">${me ? '<span class="muted small">(siz)</span>' : `
        <button class="btn small" data-role="${u.id}" data-to="${u.role === 'admin' ? 'student' : 'admin'}">${u.role === 'admin' ? 'Talaba qilish' : 'Admin qilish'}</button>
        <button class="btn small" data-block="${u.id}" data-to="${u.is_blocked ? 0 : 1}">${u.is_blocked ? 'Blokdan chiqarish' : 'Bloklash'}</button>
        <button class="btn small" data-prem="${u.id}" data-name="${esc(u.full_name)}">👑</button>
        <button class="btn small" data-coin="${u.id}" data-name="${esc(u.full_name)}">🪙</button>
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
    $$('[data-prem]').forEach((b) => (b.onclick = () => openPremiumGrant(b.dataset.prem, b.dataset.name, viewAdminUsers)));
    $$('[data-coin]').forEach((b) => (b.onclick = () => modal('Coin: ' + b.dataset.name, `<form id="cf"><p class="muted small">Musbat son qo'shadi, manfiy son ayiradi (masalan 50 yoki -20). Bu ZiyoCoin reytingga hisoblanmaydi.</p><label>Miqdor<input type="number" name="amount" required step="1"></label><label>Izoh (ixtiyoriy)<input type="text" name="note" maxlength="200"></label><div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Saqlash</button></div></form>`, (body, close) => {
      $('#cf', body).onsubmit = async (e) => {
        e.preventDefault();
        try { const r = await api(`/admin/users/${b.dataset.coin}/coins`, { method: 'POST', body: { amount: e.target.elements.amount.value, note: e.target.elements.note.value } }); close(); toast(`Yangi balans: ${r.balance} 🪙`, 'ok'); viewAdminUsers(); } catch (err) { toast(err.message, 'bad'); }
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

/* ============================ COIN / REYTING / CHALLENGE ===================== */
const coinsTxt = (n) => `🪙 ${Number(n || 0).toLocaleString('ru-RU')}`;
const MEDALS = ['🥇', '🥈', '🥉'];
const rankCell = (n) => MEDALS[n - 1] || n;
const PERIOD_NAMES = { week: 'Haftalik', month: 'Oylik', all: 'Umumiy', prev_week: "O'tgan hafta", prev_month: "O'tgan oy" };
const fmtShort = (s) => (s ? s.split('-').reverse().join('.') : '');

function lbTable(top, withMe) {
  if (!top.length) return '<div class="card muted">Bu davrda hali hech kim ZiyoCoin yig\'magan. Birinchi bo\'ling! 🚀</div>';
  return `<div class="table-wrap"><table style="min-width:0"><tr><th>#</th><th>Ism</th><th style="text-align:right">ZiyoCoin</th></tr>
    ${top.map((t) => `<tr${withMe && t.me ? ' class="me"' : ''}><td class="rk">${rankCell(t.rank)}</td><td>${esc(t.full_name)}${withMe && t.me ? ' <span class="badge ok">siz</span>' : ''}</td><td style="text-align:right"><b>${coinsTxt(t.coins)}</b></td></tr>`).join('')}</table></div>`;
}

function podium(top) {
  if (!top.length) return '';
  return `<div class="podium">${[1, 0, 2].filter((i) => top[i]).map((i) => {
    const t = top[i];
    return `<div class="pod p${i + 1} ${t.me ? 'me' : ''}"><div class="av">${esc((t.full_name || '?').trim().charAt(0).toUpperCase())}</div><div class="nm">${esc(t.full_name)}${t.me ? ' (siz)' : ''}</div><div class="cn">${coinsTxt(t.coins)}</div><div class="bar">${MEDALS[i]}</div></div>`;
  }).join('')}</div>`;
}

async function viewLeaderboard(period) {
  if (!['week', 'month', 'all'].includes(period)) period = 'week';
  layout('<p class="muted">Yuklanmoqda…</p>', 'lb');
  const d = await api('/leaderboard?period=' + period);
  const tabs = ['week', 'month', 'all'].map((p) => `<a href="#/leaderboard/${p}" class="${p === period ? 'on' : ''}">${PERIOD_NAMES[p]}</a>`).join('');
  const range = d.start ? `${fmtShort(d.start)} — ${fmtShort(d.end)}` : 'barcha vaqt';
  const inTop = d.top.some((t) => t.me);
  layout(`<h1>🏆 Reyting</h1>
    <div class="tabs">${tabs}</div>
    <p class="muted small">${range} · test va Challenge'dan yig'ilgan ZiyoCoinlar (xaridlar reytingga ta'sir qilmaydi)</p>
    ${d.me ? `<div class="card mybox">Sizning o'rningiz: <b>${d.me.rank ? d.me.rank + '-o\'rin' : 'hali yo\'q'}</b> · yig'ilgan: <b>${coinsTxt(d.me.coins)}</b>${d.me.rank && !inTop ? '' : ''}</div>` : ''}
    ${d.top.length ? podium(d.top) + (d.top.length > 3 ? lbTable(d.top.slice(3), true) : '') : lbTable([], true)}`, 'lb');
}

function challengeBanner(c) {
  if (!c || !c.challenge) return '';
  const ch = c.challenge; const a = c.attempt;
  const streak = c.streak ? `<span class="chip fire">🔥 ${c.streak} kunlik seriya</span>` : '';
  let action;
  if (a && a.status === 'finished') action = `<a class="btn" href="#/challenge-result/${a.id}">Natijam: ${a.score}/${a.total} · +${a.coins} 🪙</a>`;
  else if (a) action = '<a class="btn primary" href="#/challenge-play">Davom ettirish →</a>';
  else action = '<a class="btn primary" href="#/challenge-play">Boshlash →</a>';
  return `<div class="challenge-banner">
    <div><div class="cb-title">🔥 ${esc(ch.title)}</div>
    <div class="cb-sub">${ch.question_count} ta savol · har to'g'ri javob <b>+${ch.coins_per_correct} 🪙</b>${state.user.is_premium ? '' : ' (faqat 👑 Premium)'}${ch.time_limit_min ? ' · ⏱ ' + ch.time_limit_min + ' daqiqa' : ''} · kuniga bir marta</div>
    <div class="chips" style="margin:8px 0 0">${streak}${a && a.status === 'finished' ? '<span class="chip">✅ Bugun bajarildi</span>' : '<span class="chip">⏳ Bugun yutib oling!</span>'}</div></div>
    <div>${action}</div></div>`;
}

async function viewChallenge() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'challenge');
  const c = await api('/challenge/today');
  if (!c.challenge) {
    layout(`<h1>🔥 Challenge</h1><div class="card muted">Bugun uchun Challenge hali e'lon qilinmagan. Keyinroq qaytib keling!${c.streak ? `<br>🔥 Seriyangiz: ${c.streak} kun` : ''}</div>`, 'challenge');
    return;
  }
  const { top } = await api('/challenge/today/leaderboard');
  layout(`<h1>🔥 Challenge</h1>${challengeBanner(c)}
    <p class="muted small">Challenge har kuni yangilanadi. Kuniga bitta urinish — to'g'ri javoblar uchun ko'proq ZiyoCoin. Bugungi qatnashchilar: ${c.challenge.participants}</p>
    <h3>Bugungi eng yaxshilar</h3>
    ${top.length ? `<div class="table-wrap"><table style="min-width:0"><tr><th>#</th><th>Ism</th><th>Natija</th><th>Vaqt</th><th style="text-align:right">ZiyoCoin</th></tr>
      ${top.map((t, i) => `<tr${t.me ? ' class="me"' : ''}><td class="rk">${rankCell(i + 1)}</td><td>${esc(t.full_name)}</td><td>${t.score}/${t.total}</td><td>${fmtDur(t.duration_sec)}</td><td style="text-align:right"><b>${coinsTxt(t.coins)}</b></td></tr>`).join('')}</table></div>`
      : '<div class="card muted">Hali hech kim topshirmagan — birinchi bo\'ling!</div>'}`, 'challenge');
}

/* ================================== DO'KON ================================== */
const ORDER_STATUS = { new: ['Yangi', 'gray'], confirmed: ['Tasdiqlandi', 'ok'], delivered: ['Topshirildi', 'ok'], cancelled: ['Bekor qilindi', 'bad'] };
const itemImg = (i, cls = '') => (i.has_image ? `<img class="shop-img ${cls}" src="/api/shop/image/${i.id}?v=${i.image_ver}" alt="" loading="lazy">` : `<div class="shop-img ${cls} noimg">🎁</div>`);

async function viewShop() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'shop');
  const d = await api('/shop');
  state.user.coins = d.balance;
  const cards = d.items.map((i) => {
    const out = i.stock !== null && i.stock <= 0;
    const can = d.balance >= i.price;
    return `<div class="card shop-card">${itemImg(i)}<h3>${esc(i.name)}</h3>
      <p class="muted small" style="margin:0 0 8px">${esc(i.description) || '&nbsp;'}</p>
      <div class="row between"><b class="price">${coinsTxt(i.price)}</b>${i.stock !== null && !out ? `<span class="muted small">qoldi: ${i.stock}</span>` : ''}</div>
      ${out || can ? '' : `<div class="bar"><i style="width:${Math.min(100, Math.round(d.balance * 100 / i.price))}%"></i></div>`}
      <button class="btn ${out || !can ? '' : 'primary'}" style="width:100%;margin-top:10px" data-buy="${i.id}" data-name="${esc(i.name)}" data-price="${i.price}" ${out || !can ? 'disabled' : ''}>${out ? 'Tugagan' : can ? 'Olish' : `Yana ${i.price - d.balance} 🪙 kerak`}</button></div>`;
  }).join('');
  layout(`<div class="row between"><h1>🛍 Do'kon</h1><div class="balance">Balans: <b>${coinsTxt(d.balance)}</b></div></div>
    <p class="muted small">Testlar va Challenge'da yig'ilgan ZiyoCoinlarga sovg'alar oling. Buyurtmangizni admin tasdiqlab, sizga topshiradi.</p>
    ${d.items.length ? `<div class="grid shop-grid">${cards}</div>` : '<div class="card muted">Hozircha do\'konda sovg\'alar yo\'q.</div>'}
    <h3 style="margin-top:26px">Buyurtmalarim</h3>
    ${d.orders.length ? `<div class="table-wrap"><table style="min-width:0"><tr><th>Sovg'a</th><th>Narx</th><th>Holat</th><th>Sana</th></tr>
      ${d.orders.map((o) => `<tr><td>${esc(o.item_name)}</td><td>${coinsTxt(o.price)}</td><td><span class="badge ${ORDER_STATUS[o.status][1]}">${ORDER_STATUS[o.status][0]}</span></td><td>${fmtDate(o.created_at)}</td></tr>`).join('')}</table></div>` : '<div class="card muted">Hali buyurtma bermagansiz.</div>'}`, 'shop');
  $$('[data-buy]').forEach((b) => (b.onclick = () => {
    let saved = ''; try { saved = localStorage.getItem('phone') || ''; } catch { /* ruxsat yo'q */ }
    modal('Buyurtma berish', `<form id="bf"><p><b>${esc(b.dataset.name)}</b> — ${b.dataset.price} 🪙 sarflanadi.</p>
      <label>Aloqa uchun telefon raqamingiz<input type="tel" name="phone" required placeholder="+998 90 123 45 67" autocomplete="tel" value="${esc(saved)}"></label>
      <p class="muted small">Admin sovg'ani topshirish uchun siz bilan shu raqam orqali bog'lanadi.</p>
      <div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Buyurtma berish</button></div></form>`, (body, close) => {
      $('#bf', body).onsubmit = async (e) => {
        e.preventDefault();
        const phone = e.target.elements.phone.value;
        try {
          await api('/shop/buy', { method: 'POST', body: { item_id: b.dataset.buy, phone } });
          try { localStorage.setItem('phone', phone); } catch { /* ruxsat yo'q */ }
          close(); state.dirty = true; toast('Buyurtma qabul qilindi! 🎉', 'ok'); viewShop();
        } catch (err) { toast(err.message, 'bad'); }
      };
    });
  }));
}

/* ============================ ADMIN: Challenge ============================== */
function openChallengeModal(ch, after) {
  const today = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);
  const v = { challenge_date: today, title: 'Kunlik Challenge', description: '', coins_per_correct: 2, time_limit_min: 0, is_active: true, ...(ch || {}) };
  modal(ch ? 'Challenge tahrirlash' : 'Yangi Challenge', `<form id="chf">
    <div class="row" style="align-items:flex-start"><label style="flex:1;min-width:150px">Sana<input type="date" name="challenge_date" required value="${esc(v.challenge_date)}"></label>
    <label style="flex:2;min-width:180px">Nomi<input type="text" name="title" maxlength="100" value="${esc(v.title)}"></label></div>
    <label>Tavsif (ixtiyoriy)<textarea name="description" rows="2" maxlength="500">${esc(v.description)}</textarea></label>
    <div class="row" style="align-items:flex-start"><label style="flex:1;min-width:150px">Har to'g'ri javob uchun ZiyoCoin<input type="number" name="coins_per_correct" min="1" max="1000" value="${v.coins_per_correct}"></label>
    <label style="flex:1;min-width:150px">Vaqt (daqiqa, 0 = cheksiz)<input type="number" name="time_limit_min" min="0" max="600" value="${v.time_limit_min}"></label></div>
    <label class="check"><input type="checkbox" name="is_active" ${v.is_active ? 'checked' : ''}> Faol</label>
    <div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Saqlash</button></div></form>`, (body, close) => {
    $('#chf', body).onsubmit = async (e) => {
      e.preventDefault();
      const el = e.target.elements;
      const payload = { challenge_date: el.challenge_date.value, title: el.title.value, description: el.description.value, coins_per_correct: el.coins_per_correct.value, time_limit_min: el.time_limit_min.value, is_active: el.is_active.checked };
      try {
        const r = await api(ch ? `/admin/challenges/${ch.id}` : '/admin/challenges', { method: ch ? 'PUT' : 'POST', body: payload });
        close(); toast('Saqlandi', 'ok'); if (!ch) go('#/admin/challenge/' + r.challenge.id); else after();
      } catch (err) { toast(err.message, 'bad'); }
    };
  });
}

async function openGenerateModal(after) {
  const { subjects } = await api('/admin/subjects');
  const tomorrow = new Date(Date.now() + 5 * 3600000 + 86400000).toISOString().slice(0, 10);
  modal('Savollarni avtomatik tanlash', `<p class="muted small">Tanlangan fandagi mavjud testlardan tasodifiy savollar nusxalanib, shu sanadagi Challenge'ga qo'shiladi (Challenge yo'q bo'lsa yaratiladi).</p>
    <form id="gf"><div class="row" style="align-items:flex-start"><label style="flex:1;min-width:150px">Sana<input type="date" name="challenge_date" required value="${tomorrow}"></label>
    <label style="flex:1;min-width:120px">Savollar soni<input type="number" name="count" min="1" max="100" value="10"></label></div>
    <label>Fan (bo'sh = hammasi)<select name="subject_id"><option value="">Barcha fanlar</option>${subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
    <div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Tanlash va qo'shish</button></div></form>`, (body, close) => {
    $('#gf', body).onsubmit = async (e) => {
      e.preventDefault();
      const el = e.target.elements;
      try {
        const r = await api('/admin/challenges/generate', { method: 'POST', body: { challenge_date: el.challenge_date.value, count: el.count.value, subject_id: el.subject_id.value || undefined } });
        close(); toast(`${r.added} ta savol qo'shildi`, 'ok'); go('#/admin/challenge/' + r.challenge.id); after();
      } catch (err) { toast(err.message, 'bad'); }
    };
  });
}

async function viewAdminChallenges() {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/challenges');
  const { challenges, today } = await api('/admin/challenges');
  const byId = Object.fromEntries(challenges.map((c) => [c.id, c]));
  adminLayout(`<div class="toolbar"><h2 class="grow" style="margin:0">🔥 Challenge (kunlik test)</h2>
    <button class="btn" id="genc">🎲 Avtomatik savol tanlash</button><button class="btn primary" id="newc">+ Yangi Challenge</button></div>
    <p class="muted small">Har sana uchun bitta Challenge. U talabalarda bosh sahifaning eng tepasida ko'rinadi, kuniga bir marta topshiriladi.</p>
    <div class="table-wrap"><table><tr><th>Sana</th><th>Nomi</th><th>Savollar</th><th>ZiyoCoin/javob</th><th>Topshirganlar</th><th>Holat</th><th></th></tr>
    ${challenges.map((c) => `<tr><td>${fmtShort(c.challenge_date)}${c.challenge_date === today ? ' <span class="badge ok">bugun</span>' : ''}</td><td><b>${esc(c.title)}</b></td><td>${c.question_count}</td><td>${c.coins_per_correct}</td><td>${c.attempts}</td>
      <td>${c.is_active ? '<span class="badge ok">Faol</span>' : '<span class="badge gray">Yashirin</span>'}</td>
      <td class="actions"><a class="btn small primary" href="#/admin/challenge/${c.id}">Savollar</a><button class="btn small" data-edit="${c.id}">Tahrirlash</button><button class="btn small danger" data-del="${c.id}">O'chirish</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Hali Challenge yo\'q</td></tr>'}</table></div>`, '/challenges');
  $('#newc').onclick = () => openChallengeModal(null, viewAdminChallenges);
  $('#genc').onclick = () => openGenerateModal(() => {});
  $$('[data-edit]').forEach((b) => (b.onclick = () => openChallengeModal(byId[b.dataset.edit], viewAdminChallenges)));
  $$('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox("Challenge, uning savollari va natijalari o'chiriladi (berilgan ZiyoCoinlar qoladi). Davom etasizmi?"))) return;
    try { await api('/admin/challenges/' + b.dataset.del, { method: 'DELETE' }); viewAdminChallenges(); } catch (e) { toast(e.message, 'bad'); }
  }));
}

async function viewAdminChallenge(id) {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/challenges');
  const [{ challenge: ch }, { questions }, { attempts }] = await Promise.all([api('/admin/challenges/' + id), api(`/admin/challenges/${id}/questions`), api(`/admin/challenges/${id}/attempts`)]);
  const byId = Object.fromEntries(questions.map((q) => [q.id, q]));
  const base = `/admin/challenges/${id}`;
  adminLayout(`<p><a href="#/admin/challenges">← Challenge'lar</a></p>
    <h2 style="margin:0 0 4px">🔥 ${esc(ch.title)} <span class="muted small">${fmtShort(ch.challenge_date)} · ${questions.length} ta savol · ${ch.coins_per_correct} 🪙/javob</span></h2>
    <div class="toolbar" style="margin-top:12px"><button class="btn primary" id="addq">+ Savol qo'shish</button><button class="btn" id="impq">📥 Import (Word / PDF / matn)</button></div>
    <div id="qlist">${questions.map((q, i) => `<div class="card qitem" style="margin-bottom:10px"><div><b>${i + 1}. ${esc(q.text) || '<span class="muted">(rasmli savol)</span>'}</b>${thumbs(q)}
      <ol>${q.options.map((o, j) => `<li class="${j === q.correct_index ? 'c' : ''}">${esc(o)}${(q.option_images || [])[j] ? imgTag(q.option_images[j], 'othumb') : ''}</li>`).join('')}</ol></div>
      <div class="row" style="flex:none"><button class="btn small" data-eq="${q.id}">Tahrirlash</button><button class="btn small danger" data-dq="${q.id}">O'chirish</button></div></div>`).join('') || '<div class="card muted">Savollar yo\'q. Qo\'shing yoki import qiling.</div>'}</div>
    <h3 style="margin-top:22px">Topshirganlar (${attempts.length})</h3>
    <div class="table-wrap"><table><tr><th>Talaba</th><th>Natija</th><th>Vaqt</th><th>ZiyoCoin</th><th>Sana</th></tr>
    ${attempts.map((a) => `<tr><td>${esc(a.full_name)}<div class="muted small">@${esc(a.username)}</div></td><td>${a.score}/${a.total}</td><td>${fmtDur(a.duration_sec)}</td><td>${coinsTxt(a.coins)}</td><td>${fmtDate(a.finished_at)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Hali hech kim</td></tr>'}</table></div>`, '/challenges');
  const reload = () => viewAdminChallenge(id);
  $('#addq').onclick = () => openQuestionModal(base, null, reload);
  $('#impq').onclick = () => openImportModal(base, reload);
  $$('[data-eq]').forEach((b) => (b.onclick = () => openQuestionModal(base, byId[b.dataset.eq], reload)));
  $$('[data-dq]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox("Bu savol o'chirilsinmi?"))) return;
    try { await api('/admin/questions/' + b.dataset.dq, { method: 'DELETE' }); reload(); } catch (e) { toast(e.message, 'bad'); }
  }));
}

/* ============================ ADMIN: reyting ================================ */
async function viewAdminLeaderboard(period) {
  if (!PERIOD_NAMES[period]) period = 'week';
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/leaderboard');
  const d = await api('/admin/leaderboard?period=' + period);
  adminLayout(`<h2>🏆 Reyting — liderlar</h2>
    <div class="tabs">${Object.keys(PERIOD_NAMES).map((p) => `<a href="#/admin/leaderboard/${p}" class="${p === period ? 'on' : ''}">${PERIOD_NAMES[p]}</a>`).join('')}</div>
    <p class="muted small">${d.start ? fmtShort(d.start) + ' — ' + fmtShort(d.end) : 'barcha vaqt'} · birinchi 100 ta. Sovg'a/mukofot berish uchun o'tgan hafta/oy g'oliblarini shu yerdan ko'ring.</p>
    ${lbTable(d.top, false)}`, '/leaderboard');
}

/* ============================ ADMIN: do'kon ================================= */
/** Rasmni brauzerda kichraytirib (640px, JPEG) base64 qaytaradi */
function resizeImage(file, maxSide = 640) {
  // blob: URL'lar CSP (img-src 'self' data:) tufayli bloklanadi, shuning uchun data: URL ishlatamiz
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error("Rasmni o'qib bo'lmadi"));
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
      };
      img.onerror = () => reject(new Error("Rasmni o'qib bo'lmadi"));
      img.src = String(fr.result);
    };
    fr.readAsDataURL(file);
  });
}

function openItemModal(item, after) {
  const v = { name: '', description: '', price: 50, stock: '', is_active: true, ...(item || {}) };
  let newImage = null; let removed = false;
  modal(item ? "Sovg'ani tahrirlash" : "Yangi sovg'a", `<form id="itf">
    <label>Nomi<input type="text" name="name" required maxlength="100" value="${esc(v.name)}"></label>
    <label>Tavsif (ixtiyoriy)<textarea name="description" rows="2" maxlength="500">${esc(v.description)}</textarea></label>
    <div class="row" style="align-items:flex-start"><label style="flex:1;min-width:140px">Narxi (ZiyoCoin)<input type="number" name="price" min="1" required value="${v.price}"></label>
    <label style="flex:1;min-width:140px">Omborda soni (bo'sh = cheksiz)<input type="number" name="stock" min="0" value="${v.stock ?? ''}"></label></div>
    <label>Rasm (JPG, PNG, WEBP)<input type="file" name="img" accept="image/jpeg,image/png,image/webp"></label>
    <div id="prev" style="margin-bottom:10px">${item && item.has_image ? `<img class="shop-img" style="max-width:200px" src="/api/admin/shop/image/${item.id}?v=${item.image_ver}" alt=""> <button type="button" class="btn small danger" id="rmimg">Rasmni olib tashlash</button>` : ''}</div>
    <label class="check"><input type="checkbox" name="is_active" ${v.is_active ? 'checked' : ''}> Sotuvda (talabalarga ko'rinadi)</label>
    <div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Saqlash</button></div></form>`, (body, close) => {
    const prev = $('#prev', body);
    $('input[name=img]', body).onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        newImage = await resizeImage(f); removed = false;
        prev.innerHTML = `<img class="shop-img" style="max-width:200px" src="data:image/jpeg;base64,${newImage}" alt="">`;
      } catch (err) { toast(err.message, 'bad'); e.target.value = ''; }
    };
    const rm = $('#rmimg', body);
    if (rm) rm.onclick = () => { removed = true; newImage = null; prev.innerHTML = '<span class="muted small">Rasm saqlashda olib tashlanadi</span>'; };
    $('#itf', body).onsubmit = async (e) => {
      e.preventDefault();
      const el = e.target.elements;
      const payload = { name: el.name.value, description: el.description.value, price: el.price.value, stock: el.stock.value, is_active: el.is_active.checked };
      if (newImage) payload.image = { data: newImage };
      else if (removed) payload.remove_image = true;
      try {
        await api(item ? `/admin/shop/items/${item.id}` : '/admin/shop/items', { method: item ? 'PUT' : 'POST', body: payload });
        close(); toast('Saqlandi', 'ok'); after();
      } catch (err) { toast(err.message, 'bad'); }
    };
  });
}

async function viewAdminShop() {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/shop');
  const { items } = await api('/admin/shop/items');
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  adminLayout(`<div class="toolbar"><h2 class="grow" style="margin:0">🛍 Do'kon sovg'alari</h2><button class="btn primary" id="newi">+ Yangi sovg'a</button></div>
    <div class="table-wrap"><table><tr><th></th><th>Sovg'a</th><th>Narx</th><th>Omborda</th><th>Holat</th><th></th></tr>
    ${items.map((i) => `<tr><td style="width:70px">${itemImg(i, 'thumb').replace('/api/shop/', '/api/admin/shop/')}</td><td><b>${esc(i.name)}</b><div class="muted small">${esc(i.description)}</div></td><td>${coinsTxt(i.price)}</td><td>${i.stock === null ? '∞' : i.stock}</td>
      <td>${i.is_active ? '<span class="badge ok">Sotuvda</span>' : '<span class="badge gray">Yashirin</span>'}</td>
      <td class="actions"><button class="btn small" data-edit="${i.id}">Tahrirlash</button><button class="btn small danger" data-del="${i.id}">O'chirish</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Hali sovg\'a qo\'shilmagan</td></tr>'}</table></div>`, '/shop');
  $('#newi').onclick = () => openItemModal(null, viewAdminShop);
  $$('[data-edit]').forEach((b) => (b.onclick = () => openItemModal(byId[b.dataset.edit], viewAdminShop)));
  $$('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox(`"${byId[b.dataset.del].name}" o'chirilsinmi? (Buyurtmalar tarixi saqlanadi)`))) return;
    try { await api('/admin/shop/items/' + b.dataset.del, { method: 'DELETE' }); viewAdminShop(); } catch (e) { toast(e.message, 'bad'); }
  }));
}

async function viewAdminOrders(status = '') {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/orders');
  const { orders } = await api('/admin/orders' + (status ? '?status=' + status : ''));
  adminLayout(`<div class="toolbar"><h2 class="grow" style="margin:0">📦 Buyurtmalar</h2>
    <select id="os"><option value="">Barchasi</option>${Object.entries(ORDER_STATUS).map(([k, [n]]) => `<option value="${k}" ${k === status ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="table-wrap"><table><tr><th>Kim buyurtma bergan</th><th>Telefon</th><th>Sovg'a</th><th>Narx</th><th>Holat</th><th>Sana</th><th></th></tr>
    ${orders.map((o) => `<tr><td>${esc(o.full_name)}<div class="muted small">@${esc(o.username)}</div></td><td>${o.phone ? `<a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : '—'}</td><td><b>${esc(o.item_name)}</b></td><td>${coinsTxt(o.price)}</td>
      <td><span class="badge ${ORDER_STATUS[o.status][1]}">${ORDER_STATUS[o.status][0]}</span></td><td>${fmtDate(o.created_at)}</td>
      <td class="actions">${o.status === 'cancelled' ? '' : `<select data-st="${o.id}" style="width:auto;margin:0">${Object.entries(ORDER_STATUS).map(([k, [n]]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${k === 'cancelled' ? 'Bekor qilish (ZiyoCoin qaytadi)' : n}</option>`).join('')}</select>`}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Buyurtmalar yo\'q</td></tr>'}</table></div>`, '/orders');
  $('#os').onchange = (e) => viewAdminOrders(e.target.value);
  $$('[data-st]').forEach((s) => (s.onchange = async () => {
    if (s.value === 'cancelled' && !(await confirmBox("Buyurtma bekor qilinadi, ZiyoCoin foydalanuvchiga qaytariladi va sovg'a omborga qaytadi. Davom etasizmi?", 'Ha, bekor qilish'))) { viewAdminOrders(status); return; }
    try { await api('/admin/orders/' + s.dataset.st, { method: 'PUT', body: { status: s.value } }); toast('Yangilandi', 'ok'); } catch (e) { toast(e.message, 'bad'); }
    viewAdminOrders(status);
  }));
}

/* ================================ SO'Z TOPISH =============================== */
const TILE_LETTERS = 'abdefghijklmnopqrstuvxyz';
function tokenizeWord(str) {
  const s = String(str || '').toLowerCase().replace(/[ʻʼ’‘`´]/g, "'");
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i]; const n = s[i + 1];
    if (c === 's' && n === 'h') { out.push('sh'); i++; }
    else if (c === 'c' && n === 'h') { out.push('ch'); i++; }
    else if ((c === 'o' || c === 'g') && n === "'") { out.push(c + "'"); i++; }
    else if (TILE_LETTERS.includes(c)) out.push(c);
  }
  return out;
}
const KEY_ROWS = [['q', 'e', 'r', 't', 'y', 'u', 'i', 'o', "o'", 'p'], ['a', 's', 'd', 'f', 'g', "g'", 'h', 'j', 'k', 'l'], ['ENTER', 'z', 'x', 'ch', 'v', 'b', 'n', 'm', 'sh', 'DEL']];
const KEY_LABEL = { ENTER: '↵', DEL: '⌫' };
const SQ = ['⬛', '🟨', '🟩'];

async function viewWord() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'word');
  let g = await api('/word/today');
  let cur = []; // hozir yozilayotgan katak(lar)
  let busy = false;
  const keyState = {};
  const rank = { 0: 1, 1: 2, 2: 3 };
  const markKeys = () => {
    for (const k of Object.keys(keyState)) delete keyState[k];
    g.guesses.forEach((x) => x.tiles.forEach((t, i) => { const r = x.result[i]; if (!keyState[t] || rank[r] > rank[keyState[t]] ) keyState[t] = r; }));
  };
  const finished = () => g.state !== 'playing';
  const cls = ['absent', 'present', 'correct'];

  function draw(msg) {
    markKeys();
    const rows = [];
    for (let r = 0; r < g.max_tries; r++) {
      let cells;
      if (r < g.guesses.length) cells = g.guesses[r].tiles.map((t, i) => `<div class="wt ${cls[g.guesses[r].result[i]]}" style="animation-delay:${i * 90}ms">${esc(t)}</div>`).join('');
      else if (r === g.guesses.length && !finished()) cells = Array.from({ length: g.length }, (_, i) => `<div class="wt ${cur[i] ? 'fill' : ''}">${cur[i] ? esc(cur[i]) : ''}</div>`).join('');
      else cells = Array.from({ length: g.length }, () => '<div class="wt"></div>').join('');
      rows.push(`<div class="wrow" style="grid-template-columns:repeat(${g.length},1fr)">${cells}</div>`);
    }
    const kb = KEY_ROWS.map((row) => `<div class="krow">${row.map((k) => {
      const st = keyState[k] === undefined ? '' : cls[keyState[k]];
      return `<button type="button" class="key ${st} ${k.length > 1 && k !== "o'" && k !== "g'" && k !== 'ch' && k !== 'sh' ? 'wide' : ''}" data-k="${esc(k)}">${esc(KEY_LABEL[k] || k)}</button>`;
    }).join('')}</div>`).join('');
    let end = '';
    if (finished()) {
      const won = g.state === 'won';
      const coinLine = won
        ? (g.coins > 0 ? `<div class="wcoin">+${g.coins} 🪙 qo'lga kiritdingiz!</div>`
          : g.is_premium ? '' : `<div class="wmiss">👑 Premium bo'lganingizda <b>+${g.missed_coins} 🪙</b> olgan bo'lardingiz. <a href="#/premium">Batafsil</a></div>`)
        : '';
      end = `<div class="card wend ${won ? 'won' : 'lost'}">
        <h3>${won ? `🎉 Topdingiz! ${g.attempts}/${g.max_tries}` : "😔 Bu safar bo'lmadi"}</h3>
        <p style="margin:6px 0">${won ? "Barakalla!" : "To'g'ri javob:"} <b class="wans">${esc(g.answer)}</b></p>${coinLine}
        <div class="row" style="justify-content:center;margin-top:10px"><button class="btn primary" id="wshare">📋 Natijani ulashish</button><a class="btn" href="#/">Bosh sahifa</a></div>
        <p class="muted small" style="margin:10px 0 0">Yangi so'z ertaga, soat 00:00 da.</p></div>`;
    }
    const st = g.stats; const maxd = Math.max(1, ...st.dist);
    layout(`<div class="wgame">
      <div class="toolbar"><a href="#/games" class="btn small">←</a><h1 class="grow" style="margin:0">🔤 So'z topish</h1><a href="#/math" class="btn small">⚡ Tez hisoblash</a><button class="btn small" id="whelp" type="button">❓ Qoidalar</button></div>
      <div class="wmeta"><span class="chip">📂 ${esc(g.category || 'Umumiy')}</span><span class="chip">🔠 ${g.length} ta harf</span>${st.streak ? `<span class="chip">🔥 ${st.streak} kun</span>` : ''}${g.is_premium ? `<span class="chip">👑 yutuq: 1–${g.max_coins} 🪙</span>` : '<span class="chip">🆓 Free: ZiyoCoin yo\'q</span>'}</div>
      <div class="wmsg" id="wmsg">${msg ? esc(msg) : '&nbsp;'}</div>
      <div class="wboard">${rows.join('')}</div>
      ${end}
      ${finished() ? '' : `<div class="wkb" id="wkb">${kb}</div>`}
      <div class="card wstats"><b>Statistika</b><div class="wst"><span><b>${st.played}</b>o'ynalgan</span><span><b>${st.played ? Math.round((st.won / st.played) * 100) : 0}%</b>yutuq</span><span><b>${st.streak}</b>seriya</span></div>
        ${st.dist.map((n, i) => `<div class="wdist"><i>${i + 1}</i><div><span style="width:${Math.max(n ? 8 : 0, (n / maxd) * 100)}%">${n || ''}</span></div></div>`).join('')}</div>
    </div>`, 'word');
    bind();
    if (finished() && g.state === 'won' && !draw.shown) { draw.shown = true; confetti(); }
  }

  function flash(text) { const m = $('#wmsg'); if (m) { m.textContent = text; m.classList.remove('shake'); void m.offsetWidth; m.classList.add('shake'); } }
  function shakeRow() { const rs = $$('.wrow'); const r = rs[g.guesses.length]; if (r) { r.classList.remove('shake'); void r.offsetWidth; r.classList.add('shake'); } }
  function refreshRow() {
    const r = $$('.wrow')[g.guesses.length]; if (!r) return;
    $$('.wt', r).forEach((c, i) => { c.textContent = cur[i] || ''; c.classList.toggle('fill', !!cur[i]); });
  }

  async function submit() {
    if (busy || finished()) return;
    if (cur.length !== g.length) { shakeRow(); flash(`${g.length} ta harf kiriting`); return; }
    busy = true;
    try {
      const word = cur.join('');
      const r = await api('/word/guess', { method: 'POST', body: { guess: word } });
      cur = []; g = r; state.dirty = true;
      draw(g.state === 'playing' ? '' : '');
    } catch (e) { shakeRow(); flash(e.message); }
    busy = false;
  }
  function press(k) {
    if (finished() || busy) return;
    if (k === 'ENTER') return submit();
    if (k === 'DEL') { cur.pop(); return refreshRow(); }
    if (cur.length < g.length) { cur.push(k); refreshRow(); }
  }
  function bind() {
    const kb = $('#wkb');
    if (kb) kb.onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); };
    const sh = $('#wshare');
    if (sh) sh.onclick = async () => {
      const txt = `ZiyoTest · So'z topish ${g.date}\n${g.state === 'won' ? g.attempts : 'X'}/${g.max_tries}\n\n` + g.guesses.map((x) => x.result.map((v) => SQ[v]).join('')).join('\n') + '\n\nO\'ynab ko\'ring: ' + location.origin;
      try { await navigator.clipboard.writeText(txt); toast('Nusxalandi — do\'stlaringizga yuboring!', 'ok'); }
      catch { modal('Natijani nusxalang', `<textarea readonly rows="8" style="width:100%">${esc(txt)}</textarea>`); }
    };
    $('#whelp').onclick = () => modal("So'z topish qoidalari", `<ul class="small" style="padding-left:18px;line-height:1.6;margin:0">
      <li>Kunlik so'zni <b>6 ta urinishda</b> toping. So'z 4 yoki 5 ta harfdan iborat, mavzusi tepada ko'rsatilgan.</li>
      <li><b>sh, ch, o', g'</b> — bitta harf hisoblanadi.</li>
      <li><span class="wt correct mini">A</span> to'g'ri joyda · <span class="wt present mini">A</span> so'zda bor, joyi boshqa · <span class="wt absent mini">A</span> so'zda yo'q.</li>
      <li>Har qanday so'zni kiritish mumkin (lug'at tekshirilmaydi).</li>
      <li>👑 <b>Premium:</b> yutsangiz <b>7 − urinishlar soni</b> 🪙 olasiz (1-urinish: 6 🪙 … 6-urinish: 1 🪙). Free foydalanuvchi o'ynay oladi, lekin ZiyoCoin olmaydi.</li></ul>`);
  }
  // jismoniy klaviatura
  const onKey = (e) => {
    if (!$('.wgame')) { document.removeEventListener('keydown', onKey); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,textarea,select')) return;
    if (document.querySelector('.overlay')) return;
    if (e.key === 'Enter') { e.preventDefault(); return press('ENTER'); }
    if (e.key === 'Backspace') return press('DEL');
    const k = e.key.toLowerCase();
    if (k === "'" || k === 'ʻ' || k === '’' || k === '‘' || k === '`') {
      const last = cur[cur.length - 1];
      if (last === 'o' || last === 'g') { cur[cur.length - 1] = last + "'"; refreshRow(); }
      return;
    }
    if (k === 'h' && (cur[cur.length - 1] === 's' || cur[cur.length - 1] === 'c') && cur.length) {
      cur[cur.length - 1] = cur[cur.length - 1] + 'h'; refreshRow(); return;
    }
    if (k.length === 1 && TILE_LETTERS.includes(k)) press(k);
  };
  document.addEventListener('keydown', onKey);
  draw();
}

/* ================================ TEZ HISOBLASH ============================= */
async function viewMath() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'math');
  const info = await api('/math/info');
  const boardHtml = (b) => `<div class="card" style="margin-top:14px"><b>🏆 Haftalik reyting (eng yaxshi ball)</b>
    ${b.top.length ? b.top.map((r) => `<div class="mrow ${r.me ? 'me' : ''}"><i>${r.rank}</i><span class="grow">${esc(r.full_name)}</span><b>${r.score}</b></div>`).join('') : '<p class="muted small">Hali hech kim o\'ynamagan — birinchi bo\'ling!</p>'}
    ${b.me && !b.top.some((r) => r.me) ? `<div class="mrow me"><i>${b.me.rank}</i><span class="grow">Siz</span><b>${b.me.score}</b></div>` : ''}</div>`;

  function intro() {
    const t = info.today;
    layout(`<div class="wgame">
      <div class="toolbar"><a href="#/games" class="btn small">←</a><h1 class="grow" style="margin:0">⚡ Tez hisoblash</h1><a href="#/word" class="btn small">🔤 So'z topish</a></div>
      <div class="card"><p style="margin-top:0">${info.duration} soniyada iloji boricha ko'p misol yeching. Savollar asta-sekin qiyinlashadi.</p>
        <ul class="small" style="padding-left:18px;line-height:1.6;margin:0 0 12px">
          <li>To'g'ri javob <b>+1</b>, ketma-ket 5 tadan keyin <b>+2</b> (kombo 🔥)</li>
          <li>Xato javob <b>−1</b> va kombo uziladi</li>
          <li>Klaviaturada <b>1–4</b> tugmalari ham ishlaydi</li></ul>
        <div class="chips">${t.played ? `<span class="chip">Bugungi eng yaxshi: <b>${t.best}</b></span><span class="chip">O'ynalgan: ${t.played}</span>` : '<span class="chip">Bugun hali o\'ynalmagan</span>'}</div>
        ${info.is_premium
    ? `<p class="small muted" style="margin:0 0 12px">👑 Kunning <b>birinchi</b> o'yini uchun coin: ${info.coin_table.slice().reverse().map(([m, c]) => `${m}+ ball = ${c}🪙`).join(' · ')}.${info.coin_eligible ? '' : ' Bugungi ZiyoCoin olingan — qolgan o\'yinlar reyting uchun.'}</p>`
    : '<p class="small muted" style="margin:0 0 12px">🆓 Free: o\'ynash va reytingda qatnashish mumkin, ZiyoCoin berilmaydi. <a href="#/premium">👑 Premium</a></p>'}
        <button class="btn primary" id="mgo" style="width:100%;font-size:1.1rem;padding:14px">▶ Boshlash</button></div>
      ${boardHtml(info.board)}</div>`, 'math');
    $('#mgo').onclick = start;
  }

  async function start() {
    const btn = $('#mgo'); setBusy(btn, true);
    let g;
    try { g = await api('/math/start', { method: 'POST' }); } catch (e) { toast(e.message, 'bad'); setBusy(btn, false); return; }
    const answers = []; let idx = 0; let combo = 0; let score = 0; let locked = false; let over = false;
    const t0 = performance.now(); const total = g.duration * 1000;
    const render = () => {
      const q = g.questions[idx];
      $('#mq').textContent = q.text;
      $('#mopts').innerHTML = q.options.map((o, i) => `<button type="button" class="mopt" data-i="${i}"><i>${i + 1}</i>${o}</button>`).join('');
    };
    layout(`<div class="wgame"><div class="mhead"><span class="chip" id="mscore">⭐ 0</span><span class="chip" id="mcombo"></span><span class="chip grow" style="text-align:right"><b id="mtime">${g.duration}</b> s</span></div>
      <div class="mbar"><div id="mbar"></div></div>
      <div class="card mcard"><div class="mq" id="mq"></div><div class="mopts" id="mopts"></div></div></div>`, 'math');
    render();
    const choose = (i) => {
      if (locked || over || i < 0 || i > 3) return;
      const q = g.questions[idx]; locked = true; answers.push(i);
      // mijozdagi ball faqat ko'rsatish uchun; haqiqiy ball serverda hisoblanadi (to'g'ri javob mijozda yo'q)
      const btn2 = $$('.mopt')[i]; if (btn2) btn2.classList.add('picked');
      idx++; locked = false;
      if (idx >= g.questions.length) return finish();
      render();
    };
    $('#mopts').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) choose(+b.dataset.i); };
    const onKey = (e) => { if (!$('.mcard')) { document.removeEventListener('keydown', onKey); return; } if (['1', '2', '3', '4'].includes(e.key)) choose(+e.key - 1); };
    document.addEventListener('keydown', onKey);
    clearInterval(state.timer);
    state.timer = setInterval(() => {
      const left = Math.max(0, total - (performance.now() - t0));
      const tm = $('#mtime'); if (!tm) { clearInterval(state.timer); return; }
      tm.textContent = Math.ceil(left / 1000); $('#mbar').style.width = (left / total) * 100 + '%';
      $('#mscore').textContent = `⭐ ${answers.length} ta javob`;
      if (left <= 0) finish();
    }, 100);

    async function finish() {
      if (over) return; over = true; clearInterval(state.timer);
      layout('<div class="wgame"><div class="card center">⏳ Natija hisoblanmoqda…</div></div>', 'math');
      let r;
      for (let attempt = 0; attempt < 4; attempt++) {
        try { r = await api(`/math/${g.id}/finish`, { method: 'POST', body: { answers } }); break; }
        catch (e) {
          if (/Vaqt hali tugamagan/.test(e.message)) { await new Promise((ok) => setTimeout(ok, 1500)); continue; } // soat farqi: biroz kutamiz
          toast(e.message, 'bad'); return viewMath();
        }
      }
      if (!r) { toast('Natijani yuborib bo\'lmadi', 'bad'); return viewMath(); }
      state.dirty = true;
      layout(`<div class="wgame"><div class="card wend ${r.coins ? 'won' : ''}">
        <div class="mbig" id="mbig">0</div><div class="muted">ball</div>
        ${r.new_best ? '<p class="wcoin" style="margin:6px 0">🏅 Bugungi eng yaxshi natija!</p>' : ''}
        <div class="chips" style="justify-content:center"><span class="chip">✅ ${r.correct}</span><span class="chip">❌ ${r.wrong}</span><span class="chip">🔥 kombo ${r.best_combo}</span></div>
        ${r.coins ? `<div class="wcoin">+${r.coins} 🪙 qo'lga kiritdingiz!</div>`
    : r.missed_coins ? `<div class="wmiss">👑 Premium bo'lganingizda <b>+${r.missed_coins} 🪙</b> olgan bo'lardingiz. <a href="#/premium">Batafsil</a></div>`
      : (info.is_premium && !r.coin_eligible ? '<div class="wmiss">Bugungi ZiyoCoin allaqachon olingan — bu o\'yin reyting uchun.</div>' : '')}
        <div class="row" style="justify-content:center;margin-top:12px"><button class="btn primary" id="magain">🔁 Yana o'ynash</button><a class="btn" href="#/">Bosh sahifa</a></div></div>
        ${boardHtml(r.board)}</div>`, 'math');
      countUp($('#mbig'), r.score); if (r.score >= 20) confetti();
      info.today = { played: info.today.played + 1, best: r.best_today, first_done: true }; info.coin_eligible = false; info.board = r.board;
      $('#magain').onclick = () => { intro(); };
    }
  }
  intro();
}

/* ================================== PRAVA (YHQ) ============================== */
const pz = { get() { try { return Number(localStorage.getItem('pz')) || 100; } catch { return 100; } }, set(v) { try { localStorage.setItem('pz', String(v)); } catch { /* ruxsat yo'q */ } } };

async function viewPrava() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'prava');
  const d = await api('/prava/home');
  const tile = (b) => {
    const cls = b.state === 'done' ? (b.passed ? 'ok' : 'bad') : b.state === 'playing' ? 'play' : '';
    const sub = b.state === 'done' ? `${b.wrong} xato` : b.state === 'playing' ? `${b.answered}/${b.count}` : '';
    return `<button type="button" class="btile ${cls}" data-b="${b.id}"><b>${b.number}</b><small>${sub || '&nbsp;'}</small></button>`;
  };
  const mar = d.marafon; const real = d.real;
  layout(`<div class="pwrap">
    <h1 style="margin:0 0 4px">🚗 Prava (YHQ)</h1>
    <p class="muted" style="margin:0 0 14px">Haydovchilik guvohnomasi nazariy imtihoniga tayyorlanish. Javob berishingiz bilan to'g'ri/noto'g'ri ko'rsatiladi.</p>
    ${d.total_questions ? '' : '<div class="card muted">Hozircha savollar qo\'shilmagan. Tez orada!</div>'}
    <div class="grid pmodes">
      <div class="card pmode"><div class="gic">🎯</div><div class="grow"><h3 style="margin:0">Real imtihon</h3>
        <p class="muted small" style="margin:2px 0 8px">${real.count} ta aralash savol · ${real.minutes} daqiqa · ko'pi bilan ${real.max_wrong} ta xato</p>
        ${real.last.length ? `<div class="chips" style="margin-bottom:8px">${real.last.map((x) => `<span class="chip ${x.passed ? 'okc' : 'badc'}" title="${fmtShort(x.at)}">${x.passed ? '✅' : '❌'} ${x.wrong} xato</span>`).join('')}</div>` : ''}
        <button class="btn primary" id="preal" ${real.can_start ? '' : 'disabled'}>${real.open_id ? 'Davom ettirish' : 'Boshlash'}</button></div></div>
      <div class="card pmode"><div class="gic">🏃</div><div class="grow"><h3 style="margin:0">Marafon</h3>
        <p class="muted small" style="margin:2px 0 8px">Barcha ${d.total_questions} ta savol ketma-ket${mar ? ` · ${mar.answered}/${mar.total} yechilgan, ${mar.wrong} xato` : ''}</p>
        ${mar ? `<div class="mbar" style="margin-bottom:8px"><div style="width:${Math.round(mar.answered * 100 / mar.total)}%"></div></div>` : ''}
        <div class="row"><button class="btn primary" id="pmar" ${d.total_questions ? '' : 'disabled'}>${mar ? 'Davom ettirish' : 'Boshlash'}</button>${mar ? '<button class="btn" id="pmar2">Boshidan</button>' : ''}</div></div></div>
    </div>
    <h2>📚 Biletlar</h2>
    <div class="blegend small muted"><span class="chip okc">≤${real.max_wrong} xato</span> <span class="chip badc">ko'p xato</span> <span class="chip playc">davom etmoqda</span></div>
    <div class="bgrid">${d.biletlar.map(tile).join('') || '<div class="muted">Biletlar hali yo\'q</div>'}</div></div>`, 'prava');
  const start = async (body) => { try { const r = await api('/prava/start', { method: 'POST', body }); go('#/prava/play/' + r.id); } catch (e) { toast(e.message, 'bad'); } };
  $('#preal').onclick = () => start({ mode: 'real' });
  $('#pmar').onclick = () => start({ mode: 'marafon' });
  const m2 = $('#pmar2'); if (m2) m2.onclick = async () => { if (await confirmBox("Marafon boshidan boshlansinmi? Hozirgi natijangiz o'chadi.")) start({ mode: 'marafon', restart: true }); };
  $$('.btile').forEach((b) => (b.onclick = () => {
    const t = d.biletlar.find((x) => x.id === b.dataset.b);
    if (t.state === 'new') return start({ mode: 'bilet', test_id: t.id });
    modal(`Bilet ${t.number}`, `<p class="muted">${t.state === 'playing' ? `Yechilgan: ${t.answered}/${t.count}` : `Oxirgi natija: ${t.wrong} xato — ${t.passed ? "o'tdi ✅" : "o'tmadi ❌"}`}</p>
      <div class="modal-actions" style="flex-wrap:wrap"><button class="btn" data-close>Yopish</button>
      <button class="btn" id="bre">🔁 Boshidan boshlash</button><button class="btn primary" id="bgo">${t.state === 'playing' ? 'Davom ettirish' : "Natijani ko'rish"}</button></div>`, (body, close) => {
      $('#bgo', body).onclick = () => { close(); if (t.state === 'done') go('#/prava/play/' + t.session_id); else start({ mode: 'bilet', test_id: t.id }); };
      $('#bre', body).onclick = () => { close(); start({ mode: 'bilet', test_id: t.id, restart: true }); };
    });
  }));
}

async function viewPravaPlay(id) {
  layout('<p class="muted">Yuklanmoqda…</p>', 'prava');
  const g = await api('/prava/' + id);
  const qs = []; // indeks -> savol
  g.questions.forEach((q, i) => { qs[g.offset + i] = q; });
  const S = { idx: g.start, answered: g.answered, wrong: g.wrong, status: g.status, passed: g.passed, errors: g.errors, unanswered: g.unanswered, remaining: g.remaining_sec, busy: false };
  const total = g.total; const isMar = g.mode === 'marafon';
  const LBL = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6'];
  let result = g.status === 'finished'; // natija oynasi ko'rsatilsinmi
  clearInterval(state.timer);

  async function ensure(i) {
    if (qs[i]) return true;
    const off = Math.floor(i / g.page_size) * g.page_size;
    try { const r = await api(`/prava/${id}/questions?offset=${off}`); r.questions.forEach((q, k) => { qs[off + k] = q; }); } catch (e) { toast(e.message, 'bad'); return false; }
    return !!qs[i];
  }
  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  function draw() {
    const q = qs[S.idx];
    if (result) return drawResult();
    const scale = pz.get();
    const winStart = Math.floor(S.idx / 20) * 20; const winEnd = Math.min(total, winStart + 20);
    const grid = [];
    for (let i = winStart; i < winEnd; i++) {
      const x = qs[i]; const c = x && x.done ? (x.done.ok ? 'ok' : 'bad') : '';
      grid.push(`<button type="button" class="pg ${c} ${i === S.idx ? 'cur' : ''}" data-i="${i}">${i + 1}</button>`);
    }
    const done = q && q.done;
    const opts = q ? q.options.map((o, j) => {
      let c = '';
      if (done) { if (j === done.correct) c = 'right'; else if (j === done.your) c = 'wrong'; else c = 'dim'; }
      return `<button type="button" class="popt ${c}" data-j="${j}" ${done ? 'disabled' : ''}><span class="pl">${LBL[j]}</span><span class="pt">${esc(o)}${imgTag((q.option_images || [])[j], 'oimg')}</span>${done && j === done.correct ? '<span class="pm">✓</span>' : done && j === done.your ? '<span class="pm">✕</span>' : ''}</button>`;
    }).join('') : '<p class="muted">Yuklanmoqda…</p>';
    const label = isMar ? `Marafon · ${S.idx + 1}/${total}` : `${esc(g.title)} · ${S.idx + 1}/${total}`;
    layout(`<div class="pplay" style="--pz:${scale}%">
      <div class="pbar"><a class="btn small" href="#/prava">← Chiqish</a>
        <div class="pzoom"><button class="btn small" id="pzm">A−</button><b>${scale}%</b><button class="btn small" id="pzp">A+</button></div>
        <div class="pinfo grow"><b>${label}</b> · <span class="badc2">✕ ${S.wrong}</span>${S.remaining !== null ? ` · <span id="ptime" class="ptime">⏱ ${fmt(S.remaining)}</span>` : ''}</div>
        ${S.remaining !== null ? '<button class="btn small danger" id="pfin">Yakunlash</button>' : ''}</div>
      <div class="pgrid">${grid.join('')}</div>
      ${q ? `<h2 class="pq">${esc(q.text)}</h2>` : ''}
      <div class="pcols"><div class="pimg">${q && q.image ? imgTag(q.image, 'pbig') : '<div class="pplace"><img src="/logo.png" alt=""><span>Imtihonni birinchi urinishda topshirishingizga ishonamiz</span></div>'}</div>
        <div class="popts">${opts}
          ${done && done.explanation ? `<div class="expl">💡 ${esc(done.explanation)}</div>` : ''}
          <div class="row pnav"><button class="btn" id="pprev" ${S.idx === 0 ? 'disabled' : ''}>← Oldingi</button><button class="btn ${done ? 'primary' : ''}" id="pnext" ${S.idx >= total - 1 ? 'disabled' : ''}>Keyingi →</button></div></div></div></div>`, 'prava');
    bind();
  }

  function drawResult() {
    const ok = S.passed;
    const q = (n) => n;
    layout(`<div class="pwrap"><div class="card wend ${isMar ? '' : ok ? 'won' : 'lost'}">
      <h2 style="margin:0 0 6px">${isMar ? '🏁 Marafon yakunlandi' : ok ? "🎉 Imtihondan o'tdingiz!" : "😔 Bu safar o'tmadi"}</h2>
      <div class="mbig">${S.answered - S.wrong}<small style="font-size:1.2rem;color:var(--muted)"> / ${total}</small></div><div class="muted">to'g'ri javob</div>
      <div class="chips" style="justify-content:center;margin:10px 0"><span class="chip">✅ ${S.answered - S.wrong}</span><span class="chip">❌ ${S.wrong}</span>${S.unanswered ? `<span class="chip">⏳ javobsiz ${S.unanswered}</span>` : ''}</div>
      ${!isMar ? `<p class="muted small">O'tish uchun ko'pi bilan ${g.max_wrong} ta xato bo'lishi kerak (siznikida: ${S.errors}).</p>` : ''}
      <div class="row" style="justify-content:center;margin-top:12px"><button class="btn primary" id="prev2">Savollarni ko'rish</button><a class="btn" href="#/prava">Prava bosh sahifa</a></div></div></div>`, 'prava');
    $('#prev2').onclick = () => { result = false; S.idx = 0; ensure(0).then(draw); };
  }

  async function goTo(i) {
    if (i < 0 || i >= total) return;
    S.idx = i;
    if (!(await ensure(i))) return;
    // keyingi sahifani oldindan yuklash (marafon)
    if (isMar) ensure(Math.min(total - 1, i + 5));
    draw();
  }

  async function answer(j) {
    const q = qs[S.idx];
    if (!q || q.done || S.busy || S.status !== 'playing') return;
    S.busy = true;
    try {
      const r = await api(`/prava/${id}/answer`, { method: 'POST', body: { question_id: q.id, index: j } });
      q.done = r.done; S.answered = r.answered; S.wrong = r.wrong; S.status = r.status; S.passed = r.passed; S.errors = r.errors; S.unanswered = r.unanswered;
      if (r.remaining_sec !== null) S.remaining = r.remaining_sec;
      state.dirty = true;
      draw();
      if (r.status === 'finished') { setTimeout(() => { result = true; draw(); }, 900); }
      else if (r.done.ok && S.idx < total - 1) { const at = S.idx; setTimeout(() => { if (S.idx === at && !result) goTo(at + 1); }, 700); } // to'g'ri bo'lsa avtomatik keyingisi
    } catch (e) {
      if (/Vaqt tugadi/.test(e.message)) { toast('Vaqt tugadi', 'bad'); return reloadAfterFinish(); }
      toast(e.message, 'bad');
    }
    S.busy = false;
  }

  async function reloadAfterFinish() {
    const f = await api(`/prava/${id}`);
    Object.assign(S, { status: f.status, passed: f.passed, errors: f.errors, unanswered: f.unanswered, answered: f.answered, wrong: f.wrong, remaining: null });
    result = true; S.busy = false; draw();
  }

  function bind() {
    $$('.pg').forEach((b) => (b.onclick = () => goTo(Number(b.dataset.i))));
    $$('.popt').forEach((b) => (b.onclick = (e) => { if (e.target.closest('[data-zoom]')) return; answer(Number(b.dataset.j)); }));
    $('#pprev').onclick = () => goTo(S.idx - 1);
    $('#pnext').onclick = () => goTo(S.idx + 1);
    $('#pzm').onclick = () => { pz.set(Math.max(80, pz.get() - 10)); draw(); };
    $('#pzp').onclick = () => { pz.set(Math.min(150, pz.get() + 10)); draw(); };
    const f = $('#pfin');
    if (f) f.onclick = async () => { if (await confirmBox('Imtihonni yakunlaysizmi? Javobsiz savollar xato hisoblanadi.')) { try { await api(`/prava/${id}/finish`, { method: 'POST' }); reloadAfterFinish(); } catch (e) { toast(e.message, 'bad'); } } };
  }

  // klaviatura: F1–F4 / 1–4 — variant, ←/→ — savollar
  const onKey = (e) => {
    if (!$('.pplay')) { document.removeEventListener('keydown', onKey); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.overlay')) return;
    const m = /^F([1-6])$/.exec(e.key) || /^([1-6])$/.exec(e.key);
    if (m) { e.preventDefault(); return answer(Number(m[1]) - 1); }
    if (e.key === 'ArrowRight') goTo(S.idx + 1); else if (e.key === 'ArrowLeft') goTo(S.idx - 1);
  };
  document.addEventListener('keydown', onKey);

  if (S.remaining !== null && S.status === 'playing') {
    const t0 = performance.now(); const base = S.remaining;
    state.timer = setInterval(() => {
      const left = Math.max(0, base - Math.floor((performance.now() - t0) / 1000));
      S.remaining = left;
      const el = $('#ptime'); if (el) el.textContent = '⏱ ' + fmt(left);
      if (left <= 0) { clearInterval(state.timer); reloadAfterFinish(); }
    }, 500);
  }
  draw();
}

/* ============================ ADMIN: Prava biletlari ======================== */
async function viewAdminPrava() {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/prava');
  const d = await api('/admin/prava');
  adminLayout(`<div class="toolbar"><h2 class="grow" style="margin:0">🚗 Prava biletlari (${d.biletlar.length} ta bilet · ${d.total_questions} ta savol)</h2>
      <button class="btn primary" id="pall" type="button">65 ta bilet yaratish</button><button class="btn" id="pone" type="button">+ Bilet qo'shish</button></div>
    <p class="muted small">Har bir biletda 20 ta savol bo'lishi kerak. Bilet ustiga bosing — savollarni qo'shish, tahrirlash va <b>import (Word / PDF / matn)</b> ochiladi, savolga rasm ham qo'yiladi. Savolsiz biletlar talabalarga ko'rinmaydi. Marafon — barcha biletlardagi savollar, Real imtihon — ulardan tasodifiy ${d.real.count} ta (${d.real.minutes} daqiqa, ko'pi bilan ${d.real.max_wrong} xato).</p>
    <div class="table-wrap"><table><tr><th>Bilet</th><th>Savollar</th><th></th></tr>
    ${d.biletlar.map((b) => `<tr><td><b>${esc(b.name)}</b></td><td>${b.count}${b.count !== 20 ? ` <span class="badge ${b.count ? 'gray' : 'bad'}">${b.count ? '20 ta emas' : "bo'sh"}</span>` : ' <span class="badge ok">20/20</span>'}</td>
      <td class="actions"><a class="btn small primary" href="#/admin/test/${b.id}">Savollar</a></td></tr>`).join('') || '<tr><td colspan="3" class="muted">Hali bilet yo\'q. «65 ta bilet yaratish» ni bosing.</td></tr>'}</table></div>`, '/prava');
  const mk = async (from, to) => { try { const r = await api('/admin/prava/biletlar', { method: 'POST', body: { from, to } }); toast(`Yaratildi: ${r.added} ta`, 'ok'); viewAdminPrava(); } catch (e) { toast(e.message, 'bad'); } };
  $('#pall').onclick = () => mk(1, 65);
  $('#pone').onclick = () => { const next = Math.max(0, ...d.biletlar.map((b) => b.number || 0)) + 1; mk(next, next); };
}

/* ============================ ADMIN: so'zlar ro'yxati ======================= */
async function viewAdminWords(q = '') {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/words');
  const d = await api('/admin/words' + (q ? '?q=' + encodeURIComponent(q) : ''));
  adminLayout(`<div class="toolbar"><h2 class="grow" style="margin:0">🔤 So'z topish — so'zlar (${d.active}/${d.total} faol)</h2>
      <button class="btn primary" id="wadd" type="button">+ So'z qo'shish</button><button class="btn" id="wbulk" type="button">📋 Ko'p so'z qo'shish</button></div>
    <p class="muted small">So'zlar 4–5 ta harfdan iborat bo'lishi kerak (<b>sh, ch, o', g'</b> bitta harf). Kunlik so'z faol so'zlardan avtomatik tanlanadi; yaqinda ishlatilgan so'zlar qayta tushmaydi.</p>
    <div class="toolbar"><input id="wq" placeholder="Qidirish: so'z yoki kategoriya" value="${esc(q)}" style="max-width:320px;margin:0"></div>
    <div class="table-wrap"><table><tr><th>So'z</th><th>Harf</th><th>Kategoriya</th><th>Faol</th><th></th></tr>
    ${d.words.map((w) => `<tr><td><b>${esc(w.word)}</b></td><td>${w.tiles}</td><td>${esc(w.category)}</td>
      <td><input type="checkbox" data-act="${w.id}" ${w.is_active ? 'checked' : ''} style="width:auto;margin:0"></td>
      <td class="actions"><button class="btn small danger" data-del="${w.id}" type="button">🗑</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">So\'z yo\'q</td></tr>'}</table></div>`, '/words');
  let tm; $('#wq').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { const v = e.target.value; viewAdminWords(v).then(() => { const i = $('#wq'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }); }, 400); };
  $('#wadd').onclick = () => modal("So'z qo'shish", `<form id="wf"><label>So'z<input name="word" required maxlength="12" autocomplete="off"></label>
    <label>Kategoriya<input name="category" maxlength="40" placeholder="Masalan: Hayvon"></label><button class="btn primary">Qo'shish</button></form>`, (m, close) => {
    $('#wf', m).onsubmit = async (e) => { e.preventDefault(); try { await api('/admin/words', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); close(); toast("Qo'shildi", 'ok'); viewAdminWords(q); } catch (er) { toast(er.message, 'bad'); } };
  });
  $('#wbulk').onclick = () => modal("Ko'p so'z qo'shish", `<form id="wf2"><p class="small muted">Har qatorga: <code>so'z</code> yoki <code>so'z - kategoriya</code>. Bir qatorda bir nechta so'zni bo'sh joy/vergul bilan ajratish mumkin.</p>
    <label>So'zlar<textarea name="text" rows="9" required placeholder="olma\nbo'ri - Hayvon\nqovun sabzi - Oziq-ovqat"></textarea></label>
    <label>Kategoriyasiz so'zlar uchun kategoriya<input name="category" maxlength="40"></label><button class="btn primary">Qo'shish</button></form>`, (m, close) => {
    $('#wf2', m).onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/admin/words/bulk', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); close(); toast(`Qo'shildi: ${r.added} · mavjud: ${r.skipped} · yaroqsiz: ${r.invalid}`, 'ok'); viewAdminWords(q); } catch (er) { toast(er.message, 'bad'); } };
  }, true);
  $$('[data-act]').forEach((c) => (c.onchange = async () => { try { await api('/admin/words/' + c.dataset.act, { method: 'PUT', body: { is_active: c.checked } }); } catch (e) { toast(e.message, 'bad'); c.checked = !c.checked; } }));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (!(await confirmBox("So'z o'chirilsinmi?"))) return; try { await api('/admin/words/' + b.dataset.del, { method: 'DELETE' }); viewAdminWords(q); } catch (e) { toast(e.message, 'bad'); } }));
}

/* ============================= BILDIRISHNOMALAR ============================= */
async function viewNotifications() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'profile');
  const d = await api('/notifications');
  layout(`<h1>🔔 Bildirishnomalar</h1>${d.notifications.length ? d.notifications.map((n) => `<${n.link ? 'a href="' + esc(n.link) + '"' : 'div'} class="card notif ${n.is_read ? '' : 'unread'}"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}<small>${fmtDate(n.created_at)}</small></${n.link ? 'a' : 'div'}>`).join('') : '<div class="card muted">Hozircha bildirishnoma yo\'q.</div>'}`, 'profile');
  if (d.unread) { try { await api('/notifications/read', { method: 'POST' }); state.user.unread = 0; const dot = $('#belldot'); if (dot) dot.remove(); } catch { /* keyingi safar */ } }
}

// har daqiqada yangi bildirishnomalar sonini yangilaymiz (sahifani qayta chizmasdan)
setInterval(async () => {
  if (!state.user || document.hidden) return;
  try {
    const { unread } = await api('/notifications/count');
    state.user.unread = unread;
    const bell = $('.bell');
    if (!bell) return;
    let dot = $('#belldot');
    if (!unread) { if (dot) dot.remove(); return; }
    if (!dot) { dot = document.createElement('span'); dot.className = 'dot'; dot.id = 'belldot'; bell.appendChild(dot); }
    dot.textContent = unread > 9 ? '9+' : unread;
  } catch { /* tarmoq xatosi — keyingi safar */ }
}, 60000);

/* ================================== PREMIUM ================================= */
const fmtMoney = (n) => Number(n || 0).toLocaleString('ru-RU') + " so'm";
const fmtDay = (d) => (d ? fmtDate(d).slice(0, 10) : '—');
const PAY_STATUS = { pending: ['Kutilmoqda', 'gray'], approved: ['Tasdiqlandi', 'ok'], rejected: ['Rad etildi', 'bad'] };

async function viewPremium() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'premium');
  const d = await api('/premium');
  const s = d.settings;
  state.user.is_premium = d.is_premium; state.user.premium_until = d.premium_until;
  const msg = encodeURIComponent(`Assalomu alaykum! Premium uchun to'lov qildim. Login: ${state.user.username}. Chek/skrinshot ilova qilindi.`);
  const tg = s.telegram_url ? `${s.telegram_url}?text=${msg}` : '';
  const status = d.is_premium
    ? `<div class="card premium-on">👑 <b>Premium faol</b> — ${fmtDay(d.premium_until)} gacha. Testlardan ZiyoCoin olasiz!</div>`
    : '<div class="card premium-off">Hozir <b>Free</b> tarifdasiz: testlarda ZiyoCoin berilmaydi. Premium bilan har testning birinchi urinishida to\'g\'ri javoblar uchun ZiyoCoin yig\'asiz.</div>';
  layout(`<h1>👑 Premium</h1>${status}
    <div class="card" style="margin-top:14px">
      <h3>Oylik obuna: ${fmtMoney(s.price)} <span class="muted small">/ ${s.days} kun</span></h3>
      <table class="cmp"><tr><th></th><th>Free</th><th class="vip">👑 Premium</th></tr>
        <tr><td>Barcha testlarni yechish</td><td>✅</td><td class="vip">✅</td></tr>
        <tr><td>Kunlik 🔥 Challenge (ZiyoCoin bilan)</td><td>✅</td><td class="vip">✅</td></tr>
        <tr><td>Testlardan 🪙 ZiyoCoin yig'ish</td><td>❌</td><td class="vip">✅</td></tr>
        <tr><td>Reytingda tez ko'tarilish</td><td>❌</td><td class="vip">✅</td></tr>
        <tr><td>Do'kondan sovg'alar olish</td><td>Challenge coini bilan</td><td class="vip">✅ ko'proq ZiyoCoin</td></tr></table>
      <h3 style="margin-top:18px">To'lov tartibi</h3>
      <ol class="plan">
        <li>${s.card ? `Kartaga <b>${fmtMoney(s.price)}</b> o'tkazing: <b class="copy" data-copy="${esc(s.card.replace(/\s/g, ''))}">${esc(s.card)}</b>${s.card_owner ? ` (${esc(s.card_owner)})` : ''}` : "To'lov rekvizitlari hali kiritilmagan — admin bilan bog'laning."}</li>
        <li>Chek yoki skrinshotni Telegram orqali yuboring${s.telegram ? `: <b>@${esc(s.telegram)}</b>` : ''} (xabarda loginingizni yozing: <b>${esc(state.user.username)}</b>).</li>
        <li>Pastdagi "To'lov qildim" tugmasini bosing. Admin tekshirib, Premium'ni yoqadi.</li>
      </ol>
      ${s.note ? `<p class="muted small">${esc(s.note)}</p>` : ''}
      <div class="row">
        ${tg ? `<a class="btn primary" href="${esc(tg)}" target="_blank" rel="noopener">📨 Telegramga yuborish</a>` : ''}
        ${d.pending ? '<span class="badge gray">⏳ So\'rovingiz admin ko\'rib chiqishini kutmoqda</span>' : '<button class="btn" id="paid">✅ To\'lov qildim</button>'}
      </div>
    </div>
    ${d.history.length ? `<h3 style="margin-top:22px">So'rovlarim</h3><div class="table-wrap"><table style="min-width:0"><tr><th>Sana</th><th>Summa</th><th>Muddat</th><th>Holat</th></tr>
      ${d.history.map((h) => `<tr><td>${fmtDate(h.created_at)}</td><td>${h.amount ? fmtMoney(h.amount) : '—'}</td><td>${h.days} kun</td><td><span class="badge ${PAY_STATUS[h.status][1]}">${PAY_STATUS[h.status][0]}</span></td></tr>`).join('')}</table></div>` : ''}`, 'premium');
  const paid = $('#paid');
  if (paid) paid.onclick = async () => {
    setBusy(paid, true);
    try { await api('/premium/request', { method: 'POST' }); toast("So'rov yuborildi. Chekni Telegramga yuborishni unutmang!", 'ok'); viewPremium(); } catch (e) { toast(e.message, 'bad'); setBusy(paid, false); }
  };
  $$('[data-copy]').forEach((el) => (el.onclick = () => { try { navigator.clipboard.writeText(el.dataset.copy); toast('Karta raqami nusxalandi', 'ok'); } catch { /* ruxsat yo'q */ } }));
}

/* ============================ ADMIN: Premium ================================ */
async function viewAdminPremium(status = 'pending') {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/premium');
  const [{ settings: s }, { requests }, { users }] = await Promise.all([api('/admin/premium/settings'), api('/admin/premium/requests' + (status ? '?status=' + status : '')), api('/admin/users')]);
  const prem = users.filter((u) => u.premium_until && new Date(u.premium_until) > new Date());
  adminLayout(`<h2>👑 Premium</h2>
    <div class="card" style="margin-bottom:18px"><h3>Sozlamalar</h3>
    <form id="pf2"><div class="row" style="align-items:flex-start">
      <label style="flex:1;min-width:150px">Oylik narx (so'm)<input type="number" name="premium_price" min="0" required value="${esc(s.premium_price)}"></label>
      <label style="flex:1;min-width:150px">Muddat (kun)<input type="number" name="premium_days" min="1" max="3650" required value="${esc(s.premium_days)}"></label></div>
    <div class="row" style="align-items:flex-start">
      <label style="flex:1;min-width:200px">Karta raqami<input type="text" name="premium_card" maxlength="60" value="${esc(s.premium_card)}" placeholder="8600 0000 0000 0000"></label>
      <label style="flex:1;min-width:200px">Karta egasi<input type="text" name="premium_card_owner" maxlength="80" value="${esc(s.premium_card_owner)}"></label></div>
    <label>Telegram (chek yuboriladigan username)<input type="text" name="premium_telegram" maxlength="60" value="${esc(s.premium_telegram ? '@' + s.premium_telegram : '')}" placeholder="@admin_username"></label>
    <label>Izoh (talabaga ko'rsatiladi)<textarea name="premium_note" rows="2" maxlength="500">${esc(s.premium_note)}</textarea></label>
    <button class="btn primary">Saqlash</button></form></div>
    <div class="toolbar"><h3 class="grow" style="margin:0">To'lov so'rovlari</h3>
      <select id="ps"><option value="">Barchasi</option>${Object.entries(PAY_STATUS).map(([k, [n]]) => `<option value="${k}" ${k === status ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="table-wrap"><table><tr><th>Foydalanuvchi</th><th>Summa</th><th>Muddat</th><th>Holat</th><th>Sana</th><th></th></tr>
    ${requests.map((r) => `<tr><td>${esc(r.full_name)}<div class="muted small">@${esc(r.username)}</div></td><td>${r.amount ? fmtMoney(r.amount) : esc(r.note) || '—'}</td><td>${r.days} kun</td>
      <td><span class="badge ${PAY_STATUS[r.status][1]}">${PAY_STATUS[r.status][0]}</span></td><td>${fmtDate(r.created_at)}</td>
      <td class="actions">${r.status === 'pending' ? `<button class="btn small primary" data-ok="${r.id}">Tasdiqlash</button><button class="btn small danger" data-no="${r.id}">Rad etish</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">So\'rovlar yo\'q</td></tr>'}</table></div>
    <h3 style="margin-top:24px">Premium foydalanuvchilar (${prem.length})</h3>
    <div class="table-wrap"><table><tr><th>Foydalanuvchi</th><th>Tugash sanasi</th><th></th></tr>
    ${prem.map((u) => `<tr><td>${esc(u.full_name)} <span class="muted small">@${esc(u.username)}</span></td><td>${fmtDay(u.premium_until)}</td><td class="actions"><button class="btn small" data-addp="${u.id}" data-name="${esc(u.full_name)}">Muddat berish</button></td></tr>`).join('') || '<tr><td colspan="3" class="muted">Hozircha yo\'q</td></tr>'}</table></div>
    <p class="muted small">Istalgan foydalanuvchiga qo'lda Premium berish: Foydalanuvchilar → 👑 tugmasi.</p>`, '/premium');
  $('#pf2').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/admin/premium/settings', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('Saqlandi', 'ok'); viewAdminPremium(status); } catch (err) { toast(err.message, 'bad'); }
  };
  $('#ps').onchange = (e) => viewAdminPremium(e.target.value);
  const act = (id, st) => async () => {
    try { await api('/admin/premium/requests/' + id, { method: 'PUT', body: { status: st } }); toast(st === 'approved' ? 'Premium yoqildi 👑' : 'Rad etildi', 'ok'); } catch (e) { toast(e.message, 'bad'); }
    viewAdminPremium(status);
  };
  $$('[data-ok]').forEach((b) => (b.onclick = act(b.dataset.ok, 'approved')));
  $$('[data-no]').forEach((b) => (b.onclick = act(b.dataset.no, 'rejected')));
  $$('[data-addp]').forEach((b) => (b.onclick = () => openPremiumGrant(b.dataset.addp, b.dataset.name, () => viewAdminPremium(status))));
}

function openPremiumGrant(userId, name, after) {
  modal('Premium: ' + name, `<form id="gf2"><p class="muted small">Kunlar mavjud muddat ustiga qo'shiladi. 0 yozsangiz Premium o'chiriladi.</p>
    <label>Kunlar soni<input type="number" name="days" min="0" max="3650" value="30" required></label>
    <div class="modal-actions"><button type="button" class="btn" data-close>Bekor qilish</button><button class="btn primary">Saqlash</button></div></form>`, (body, close) => {
    $('#gf2', body).onsubmit = async (e) => {
      e.preventDefault();
      try { await api(`/admin/users/${userId}/premium`, { method: 'POST', body: { days: e.target.elements.days.value } }); close(); toast('Saqlandi', 'ok'); after(); } catch (err) { toast(err.message, 'bad'); }
    };
  });
}

/* ================================== router ================================== */
async function route() {
  clearInterval(state.timer);
  window.onbeforeunload = null;
  if (!state.checked) {
    try { state.user = (await api('/auth/me')).user; state.meAt = Date.now(); } catch { state.user = null; }
    state.checked = true;
  } else if (state.user && (state.dirty || Date.now() - state.meAt > 15000)) {
    try { state.user = (await api('/auth/me')).user; state.meAt = Date.now(); state.dirty = false; } catch { /* keyingi so'rovda aniqlanadi */ }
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
    if (p[0] === 'challenge') return await viewChallenge();
    if (p[0] === 'challenge-play') return await viewTest(null, 'challenge');
    if (p[0] === 'challenge-result' && p[1]) return await viewResult(p[1], 'challenge');
    if (p[0] === 'leaderboard') return await viewLeaderboard(p[1]);
    if (p[0] === 'games') return viewGames();
    if (p[0] === 'word') return await viewWord();
    if (p[0] === 'math') return await viewMath();
    if (p[0] === 'wheel') return await viewWheel();
    if (p[0] === 'xo') return p[1] === 'bot' ? viewXoBot() : p[1] ? await viewXo(p[1].toUpperCase()) : await viewXoHome();
    if (p[0] === 'duel') return p[1] ? await viewDuel(p[1].toUpperCase()) : await viewDuelHome();
    if (p[0] === 'tournament') return p[1] === 'play' ? await viewTournamentPlay(p[2]) : await viewTournament();
    if (p[0] === 'prava') return p[1] === 'play' ? await viewPravaPlay(p[2]) : await viewPrava();
    if (p[0] === 'shop') return await viewShop();
    if (p[0] === 'premium') return await viewPremium();
    if (p[0] === 'notifications') return await viewNotifications();
    if (p[0] === 'history') return await viewHistory();
    if (p[0] === 'profile') return viewProfile();
    if (isAdminRoute) {
      if (!p[1]) return await viewAdminHome();
      if (p[1] === 'subjects') return await viewAdminSubjects();
      if (p[1] === 'subject' && p[2]) return await viewAdminSubject(p[2]);
      if (p[1] === 'test' && p[2]) return await viewAdminTest(p[2]);
      if (p[1] === 'results') return await viewAdminResults();
      if (p[1] === 'users') return await viewAdminUsers();
      if (p[1] === 'challenges') return await viewAdminChallenges();
      if (p[1] === 'challenge' && p[2]) return await viewAdminChallenge(p[2]);
      if (p[1] === 'leaderboard') return await viewAdminLeaderboard(p[2]);
      if (p[1] === 'words') return await viewAdminWords();
      if (p[1] === 'tournaments') return await viewAdminTournaments();
      if (p[1] === 'prava') return await viewAdminPrava();
      if (p[1] === 'shop') return await viewAdminShop();
      if (p[1] === 'orders') return await viewAdminOrders();
      if (p[1] === 'premium') return await viewAdminPremium();
    }
    return go('#/');
  } catch (e) {
    if (state.user) layout(`<div class="card error">${esc(e.message)}</div><p><a href="#/">← Bosh sahifa</a></p>`, '');
  }
}

/* ============ Omad g'ildiragi · Duel · Haftalik turnir ============ */
async function viewWheel() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'games');
  const w = await api('/wheel');
  const n = w.slots.length; const seg = 360 / n;
  const colors = ['#94a3b8', '#22c55e', '#3b82f6', '#94a3b8', '#a855f7', '#f59e0b', '#ef4444', '#eab308'];
  const grad = colors.map((c, i) => `${c} ${i * seg}deg ${(i + 1) * seg}deg`).join(',');
  const labels = w.slots.map((s, i) => `<span class="wlabel" style="transform:rotate(${i * seg + seg / 2}deg) translateY(calc(var(--s) * -0.34))"><b${(i * seg + seg / 2) > 90 && (i * seg + seg / 2) < 270 ? ' style="transform:translate(-50%,-50%) rotate(180deg)"' : ''}>${esc(s.label)}</b></span>`).join('');
  layout(`<div class="wgame"><div class="toolbar"><a href="#/games" class="btn small">←</a><h1 class="grow" style="margin:0">🎡 Omad g'ildiragi</h1></div>
    <div class="card wcard">
      <div class="wheel-wrap"><div class="wpointer"></div><div class="wring"><div class="wheel" id="wheel" style="background:conic-gradient(${grad})">${labels}</div><div class="whub">GO</div></div></div>
      <div id="wres" class="wres"></div>
      <button class="btn primary wbtn" id="wspin" ${w.spun ? 'disabled' : ''}>${w.spun ? 'Bugun aylantirdingiz ✔' : '🎡 Aylantirish'}</button>
      <p class="muted small wnote">Kuniga 1 marta bepul. ${w.is_premium ? '👑 Tanga yutuqlari hisobingizga qo\'shiladi (o\'yinlar oylik limiti ichida).' : '🆓 Free: tanga berilmaydi, lekin <b>👑 1 kun Premium</b> yutug\'i hamma uchun. <a href="#/premium">Premium</a>'}</p>
    </div></div>`, 'games');
  if (w.spun) $('#wres').textContent = 'Ertaga yana urinib ko\'ring!';
  $('#wspin').onclick = async () => {
    const btn = $('#wspin'); setBusy(btn, true);
    let r; try { r = await api('/wheel/spin', { method: 'POST' }); } catch (e) { toast(e.message, 'bad'); return viewWheel(); }
    const el = $('#wheel'); el.style.transition = 'transform 4.2s cubic-bezier(.12,.7,.1,1)';
    el.style.transform = `rotate(${360 * 6 - (r.slot * seg + seg / 2)}deg)`;
    setTimeout(async () => {
      let msg;
      if (r.days) { msg = `🎉 Tabriklaymiz! <b>${r.days} kun Premium</b> yutdingiz!`; confetti(); }
      else if (r.coins) { msg = `🎉 <b>+${r.coins} 🪙</b> yutdingiz!`; confetti(); }
      else if (r.missed_coins) msg = `Siz <b>${esc(r.label)}</b> chiqardingiz. 👑 Premium bo'lganingizda +${r.missed_coins} 🪙 olgan bo'lardingiz.`;
      else if (r.capped) msg = 'Bu oy o\'yinlardan ZiyoCoin limiti to\'ldi.';
      else msg = 'Bu safar omad kulib boqmadi. Ertaga urinib ko\'ring!';
      $('#wres').innerHTML = msg; btn.textContent = 'Bugun aylantirdingiz ✔';
      try { state.user = (await api('/auth/me')).user; } catch { /* e'tiborsiz */ }
    }, 4400);
  };
}

async function viewDuelHome() {
  layout('<p class="muted">Yuklanmoqda…</p>', 'games');
  const [d, subj] = await Promise.all([api('/duel/home'), api('/subjects')]);
  const row = (x) => `<a class="card gcard" href="#/duel/${x.code}"><span class="gic">${x.status === 'waiting' ? '⏳' : x.status === 'playing' ? '⚔️' : x.result === 'win' ? '🏆' : x.result === 'draw' ? '🤝' : '💤'}</span>
    <div class="grow"><b>${esc(x.opponent || 'Raqib kutilmoqda')}</b><div class="muted small">${x.status === 'finished' ? `${x.my_score} : ${x.opp_score}${x.reward ? ` · +${x.reward} 🪙` : ''}` : x.status === 'waiting' ? 'Havola yuborilgan' : 'O\'yin davom etmoqda'}</div></div><span>→</span></a>`;
  layout(`<div class="wgame"><div class="toolbar"><a href="#/games" class="btn small">←</a><h1 class="grow" style="margin:0">⚔️ Duel</h1></div>
    <div class="card"><p style="margin-top:0">Do'stingiz bilan 10 ta savolda bellashing. Havolani yuboring — raqib qo'shilgach o'yin boshlanadi.</p>
      <label>Fan<select id="dsub"><option value="">Aralash (hamma fanlar)</option>${subj.subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
      <button class="btn primary" id="dnew" style="width:100%;padding:12px">⚔️ Duel yaratish</button>
      <p class="muted small" style="margin-bottom:0">${d.is_premium ? `👑 G'alaba uchun +${d.coin_win} 🪙 (kuniga 3 marta, bir raqibdan 24 soatda 1 marta).` : `🆓 Free: o'ynash mumkin, G'alaba uchun ZiyoCoin faqat Premium'ga.`} Statistika: ✅ ${d.stats.won} · ❌ ${d.stats.lost} · 🤝 ${d.stats.draw}</p></div>
    ${d.open.length ? `<h2>Joriy duellar</h2>${d.open.map(row).join('')}` : ''}
    <div class="card" style="margin-top:12px"><b>Kod bilan qo'shilish</b><div class="toolbar" style="margin:8px 0 0"><input id="dcode" maxlength="6" placeholder="ABC123" style="margin:0;text-transform:uppercase"><button class="btn" id="djoin" type="button">Qo'shilish</button></div></div>
    ${d.recent.length ? `<h2>So'nggi duellar</h2>${d.recent.map(row).join('')}` : ''}</div>`, 'games');
  $('#dnew').onclick = async () => { const b = $('#dnew'); setBusy(b, true); try { const r = await api('/duel', { method: 'POST', body: { subject_id: $('#dsub').value || null } }); go('#/duel/' + r.code); } catch (e) { toast(e.message, 'bad'); setBusy(b, false); } };
  $('#djoin').onclick = () => { const c = $('#dcode').value.trim().toUpperCase(); if (c.length === 6) go('#/duel/' + c); else toast('Kod 6 ta belgidan iborat', 'bad'); };
}

async function viewDuel(code) {
  clearInterval(state.timer);
  layout('<p class="muted">Yuklanmoqda…</p>', 'games');
  let d = await api('/duel/' + code);
  let locked = false; let cur = 0;
  const poll = () => {
    clearInterval(state.timer);
    state.timer = setInterval(async () => {
      if (!$('#dbox')) return clearInterval(state.timer);
      try { const nd = await api('/duel/' + code); if (nd.status !== d.status || (d.status === 'playing' && nd.opp_answered !== d.opp_answered)) { const keep = d; d = nd; if (keep.status !== nd.status) { cur = 0; draw(); } else { const o = $('#dopp'); if (o) o.textContent = `Raqib: ${nd.opp_answered}/${nd.total}`; } } else d = nd; } catch { /* keyingi urinish */ }
      const t = $('#dtime'); if (t && d.remaining_sec != null) { d.remaining_sec = Math.max(0, d.remaining_sec - 2); t.textContent = `${Math.floor(d.remaining_sec / 60)}:${String(d.remaining_sec % 60).padStart(2, '0')}`; }
    }, 2000);
  };
  const shell = (inner) => layout(`<div class="wgame" id="dbox"><div class="toolbar"><a href="#/duel" class="btn small">←</a><h1 class="grow" style="margin:0">⚔️ Duel</h1></div>${inner}</div>`, 'games');
  function draw() {
    if (!d.me) {
      shell(`<div class="card" style="text-align:center"><p><b>${esc(d.creator)}</b> sizni duelga chaqirmoqda!</p><p class="muted small">10 ta savol · raqib bilan bir xil savollar</p>${d.joinable ? '<button class="btn primary" id="djoin" style="width:100%;padding:12px">⚔️ Qo\'shilish</button>' : '<p class="muted">Bu duel band.</p>'}</div>`);
      const b = $('#djoin'); if (b) b.onclick = async () => { setBusy(b, true); try { await api(`/duel/${code}/join`, { method: 'POST' }); d = await api('/duel/' + code); draw(); } catch (e) { toast(e.message, 'bad'); setBusy(b, false); } };
      return;
    }
    if (d.status === 'waiting') {
      const link = `${location.origin}/#/duel/${code}`;
      shell(`<div class="card" style="text-align:center"><div style="font-size:2.4rem">⏳</div><p><b>Raqib kutilmoqda…</b></p><p class="muted small">Havolani do'stingizga yuboring. 30 daqiqa ichida qo'shilmasa duel bekor bo'ladi.</p>
        <div class="dcode">${code}</div><input id="dlink" readonly value="${esc(link)}" style="margin:8px 0">
        <div class="toolbar" style="justify-content:center"><button class="btn" id="dcopy" type="button">📋 Nusxa</button><a class="btn primary" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('⚔️ ZiyoTest: Duelda bellashamizmi?')}">✈️ Telegram</a></div></div>`);
      $('#dcopy').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Nusxalandi', 'ok'); } catch { $('#dlink').select(); } };
      return poll();
    }
    if (d.status === 'cancelled') return shell('<div class="card muted" style="text-align:center">Duel bekor bo\'lgan (raqib topilmadi).</div>');
    if (d.status === 'finished') {
      const t = d.result === 'win' ? ['🏆', "G'alaba!"] : d.result === 'draw' ? ['🤝', 'Durang'] : ['💪', 'Mag\'lubiyat'];
      if (d.result === 'win') confetti();
      return shell(`<div class="card" style="text-align:center"><div style="font-size:3rem">${t[0]}</div><h2 style="margin:4px 0">${t[1]}</h2>
        <p style="font-size:1.3rem;margin:6px 0"><b>${d.my_score}</b> : ${d.opp_score}</p><p class="muted small">Raqib: ${esc(d.me === 'creator' ? d.opponent : d.creator)}</p>
        ${d.reward ? `<p>+${d.reward} 🪙</p>` : d.missed_coins ? `<p class="muted small">👑 Premium bo'lganingizda +${d.missed_coins} 🪙 olgan bo'lardingiz.</p>` : ''}
        <a class="btn primary" href="#/duel">Yana duel</a></div>`);
    }
    // o'yin
    if (d.my_answered >= d.total) {
      shell(`<div class="card" style="text-align:center"><p>✅ Siz tugatdingiz (${d.my_score}/${d.total}).</p><p class="muted">Raqib tugatishini kutyapmiz… <span id="dopp">Raqib: ${d.opp_answered}/${d.total}</span></p><p class="chip">⏱ <span id="dtime"></span></p></div>`);
      return poll();
    }
    const q = d.questions.find((x) => !x.done) || d.questions[0]; cur = d.questions.indexOf(q);
    shell(`<div class="mhead"><span class="chip">${cur + 1}/${d.total}</span><span class="chip">⭐ ${d.my_score}</span><span class="chip" id="dopp">Raqib: ${d.opp_answered}/${d.total}</span><span class="chip">⏱ <span id="dtime">${Math.floor(d.remaining_sec / 60)}:${String(d.remaining_sec % 60).padStart(2, '0')}</span></span></div>
      <div class="card"><div class="qtext">${esc(q.text)}</div>${imgTag(q.image)}${q.options.map((o, j) => `<button class="opt" data-j="${j}"><span class="l">${LETTERS[j]}</span><span>${esc(o)}${imgTag((q.option_images || [])[j], 'oimg')}</span></button>`).join('')}</div>`);
    $$('.opt').forEach((b) => (b.onclick = async () => {
      if (locked) return; locked = true;
      let r; try { r = await api(`/duel/${code}/answer`, { method: 'POST', body: { question_id: q.id, index: +b.dataset.j } }); } catch (e) { toast(e.message, 'bad'); locked = false; d = await api('/duel/' + code); return draw(); }
      b.classList.add(r.ok ? 'right' : 'wrong'); const bs = $$('.opt'); if (bs[r.correct]) bs[r.correct].classList.add('right');
      setTimeout(() => { locked = false; d = r; draw(); }, 700);
    }));
    poll();
  }
  draw();
}

const tState = (t) => (t.state === 'active' ? '🟢 Davom etmoqda' : t.state === 'upcoming' ? '🕒 Tez orada' : '🏁 Yakunlangan');
async function viewTournament() {
  clearInterval(state.timer);
  layout('<p class="muted">Yuklanmoqda…</p>', 'games');
  const d = await api('/tournaments');
  const card = (t) => `<div class="card"><div class="row between"><b>${esc(t.title)}</b><span class="chip">${tState(t)}</span></div>
    <p class="muted small" style="margin:6px 0">📅 ${fmtShort(t.starts_on)} — ${fmtShort(t.ends_on)} · ⏱ ${t.time_limit_min} daqiqa${t.participants != null ? ` · 👥 ${t.participants}` : ''}</p>
    ${t.prize_text ? `<p class="small" style="margin:4px 0">🎁 ${esc(t.prize_text)}</p>` : ''}
    <p class="small muted" style="margin:4px 0">🪙 Premium sovrinlari: 1-o'rin ${t.prize_coins[0]} · 2-o'rin ${t.prize_coins[1]} · 3-o'rin ${t.prize_coins[2]}</p>
    ${t.top && t.top.length ? `<div class="small">${t.top.map((x) => `<div class="mrow"><i>${x.place}</i><span class="grow">${esc(x.name)}</span><b>${x.score}/${x.total}</b></div>`).join('')}</div>` : ''}
    ${t.mine && t.mine.status === 'finished' ? `<p class="small">Sizning natijangiz: <b>${t.mine.late ? 'vaqtidan keyin' : `${t.mine.score}/${t.mine.total}`}</b>${t.rank ? ` · <b>${t.rank}-o'rin</b>` : ''}</p>` : ''}
    <div class="toolbar" style="margin:8px 0 0">${t.state === 'active' && !(t.mine && t.mine.status === 'finished') ? `<button class="btn primary" data-start="${t.id}" type="button">${t.mine ? '▶ Davom etish' : '▶ Qatnashish'}</button>` : ''}${t.state !== 'upcoming' ? `<button class="btn" data-board="${t.id}" type="button">🏆 Reyting</button>` : ''}</div></div>`;
  layout(`<div class="wgame"><div class="toolbar"><a href="#/games" class="btn small">←</a><h1 class="grow" style="margin:0">🏆 Haftalik turnir</h1></div>
    <p class="muted small">Har kim bitta urinish oladi. Ball bo'yicha, teng bo'lsa tezroq tugatgan yuqorida. ${d.is_premium ? '' : '🆓 Free qatnashishi mumkin, tanga sovrinlari Premium g\'oliblarga.'}</p>
    ${d.active.map(card).join('') || '<div class="card muted">Hozir faol turnir yo\'q.</div>'}
    ${d.upcoming.length ? `<h2>Yaqinda</h2>${d.upcoming.map(card).join('')}` : ''}${d.past.length ? `<h2>O'tgan turnirlar</h2>${d.past.map(card).join('')}` : ''}</div>`, 'games');
  $$('[data-start]').forEach((b) => (b.onclick = () => go('#/tournament/play/' + b.dataset.start)));
  $$('[data-board]').forEach((b) => (b.onclick = async () => {
    try {
      const r = await api(`/tournaments/${b.dataset.board}/board`);
      modal(`🏆 ${r.title}`, `<p class="muted small">Qatnashchilar: ${r.participants}${r.my_rank ? ` · Sizning o'rningiz: ${r.my_rank}` : ''}</p>${r.top.map((x) => `<div class="mrow ${x.me ? 'me' : ''}"><i>${x.place}</i><span class="grow">${esc(x.name)}</span><b>${x.score}/${x.total}</b><span class="muted small">&nbsp;${x.seconds}s</span></div>`).join('') || '<p class="muted">Hali natija yo\'q</p>'}`);
    } catch (e) { toast(e.message, 'bad'); }
  }));
}

async function viewTournamentPlay(id) {
  clearInterval(state.timer);
  layout('<p class="muted">Yuklanmoqda…</p>', 'games');
  let g; try { g = await api(`/tournaments/${id}/start`, { method: 'POST' }); } catch (e) { toast(e.message, 'bad'); return go('#/tournament'); }
  const answers = {}; let idx = 0; let left = g.remaining_sec; let sent = false;
  state.dirty = true;
  const submit = async () => {
    if (sent) return; sent = true; clearInterval(state.timer); state.dirty = false;
    try {
      const r = await api(`/tournaments/${id}/submit`, { method: 'POST', body: { answers } });
      if (!r.late) confetti();
      layout(`<div class="wgame"><div class="card" style="text-align:center"><div style="font-size:3rem">${r.late ? '⌛' : '🏁'}</div><h2>${r.late ? 'Vaqt o\'tib ketgan' : 'Natijangiz'}</h2>
        ${r.late ? '<p class="muted">Natija reytingga kirmadi.</p>' : `<p style="font-size:1.4rem"><b>${r.score}/${r.total}</b></p><p>Hozirgi o'rningiz: <b>${r.rank}</b> / ${r.participants}</p>`}<a class="btn primary" href="#/tournament">Turnirga qaytish</a></div></div>`, 'games');
    } catch (e) { toast(e.message, 'bad'); go('#/tournament'); }
  };
  const draw = () => {
    const q = g.questions[idx];
    $('#tq').innerHTML = `<div class="qtext">${idx + 1}. ${esc(q.text)}</div>${imgTag(q.image)}${q.options.map((o, j) => `<button class="opt ${answers[q.id] === j ? 'sel' : ''}" data-j="${j}"><span class="l">${LETTERS[j]}</span><span>${esc(o)}${imgTag((q.option_images || [])[j], 'oimg')}</span></button>`).join('')}`;
    $$('#tq .opt').forEach((b) => (b.onclick = () => { answers[q.id] = +b.dataset.j; draw(); }));
    $('#tprev').disabled = idx === 0; $('#tnext').textContent = idx === g.questions.length - 1 ? '✅ Yakunlash' : 'Keyingi →';
    $('#tcnt').textContent = `${Object.keys(answers).length}/${g.questions.length} javob`;
  };
  layout(`<div class="wgame"><div class="mhead"><span class="chip grow">${esc(g.title)}</span><span class="chip" id="tcnt"></span><span class="chip">⏱ <b id="ttime"></b></span></div>
    <div class="card" id="tq"></div><div class="toolbar"><button class="btn" id="tprev" type="button">← Oldingi</button><span class="grow"></span><button class="btn primary" id="tnext" type="button"></button></div></div>`, 'games');
  $('#tprev').onclick = () => { if (idx > 0) { idx--; draw(); } };
  $('#tnext').onclick = async () => {
    if (idx < g.questions.length - 1) { idx++; return draw(); }
    const miss = g.questions.length - Object.keys(answers).length;
    if (miss && !(await confirmBox(`${miss} ta savolga javob berilmagan. Yakunlansinmi?`, 'Ha, yakunlash'))) return;
    submit();
  };
  const fmt = () => { $('#ttime').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; };
  fmt(); draw();
  state.timer = setInterval(() => { if (!$('#ttime')) return clearInterval(state.timer); left--; fmt(); if (left <= 0) submit(); }, 1000);
}

async function viewAdminTournaments() {
  adminLayout('<p class="muted">Yuklanmoqda…</p>', '/tournaments');
  const list = await api('/admin/tournaments');
  const form = (t = {}) => `<form id="tf"><label>Nomi<input name="title" required maxlength="120" value="${esc(t.title || '')}"></label>
    <div class="grid2"><label>Boshlanish<input type="date" name="starts_on" required value="${t.starts_on || ''}"></label><label>Tugash (shu kun ham kiradi)<input type="date" name="ends_on" required value="${t.ends_on || ''}"></label></div>
    <div class="grid2"><label>Vaqt (daqiqa)<input type="number" name="time_limit_min" min="1" max="180" value="${t.time_limit_min || 20}"></label>
    <label>Sovrin (matn)<input name="prize_text" maxlength="300" value="${esc(t.prize_text || '')}" placeholder="Masalan: 1-o'ringa sovg'a"></label></div>
    <label>Premium g'oliblar uchun 🪙 (1/2/3-o'rin)<div class="grid3"><input type="number" name="c0" min="0" value="${(t.prize_coins || [10, 6, 3])[0]}"><input type="number" name="c1" min="0" value="${(t.prize_coins || [10, 6, 3])[1]}"><input type="number" name="c2" min="0" value="${(t.prize_coins || [10, 6, 3])[2]}"></div></label>
    <button class="btn primary">Saqlash</button></form>`;
  const body = (f) => { const o = Object.fromEntries(new FormData(f)); return { title: o.title, starts_on: o.starts_on, ends_on: o.ends_on, time_limit_min: +o.time_limit_min, prize_text: o.prize_text, prize_coins: [+o.c0, +o.c1, +o.c2] }; };
  adminLayout(`<div class="toolbar"><h2 class="grow" style="margin:0">🏆 Haftalik turnirlar</h2><button class="btn primary" id="tnew" type="button">+ Turnir yaratish</button></div>
    <p class="muted small">Turnir yaratgach, "Savollar" tugmasi orqali savollarni qo'shing (qo'lda, Word/PDF import, rasmli). Tugash sanasidan keyin g'oliblar avtomatik aniqlanadi.</p>
    <div class="table-wrap"><table><tr><th>Nomi</th><th>Sanalar</th><th>Qatnashchi</th><th>Holat</th><th></th></tr>${list.map((t) => `<tr><td><b>${esc(t.title)}</b></td><td>${fmtShort(t.starts_on)} — ${fmtShort(t.ends_on)}</td><td>${t.participants}</td><td>${t.settled_at ? '🏁 hisoblangan' : '—'}</td>
    <td class="actions"><a class="btn small" href="#/admin/test/${t.test_id}">Savollar</a> <button class="btn small" data-edit="${t.id}" type="button">✏️</button> <button class="btn small danger" data-del="${t.id}" type="button">🗑</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Turnir yo\'q</td></tr>'}</table></div>`, '/tournaments');
  $('#tnew').onclick = () => modal('Yangi turnir', form(), (m, close) => { $('#tf', m).onsubmit = async (e) => { e.preventDefault(); try { await api('/admin/tournaments', { method: 'POST', body: body(e.target) }); close(); toast('Yaratildi', 'ok'); viewAdminTournaments(); } catch (er) { toast(er.message, 'bad'); } }; });
  $$('[data-edit]').forEach((b) => (b.onclick = () => { const t = list.find((x) => x.id === b.dataset.edit); modal('Turnirni tahrirlash', form(t), (m, close) => { $('#tf', m).onsubmit = async (e) => { e.preventDefault(); try { await api('/admin/tournaments/' + t.id, { method: 'PUT', body: body(e.target) }); close(); viewAdminTournaments(); } catch (er) { toast(er.message, 'bad'); } }; }); }));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (!(await confirmBox("Turnir va uning savollari o'chirilsinmi?"))) return; try { await api('/admin/tournaments/' + b.dataset.del, { method: 'DELETE' }); viewAdminTournaments(); } catch (e) { toast(e.message, 'bad'); } }));
}

/* ============ XO (krestiki-noliki) ============ */
const XO_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
function xoEval(b) {
  for (const l of XO_LINES) if (b[l[0]] !== '.' && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return { w: b[l[0]], line: l };
  return { w: b.includes('.') ? null : 'draw', line: null };
}
function xoBest(b, me, turn, depth) { // minimax: me uchun eng yaxshi ball
  const e = xoEval(b); if (e.w) return e.w === 'draw' ? 0 : e.w === me ? 10 - depth : depth - 10;
  const opp = me === 'X' ? 'O' : 'X'; let best = turn === me ? -99 : 99;
  for (let i = 0; i < 9; i++) if (b[i] === '.') {
    const v = xoBest(b.slice(0, i) + turn + b.slice(i + 1), me, turn === 'X' ? 'O' : 'X', depth + 1);
    best = turn === me ? Math.max(best, v) : Math.min(best, v);
  }
  return best;
}
function xoBotMove(b, bot, level) {
  const free = [...b].map((c, i) => (c === '.' ? i : -1)).filter((i) => i >= 0);
  const random = () => free[Math.floor(Math.random() * free.length)];
  if (level === 'easy' || (level === 'mid' && Math.random() < 0.45)) return random();
  let bestV = -99; let bestC = [];
  for (const i of free) { const v = xoBest(b.slice(0, i) + bot + b.slice(i + 1), bot, bot === 'X' ? 'O' : 'X', 1); if (v > bestV) { bestV = v; bestC = [i]; } else if (v === bestV) bestC.push(i); }
  return bestC[Math.floor(Math.random() * bestC.length)];
}
const xoBoard = (b, line, active) => `<div class="xoboard">${[...b].map((c, i) => `<button class="xocell ${c === 'X' ? 'x' : c === 'O' ? 'o' : ''} ${line && line.includes(i) ? 'win' : ''}" data-i="${i}" ${c !== '.' || !active ? 'disabled' : ''}>${c === '.' ? '' : c === 'X' ? 'X' : 'O'}</button>`).join('')}</div>`;

async function viewXoHome() {
  clearInterval(state.timer);
  layout('<p class="muted">Yuklanmoqda…</p>', 'games');
  const d = await api('/xo/home');
  const row = (x) => `<a class="card gcard" href="#/xo/${x.code}"><span class="gic">${x.status === 'waiting' ? '⏳' : x.status === 'playing' ? '❌⭕' : x.result === 'win' ? '🏆' : x.result === 'draw' ? '🤝' : '💤'}</span><div class="grow"><b>${esc(x.opponent || 'Raqib kutilmoqda')}</b><div class="muted small">${x.status === 'finished' ? ({ win: "G'alaba", lose: "Mag'lubiyat", draw: 'Durang' })[x.result] : x.status === 'waiting' ? 'Raqib kutilmoqda' : "O'yin davom etmoqda"}</div></div><span>→</span></a>`;
  layout(`<div class="wgame"><div class="toolbar"><a href="#/games" class="btn small">←</a><h1 class="grow" style="margin:0">❌⭕ XO</h1></div>
    <div class="xomodes">
      <a class="xomode" href="#/xo/bot"><span>🤖</span><b>Bot bilan</b><small>3 daraja</small></a>
      <button class="xomode" id="xrnd" type="button"><span>🌍</span><b>Tasodifiy raqib</b><small>Online</small></button>
      <button class="xomode" id="xfr" type="button"><span>👥</span><b>Do'st bilan</b><small>Havola orqali</small></button>
    </div>
    <p class="muted small" style="text-align:center">Statistika (online): ✅ ${d.stats.won} · ❌ ${d.stats.lost} · 🤝 ${d.stats.draw}</p>
    <div class="card"><b>Kod bilan qo'shilish</b><div class="toolbar" style="margin:8px 0 0"><input id="xcode" maxlength="6" placeholder="ABC123" style="margin:0;text-transform:uppercase"><button class="btn" id="xjoin" type="button">Qo'shilish</button></div></div>
    ${d.open.length ? `<h2>Joriy o'yinlar</h2>${d.open.map(row).join('')}` : ''}${d.recent.length ? `<h2>So'nggi o'yinlar</h2>${d.recent.map(row).join('')}` : ''}</div>`, 'games');
  const mk = (id, path) => ($(id).onclick = async () => { try { const r = await api(path, { method: 'POST' }); go('#/xo/' + r.code); } catch (e) { toast(e.message, 'bad'); } });
  mk('#xrnd', '/xo/random'); mk('#xfr', '/xo/friend');
  $('#xjoin').onclick = () => { const c = $('#xcode').value.trim().toUpperCase(); if (c.length === 6) go('#/xo/' + c); else toast('Kod 6 ta belgidan iborat', 'bad'); };
}

function viewXoBot() {
  clearInterval(state.timer);
  let level = 'mid'; let mine = 'X'; let b = '.........'; let over = false; let busy = false; const score = { w: 0, l: 0, d: 0 };
  const names = { easy: 'Oson', mid: "O'rta", hard: 'Qiyin' };
  function draw(msg) {
    const e = xoEval(b);
    layout(`<div class="wgame"><div class="toolbar"><a href="#/xo" class="btn small">←</a><h1 class="grow" style="margin:0">🤖 Bot bilan</h1></div>
      <div class="xobar"><div class="seg">${['easy', 'mid', 'hard'].map((k) => `<button class="${level === k ? 'on' : ''}" data-lv="${k}" type="button">${names[k]}</button>`).join('')}</div>
      <div class="seg"><button class="${mine === 'X' ? 'on' : ''}" data-m="X" type="button">X birinchi</button><button class="${mine === 'O' ? 'on' : ''}" data-m="O" type="button">O ikkinchi</button></div></div>
      <div class="xostat">${msg || (over ? '' : 'Sizning yurishingiz')}</div>${xoBoard(b, e.line, !over && !busy)}
      <p class="xoscore">✅ ${score.w} · ❌ ${score.l} · 🤝 ${score.d}</p>
      <button class="btn primary wbtn" id="xnew" style="padding:10px" type="button">${over ? '🔄 Yana o\'ynash' : '🔄 Qaytadan boshlash'}</button></div>`, 'games');
    $$('[data-lv]').forEach((x) => (x.onclick = () => { level = x.dataset.lv; reset(); }));
    $$('[data-m]').forEach((x) => (x.onclick = () => { mine = x.dataset.m; reset(); }));
    $('#xnew').onclick = reset;
    $$('.xocell').forEach((c) => (c.onclick = () => play(+c.dataset.i)));
  }
  function finish() {
    const e = xoEval(b); if (!e.w) return false;
    over = true;
    if (e.w === 'draw') { score.d++; draw('🤝 Durang!'); } else if (e.w === mine) { score.w++; draw("🏆 Siz yutdingiz!"); confetti(); } else { score.l++; draw("🤖 Bot yutdi"); }
    return true;
  }
  function bot() {
    busy = true; draw('🤖 Bot o\'ylayapti…');
    setTimeout(() => { const bm = mine === 'X' ? 'O' : 'X'; const i = xoBotMove(b, bm, level); b = b.slice(0, i) + bm + b.slice(i + 1); busy = false; if (!finish()) draw(); }, 450);
  }
  function play(i) { if (over || busy || b[i] !== '.') return; b = b.slice(0, i) + mine + b.slice(i + 1); if (!finish()) bot(); }
  function reset() { b = '.........'; over = false; busy = false; if (mine === 'O') bot(); else draw(); }
  reset();
}

async function viewXo(code) {
  clearInterval(state.timer);
  layout('<p class="muted">Yuklanmoqda…</p>', 'games');
  let g = await api('/xo/' + code); let sending = false; let shown = null;
  const poll = () => {
    clearInterval(state.timer);
    state.timer = setInterval(async () => {
      if (!$('#xobox')) return clearInterval(state.timer);
      try {
        const n = await api('/xo/' + code);
        if (n.board !== g.board || n.status !== g.status || n.rematch_code !== g.rematch_code || n.turn !== g.turn) { g = n; draw(); } else g = n;
      } catch { /* keyingi urinish */ }
    }, 1500);
  };
  const tick = () => { const t = $('#xtime'); if (t && g.status === 'playing') { t.textContent = g.seconds_left + ' s'; } };
  clearInterval(state.timer2); state.timer2 = setInterval(() => { if (!$('#xobox')) return clearInterval(state.timer2); if (g.status === 'playing' && g.seconds_left > 0) { g.seconds_left--; tick(); } }, 1000);
  const shell = (inner) => layout(`<div class="wgame" id="xobox"><div class="toolbar"><a href="#/xo" class="btn small">←</a><h1 class="grow" style="margin:0">❌⭕ XO</h1></div>${inner}</div>`, 'games');
  function draw() {
    if (!g.me) {
      shell(`<div class="card" style="text-align:center"><p><b>${esc(g.x_name)}</b> sizni XO o'yiniga chaqirmoqda!</p>${g.joinable ? '<button class="btn primary wbtn" id="xj">❌⭕ Qo\'shilish</button>' : '<p class="muted">Bu o\'yin band.</p>'}</div>`);
      const b = $('#xj'); if (b) b.onclick = async () => { setBusy(b, true); try { await api(`/xo/${code}/join`, { method: 'POST' }); g = await api('/xo/' + code); draw(); } catch (e) { toast(e.message, 'bad'); setBusy(b, false); } };
      return;
    }
    if (g.status === 'waiting') {
      const link = `${location.origin}/#/xo/${code}`;
      shell(`<div class="card" style="text-align:center"><div style="font-size:2.2rem">⏳</div><p style="margin:4px 0"><b>${g.mode === 'random' ? 'Raqib qidirilmoqda…' : 'Raqib kutilmoqda…'}</b></p>
        ${g.mode === 'friend' ? `<p class="muted small" style="margin:4px 0">Havolani do'stingizga yuboring.</p><div class="dcode">${code}</div><input id="xlink" readonly value="${esc(link)}" style="margin:6px 0"><div class="toolbar" style="justify-content:center"><button class="btn" id="xcopy" type="button">📋 Nusxa</button><a class="btn primary" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('❌⭕ ZiyoTest: XO o\'ynaymizmi?')}">✈️ Telegram</a></div>` : '<p class="muted small">3 daqiqagacha kutamiz. Raqib topilsa o\'yin o\'zi boshlanadi.</p>'}</div>`);
      const c = $('#xcopy'); if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Nusxalandi', 'ok'); } catch { $('#xlink').select(); } };
      return poll();
    }
    if (g.status === 'cancelled') return shell('<div class="card muted" style="text-align:center">O\'yin bekor bo\'lgan (raqib topilmadi). <p><a class="btn primary" href="#/xo">Orqaga</a></p></div>');
    const mine = g.me === g.turn; const opp = g.me === 'X' ? g.o_name : g.x_name;
    let msg = '';
    if (g.status === 'playing') msg = mine ? `Sizning yurishingiz (${g.me === 'X' ? 'X' : 'O'}) · <span id="xtime">${g.seconds_left} s</span>` : `${esc(opp)} o'ylayapti… <span id="xtime">${g.seconds_left} s</span>`;
    else msg = g.result === 'win' ? "🏆 Siz yutdingiz!" : g.result === 'lose' ? `😔 ${esc(opp)} yutdi` : '🤝 Durang!';
    if (g.status === 'finished' && g.result === 'win' && shown !== g.code) { confetti(); shown = g.code; }
    shell(`<div class="xovs"><span class="${g.me === 'X' ? 'me' : ''}">X ${esc(g.x_name)}</span><span class="${g.me === 'O' ? 'me' : ''}">O ${esc(g.o_name)}</span></div>
      <div class="xostat">${msg}</div>${xoBoard(g.board, g.line, g.status === 'playing' && mine)}
      ${g.status === 'finished' ? `<button class="btn primary wbtn" id="xre" type="button">${g.rematch_code ? '▶ Qayta o\'ynashga qo\'shilish' : '🔄 Qayta o\'ynash'}</button>` : ''}`);
    $$('.xocell').forEach((c) => (c.onclick = async () => {
      if (sending) return; sending = true;
      try { g = await api(`/xo/${code}/move`, { method: 'POST', body: { cell: +c.dataset.i } }); } catch (e) { toast(e.message, 'bad'); try { g = await api('/xo/' + code); } catch { /* e'tiborsiz */ } }
      sending = false; draw();
    }));
    const re = $('#xre'); if (re) re.onclick = async () => { try { const r = await api(`/xo/${code}/rematch`, { method: 'POST' }); go('#/xo/' + r.code); } catch (e) { toast(e.message, 'bad'); } };
    if (g.status === 'playing') poll(); else clearInterval(state.timer);
  }
  draw();
}

/* 🪙 belgisini ZiyoCoin rasmi bilan almashtirish (matn tugunlari, modal va toast'larda ham) */
function coinify(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.includes('🪙') && !/^(SCRIPT|STYLE|TEXTAREA|OPTION|TITLE)$/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  const list = []; while (w.nextNode()) list.push(w.currentNode);
  list.forEach((n) => {
    const parts = n.nodeValue.split('🪙'); const frag = document.createDocumentFragment();
    parts.forEach((t, i) => { if (t) frag.appendChild(document.createTextNode(t)); if (i < parts.length - 1) { const im = document.createElement('img'); im.src = '/coin.svg'; im.alt = 'ZiyoCoin'; im.className = 'zc'; frag.appendChild(im); } });
    n.parentNode.replaceChild(frag, n);
  });
}
new MutationObserver(() => coinify(document.body)).observe(document.body, { childList: true, subtree: true });

window.addEventListener('hashchange', route);
route();
