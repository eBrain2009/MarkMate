import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import type { PastPaper } from '../types';
import {
  buildAnnotatedPdfBytes,
  computePaperTotals,
  toWinAnsiSafeText,
} from './pdfExport';

// Valid 1x1 white PNG encoded in base64
const SAMPLE_PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

test('toWinAnsiSafeText normalizes smart typography to WinAnsi-safe ASCII', () => {
  assert.equal(
    toWinAnsiSafeText('“Check” Q1 — √x → 5 ✓'),
    '"Check" Q1 - x -> 5 [OK]'
  );
});

test('computePaperTotals aggregates awarded marks and checked pages across paper', () => {
  const paper: PastPaper = {
    id: 'paper-1',
    title: 'Pure Mathematics 1',
    board: 'Cambridge CAIE',
    subject: 'Mathematics',
    paperCode: '9709/12',
    session: 'May/June 2024',
    level: 'A-Level',
    sharedBy: 'Tester',
    isCommunityShared: true,
    createdAt: '2026-01-01T00:00:00Z',
    totalMarks: 75,
    checkCount: 1,
    pages: [
      {
        pageNumber: 1,
        originalImageUrl: SAMPLE_PNG_1X1,
        annotatedImageUrl: SAMPLE_PNG_1X1,
        annotations: [],
        criteria: [],
        pageScoreAwarded: 8,
        pageScoreTotal: 10,
      },
      {
        pageNumber: 2,
        originalImageUrl: SAMPLE_PNG_1X1,
        annotatedImageUrl: SAMPLE_PNG_1X1,
        annotations: [],
        criteria: [],
        pageScoreAwarded: 12,
        pageScoreTotal: 15,
      },
    ],
  };

  const totals = computePaperTotals(paper);
  assert.equal(totals.awarded, 20);
  assert.equal(totals.total, 25);
  assert.equal(totals.checkedPages, 2);
  assert.equal(totals.totalPages, 2);
});

test('buildAnnotatedPdfBytes exports all pages plus examiner summary page as valid PDF', async () => {
  const paper: PastPaper = {
    id: 'paper-pdf',
    title: 'Mechanics M1 Mock',
    board: 'Edexcel',
    subject: 'Mathematics',
    paperCode: '9MA0/03',
    session: 'June 2024',
    level: 'A-Level',
    sharedBy: 'Tester',
    isCommunityShared: true,
    createdAt: '2026-01-01T00:00:00Z',
    totalMarks: 50,
    checkCount: 1,
    markSchemeSummary: 'M1 for resolving forces horizontally; A1 for acceleration.',
    markSchemeSources: [
      { title: 'Edexcel Mark Scheme', uri: 'https://example.com/ms' },
    ],
    pages: [
      {
        pageNumber: 1,
        originalImageUrl: SAMPLE_PNG_1X1,
        annotatedImageUrl: SAMPLE_PNG_1X1,
        annotations: [
          {
            id: 'a1',
            kind: 'tick',
            markCode: 'M1',
            label: 'Correct force resolution',
            x: 700,
            y: 300,
            tone: 'awarded',
          },
        ],
        criteria: [
          {
            question: 'Q1(a)',
            awardedMarks: 3,
            maxMarks: 3,
            schemePoints: ['Resolve forces horizontally'],
            examinerNote: 'Clear setup.',
          },
        ],
        pageScoreAwarded: 3,
        pageScoreTotal: 3,
      },
      {
        pageNumber: 2,
        originalImageUrl: SAMPLE_PNG_1X1,
        annotatedImageUrl: SAMPLE_PNG_1X1,
        annotations: [],
        criteria: [],
        pageScoreAwarded: 0,
        pageScoreTotal: 2,
      },
    ],
  };

  const pdfBytes = await buildAnnotatedPdfBytes({ paper });
  assert.ok(pdfBytes.byteLength > 500);

  const loaded = await PDFDocument.load(pdfBytes);
  // 2 annotated pages + 1 examiner report summary page
  assert.equal(loaded.getPageCount(), 3);
});
