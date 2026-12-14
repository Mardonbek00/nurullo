'use strict';

/**
 * Matndan savollarni ajratib oladi (Word/PDF dan olingan matn ham, qo'lda yozilgan ham).
 * Javobi topilmagan savollar ham qaytariladi (correct_index = null) — keyin qo'lda belgilanadi.
 *
 * Qo'llab-quvvatlanadigan belgilar:
 *   1. Savol matni?            (raqamli yoki raqamsiz)
 *   A) variant  /  A. variant  /  a) variant  (bir qatorda ham bo'lishi mumkin: A) 3 B) 4 C) 5)
 *   Javob: B   |  To'g'ri javob: B  |  Answer: B
 *   *B) variant  yoki  +B) variant   — to'g'ri javob belgisi (Word'da qalin yozilgan variant ham shunday o'qiladi)
 *   Izoh: tushuntirish
 *   Oxirida kalit:  "Javoblar: 1-B 2-C 3-A ..."  yoki  1-B / 2. C / 3) A  qatorlari
 */

const NUM_RE = /^(\d{1,4})\s*[.)]\s*(\S.*)$/;
const OPT_RE = /^([*+#✓✔])?\s*\(?([A-Fa-f])[).]\s*(\S.*)$/;
const ANS_RE = /^(?:to['ʻ’‘`]g['ʻ’‘`]ri\s+)?(?:javob|answer)\s*[:=\-–]?\s*\(?([A-Fa-f])(?![A-Za-z])/i;
const EXPL_RE = /^(?:izoh|tushuntirish|explanation)\s*[:\-–]\s*(\S.*)$/i;
const KEY_HEAD = /^(?:to['ʻ’‘`]g['ʻ’‘`]ri\s+)?(?:javoblar(?:\s+kaliti)?|kalit(?:lar)?|answers|answer\s+key|keys)\s*[:.\-]?\s*(.*)$/i;
const PAIR_RE = /(\d{1,4})\s*[-.):=]?\s*([A-Fa-f])(?![A-Za-z0-9])/g;
const PAIR_LINE = /^(?:\d{1,4}\s*[-.):=]?\s*[A-Fa-f][\s,;.]*)+$/;

const letterIdx = (ch) => ch.toUpperCase().charCodeAt(0) - 65;
const short = (s) => (s.length > 60 ? s.slice(0, 57) + '…' : s);

/** "3 B) 4 C) 5" ko'rinishidagi bir qatorli variantlarni ajratadi */
function splitInline(text, nextIdx) {
  const re = /\s\(?([A-Fa-f])[).]\s+/g;
  const cuts = [];
  let expect = nextIdx;
  let m;
  while ((m = re.exec(text))) {
    if (letterIdx(m[1]) === expect) { cuts.push([m.index, m.index + m[0].length]); expect++; }
  }
  if (!cuts.length) return [text];
  const parts = [text.slice(0, cuts[0][0])];
  cuts.forEach(([, end], i) => parts.push(text.slice(end, i + 1 < cuts.length ? cuts[i + 1][0] : undefined)));
  return parts.map((p) => p.trim());
}

/** Oxiridagi javoblar kalitini asosiy matndan ajratadi */
function splitKey(lines) {
  const count = (s) => (s.match(PAIR_RE) || []).length;
  for (let i = Math.floor(lines.length * 0.3); i < lines.length; i++) {
    const m = lines[i].match(KEY_HEAD);
    if (m) {
      const rest = [m[1], ...lines.slice(i + 1)].join(' ');
      if (count(rest) >= 1) return { body: lines.slice(0, i), keyText: rest }; // sarlavha bor — 1 ta juftlik yetarli
    }
  }
  let k = lines.length;
  while (k > 0 && PAIR_LINE.test(lines[k - 1])) k--;
  const tail = lines.slice(k).join(' ');
  if (k < lines.length && count(tail) >= 3) return { body: lines.slice(0, k), keyText: tail };
  return { body: lines, keyText: '' };
}

function parseLoose(raw) {
  const warnings = [];
  let lines = String(raw || '').replace(/\r/g, '').split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  lines = lines.filter((l) => !/^[-–—\s]*\d{1,3}[-–—\s]*$/.test(l) // sahifa raqamlari
    && !/^[-–—\s]*\d{1,3}\s*(?:\/|of|dan)\s*\d{1,3}[-–—\s]*$/i.test(l)); // "1 / 2", "-- 1 of 2 --"

  const { body, keyText } = splitKey(lines);

  // Raqamli hujjatmi? (1., 2., ...) — shunga qarab yangi savol boshlanishini aniqlaymiz
  let numCount = 0;
  let aCount = 0;
  for (const l of body) {
    const o = l.match(OPT_RE);
    if (o) { if (letterIdx(o[2]) === 0) aCount++; } else if (NUM_RE.test(l)) numCount++;
  }
  const numbered = numCount > 0 && numCount >= aCount * 0.5;

  const out = [];
  let cur = null;
  const fresh = () => ({ text: [], options: [], marks: [], answer: null, explanation: '', num: null });

  const finalize = () => {
    if (!cur) return;
    const c = cur;
    cur = null;
    const text = c.text.join(' ').replace(/\s+/g, ' ').trim();
    if (!text && !c.options.length) return;
    if (c.options.length === 0) {
      if (/\?\s*$/.test(text)) warnings.push(`"${short(text)}": variantlar topilmadi`);
      return; // sarlavha yoki ortiqcha matn
    }
    if (c.options.length < 2) return warnings.push(`"${short(text)}": kamida 2 ta variant kerak`);
    if (c.options.length > 6) return warnings.push(`"${short(text)}": variantlar 6 tadan oshmasin`);
    if (!text) return warnings.push(`"${short(c.options[0])}…": savol matni topilmadi`);
    let answer = c.answer;
    if (answer === null) {
      if (c.marks.length === 1) answer = c.marks[0];
      else if (c.marks.length > 1 && c.marks.length < c.options.length) warnings.push(`"${short(text)}": bir nechta variant belgilangan`);
    }
    if (answer !== null && answer >= c.options.length) { warnings.push(`"${short(text)}": javob harfi variantlar ichida yo'q`); answer = null; }
    out.push({ text, options: c.options.map((o) => o.replace(/\s+/g, ' ').trim()), correct_index: answer, explanation: c.explanation, num: c.num });
  };

  for (const line of body) {
    let m;
    if ((m = line.match(ANS_RE)) && cur && cur.options.length) { cur.answer = letterIdx(m[1]); continue; }
    if ((m = line.match(EXPL_RE)) && cur && cur.options.length) { cur.explanation = m[1].trim(); continue; }

    m = line.match(OPT_RE);
    if (m && cur && cur.text.length && letterIdx(m[2]) === cur.options.length) {
      const parts = splitInline(m[3], cur.options.length + 1);
      if (m[1]) cur.marks.push(cur.options.length);
      parts.forEach((p) => cur.options.push(p));
      continue;
    }

    const n = line.match(NUM_RE);
    if (n && !m) {
      finalize();
      cur = fresh();
      cur.num = Number(n[1]);
      cur.text.push(n[2]);
      continue;
    }
    if (!cur) cur = fresh();
    if (cur.options.length >= 2 && !numbered && /^[^a-zа-яўқғҳ]/.test(line)) {
      // raqamsiz hujjat: variantlardan keyin bosh harf bilan boshlangan qator — yangi savol
      finalize();
      cur = fresh();
      cur.text.push(line);
    } else if (cur.options.length) {
      cur.options[cur.options.length - 1] += ' ' + line; // ko'p qatorli variant
    } else {
      cur.text.push(line);
    }
  }
  finalize();

  // Oxiridagi kalit bo'yicha javoblarni to'ldiramiz
  if (keyText) {
    const key = new Map();
    for (const k of keyText.matchAll(PAIR_RE)) if (!key.has(Number(k[1]))) key.set(Number(k[1]), letterIdx(k[2]));
    out.forEach((q, i) => {
      if (q.correct_index !== null) return;
      const v = q.num !== null ? key.get(q.num) : key.get(i + 1);
      if (v === undefined) return;
      if (v < q.options.length) q.correct_index = v;
      else warnings.push(`"${short(q.text)}": kalitdagi harf variantlar ichida yo'q`);
    });
  }

  const questions = out.slice(0, 1000).map(({ num, ...q }) => q);
  if (out.length > 1000) warnings.push("Faqat birinchi 1000 ta savol olindi");
  return { questions, warnings };
}

/** Eski interfeys: faqat javobi borlarni qaytaradi, qolganlari xatolar ro'yxatiga tushadi */
function parseQuestions(raw) {
  const { questions, warnings } = parseLoose(raw);
  const ok = questions.filter((q) => q.correct_index !== null);
  const errors = [...warnings, ...questions.filter((q) => q.correct_index === null).map((q) => `"${short(q.text)}": javob topilmadi`)];
  return { questions: ok, errors };
}

module.exports = { parseLoose, parseQuestions };
