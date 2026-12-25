import assert from 'node:assert/strict';
import test from 'node:test';
import { createInkRng, getSeriesStroke, planMarginNoteSlots } from './examinerCanvas.ts';

test('createInkRng is deterministic for the same seed and diverges across seeds', () => {
  const rngA = createInkRng('ann-1:tick:680:240');
  const rngB = createInkRng('ann-1:tick:680:240');
  const rngC = createInkRng('ann-2:cross:640:420');

  const seqA = [rngA(), rngA(), rngA()];
  const seqB = [rngB(), rngB(), rngB()];
  const seqC = [rngC(), rngC(), rngC()];

  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  for (const val of [...seqA, ...seqC]) {
    assert.ok(val >= 0 && val < 1);
  }
});

test('planMarginNoteSlots separates overlapping notes while keeping them inside page bounds', () => {
  const placed = planMarginNoteSlots(
    [
      { id: 'n1', desiredY: 200, height: 60 },
      { id: 'n2', desiredY: 215, height: 70 },
      { id: 'n3', desiredY: 230, height: 60 },
    ],
    { minY: 110, maxY: 880, gap: 10 }
  );

  const s1 = placed.get('n1');
  const s2 = placed.get('n2');
  const s3 = placed.get('n3');
  assert.ok(s1 && s2 && s3);
  assert.ok(s1.y >= 110);
  assert.ok(s2.y >= s1.y + s1.height + 10);
  assert.ok(s3.y >= s2.y + s2.height + 10);
  assert.ok(s3.y + s3.height <= 880);
});

test('planMarginNoteSlots pushes notes upward when near the bottom margin', () => {
  const placed = planMarginNoteSlots(
    [
      { id: 'b1', desiredY: 840, height: 60 },
      { id: 'b2', desiredY: 865, height: 60 },
    ],
    { minY: 100, maxY: 900, gap: 10 }
  );

  const b1 = placed.get('b1');
  const b2 = placed.get('b2');
  assert.ok(b1 && b2);
  assert.ok(b2.y + b2.height <= 900);
  assert.ok(b2.y >= b1.y + b1.height + 10);
  assert.ok(b1.y >= 100);
});

test('getSeriesStroke resolves all supported graph colors cleanly', () => {
  assert.equal(getSeriesStroke('blue'), '#1d4ed8');
  assert.equal(getSeriesStroke('green'), '#15803d');
  assert.equal(getSeriesStroke('emerald'), '#15803d');
  assert.equal(getSeriesStroke('amber'), '#b45309');
  assert.equal(getSeriesStroke('slate'), '#334155');
  assert.equal(getSeriesStroke('red'), '#dc2626');
  assert.equal(getSeriesStroke(undefined, 2), '#1d4ed8');
});
