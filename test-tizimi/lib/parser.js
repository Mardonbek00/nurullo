'use strict';

/**
 * Matndan savollarni ajratib oladi. Format (savollar orasida bo'sh qator):
 *
 *   1. Savol matni?
 *   A) variant
 *   B) variant
 *   C) variant
 *   Javob: B
 *   Izoh: ixtiyoriy tushuntirish
 */
function parseQuestions(raw) {
  const blocks = String(raw || '')
    .replace(/\r/g, '')
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  const questions = [];
  const errors = [];

  blocks.forEach((block, i) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const text = [];
    const options = [];
    let answer = null;
    let explanation = '';

    for (const line of lines) {
      let m;
      if ((m = line.match(/^(?:javob|answer|to['ʻ’`]g['ʻ’`]ri javob)\s*[:\-]\s*\(?([A-Fa-f])\b/i))) {
        answer = m[1].toUpperCase().charCodeAt(0) - 65;
      } else if ((m = line.match(/^(?:izoh|explanation)\s*[:\-]\s*(.+)$/i))) {
        explanation = m[1].trim();
      } else if (
        (m = line.match(/^\(?([A-Fa-f])[).]\s*(.+)$/)) &&
        m[1].toUpperCase().charCodeAt(0) - 65 === options.length
      ) {
        options.push(m[2].trim());
      } else if (options.length === 0) {
        text.push(line);
      } else {
        options[options.length - 1] += ' ' + line; // ko'p qatorli variant
      }
    }

    const qText = text.join(' ').replace(/^\d+\s*[.)]\s*/, '').trim();
    const label = `${i + 1}-blok`;
    if (!qText) return errors.push(`${label}: savol matni topilmadi`);
    if (options.length < 2) return errors.push(`${label}: kamida 2 ta variant kerak`);
    if (options.length > 6) return errors.push(`${label}: variantlar 6 tadan oshmasin`);
    if (answer === null) return errors.push(`${label}: "Javob: X" qatori topilmadi`);
    if (answer >= options.length) return errors.push(`${label}: javob harfi variantlar ichida yo'q`);

    questions.push({ text: qText, options, correct_index: answer, explanation });
  });

  return { questions, errors };
}

module.exports = { parseQuestions };
