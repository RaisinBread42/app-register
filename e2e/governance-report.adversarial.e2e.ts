import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';

/** [51] Adversarial e2e for the board-ready PDF: what one click costs the server, and whether the PDF says what the board says. */

const REPORT_PATH = '/governance/report';
const SAVED = `${E2E.artifactsDir}/governance-report-adversarial.pdf`;

async function pdfText(bytes: Buffer): Promise<string> {
  const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false}).promise;
  const pages: string[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const content = await (await pdf.getPage(number)).getTextContent();
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
  }
  return pages.join('\n').replace(/\s+/g, ' ');
}

test('ADV-51-E1 one click on Export PDF asks the server for the report once (each request reads every list and builds the whole PDF)', async ({page}) => {
  await page.goto('/governance');
  await expect(page.getByRole('heading', {name: 'Executive summary'})).toBeVisible();
  const requests: string[] = [];
  page.on('response', async (response) => {
    const request = response.request();
    if (new URL(request.url()).pathname === REPORT_PATH) {
      const size = await response.body().then((body) => body.length).catch(() => 'n/a');
      requests.push(`${request.method()} ${request.url()} rsc=${request.headers()['rsc'] ?? '-'} → ${response.status()} ${response.headers()['content-type']} ${size} bytes`);
    }
  });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Export PDF'}).click()]);
  await download.saveAs(SAVED);
  await page.waitForTimeout(1_000);
  expect(requests, requests.join('\n')).toHaveLength(1);
});

test('ADV-51-E2 the PDF\'s executive summary is the board\'s, sentence for sentence', async ({page}) => {
  await page.goto('/governance');
  const card = page.getByRole('heading', {name: 'Executive summary'}).locator('xpath=..');
  const board = (await card.innerText()).split('\n').map((line) => line.trim()).filter((line) => line && line !== 'Executive summary');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Export PDF'}).click()]);
  await download.saveAs(SAVED);
  const text = await pdfText(readFileSync(SAVED));
  for (const sentence of board) {
    expect(text).toContain(sentence);
  }
});
