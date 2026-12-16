'use strict';

/**
 * Premium obuna: to'lov chek/skrinshot orqali Telegramga yuboriladi, admin tasdiqlaydi.
 * Free foydalanuvchi testlardan ZiyoCoin olmaydi, Premium oladi.
 */
const DEFAULTS = {
  premium_price: '50000', premium_days: '30', premium_card: '', premium_card_owner: '',
  premium_telegram: '', premium_note: "To'lovdan so'ng chek yoki skrinshotni Telegram orqali yuboring. Admin tasdiqlagach Premium yoqiladi.",
};
const { notify, notifyAdmins } = require('./notify');
const DAY = 86400000;

const isPremium = (u) => !!(u && u.premium_until && new Date(u.premium_until).getTime() > Date.now());

/** "@name", "name" yoki "https://t.me/name" -> "name" (boshqa narsa qabul qilinmaydi) */
function telegramName(v) {
  const m = String(v || '').trim().replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '').replace(/^@/, '').replace(/\/+$/, '');
  return /^[A-Za-z0-9_]{4,32}$/.test(m) ? m : '';
}

function registerPremium({ app, admin, db, auth, h }) {
  const { httpErr, wrap, check, isUuid } = h;

  async function getSettings() {
    const { data, error } = await db.from('app_settings').select('key,value').limit(100);
    check(error);
    const s = { ...DEFAULTS };
    for (const r of data) if (r.key in DEFAULTS) s[r.key] = r.value;
    return s;
  }
  const publicSettings = (s) => ({
    price: parseInt(s.premium_price, 10) || 0, days: parseInt(s.premium_days, 10) || 30,
    card: s.premium_card, card_owner: s.premium_card_owner, note: s.premium_note,
    telegram: telegramName(s.premium_telegram), telegram_url: telegramName(s.premium_telegram) ? 'https://t.me/' + telegramName(s.premium_telegram) : '',
  });

  async function extend(userId, days) {
    const { data: u, error } = await db.from('users').select('id,premium_until').eq('id', userId).maybeSingle();
    check(error);
    if (!u) throw httpErr(404, 'Foydalanuvchi topilmadi');
    const base = Math.max(Date.now(), u.premium_until ? new Date(u.premium_until).getTime() : 0);
    const until = days > 0 ? new Date(base + days * DAY).toISOString() : null;
    const { error: e1 } = await db.from('users').update({ premium_until: until }).eq('id', userId);
    check(e1);
    return until;
  }

  /* ---- talaba */
  app.get('/api/premium', auth, wrap(async (req, res) => {
    const { data: reqs, error } = await db.from('premium_payments').select('id,status,days,amount,created_at,processed_at')
      .eq('user_id', req.user.id).order('created_at', { ascending: false }).limit(20);
    check(error);
    res.json({
      is_premium: isPremium(req.user), premium_until: req.user.premium_until || null,
      settings: publicSettings(await getSettings()), pending: reqs.find((r) => r.status === 'pending') || null, history: reqs,
    });
  }));

  // "To'lov qildim" — admin ro'yxatida so'rov paydo bo'ladi (chek Telegram orqali yuboriladi)
  app.post('/api/premium/request', auth, wrap(async (req, res) => {
    const { data: ex, error } = await db.from('premium_payments').select('id,status,days,amount,created_at').eq('user_id', req.user.id).eq('status', 'pending').limit(1);
    check(error);
    if (ex.length) return res.json({ request: ex[0], existing: true });
    const s = publicSettings(await getSettings());
    const { data, error: e1 } = await db.from('premium_payments').insert({ user_id: req.user.id, amount: s.price, days: s.days }).select('id,status,days,amount,created_at').single();
    check(e1);
    await notifyAdmins(db, { title: "👑 Yangi Premium so'rov", body: `${req.user.full_name} (@${req.user.username}) to'lov qildim dedi`, link: '#/admin/premium' });
    res.json({ request: data });
  }));

  /* ---- admin */
  admin.get('/premium/settings', wrap(async (req, res) => {
    const s = await getSettings();
    res.json({ settings: { ...s } });
  }));

  admin.put('/premium/settings', wrap(async (req, res) => {
    const b = req.body || {};
    const price = parseInt(b.premium_price, 10);
    const days = parseInt(b.premium_days, 10);
    if (!Number.isInteger(price) || price < 0 || price > 1e9) throw httpErr(400, "Narx noto'g'ri");
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw httpErr(400, "Muddat 1 dan 3650 kungacha bo'lsin");
    const tg = String(b.premium_telegram || '').trim();
    if (tg && !telegramName(tg)) throw httpErr(400, "Telegram username noto'g'ri (masalan: @admin_username)");
    const vals = {
      premium_price: String(price), premium_days: String(days), premium_card: String(b.premium_card || '').trim().slice(0, 60),
      premium_card_owner: String(b.premium_card_owner || '').trim().slice(0, 80), premium_telegram: tg ? telegramName(tg) : '',
      premium_note: String(b.premium_note || '').trim().slice(0, 500),
    };
    for (const [key, value] of Object.entries(vals)) {
      const { data, error } = await db.from('app_settings').update({ value }).eq('key', key).select('key');
      check(error);
      if (!data.length) { const { error: e2 } = await db.from('app_settings').insert({ key, value }); check(e2); }
    }
    res.json({ ok: true });
  }));

  admin.get('/premium/requests', wrap(async (req, res) => {
    let q = db.from('premium_payments').select('id,user_id,status,amount,days,note,created_at,processed_at,users(full_name,username)').order('created_at', { ascending: false }).limit(500);
    if (['pending', 'approved', 'rejected'].includes(req.query.status)) q = q.eq('status', req.query.status);
    const { data, error } = await q;
    check(error);
    res.json({
      requests: data.map((r) => ({
        id: r.id, user_id: r.user_id, status: r.status, amount: r.amount, days: r.days, note: r.note, created_at: r.created_at, processed_at: r.processed_at,
        full_name: r.users ? r.users.full_name : '—', username: r.users ? r.users.username : '',
      })),
    });
  }));

  admin.put('/premium/requests/:id', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Topilmadi');
    const status = req.body.status;
    if (!['approved', 'rejected'].includes(status)) throw httpErr(400, "Holat noto'g'ri");
    // faqat kutilayotganini bir marta qayta ishlaymiz (ikki marta bosilsa ham muddat ikki marta qo'shilmaydi)
    const { data, error } = await db.from('premium_payments').update({ status, processed_at: new Date().toISOString() })
      .eq('id', req.params.id).eq('status', 'pending').select('id,user_id,days');
    check(error);
    if (!data.length) throw httpErr(400, "Bu so'rov allaqachon ko'rib chiqilgan yoki topilmadi");
    let until = null;
    if (status === 'approved') {
      try { until = await extend(data[0].user_id, data[0].days); } catch (e) {
        await db.from('premium_payments').update({ status: 'pending', processed_at: null }).eq('id', req.params.id); // qaytaramiz
        throw e;
      }
    }
    await notify(db, data[0].user_id, status === 'approved' ? { title: '👑 Premium yoqildi!', body: `${data[0].days} kunga. Endi testlardan ZiyoCoin olasiz`, link: '#/premium' } : { title: "Premium so'rovi rad etildi", body: "Savollar bo'lsa admin bilan bog'laning", link: '#/premium' });
    res.json({ ok: true, premium_until: until });
  }));

  // admin qo'lda: days > 0 qo'shadi, 0 — Premium'ni o'chiradi
  admin.post('/users/:id/premium', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Foydalanuvchi topilmadi');
    const days = parseInt(req.body.days, 10);
    if (!Number.isInteger(days) || days < 0 || days > 3650) throw httpErr(400, "Kunlar soni 0 dan 3650 gacha bo'lsin (0 = o'chirish)");
    const until = await extend(req.params.id, days);
    if (days > 0) {
      const { error } = await db.from('premium_payments').insert({ user_id: req.params.id, status: 'approved', amount: 0, days, note: 'Admin tomonidan', processed_at: new Date().toISOString() });
      check(error);
    }
    await notify(db, req.params.id, days > 0 ? { title: '👑 Premium berildi', body: `${days} kunga`, link: '#/premium' } : { title: 'Premium o\'chirildi', body: '', link: '#/premium' });
    res.json({ premium_until: until });
  }));
}

/** Foydalanuvchi Premium muddatini `days` kunga uzaytiradi (mavjud muddat ustiga) */
async function grantDays(db, userId, days) {
  const { data: u, error } = await db.from('users').select('id,premium_until').eq('id', userId).maybeSingle();
  if (error || !u) return null;
  const base = Math.max(Date.now(), u.premium_until ? new Date(u.premium_until).getTime() : 0);
  const until = new Date(base + days * 86400000).toISOString();
  const { error: e1 } = await db.from('users').update({ premium_until: until }).eq('id', userId);
  return e1 ? null : until;
}

module.exports = { registerPremium, isPremium, telegramName, grantDays };
