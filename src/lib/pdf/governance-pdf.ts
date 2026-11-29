import {join} from 'node:path';
import PDFDocument from 'pdfkit';
import {PRODUCT_NAME} from '@/lib/constants';
import type {GovernanceReport, ReportBlock, ReportTable} from '@/lib/ui/governance-report';

/**
 * [51] Lays out the governance report as an A4 PDF with pdfkit (pure JavaScript, no browser; docs/adr/0004).
 * Obsidian branding: Poppins headings, Inter text, the brand purple only for the title rule and section
 * markers, so it reads the same in greyscale. Text is drawn as text, never interpreted, so names from the
 * register cannot change the document. The same report and generation time give the same bytes.
 */

/** Colours from docs/design/tokens.md (the PDF cannot read the theme's CSS variables). */
const COLOR = {accent: '#612CCC', text: '#1E1830', secondary: '#6E697E', border: '#E7E4EE'} as const;

/**
 * Each face comes as two font files: the Latin subset (ASCII, Western European letters, punctuation) and the
 * Latin Extended one (Polish, Czech, Turkish and other Latin letters), chosen character by character.
 */
type Face = 'heading' | 'body' | 'strong';
const FACE_FILES: Record<Face, {family: string; latin: string; extended: string}> = {
  heading: {family: 'poppins', latin: 'poppins-latin-600-normal.woff', extended: 'poppins-latin-ext-600-normal.woff'},
  body: {family: 'inter', latin: 'inter-latin-400-normal.woff', extended: 'inter-latin-ext-400-normal.woff'},
  strong: {family: 'inter', latin: 'inter-latin-600-normal.woff', extended: 'inter-latin-ext-600-normal.woff'},
};
const EXTENDED = '-ext';
/** Code points the Latin Extended files hold and the Latin ones do not. */
const LATIN_EXTENDED_RANGES: readonly [number, number][] = [
  [0x0100, 0x024f],
  [0x1e00, 0x1eff],
  [0x2c60, 0x2c7f],
  [0xa720, 0xa7ff],
];
/** Characters neither file has, written as words instead (the history's "Ana → Ben" reads "Ana to Ben"). */
const SPELLED_OUT: Record<string, string> = {'→': 'to'};
/** AC5: no email address in the PDF, even one typed into a free-text note or title. */
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const EMAIL_REMOVED = '[email address removed]';

const SIZE = {title: 26, section: 15, heading: 11, body: 9.5, small: 8} as const;
const MARGIN = 56;
const CELL_PADDING = 4;
/** A section starts on a new page when less than this is left. */
const SECTION_MIN_SPACE = 140;

type Doc = PDFKit.PDFDocument;
type TextOptions = PDFKit.Mixins.TextOptions;

const contentWidth = (doc: Doc) => doc.page.width - MARGIN * 2;
const bottom = (doc: Doc) => doc.page.height - MARGIN;

function ensureSpace(doc: Doc, needed: number): void {
  if (doc.y + needed > bottom(doc)) {
    doc.addPage();
  }
}

/** The text as it may be printed: no email addresses, and words for the characters no font file has. */
export function printable(text: string): string {
  return text.replace(EMAIL, EMAIL_REMOVED).replace(/[→]/g, (char) => SPELLED_OUT[char] ?? char);
}

const isExtended = (char: string) => {
  const point = char.codePointAt(0) ?? 0;
  return LATIN_EXTENDED_RANGES.some(([low, high]) => point >= low && point <= high);
};

/** The text cut into runs, each for one of the face's two files. */
function runs(text: string): {isExtended: boolean; text: string}[] {
  const result: {isExtended: boolean; text: string}[] = [];
  for (const char of text) {
    const extended = isExtended(char);
    const last = result.at(-1);
    if (last && last.isExtended === extended) {
      last.text += char;
    } else {
      result.push({isExtended: extended, text: char});
    }
  }
  return result;
}

/** Writes text in a face, switching file where a letter needs it; with x and y it starts there. */
function write(doc: Doc, text: string, face: Face, size: number, color: string, options: TextOptions = {}, at?: {x: number; y: number}): void {
  const parts = runs(printable(text));
  doc.fontSize(size).fillColor(color);
  parts.forEach((part, index) => {
    doc.font(part.isExtended ? `${face}${EXTENDED}` : face);
    const runOptions = {...options, continued: index < parts.length - 1};
    if (index === 0 && at) {
      doc.text(part.text, at.x, at.y, runOptions);
    } else {
      doc.text(part.text, runOptions);
    }
  });
}

/** The height text takes at a width (measured in the Latin file; the extended letters are the same size). */
function measure(doc: Doc, text: string, face: Face, size: number, width: number): number {
  return doc.font(face).fontSize(size).heightOfString(printable(text), {width});
}

function cover(doc: Doc, report: GovernanceReport): void {
  write(doc, PRODUCT_NAME, 'strong', SIZE.heading, COLOR.secondary);
  doc.moveDown(0.5);
  write(doc, report.title, 'heading', SIZE.title, COLOR.text);
  doc.moveDown(0.3);
  doc.rect(MARGIN, doc.y, 64, 3).fill(COLOR.accent);
  doc.moveDown(1.5);
  for (const {label, value} of report.cover) {
    write(doc, label.toUpperCase(), 'strong', SIZE.small, COLOR.secondary);
    write(doc, value, 'body', SIZE.body + 1, COLOR.text, {width: contentWidth(doc)});
    doc.moveDown(0.8);
  }
}

/**
 * Column widths from how wide the text really is: each column is at least as wide as its widest word (so
 * no word is split, such as "Critical"), and the room left goes to the columns with the most to say.
 */
