import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import type { PastPaper } from '../types';
import {
  buildAnnotatedPdfBytes,
  buildExportFilename,
  computeCorrectionCounts,
  computeGradeBand,
  computePaperTotals,
  estimateExportPdfPageCount,
  getExportScopePages,
  toWinAnsiSafeText,
  wrapAsciiLines,
} from './pdfExport';

// Valid 1x1 white PNG encoded in base64
const SAMPLE_PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

function makeSamplePaper(): PastPaper {
  return {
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
    markSchemeSummary:
      'M1 for resolving forces horizontally; A1 for correct acceleration value with units.',
    markSchemeSources: [
      {
        title: 'Edexcel Mark Scheme',
        uri: 'https://example.com/mark-scheme/' + 'very-long-segment/'.repeat(10),
      },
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
          {
            id: 'a2',
            kind: 'cross',
            markCode: 'A0',
            label: 'Missing negative sign in deceleration equation',
            x: 680,
            y: 520,
            tone: 'deducted',
          },
        ],
        criteria: [
          {
            question: 'Q1(a)',
            awardedMarks: 3,
            maxMarks: 3,
            schemePoints: ['Resolve forces horizontally', 'Apply F = ma'],
            examinerNote: 'Clear setup and exact substitution.',
          },
          {
            question: 'Q1(b)',
            awardedMarks: 1,
            maxMarks: 3,
            schemePoints: ['State negative sign', 'Give answer to 3 s.f.'],
            examinerNote: 'Direction sign dropped in final step.',
          },
        ],
        pageScoreAwarded: 4,
        pageScoreTotal: 6,
      },
      {
        pageNumber: 2,
        originalImageUrl: SAMPLE_PNG_1X1,
        annotatedImageUrl: SAMPLE_PNG_1X1,
        annotations: [],
        criteria: [],
      },
    ],
  };
}

test('toWinAnsiSafeText normalizes smart typography to WinAnsi-safe ASCII', () => {
  assert.equal(
    toWinAnsiSafeText('“Check” Q1 — √x → 5 ✓'),
    '"Check" Q1 - x -> 5 [OK]'
  );
});

test('wrapAsciiLines hard-breaks ultra-long URLs without exceeding maxChars', () => {
  const longToken = 'https://example.com/' + 'a'.repeat(120);
  const lines = wrapAsciiLines(longToken, 40);
  assert.ok(lines.length >= 3);
  for (const line of lines) {
    assert.ok(line.length <= 40);
  }
});

test('computePaperTotals aggregates awarded marks and checked pages across paper', () => {
  const paper = makeSamplePaper();
  paper.pages[1] = {
    ...paper.pages[1],
    pageScoreAwarded: 8,
    pageScoreTotal: 10,
  };

  const totals = computePaperTotals(paper);
  assert.equal(totals.awarded, 12);
  assert.equal(totals.total, 16);
  assert.equal(totals.checkedPages, 2);
  assert.equal(totals.totalPages, 2);
});

test('computeCorrectionCounts buckets awarded, deducted, and guidance tones', () => {
  const paper = makeSamplePaper();
  paper.pages[1].annotations = [
    {
      id: 'g1',
      kind: 'note',
      label: 'Remember units',
      x: 500,
      y: 200,
      tone: 'guidance',
    },
  ];
  const counts = computeCorrectionCounts(paper.pages);
  assert.deepEqual(counts, { awarded: 1, deducted: 1, guidance: 1, total: 3 });
});

test('computeGradeBand maps percentages cleanly across exam grade boundaries', () => {
  assert.equal(computeGradeBand(94).grade, 'A*');
  assert.equal(computeGradeBand(82).grade, 'A');
  assert.equal(computeGradeBand(71).grade, 'B');
  assert.equal(computeGradeBand(63).grade, 'C');
  assert.equal(computeGradeBand(50).grade, 'D');
  assert.equal(computeGradeBand(42).grade, 'E');
  assert.equal(computeGradeBand(25).grade, 'U');
});

test('getExportScopePages filters all, checked, and current page accurately', () => {
  const paper = makeSamplePaper();
  // Remove annotatedImageUrl on page 2 so only page 1 counts as evaluated
  delete paper.pages[1].annotatedImageUrl;

  assert.equal(getExportScopePages(paper, 'all').length, 2);
  assert.deepEqual(
    getExportScopePages(paper, 'checked').map((p) => p.pageNumber),
    [1]
  );
  assert.deepEqual(
    getExportScopePages(paper, 'current', 2).map((p) => p.pageNumber),
    [2]
  );
});

test('buildExportFilename builds clean scope-aware PDF filenames', () => {
  const paper = makeSamplePaper();
  assert.equal(
    buildExportFilename(paper, 'all'),
    '9ma0-03-markmate-annotated.pdf'
  );
  assert.equal(
    buildExportFilename(paper, 'checked'),
    '9ma0-03-checked-pages-markmate.pdf'
  );
  assert.equal(
    buildExportFilename(paper, 'current', 2),
    '9ma0-03-page-2-markmate-annotated.pdf'
  );
});

