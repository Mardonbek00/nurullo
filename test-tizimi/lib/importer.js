'use strict';

const path = require('path');
const mammoth = require('mammoth');
const { PDFParse } = require('pdf-parse');

const LETTERS = 'ABCDEF';
const OPT_START = /^\(?[A-Fa-f][).]/;

const decode = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, '&');

const stripTags = (h) => decode(h.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

/** Qalin/tagiga chizilgan qism ulushi (0..1) */
function boldRatio(html) {
  let bold = 0;
  for (const m of html.matchAll(/<(strong|b|u)>([\s\S]*?)<\/\1>/gi)) bold += stripTags(m[2]).length;
  const total = stripTags(html).length || 1;
  return Math.min(1, bold / total);
}

/**
 * mammoth HTML'ini oddiy qatorlarga aylantiradi.
 * - Qalin yozilgan variantlar boshiga "*" qo'yiladi (to'g'ri javob belgisi sifatida)
 * - Ichma-ich avtomatik raqamlangan ro'yxatlar ("1." savol, "A)" variant) matnga aylantiriladi
 */
function htmlToLines(html) {
  const lines = [];
  const stack = []; // ro'yxatlar: { type, n }
  let buf = '';
  let pendingLi = null; // { depth, n }
  let inRow = false; // jadval qatori ichida: katakchalar bitta qatorga yig'iladi

  const flush = (hasNestedList = false) => {
    const rawHtml = buf;
    buf = '';
    let text = stripTags(rawHtml);
    if (!text) { return; }
    if (pendingLi) {
      const { depth, n, type } = pendingLi;
      if (type === 'ol') {
        if (depth >= 2 && !/^(\d+[.)]|\(?[A-Fa-f][).])/.test(text)) text = `${LETTERS[(n - 1) % 6]}) ${text}`;
        else if (depth === 1 && hasNestedList && !/^\d+[.)]/.test(text)) text = `${n}. ${text}`;
      }
      pendingLi = null;
    }
    if (OPT_START.test(text) && boldRatio(rawHtml) >= 0.6) text = '*' + text;
    lines.push(text);
  };

  const re = /<(\/?)(ol|ul|li|p|h[1-6]|br|tr|td|th|table)\b[^>]*>|<[^>]+>|[^<]+/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[2] && m[2].toLowerCase();
    const closing = m[1] === '/';
    if (!tag) { buf += m[0]; continue; }
    if (tag === 'ol' || tag === 'ul') {
      if (!closing) { flush(true); stack.push({ type: tag, n: 0 }); } else { flush(); stack.pop(); }
    } else if (tag === 'li') {
      if (!closing) {
        flush();
        const top = stack[stack.length - 1];
        if (top) { top.n++; pendingLi = { depth: stack.length, n: top.n, type: top.type }; }
      } else flush();
    } else if (tag === 'td' || tag === 'th') {
      if (closing) buf += ' '; // jadval qatori bitta qator bo'lib o'qiladi
    } else if (tag === 'tr') {
      flush();
      inRow = !closing;
    } else if (inRow) buf += ' '; // jadval katakchasi ichidagi p/br
    else flush(); // p, h*, br, table
  }
  flush();
  return lines;
}

async function docxToText(buffer) {
  const { value } = await mammoth.convertToHtml({ buffer }, { styleMap: ['u => u'] });
  return htmlToLines(value).join('\n');
}

async function pdfToText(buffer) {
  const parser = new PDFParse({ data: buffer });
  try {
    const r = await parser.getText();
    return r.text || '';
  } finally {
    await parser.destroy().catch(() => {});
  }
}

class ImportError extends Error {}

async function extractText(filename, buffer) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  try {
    if (ext === '.docx') return await docxToText(buffer);
    if (ext === '.pdf') return await pdfToText(buffer);
    if (ext === '.txt') return buffer.toString('utf8');
  } catch (e) {
    console.error('[import]', e.message);
    throw new ImportError("Faylni o'qib bo'lmadi. Fayl buzilgan yoki parol bilan himoyalangan bo'lishi mumkin");
  }
  throw new ImportError("Faqat .docx, .pdf yoki .txt fayllar qabul qilinadi (eski .doc formatini .docx qilib saqlang)");
}

module.exports = { extractText, htmlToLines, ImportError };
