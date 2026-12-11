'use strict';

const path = require('path');
const PDFDocument = require('pdfkit');
const {
  Document, Packer, Paragraph, TextRun, AlignmentType, Table, TableRow, TableCell,
  WidthType, PageBreak,
} = require('docx');

const FONT_DIR = path.dirname(require.resolve('dejavu-fonts-ttf/package.json'));
const FONT_R = path.join(FONT_DIR, 'ttf', 'DejaVuSans.ttf');
const FONT_B = path.join(FONT_DIR, 'ttf', 'DejaVuSans-Bold.ttf');
const LETTERS = 'ABCDEF';

const HEADER_LINE = "F.I.Sh: ______________________________   Sana: ______________   Ball: ________";

/* ------------------------------ WORD (.docx) ------------------------------ */
async function buildDocx(subject, questions, withAnswers) {
  const children = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [new TextRun({ text: subject.name, bold: true, size: 32 })],
    }),
  ];
  if (subject.description) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [new TextRun({ text: subject.description, italics: true, size: 22 })],
    }));
  }
  children.push(new Paragraph({ spacing: { after: 280 }, children: [new TextRun({ text: HEADER_LINE, size: 22 })] }));

  questions.forEach((q, i) => {
    children.push(new Paragraph({
      keepNext: true,
      spacing: { before: 200, after: 80 },
      children: [new TextRun({ text: `${i + 1}. ${q.text}`, bold: true })],
    }));
    q.options.forEach((o, j) => {
      children.push(new Paragraph({
        indent: { left: 500 },
        keepLines: true,
        children: [new TextRun({ text: `${LETTERS[j]}) ${o}` })],
      }));
    });
  });

  if (withAnswers) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
      children: [new TextRun({ text: 'Javoblar kaliti', bold: true, size: 30 })],
    }));
    const widths = [1000, 1500, 6500];
    const cell = (text, w, bold) => new TableCell({
      width: { size: w, type: WidthType.DXA },
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      children: [new Paragraph({ children: [new TextRun({ text: String(text), bold: !!bold })] })],
    });
    const rows = [new TableRow({
      tableHeader: true,
      children: [cell('№', widths[0], true), cell('Javob', widths[1], true), cell('To\'g\'ri variant', widths[2], true)],
    })];
    questions.forEach((q, i) => {
      rows.push(new TableRow({
        cantSplit: true,
        children: [
          cell(i + 1, widths[0]),
          cell(LETTERS[q.correct_index], widths[1], true),
          cell(q.options[q.correct_index], widths[2]),
        ],
      }));
    });
    children.push(new Table({ width: { size: 9000, type: WidthType.DXA }, columnWidths: widths, rows }));
  }

  const doc = new Document({
    title: subject.name,
    styles: { default: { document: { run: { font: 'Times New Roman', size: 24 } } } },
    sections: [{
      properties: { page: { margin: { top: 1000, bottom: 1000, left: 1200, right: 1000 } } },
      children,
    }],
  });
  return Packer.toBuffer(doc);
}

/* -------------------------------- PDF (.pdf) ------------------------------- */
function buildPdf(subject, questions, withAnswers, stream) {
  const M = 56;
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: M, bottom: M, left: M, right: M },
    bufferPages: true,
    info: { Title: subject.name },
  });
  doc.registerFont('R', FONT_R);
  doc.registerFont('B', FONT_B);
  doc.pipe(stream);

  const W = doc.page.width - M * 2;
  const bottom = () => doc.page.height - M;

  doc.font('B').fontSize(18).text(subject.name, M, doc.y, { width: W, align: 'center' });
  if (subject.description) {
    doc.moveDown(0.3).font('R').fontSize(10).fillColor('#555')
      .text(subject.description, M, doc.y, { width: W, align: 'center' }).fillColor('#000');
  }
  doc.moveDown(0.8).font('R').fontSize(10).text(HEADER_LINE, M, doc.y, { width: W });
  doc.moveDown(0.8);

  questions.forEach((q, i) => {
    const title = `${i + 1}. ${q.text}`;
    doc.font('B').fontSize(11.5);
    let h = doc.heightOfString(title, { width: W });
    doc.font('R').fontSize(11);
    q.options.forEach((o, j) => { h += doc.heightOfString(`${LETTERS[j]}) ${o}`, { width: W - 20 }) + 2; });
    if (doc.y + h > bottom()) doc.addPage();

    doc.font('B').fontSize(11.5).text(title, M, doc.y, { width: W });
    doc.moveDown(0.2).font('R').fontSize(11);
    q.options.forEach((o, j) => doc.text(`${LETTERS[j]}) ${o}`, M + 20, doc.y, { width: W - 20 }));
    doc.moveDown(0.7);
  });

  if (withAnswers) {
    doc.addPage();
    doc.font('B').fontSize(16).text('Javoblar kaliti', M, doc.y, { width: W, align: 'center' });
    doc.moveDown(0.8);
    const cols = 4;
    const colW = W / cols;
    const perCol = Math.ceil(questions.length / cols);
    const startY = doc.y;
    let maxY = startY;
    for (let c = 0; c < cols; c++) {
      let y = startY;
      for (let r = 0; r < perCol; r++) {
        const idx = c * perCol + r;
        if (idx >= questions.length) break;
        if (y + 16 > bottom()) { doc.addPage(); y = M; }
        doc.font('R').fontSize(11).text(
          `${idx + 1}.  ${LETTERS[questions[idx].correct_index]}`, M + c * colW, y, { width: colW, lineBreak: false },
        );
        y += 18;
      }
      maxY = Math.max(maxY, y);
    }
  }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    const mb = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('R').fontSize(9).fillColor('#777')
      .text(`${i + 1} / ${range.count}`, M, doc.page.height - 36, { width: W, align: 'center', lineBreak: false });
    doc.page.margins.bottom = mb;
  }
  doc.end();
}

module.exports = { buildDocx, buildPdf };
