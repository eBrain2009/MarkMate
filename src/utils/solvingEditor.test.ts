import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendStrokePointIfDistinct,
  clampFontSize,
  clearPageHistory,
  commitPageElements,
  computeArrowHeadPoints,
  computeFitPageWidth,
  computeNormHeight,
  createEmptyHistory,
  estimateTextBounds,
  findElementsHitByEraserSegment,
  getSmoothSvgPath,
  getTextCardRect,
  hexToRgba,
  hitTestSolveElement,
  moveSolveElement,
  redoPageHistory,
  resolveSolveFontCss,
  simplifyStrokePoints,
  snapShapeEndPoint,
  SOLVE_FONT_OPTIONS,
  SOLVE_TEXT_BOX_OPTIONS,
  undoPageHistory,
  wrapSolveTextLines,
  ZOOM_STEPS,
  type SolveElement,
  type TextSolveElement,
} from './solvingEditor.ts';

test('computeNormHeight preserves proportional square units for A4 dimensions', () => {
  assert.equal(computeNormHeight(1000, 1414), 1414);
  assert.equal(computeNormHeight(500, 707), 1414);
  assert.equal(computeNormHeight(0, 100), 100000);
});

test('undo / redo / clear history transitions stay consistent and reversible', () => {
  const stroke: SolveElement = {
    id: 's1',
    kind: 'pen',
    color: '#0f172a',
    strokeWidth: 3.8,
    opacity: 1,
    points: [
      { x: 10, y: 10 },
      { x: 50, y: 50 },
    ],
  };
  const label: SolveElement = {
    id: 't1',
    kind: 'text',
    color: '#1d4ed8',
    fontSize: 20,
    x: 120,
    y: 200,
    text: 'x = 5',
  };

  let h = createEmptyHistory();
  h = commitPageElements(h, [stroke]);
  h = commitPageElements(h, [stroke, label]);
  assert.equal(h.present.length, 2);

  h = undoPageHistory(h);
  assert.equal(h.present.length, 1);
  assert.equal(h.present[0].id, 's1');

  h = redoPageHistory(h);
  assert.equal(h.present.length, 2);

  // Clear page preserves undoability
  h = clearPageHistory(h);
  assert.equal(h.present.length, 0);
  h = undoPageHistory(h);
  assert.equal(h.present.length, 2);
});

test('simplifyStrokePoints drops redundant ultra-close points while preserving endpoints', () => {
  const raw = [
    { x: 0, y: 0 },
    { x: 0.4, y: 0.2 },
    { x: 0.9, y: 0.5 },
    { x: 12, y: 14 },
    { x: 12.2, y: 14.1 },
    { x: 30, y: 40 },
  ];
  const simplified = simplifyStrokePoints(raw, 2);
  assert.deepEqual(simplified, [
    { x: 0, y: 0 },
    { x: 12, y: 14 },
    { x: 30, y: 40 },
  ]);
});

test('snapShapeEndPoint constrains squares and 45-degree lines accurately', () => {
  const square = snapShapeEndPoint(100, 100, 160, 130, 'rect');
  assert.deepEqual(square, { x: 160, y: 160 });

  const horizontal = snapShapeEndPoint(100, 100, 200, 108, 'line');
  assert.ok(Math.abs(horizontal.y - 100) < 0.001);
  assert.ok(horizontal.x > 195);
});

test('hitTestSolveElement detects strokes, shapes, and text in topmost z-order and moveSolveElement translates them', () => {
  const rect: SolveElement = {
    id: 'r1',
    kind: 'rect',
    color: '#dc2626',
    strokeWidth: 4,
    x1: 100,
    y1: 100,
    x2: 260,
    y2: 200,
  };
  const text: SolveElement = {
    id: 't1',
    kind: 'text',
    color: '#0f172a',
    fontSize: 22,
    x: 110,
    y: 110,
    text: 'Final Answer: 42 N',
  };
  const elements = [rect, text];

  const hitText = hitTestSolveElement(elements, { x: 140, y: 122 });
  assert.equal(hitText?.id, 't1');

  const hitRect = hitTestSolveElement(elements, { x: 200, y: 201 });
  assert.equal(hitRect?.id, 'r1');

  assert.equal(hitTestSolveElement(elements, { x: 800, y: 900 }), null);

  const moved = moveSolveElement(rect, 25, -15);
  assert.equal(moved.kind, 'rect');
  if (moved.kind === 'rect') {
    assert.equal(moved.x1, 125);
    assert.equal(moved.y1, 85);
    assert.equal(moved.x2, 285);
    assert.equal(moved.y2, 185);
  }
});

test('getSmoothSvgPath and computeArrowHeadPoints generate valid geometry', () => {
  const path = getSmoothSvgPath([
    { x: 10, y: 20 },
    { x: 30, y: 40 },
    { x: 60, y: 35 },
  ]);
  assert.match(path, /^M 10\.0 20\.0 Q 30\.0 40\.0 45\.0 37\.5 L 60\.0 35\.0$/);

  const head = computeArrowHeadPoints(0, 0, 100, 0, 4);
  assert.ok(head.left.x < 100 && head.right.x < 100);
  assert.ok(head.left.y > 0 && head.right.y < 0);
});

