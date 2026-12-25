import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExaminerAnnotation, PageOcrLayout } from '../types';
import {
  countGroundedAnnotations,
  findBestOcrSpan,
  formatOcrPromptMap,
  groundAnnotationsWithOcr,
  sanitizeOcrLayout,
} from './ocrGrounding';

const SAMPLE_LAYOUT: PageOcrLayout = {
  words: [
    { text: '1', x0: 60, y0: 110, x1: 72, y1: 132, confidence: 98 },
    { text: 'F', x0: 120, y0: 210, x1: 136, y1: 234, confidence: 96 },
    { text: '=', x0: 142, y0: 210, x1: 158, y1: 234, confidence: 97 },
    { text: 'ma', x0: 164, y0: 210, x1: 196, y1: 234, confidence: 95 },
    { text: 'a', x0: 120, y0: 360, x1: 136, y1: 384, confidence: 96 },
    { text: '=', x0: 142, y0: 360, x1: 158, y1: 384, confidence: 97 },
    { text: '-4.2', x0: 164, y0: 360, x1: 216, y1: 384, confidence: 92 },
    { text: 'm/s', x0: 224, y0: 360, x1: 268, y1: 384, confidence: 94 },
    { text: '4.2', x0: 164, y0: 540, x1: 204, y1: 564, confidence: 93 },
    { text: 'N', x0: 210, y0: 540, x1: 230, y1: 564, confidence: 96 },
  ],
  lines: [
    { id: 'L1', text: '1 Calculate the acceleration of the block', x0: 60, y0: 110, x1: 480, y1: 132 },
    { id: 'L2', text: 'F = ma', x0: 120, y0: 210, x1: 196, y1: 234 },
    { id: 'L3', text: 'a = -4.2 m/s', x0: 120, y0: 360, x1: 268, y1: 384 },
    { id: 'L4', text: '4.2 N', x0: 164, y0: 540, x1: 230, y1: 564 },
  ],
};

test('sanitizeOcrLayout clamps boxes within 0..1000 and rejects malformed entries', () => {
  const sanitized = sanitizeOcrLayout({
    words: [
      { text: 'Valid', x0: -20, y0: 100, x1: 1050, y1: 130, confidence: 99 },
      { text: '   ', x0: 10, y0: 10, x1: 20, y1: 20 },
      { broken: true },
    ],
    lines: [
      { text: 'Line one', x0: 50, y0: 95, x1: 420, y1: 125 },
    ],
  });

  assert.ok(sanitized);
  assert.equal(sanitized.words.length, 1);
  assert.equal(sanitized.words[0].x0, 0);
  assert.equal(sanitized.words[0].x1, 1000);
  assert.equal(sanitized.lines.length, 1);
  assert.equal(sanitized.lines[0].id, 'L1');

  assert.equal(sanitizeOcrLayout({ words: [], lines: [] }), undefined);
});

test('formatOcrPromptMap emits compact spatial line index', () => {
  const map = formatOcrPromptMap(SAMPLE_LAYOUT, 2);
  assert.equal(
    map,
    'L1 [x=60..480, y=110..132] "1 Calculate the acceleration of the block"\nL2 [x=120..196, y=210..234] "F = ma"'
  );
});

test('findBestOcrSpan prefers exact contiguous word phrase match', () => {
  const match = findBestOcrSpan('a = -4.2 m/s', 500, 420, SAMPLE_LAYOUT);
  assert.ok(match);
  assert.equal(match.source, 'word_exact');
  assert.equal(match.x0, 120);
  assert.equal(match.x1, 268);
  assert.equal(match.y0, 360);
  assert.equal(match.y1, 384);
});

test('findBestOcrSpan falls back to line overlap and nearest line safely', () => {
  const overlap = findBestOcrSpan('Calculate acceleration', 400, 200, SAMPLE_LAYOUT);
  assert.ok(overlap);
  assert.equal(overlap.source, 'line_overlap');
  assert.equal(overlap.y0, 110);

  const near = findBestOcrSpan(undefined, 700, 560, SAMPLE_LAYOUT);
  assert.ok(near);
  assert.equal(near.source, 'nearest_line');
  assert.equal(near.y0, 540);

  // Too far from any line -> does not snap wildly
  const far = findBestOcrSpan(undefined, 700, 900, SAMPLE_LAYOUT);
  assert.equal(far, null);
});

test('groundAnnotationsWithOcr snaps circles, underlines, ticks, and notes accurately', () => {
  const raw: ExaminerAnnotation[] = [
    {
      id: 'c1',
      kind: 'circle',
      markCode: 'A0',
      label: 'Wrong unit, expected N not m/s',
      x: 400,
      y: 410,
      width: 140,
      height: 40,
      tone: 'deducted',
      anchorText: '4.2 m/s',
    },
    {
      id: 'u1',
      kind: 'underline',
      label: 'Missing square on s',
      x: 300,
      y: 390,
      tone: 'deducted',
      anchorText: 'm/s',
    },
    {
      id: 't1',
      kind: 'tick',
      markCode: 'M1',
      label: 'Correct formula',
      x: 740,
      y: 260,
      tone: 'awarded',
      anchorText: 'F = ma',
    },
    {
      id: 'n1',
      kind: 'note',
      label: 'Floating general comment',
      x: 720,
      y: 900,
      tone: 'guidance',
    },
  ];

  const grounded = groundAnnotationsWithOcr(raw, SAMPLE_LAYOUT);

  // Circle snaps squarely over "-4.2 m/s" (wait: "4.2" isn't separate token from "-4.2", so line overlap hits L3)
  assert.equal(grounded[0].ocrGrounded, true);
  assert.equal(grounded[0].y, 372);

  // Underline snaps to exact bottom baseline of "m/s" (y1=384)
  assert.equal(grounded[1].ocrGrounded, true);
  assert.equal(grounded[1].x, 246);
  assert.equal(grounded[1].y, 384);

  // Tick snaps vertically to F = ma line (y=222) and sits cleanly right of working
  assert.equal(grounded[2].ocrGrounded, true);
  assert.equal(grounded[2].y, 222);
  assert.ok(grounded[2].x >= 620);

  // Distant floating note stays ungrounded without snapping to wrong question
  assert.equal(grounded[3].ocrGrounded, false);
  assert.equal(grounded[3].y, 900);

  assert.deepEqual(countGroundedAnnotations(grounded), {
    grounded: 3,
    total: 4,
  });
});

test('groundAnnotationsWithOcr snaps strike and highlight marks around matched words', () => {
  const raw: ExaminerAnnotation[] = [
    {
      id: 's1',
      kind: 'strike',
      markCode: 'A0',
      label: 'Wrong unit',
      correction: 'm/s²',
      x: 300,
      y: 350,
      tone: 'deducted',
      anchorText: 'm/s',
    },
    {
      id: 'h1',
      kind: 'highlight',
      label: 'Key equation',
      x: 200,
      y: 230,
      tone: 'guidance',
      anchorText: 'F = ma',
    },
  ];

  const grounded = groundAnnotationsWithOcr(raw, SAMPLE_LAYOUT);

  assert.equal(grounded[0].ocrGrounded, true);
  assert.equal(grounded[0].x, 246);
  assert.equal(grounded[0].y, 372);
  assert.equal(grounded[0].width, 60);
  assert.equal(grounded[0].correction, 'm/s²');

  assert.equal(grounded[1].ocrGrounded, true);
  assert.equal(grounded[1].x, 158);
  assert.equal(grounded[1].y, 222);
  assert.equal(grounded[1].width, 92);
});
