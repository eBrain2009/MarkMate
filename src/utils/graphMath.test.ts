import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compileSafeMathExpression,
  sampleGraphSeriesSegments,
  sanitizeGraphSpec,
} from './graphMath.ts';

test('compileSafeMathExpression evaluates polynomials, implicit multiplication, trig, and logs', () => {
  const quad = compileSafeMathExpression('x^2 - 4x + 3');
  assert.ok(quad);
  assert.equal(quad(0), 3);
  assert.equal(quad(1), 0);
  assert.equal(quad(2), -1);
  assert.equal(quad(3), 0);

  const trig = compileSafeMathExpression('2sin(x) + 1');
  assert.ok(trig);
  assert.ok(Math.abs(trig(Math.PI / 2) - 3) < 1e-6);

  const stripped = compileSafeMathExpression('y = 3(x + 1)');
  assert.ok(stripped);
  assert.equal(stripped(2), 9);

  const root = compileSafeMathExpression('sqrt(x) + ln(e)');
  assert.ok(root);
  assert.ok(Math.abs(root(9) - 4) < 1e-6);
});

test('compileSafeMathExpression rejects unsafe or unsupported syntax safely', () => {
  assert.equal(compileSafeMathExpression('process.exit(1)'), null);
  assert.equal(compileSafeMathExpression('constructor.constructor("return 1")()'), null);
  assert.equal(compileSafeMathExpression('window.alert(1)'), null);
  assert.equal(compileSafeMathExpression('sin(x'), null);
  assert.equal(compileSafeMathExpression(''), null);
});

test('sampleGraphSeriesSegments splits curve across vertical asymptotes like 1/x', () => {
  const segs = sampleGraphSeriesSegments(
    { expression: '1/x', style: 'solid' },
    { xMin: -5, xMax: 5, yMin: -5, yMax: 5 },
    120
  );
  assert.ok(segs.length >= 2);
  assert.ok(segs[0].every((p) => p.x < 0));
  assert.ok(segs[segs.length - 1].every((p) => p.x > 0));
});

test('sanitizeGraphSpec validates ranges, strips unsafe expressions, and keeps valid series/keyPoints/asymptotes', () => {
  const clean = sanitizeGraphSpec({
    title: 'y = 1/x + 1',
    xLabel: 'x',
    yLabel: 'y',
    xMin: -4,
    xMax: 4,
    yMin: -4,
    yMax: 4,
    series: [
      { expression: '1/x + 1', label: 'Corrected curve', style: 'solid', color: 'red' },
      { expression: 'globalThis.secret', label: 'Bad' },
      {
        points: [
          { x: -2, y: 0.5 },
          { x: 2, y: 1.5 },
        ],
        style: 'dashed',
      },
    ],
    keyPoints: [{ x: -1, y: 0, label: '(-1, 0)' }],
    asymptotes: [
      { axis: 'x', value: 0, label: 'x = 0' },
      { axis: 'y', value: 1, label: 'y = 1' },
    ],
  });

  assert.ok(clean);
  assert.equal(clean.series.length, 2);
  assert.equal(clean.series[0].expression, '1/x + 1');
  assert.equal(clean.keyPoints?.length, 1);
  assert.equal(clean.asymptotes?.length, 2);
});
