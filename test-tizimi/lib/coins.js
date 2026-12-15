'use strict';

/**
 * Coin tizimi yordamchilari.
 * Vaqt zonasi: Toshkent (UTC+5). TZ_OFFSET_MIN muhit o'zgaruvchisi bilan o'zgartirish mumkin.
 * Hafta dushanbadan, oy 1-sanadan boshlanadi.
 */
const TZ_OFFSET_MIN = Number.isFinite(parseInt(process.env.TZ_OFFSET_MIN, 10)) ? parseInt(process.env.TZ_OFFSET_MIN, 10) : 300;
const DAY = 86400000;

// "mahalliy soat" bo'yicha Date (UTC getterlari mahalliy vaqtni beradi)
const localNow = (now = Date.now()) => new Date(now + TZ_OFFSET_MIN * 60000);
const fmt = (d) => d.toISOString().slice(0, 10);

function todayStr(now = Date.now()) { return fmt(localNow(now)); }

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  return fmt(new Date(d.getTime() + n * DAY));
}

// mahalliy sana 00:00 -> UTC ISO
const localMidnightIso = (dateStr) => new Date(new Date(dateStr + 'T00:00:00Z').getTime() - TZ_OFFSET_MIN * 60000).toISOString();

function weekStart(dateStr) {
  const dow = (new Date(dateStr + 'T00:00:00Z').getUTCDay() + 6) % 7; // dushanba = 0
  return addDays(dateStr, -dow);
}
const monthStart = (dateStr) => dateStr.slice(0, 8) + '01';

function prevMonthStart(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`;
}

/** period: week | month | prev_week | prev_month | all  ->  { from, to, label } (ISO, [from, to) ) */
function periodRange(period, now = Date.now()) {
  const today = todayStr(now);
  let a; let b;
  switch (period) {
    case 'week': a = weekStart(today); b = addDays(a, 7); break;
    case 'prev_week': b = weekStart(today); a = addDays(b, -7); break;
    case 'month': a = monthStart(today); b = nextMonthStart(a); break;
    case 'prev_month': b = monthStart(today); a = prevMonthStart(today); break;
    default:
      return { period: 'all', from: '1970-01-01T00:00:00.000Z', to: '2999-01-01T00:00:00.000Z', start: null, end: null };
  }
  return { period, from: localMidnightIso(a), to: localMidnightIso(b), start: a, end: addDays(b, -1) };
}

function nextMonthStart(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

/** Daftarga yozish. Bir xil (type, ref_id) ikkinchi marta yozilmaydi (unique indeks) — bu xato emas. */
async function awardCoins(db, { user_id, amount, type, ref_id = null, note = '' }) {
  if (!amount) return false;
  const { error } = await db.from('coin_transactions').insert({ user_id, amount, type, ref_id, note });
  if (error) {
    if (error.code === '23505') return false;
    console.error('[coins]', error.message || error);
    return false;
  }
  return true;
}

/** Ketma-ket kunlar (streak): bugun yoki kecha tugatilgan bo'lsa hisoblanadi */
function streakOf(dates, today) {
  const set = new Set(dates);
  let d = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

/** O'yinlardan (type='game') shu oy yig'ilgan coin — oylik chegara uchun */
const GAME_MONTH_CAP = parseInt(process.env.GAME_MONTH_CAP, 10) || 150;
async function gameCoinsThisMonth(db, userId, now = Date.now()) {
  const from = periodRange('month', now).from;
  const { data, error } = await db.from('coin_transactions').select('amount,created_at').eq('user_id', userId).eq('type', 'game').limit(2000);
  if (error) throw error;
  return data.filter((t) => t.created_at >= from).reduce((s, t) => s + t.amount, 0);
}
async function capGameCoins(db, userId, want) {
  if (want <= 0) return 0;
  return Math.max(0, Math.min(want, GAME_MONTH_CAP - (await gameCoinsThisMonth(db, userId))));
}

module.exports = { GAME_MONTH_CAP, gameCoinsThisMonth, capGameCoins, TZ_OFFSET_MIN, todayStr, addDays, periodRange, awardCoins, streakOf, weekStart, monthStart };
