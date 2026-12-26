import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMarkSchemeQuery,
  buildModelKnowledgeFallbackScheme,
  filterPastPapers,
  inferPaperMetadataFromFilename,
  isLocalDraftPaperId,
  normalizePaperCode,
  sanitizeAnnotations,
  summarizePageScore,
} from './papers.ts';
import {
  ApiGatewayHtmlError,
  isFatalAuthOrConfigClientError,
} from './apiResponse.ts';
import type { PastPaper } from '../types.ts';

const SAMPLE_PAPERS: PastPaper[] = [
  {
    id: 'p1',
    title: 'Pure Mathematics 3 (Paper 32)',
    board: 'Cambridge CAIE',
    subject: 'Mathematics',
    paperCode: '9709/32',
    session: 'May/June 2024',
    level: 'A-Level',
    sharedBy: 'Dr. A. Rahman',
    isCommunityShared: true,
    createdAt: '2026-11-28T10:00:00.000Z',
    totalMarks: 75,
    checkCount: 14,
    pages: [],
  },
  {
    id: 'p2',
    title: 'Pure Mathematics 1 (9MA0/01)',
    board: 'Edexcel',
    subject: 'Mathematics',
    paperCode: '9MA0/01',
    session: 'June 2024',
    level: 'A-Level',
    sharedBy: 'S. Patel',
    isCommunityShared: false,
    createdAt: '2026-11-29T10:00:00.000Z',
    totalMarks: 100,
    checkCount: 5,
    pages: [],
  },
];

test('normalizePaperCode trims and uppercases paper codes', () => {
  assert.equal(normalizePaperCode('  9709 / 32  '), '9709 / 32');
  assert.equal(normalizePaperCode('9ma0/01'), '9MA0/01');
});

test('filterPastPapers filters by exam board, query, and sharedOnly', () => {
  assert.equal(
    filterPastPapers(SAMPLE_PAPERS, { board: 'Cambridge CAIE', query: '' }).length,
    1
  );
  assert.equal(
    filterPastPapers(SAMPLE_PAPERS, { board: 'All', query: '9ma0' }).length,
    1
  );
  assert.equal(
    filterPastPapers(SAMPLE_PAPERS, {
      board: 'All',
      query: '',
      sharedOnly: true,
    }).length,
    1
  );
});

test('sanitizeAnnotations clamps coordinates within 0..1000 canvas bounds', () => {
  const result = sanitizeAnnotations([
    { kind: 'tick', x: 1400, y: -50, markCode: 'M1', label: 'Correct substitution', tone: 'awarded' },
  ]);
  assert.equal(result[0].x, 950);
  assert.equal(result[0].y, 40);
  assert.equal(result[0].markCode, 'M1');
  assert.equal(result[0].tone, 'awarded');
});

test('sanitizeAnnotations preserves strike, highlight, sanitized correction, and graph colors', () => {
  const longFix = `  +3\n\t${'x'.repeat(95)}  `;
  const result = sanitizeAnnotations([
    {
      kind: 'strike',
      x: 320,
      y: 410,
      width: 110,
      height: 30,
      markCode: 'A0',
      label: 'Sign slip',
      correction: longFix,
      tone: 'deducted',
    },
    {
      kind: 'highlight',
      x: 280,
      y: 220,
      width: 160,
      height: 32,
      label: 'Key formula',
      tone: 'guidance',
    },
    {
      kind: 'graph',
      x: 420,
      y: 680,
      label: 'Corrected curve',
      tone: 'guidance',
      graphSpec: {
        xMin: -4,
        xMax: 4,
        yMin: -4,
        yMax: 4,
        series: [
          { expression: 'x^2', color: 'emerald' },
          { expression: '2*x', color: 'blue' },
          { expression: '-x', color: 'amber' },
          { expression: 'x+1', color: 'green' },
        ],
      },
    },
  ]);

  assert.equal(result[0].kind, 'strike');
  assert.equal(result[0].correction?.includes('\n'), false);
  assert.equal(result[0].correction?.includes('\t'), false);
  assert.equal(result[0].correction?.length, 80);
  assert.ok(result[0].correction?.startsWith('+3 '));

  assert.equal(result[1].kind, 'highlight');
  assert.equal(result[1].correction, undefined);

  assert.equal(result[2].kind, 'graph');
  assert.deepEqual(
    result[2].graphSpec?.series.map((s) => s.color),
    ['emerald', 'blue', 'amber', 'green']
  );
});

test('summarizePageScore caps awarded marks at maxMarks and totals accurately', () => {
  const summary = summarizePageScore([
    { question: '1(a)', awardedMarks: 3, maxMarks: 3, schemePoints: [], examinerNote: '' },
    { question: '1(b)', awardedMarks: 9, maxMarks: 4, schemePoints: [], examinerNote: '' },
  ]);
  assert.deepEqual(summary, { awarded: 7, total: 7 });
});

test('buildMarkSchemeQuery constructs board-specific mark scheme query', () => {
  const q = buildMarkSchemeQuery(SAMPLE_PAPERS[0], 2);
  assert.match(q, /Cambridge CAIE/);
  assert.match(q, /9709\/32/);
  assert.match(q, /mark scheme/i);
});

test('buildModelKnowledgeFallbackScheme generates self-knowledge rubric with optional focus note', () => {
  const scheme = buildModelKnowledgeFallbackScheme(
    SAMPLE_PAPERS[0],
    'Check integration limits strictly'
  );
  assert.match(scheme, /Cambridge CAIE/);
  assert.match(scheme, /9709\/32/);
  assert.match(scheme, /M1\/M2/);
  assert.match(scheme, /Check integration limits strictly/);
});

test('isFatalAuthOrConfigClientError distinguishes auth/key failures from recoverable web/upstream errors', () => {
  assert.equal(
    isFatalAuthOrConfigClientError(new ApiGatewayHtmlError(401, 'Expired session')),
    true
  );
  assert.equal(
    isFatalAuthOrConfigClientError(new Error('OPENROUTER_API_KEY is missing.')),
    true
  );
  assert.equal(
    isFatalAuthOrConfigClientError(new ApiGatewayHtmlError(503, 'Gateway timeout')),
    false
  );
  assert.equal(
    isFatalAuthOrConfigClientError(new Error('Failed to generate AI marking scheme')),
    false
  );
});

test('isLocalDraftPaperId identifies unsaved workspace drafts', () => {
  assert.equal(isLocalDraftPaperId('local-draft-12345'), true);
  assert.equal(isLocalDraftPaperId('paper-abc'), false);
  assert.equal(isLocalDraftPaperId(null), false);
});

test('inferPaperMetadataFromFilename extracts CAIE code, board, and session', () => {
  const caie = inferPaperMetadataFromFilename('9709_s24_qp_32.pdf');
  assert.equal(caie.board, 'Cambridge CAIE');
  assert.equal(caie.subject, 'Mathematics');
  assert.equal(caie.paperCode, '9709/32');
  assert.equal(caie.session, 'May/June 2024');
  assert.equal(caie.level, 'A-Level');

  const edexcel = inferPaperMetadataFromFilename('Edexcel_WPH11_01_May2023.pdf');
  assert.equal(edexcel.board, 'Edexcel');
  assert.equal(edexcel.subject, 'Physics');
  assert.equal(edexcel.paperCode, 'WPH11/01');
  assert.equal(edexcel.session, 'May 2023');
});

