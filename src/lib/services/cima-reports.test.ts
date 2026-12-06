import {describe, expect, it} from 'vitest';
import {CIMA_REPORT_KIND, REPORT_COLUMN, REPORT_PDF_ROWS_MAX} from '@/lib/constants';
import {reportDocument, reportPdf, type ReportCover, type ReportRows} from './cima-reports';

/** [106] The report document behind the PDF and the preview, on a large entity. Fictional names only. */

const COVER: ReportCover = {
  legalName: 'Harbour Trust Ltd',
  asOf: '2026-12-06',
  pack: null,
  owners: ['Morgan Admin'],
  generatedAt: new Date('2026-12-06T10:00:00Z'),
  generatedByName: null,
  approvedByName: null,
  approvedAt: null,
  isRedacted: false,
};

const HEADER = ['Record id', 'Title', 'Treatment', 'Owner', REPORT_COLUMN.gaps, REPORT_COLUMN.evidence, REPORT_COLUMN.evidenceDetail];

/** A risk register of `count` records, each with a gap and an evidence note. */
function largeRegister(count: number): ReportRows {
  const records = Array.from({length: count}, (_, index) => [`risk-${index}`, `Risk ${index}`, 'Not recorded', 'No accountable owner', 'Owner missing', '', `Evidence note ${index}`]);
  return [HEADER, ...records];
}

describe('[106] CIMA report document', () => {
  it('limits: every section of a large entity’s PDF and preview stops at REPORT_PDF_ROWS_MAX rows and counts the rest, so the PDF stays quick to draw', async () => {
    const count = REPORT_PDF_ROWS_MAX * 25;
    const report = reportDocument(CIMA_REPORT_KIND.risks, largeRegister(count), COVER, []);
    const tables = report.sections.flatMap((section) => section.blocks.flatMap((block) => ('table' in block && block.table ? [block.table] : [])));
    expect(tables).toHaveLength(3);
    for (const table of tables) {
      expect(table.rows).toHaveLength(REPORT_PDF_ROWS_MAX);
      expect(table.more).toBe(count - REPORT_PDF_ROWS_MAX);
    }
    const started = Date.now();
    expect((await reportPdf(report, COVER.generatedAt)).subarray(0, 5).toString()).toBe('%PDF-');
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