test('estimateExportPdfPageCount reflects selected report sections and scope', () => {
  const paper = makeSamplePaper();
  assert.equal(
    estimateExportPdfPageCount(paper, {
      scope: 'all',
      includeCoverSummary: true,
      includeCorrectionsLog: true,
      includeMarkScheme: true,
    }),
    5 // 2 paper pages + 1 cover + 1 corrections + 1 scheme
  );
  assert.equal(
    estimateExportPdfPageCount(paper, {
      scope: 'all',
      includeCoverSummary: false,
      includeCorrectionsLog: false,
      includeMarkScheme: false,
    }),
    2 // paper pages only
  );
});

test('buildAnnotatedPdfBytes exports full report with cover summary, corrections log, and scheme pages', async () => {
  const paper = makeSamplePaper();
  const pdfBytes = await buildAnnotatedPdfBytes({ paper });
  assert.ok(pdfBytes.byteLength > 1000);

  const loaded = await PDFDocument.load(pdfBytes);
  // 2 annotated pages + 1 cover score summary + 1 corrections/criteria breakdown + 1 marking scheme & sources
  assert.equal(loaded.getPageCount(), 5);
});

test('buildAnnotatedPdfBytes respects scoped current-page export and solved worksheet mode', async () => {
  const paper = makeSamplePaper();

  const currentOnly = await buildAnnotatedPdfBytes({
    paper,
    options: {
      scope: 'current',
      currentPageNumber: 1,
      includeCoverSummary: true,
      includeCorrectionsLog: false,
      includeMarkScheme: false,
    },
  });
  const loadedCurrent = await PDFDocument.load(currentOnly);
  // 1 exam page + 1 cover score summary
  assert.equal(loadedCurrent.getPageCount(), 2);

  const solvedOnly = await buildAnnotatedPdfBytes({
    paper,
    documentKind: 'solved',
  });
  const loadedSolved = await PDFDocument.load(solvedOnly);
  // Solved worksheet mode exports only the rendered pages (no examiner report)
  assert.equal(loadedSolved.getPageCount(), 2);
});

test('buildAnnotatedPdfBytes exports discussion comments, candidate name, and reports progress', async () => {
  const paper = makeSamplePaper();
  const sampleComments = [
    {
      id: 'c1',
      paperId: paper.id,
      paperOwnerId: 'owner-1',
      isCommunityShared: true,
      authorId: 'u1',
      authorName: 'Amina Tutor',
      authorHandle: '@amina',
      text: 'Strong setup on Q1(a); watch the negative sign in part (b).',
      createdAt: '2026-06-12T10:00:00Z',
    },
  ];
  const progressEvents: string[] = [];

  assert.equal(
    estimateExportPdfPageCount(paper, {
      scope: 'all',
      includeCoverSummary: true,
      includeCorrectionsLog: true,
      includeMarkScheme: true,
      includeComments: true,
      commentsCount: sampleComments.length,
    }),
    6
  );

  const bytes = await buildAnnotatedPdfBytes({
    paper,
    comments: sampleComments,
    onProgress: (p) => progressEvents.push(p.stage),
    options: {
      scope: 'all',
      includeCoverSummary: true,
      includeCorrectionsLog: true,
      includeMarkScheme: true,
      includeComments: true,
      studentName: 'Omar Al-Harbi',
    },
  });

  const loaded = await PDFDocument.load(bytes);
  // 2 annotated pages + 1 cover + 1 corrections + 1 scheme + 1 discussion comments
  assert.equal(loaded.getPageCount(), 6);
  assert.ok(progressEvents.length >= 3);

  const withoutComments = await buildAnnotatedPdfBytes({
    paper,
    comments: sampleComments,
    options: {
      scope: 'all',
      includeComments: false,
    },
  });
  const loadedNoComments = await PDFDocument.load(withoutComments);
  assert.equal(loadedNoComments.getPageCount(), 5);
});

test('buildAnnotatedPdfBytes falls back cleanly when annotated image URL fails rasterization', async () => {
  const paper = makeSamplePaper();
  paper.pages[0] = {
    ...paper.pages[0],
    annotatedImageUrl: 'https://broken.example.com/missing.png',
  };

  let fallbackCalled = false;
  const bytes = await buildAnnotatedPdfBytes({
    paper,
    rasterizeFallback: async (url) => {
      if (url.includes('broken.example.com')) {
        throw new Error('CORS error');
      }
      return SAMPLE_PNG_1X1;
    },
    renderAnnotatedFallback: async () => {
      fallbackCalled = true;
      return SAMPLE_PNG_1X1;
    },
  });

  assert.equal(fallbackCalled, true);
  const loaded = await PDFDocument.load(bytes);
  assert.equal(loaded.getPageCount(), 5);
});