function columnWidths(doc: Doc, t: ReportTable): number[] {
  const width = (text: string, face: Face) => doc.font(face).fontSize(SIZE.body).widthOfString(printable(text));
  const columns = t.columns.map((header, index) => {
    const cells = t.rows.map((row) => row[index] ?? '');
    const words = [header, ...cells].flatMap((text) => text.split(/\s+/));
    const narrowest = Math.max(width(header, 'strong'), ...words.map((word) => width(word, 'body'))) + CELL_PADDING * 2;
    const widest = Math.max(width(header, 'strong'), ...cells.map((cell) => width(cell, 'body'))) + CELL_PADDING * 2;
    return {narrowest, extra: Math.max(0, widest - narrowest)};
  });
  const available = contentWidth(doc);
  const minimum = columns.reduce((sum, column) => sum + column.narrowest, 0);
  if (minimum >= available) {
    return columns.map((column) => (column.narrowest * available) / minimum);
  }
  const extra = columns.reduce((sum, column) => sum + column.extra, 0);
  const left = available - minimum;
  return columns.map((column) => column.narrowest + (extra > 0 ? (column.extra * left) / extra : left / columns.length));
}

const rowHeight = (doc: Doc, cells: string[], widths: number[], face: Face) =>
  Math.max(...cells.map((cell, index) => measure(doc, cell, face, SIZE.body, widths[index] - CELL_PADDING * 2))) + CELL_PADDING * 2;

function row(doc: Doc, cells: string[], widths: number[], face: Face): void {
  const height = rowHeight(doc, cells, widths, face);
  const top = doc.y;
  let x = MARGIN;
  cells.forEach((cell, index) => {
    write(doc, cell, face, SIZE.body, COLOR.text, {width: widths[index] - CELL_PADDING * 2}, {x: x + CELL_PADDING, y: top + CELL_PADDING});
    x += widths[index];
  });
  doc.moveTo(MARGIN, top + height).lineTo(MARGIN + contentWidth(doc), top + height).lineWidth(0.5).strokeColor(COLOR.border).stroke();
  doc.x = MARGIN;
  doc.y = top + height;
}

/** A table; its header row is never left alone at the foot of a page, and comes again on each new page. */
function drawTable(doc: Doc, t: ReportTable): void {
  const widths = columnWidths(doc, t);
  const header = rowHeight(doc, t.columns, widths, 'strong');
  ensureSpace(doc, header + (t.rows[0] ? rowHeight(doc, t.rows[0], widths, 'body') : 0));
  row(doc, t.columns, widths, 'strong');
  for (const cells of t.rows) {
    const height = rowHeight(doc, cells, widths, 'body');
    if (doc.y + height > bottom(doc)) {
      doc.addPage();
      row(doc, t.columns, widths, 'strong');
    }
    row(doc, cells, widths, 'body');
  }
  if (t.more > 0) {
    doc.moveDown(0.3);
    write(doc, `and ${t.more} more (see the register)`, 'body', SIZE.small, COLOR.secondary);
  }
}

function block(doc: Doc, b: ReportBlock): void {
  if (b.heading) {
    ensureSpace(doc, 48);
    write(doc, b.heading, 'heading', SIZE.heading, COLOR.text, {width: contentWidth(doc)});
    doc.moveDown(0.3);
  }
  for (const line of b.lines ?? []) {
    write(doc, line, 'body', SIZE.body + 0.5, COLOR.text, {width: contentWidth(doc)});
    doc.moveDown(0.4);
  }
  if (b.table && b.table.rows.length > 0) {
    drawTable(doc, b.table);
  } else if (b.empty) {
    write(doc, b.empty, 'body', SIZE.body, COLOR.secondary);
  }
  doc.moveDown(0.9);
}

function footers(doc: Doc, report: GovernanceReport): void {
  const {start, count} = doc.bufferedPageRange();
  const workspace = report.cover[0]?.value ?? '';
  for (let index = start; index < start + count; index++) {
    doc.switchToPage(index);
    // The footer sits in the bottom margin; without lifting the margin, pdfkit would start a new page for it.
    const margin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const text = `${PRODUCT_NAME} · ${report.title} · ${workspace} · Page ${index + 1} of ${count}`;
    write(doc, text, 'body', SIZE.small, COLOR.secondary, {width: contentWidth(doc), lineBreak: false}, {x: MARGIN, y: doc.page.height - MARGIN / 2});
    doc.page.margins.bottom = margin;
  }
}

/** The report as PDF bytes. `generatedAt` is also the document's creation date, so the output repeats exactly. */
export function renderGovernancePdf(report: GovernanceReport, generatedAt: Date): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    bufferPages: true,
    info: {Title: report.title, Author: PRODUCT_NAME, Creator: PRODUCT_NAME, Producer: PRODUCT_NAME, CreationDate: generatedAt, ModDate: generatedAt},
  });
  for (const [face, {family, latin, extended}] of Object.entries(FACE_FILES)) {
    const files = join(process.cwd(), 'node_modules', '@fontsource', family, 'files');
    doc.registerFont(face, join(files, latin));
    doc.registerFont(`${face}${EXTENDED}`, join(files, extended));
  }
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  cover(doc, report);
  report.sections.forEach((section, index) => {
    if (index === 0) {
      doc.addPage();
    } else {
      ensureSpace(doc, SECTION_MIN_SPACE);
    }
    doc.rect(MARGIN, doc.y + 3, 3, SIZE.section).fill(COLOR.accent);
    write(doc, section.title, 'heading', SIZE.section, COLOR.text, {}, {x: MARGIN + 10, y: doc.y});
    doc.x = MARGIN;
    doc.moveDown(0.6);
    for (const b of section.blocks) {
      block(doc, b);
    }
  });
  footers(doc, report);
  doc.end();
  return done;
}