test('appendStrokePointIfDistinct filters sub-threshold jitter while preserving responsive movement', () => {
  const pts: Array<{ x: number; y: number }> = [];
  assert.equal(appendStrokePointIfDistinct(pts, { x: 10, y: 10 }, 0.85), true);
  assert.equal(appendStrokePointIfDistinct(pts, { x: 10.3, y: 10.2 }, 0.85), false);
  assert.equal(appendStrokePointIfDistinct(pts, { x: 12, y: 11.5 }, 0.85), true);
  assert.equal(pts.length, 2);
  assert.ok(ZOOM_STEPS.includes(100) && ZOOM_STEPS.includes(200));
});

test('text formatting helpers resolve fonts, clamp font sizes, and expand card bounds cleanly', () => {
  assert.equal(SOLVE_FONT_OPTIONS.length, 5);
  assert.match(resolveSolveFontCss('serif'), /Georgia/);
  assert.match(resolveSolveFontCss('mono'), /JetBrains Mono/);
  assert.equal(clampFontSize(6), 12);
  assert.equal(clampFontSize(96), 48);
  assert.equal(clampFontSize(26.4), 26);
  assert.equal(hexToRgba('#1d4ed8', 0.2), 'rgba(29, 78, 216, 0.2)');

  const plainEl: TextSolveElement = {
    id: 't-plain',
    kind: 'text',
    color: '#0f172a',
    fontSize: 20,
    fontFamily: 'sans',
    fontWeight: 'normal',
    boxStyle: 'plain',
    x: 100,
    y: 100,
    text: 'E = mc²',
  };
  const cardEl: TextSolveElement = {
    ...plainEl,
    id: 't-card',
    fontFamily: 'mono',
    fontWeight: 'bold',
    boxStyle: 'card',
  };

  const plainRect = getTextCardRect(plainEl);
  const cardRect = getTextCardRect(cardEl);
  assert.ok(cardRect.width > plainRect.width);
  assert.ok(cardRect.height > plainRect.height);

  const bounds = estimateTextBounds(cardEl);
  assert.ok(bounds.x1 < cardEl.x);
  assert.ok(bounds.x2 > cardEl.x + 50);
});

test('computeFitPageWidth fits both portrait A4 and landscape pages inside available window bounds', () => {
  // Portrait A4 inside 1120x820 Full Screen stage -> height-limited
  const portraitW = computeFitPageWidth(1120, 820, 960, 1358, 24);
  assert.ok(portraitW >= 540 && portraitW <= 580);

  // Wide landscape sheet inside 800x900 stage -> width-limited
  const landscapeW = computeFitPageWidth(800, 900, 1600, 900, 24);
  assert.equal(landscapeW, 776);
});

test('findElementsHitByEraserSegment catches multiple strokes crossed by fast swipe without skipping', () => {
  const strokeA: SolveElement = {
    id: 'pen-a',
    kind: 'pen',
    color: '#0f172a',
    strokeWidth: 3.8,
    opacity: 1,
    points: [
      { x: 150, y: 50 },
      { x: 150, y: 250 },
    ],
  };
  const strokeB: SolveElement = {
    id: 'pen-b',
    kind: 'pen',
    color: '#1d4ed8',
    strokeWidth: 3.8,
    opacity: 1,
    points: [
      { x: 320, y: 50 },
      { x: 320, y: 250 },
    ],
  };
  const untouched: SolveElement = {
    id: 'pen-far',
    kind: 'pen',
    color: '#dc2626',
    strokeWidth: 3.8,
    opacity: 1,
    points: [
      { x: 700, y: 600 },
      { x: 800, y: 650 },
    ],
  };

  // Single fast jump from x=40 to x=460 across both vertical strokes
  const hitIds = findElementsHitByEraserSegment(
    [strokeA, strokeB, untouched],
    { x: 40, y: 150 },
    { x: 460, y: 150 },
    22
  );
  assert.deepEqual(hitIds.sort(), ['pen-a', 'pen-b']);
});

test('wrapSolveTextLines wraps long text into bounded lines and updates getTextCardRect height cleanly', () => {
  const outlineOpt = SOLVE_TEXT_BOX_OPTIONS.find((opt) => opt.id === 'card');
  assert.equal(outlineOpt?.label, 'Outline');

  const lines = wrapSolveTextLines(
    'Integrate x^2 + 3x dx from 0 to 4 step by step',
    180,
    20,
    'sans',
    'bold'
  );
  assert.ok(lines.length >= 2);
  assert.ok(lines.every((line) => line.length <= 18));

  const unwrappedEl: TextSolveElement = {
    id: 't-free',
    kind: 'text',
    color: '#1d4ed8',
    fontSize: 20,
    fontFamily: 'sans',
    fontWeight: 'bold',
    boxStyle: 'card',
    x: 100,
    y: 120,
    text: 'Integrate x^2 + 3x dx from 0 to 4 step by step',
  };
  const wrappedEl: TextSolveElement = {
    ...unwrappedEl,
    id: 't-fixed',
    width: 200,
  };

  const freeRect = getTextCardRect(unwrappedEl);
  const fixedRect = getTextCardRect(wrappedEl);
  assert.ok(fixedRect.width < freeRect.width);
  assert.ok(fixedRect.height > freeRect.height);
});
