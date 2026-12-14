'use strict';

/** Ilova ichidagi bildirishnomalar. Xato bo'lsa asosiy amalni to'xtatmaydi. */
async function notify(db, to, { title, body = '', link = '' }) {
  const ids = (Array.isArray(to) ? to : [to]).filter(Boolean);
  if (!ids.length) return;
  try {
    const rows = ids.map((user_id) => ({ user_id, title: String(title).slice(0, 120), body: String(body).slice(0, 300), link: String(link).slice(0, 100) }));
    const { error } = await db.from('notifications').insert(rows);
    if (error) console.error('[notify]', error.message);
  } catch (e) { console.error('[notify]', e.message); }
}

async function notifyAdmins(db, payload) {
  try {
    const { data, error } = await db.from('users').select('id').eq('role', 'admin').limit(50);
    if (error) throw error;
    await notify(db, data.map((u) => u.id), payload);
  } catch (e) { console.error('[notify]', e.message); }
}

/** +998 90 123 45 67 -> +998901234567 (noto'g'ri bo'lsa '') */
function normPhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 9) d = '998' + d;
  return /^998\d{9}$/.test(d) ? '+' + d : '';
}

module.exports = { notify, notifyAdmins, normPhone };
