import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExaminerAnnotation, PageOcrLayout } from '../types';
import {
  cleanNoteLabel,
  countGroundedAnnotations,
  dedupeAnnotations,
  findBestOcrSpan,
  formatOcrPromptMap,
  groundAnnotationsWithOcr,
  isBoilerplateExamLine,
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

  // Tick snaps vertically to F = ma line (y=222) and sits neatly beside it without flying across diagrams
  assert.equal(grounded[2].ocrGrounded, true);
  assert.equal(grounded[2].y, 222);
  assert.equal(grounded[2].x, 222);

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
  assert.equal(grounded[0].width, 58);
  assert.equal(grounded[0].correction, 'm/s²');

  assert.equal(grounded[1].ocrGrounded, true);
  assert.equal(grounded[1].x, 158);
  assert.equal(grounded[1].y, 222);
  assert.equal(grounded[1].width, 90);
});

test('isBoilerplateExamLine filters exam headers, footers, margins, and barcodes', () => {
  assert.equal(isBoilerplateExamLine('DO NOT WRITE IN THIS AREA'), true);
  assert.equal(isBoilerplateExamLine('TOTAL FOR SECTION A = 10 MARKS'), true);
  assert.equal(isBoilerplateExamLine('(Total for Question 10 = 1 mark)'), true);
  assert.equal(isBoilerplateExamLine('PMT'), true);
  assert.equal(isBoilerplateExamLine('P 6 2 5 9 1 R A 0 6 2 8'), true);
  assert.equal(isBoilerplateExamLine('D The ball is thrown upwards'), false);
  assert.equal(isBoilerplateExamLine('a = -4.2 m/s'), false);
});

test('findBestOcrSpan never snaps onto boilerplate lines or distant questions', () => {
  const mcqLayout: PageOcrLayout = {
    words: [
      { text: 'ball', x0: 200, y0: 450, x1: 245, y1: 472 },
      { text: 'displacement', x0: 260, y0: 450, x1: 380, y1: 472 },
    ],
    lines: [
      { id: 'L1', text: '9 Which of the following describes the motion of the ball?', x0: 70, y0: 240, x1: 640, y1: 262 },
      { id: 'L2', text: '10 Which of the following graphs of displacement of the ball?', x0: 70, y0: 450, x1: 660, y1: 472 },
      { id: 'L3', text: 'TOTAL FOR SECTION A = 10 MARKS', x0: 400, y0: 905, x1: 780, y1: 928 },
      { id: 'L4', text: 'DO NOT WRITE IN THIS AREA', x0: 940, y0: 450, x1: 990, y1: 650 },
      { id: 'L5', text: 'PMT', x0: 940, y0: 8, x1: 990, y1: 28 },
    ],
  };

  // Q9 hint (y=245) must not jump down to Q10 line (y=461, dy=216 > 165)
  const crossQ = findBestOcrSpan('displacement of the ball', 300, 245, mcqLayout);
  assert.equal(crossQ, null);

  // Near boilerplate lines must never snap via overlap or nearest_line
  const boilerplateSnap = findBestOcrSpan('section marks', 500, 916, mcqLayout);
  assert.equal(boilerplateSnap, null);

  const nearMarginBoilerplate = findBestOcrSpan(undefined, 950, 916, mcqLayout);
  assert.equal(nearMarginBoilerplate, null);
});

test('groundAnnotationsWithOcr does not hijack circle, strike, or highlight when anchorText misses', () => {
  const raw: ExaminerAnnotation[] = [
    {
      id: 'c-miss',
      kind: 'circle',
      label: 'Missing unit',
      x: 200,
      y: 222,
      tone: 'deducted',
      anchorText: 'xyzzy nonexistent token',
    },
    {
      id: 's-miss',
      kind: 'strike',
      label: 'Wrong option',
      x: 200,
      y: 222,
      tone: 'deducted',
      anchorText: 'unmatched phrase here',
    },
    {
      id: 'h-miss',
      kind: 'highlight',
      label: 'Key fact',
      x: 200,
      y: 222,
      tone: 'awarded',
      anchorText: 'totally absent equation',
    },
  ];

  const grounded = groundAnnotationsWithOcr(raw, SAMPLE_LAYOUT);
  for (const ann of grounded) {
    assert.equal(ann.ocrGrounded, false);
    assert.equal(ann.x, 200);
    assert.equal(ann.y, 222);
  }
});

test('cleanNoteLabel strips duplicate mark-code and question prefixes', () => {
  assert.equal(
    cleanNoteLabel('0/1: Q9: 0/1 – D is incorrect', '0/1'),
    'Q9: D is incorrect'
  );
  assert.equal(
    cleanNoteLabel('B1 - Correct choice C', 'B1'),
    'Correct choice C'
  );
  assert.equal(
    cleanNoteLabel('  Positive velocity means dropped  ', '0/1'),
    'Positive velocity means dropped'
  );
});

test('dedupeAnnotations collapses overlapping Q9 and Q10 marks and duplicate notes', () => {
  const raw: ExaminerAnnotation[] = [
    // Q9 duplicates (same deducted tone within 45 Y, overlapping code/anchor)
    { id: 'q9-cross', kind: 'cross', markCode: '0/1', label: 'Wrong option', x: 500, y: 360, tone: 'deducted', anchorText: 'D' },
    { id: 'q9-circle', kind: 'circle', markCode: '0/1', label: 'Incorrect choice D', x: 480, y: 370, tone: 'deducted', anchorText: 'D' },
    { id: 'q9-strike', kind: 'strike', markCode: '0/1', label: 'Wrong option D', x: 485, y: 365, tone: 'deducted', anchorText: 'D' },
    { id: 'q9-note-short', kind: 'note', markCode: '0/1', label: '0/1: D is wrong', x: 740, y: 360, tone: 'deducted' },
    { id: 'q9-note-long', kind: 'note', markCode: '0/1', label: '0/1: Q9: 0/1 – D is incorrect. Smaller rebound area means B.', x: 740, y: 372, tone: 'deducted' },
    // Q10 duplicates (same awarded tone)
    { id: 'q10-hl', kind: 'highlight', markCode: 'B1', label: 'Correct option C', x: 300, y: 800, tone: 'awarded', anchorText: 'C' },
    { id: 'q10-tick', kind: 'tick', markCode: 'B1', label: 'Correct option C', x: 310, y: 805, tone: 'awarded', anchorText: 'C' },
    { id: 'q10-note', kind: 'note', markCode: 'B1', label: 'B1: Q10: B1 - Correct choice C.', x: 740, y: 802, tone: 'awarded' },
  ];

  const deduped = dedupeAnnotations(raw);
  const q9Marks = deduped.filter((a) => a.kind !== 'note' && a.tone === 'deducted');
  const q9Notes = deduped.filter((a) => a.kind === 'note' && a.tone === 'deducted');
  const q10Marks = deduped.filter((a) => a.kind !== 'note' && a.tone === 'awarded');
  const q10Notes = deduped.filter((a) => a.kind === 'note' && a.tone === 'awarded');

  assert.equal(q9Marks.length, 1);
  assert.equal(q9Marks[0].kind, 'strike');
  assert.equal(q9Notes.length, 1);
  assert.equal(q9Notes[0].label, 'Q9: D is incorrect. Smaller rebound area means B.');

  assert.equal(q10Marks.length, 1);
  assert.equal(q10Marks[0].kind, 'tick');
  assert.equal(q10Notes.length, 1);
  assert.equal(q10Notes[0].label, 'Q10: Correct choice C.');
});
