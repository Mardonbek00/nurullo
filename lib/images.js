'use strict';

/**
 * Savol va variant rasmlari. Rasm mijozda kichraytirilib (JPEG, ≤900px) yuboriladi,
 * `question_images` jadvaliga base64 ko'rinishida saqlanadi va /api/qimg/:id orqali beriladi.
 */
const MAX_BYTES = 400 * 1024;

function detectImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function registerImages({ app, admin, db, auth, h }) {
  const { httpErr, wrap, check, isUuid } = h;

  admin.post('/images', wrap(async (req, res) => {
    const raw = String((req.body || {}).data || '').replace(/^data:[^,]*,/, '');
    if (!raw || !/^[A-Za-z0-9+/=\s]+$/.test(raw)) throw httpErr(400, "Rasm noto'g'ri");
    const buf = Buffer.from(raw, 'base64');
    const mime = detectImage(buf);
    if (!mime) throw httpErr(400, 'Faqat JPG, PNG yoki WEBP rasm');
    if (buf.length > MAX_BYTES) throw httpErr(400, 'Rasm juda katta (400 KB gacha)');
    const { data, error } = await db.from('question_images').insert({ mime, data: buf.toString('base64') }).select('id');
    check(error);
    res.json({ id: data[0].id });
  }));

  app.get('/api/qimg/:id', auth, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpErr(404, 'Rasm topilmadi');
    const { data, error } = await db.from('question_images').select('mime,data').eq('id', req.params.id).maybeSingle();
    check(error);
    if (!data) throw httpErr(404, 'Rasm topilmadi');
    res.set({ 'Content-Type': data.mime, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
    res.send(Buffer.from(data.data, 'base64'));
  }));

  // Hech bir savolda ishlatilmayotgan (1 soatdan eski) rasmlarni o'chiradi
  admin.post('/images/cleanup', wrap(async (req, res) => {
    const { data: qs, error } = await db.from('questions').select('image_id,option_images').limit(50000);
    check(error);
    const used = new Set();
    for (const q of qs) { if (q.image_id) used.add(q.image_id); (q.option_images || []).forEach((i) => i && used.add(i)); }
    const { data: imgs, error: e2 } = await db.from('question_images').select('id,created_at').limit(50000);
    check(e2);
    const cutoff = new Date(Date.now() - 3600000).toISOString();
    const junk = imgs.filter((i) => !used.has(i.id) && i.created_at < cutoff).map((i) => i.id);
    for (let i = 0; i < junk.length; i += 100) {
      const { error: e3 } = await db.from('question_images').delete().in('id', junk.slice(i, i + 100));
      check(e3);
    }
    res.json({ removed: junk.length, kept: imgs.length - junk.length });
  }));
}

module.exports = { registerImages };
