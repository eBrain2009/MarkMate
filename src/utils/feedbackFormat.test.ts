import assert from 'node:assert/strict';
import test from 'node:test';
import { getScoreTone, parseStructuredFeedback } from './feedbackFormat.ts';

test('getScoreTone maps scores consistently to full (green), partial (amber), wrong (red), and none', () => {
  assert.equal(getScoreTone(2, 2), 'full');
  assert.equal(getScoreTone(5, 4), 'full');
  assert.equal(getScoreTone(1, 3), 'partial');
  assert.equal(getScoreTone(0, 1), 'wrong');
  assert.equal(getScoreTone(0, 4), 'wrong');
  assert.equal(getScoreTone(0, 0), 'none');
  assert.equal(getScoreTone(undefined, undefined), 'none');
});

test('parseStructuredFeedback parses multi-line and inline Why/Fix feedback cleanly', () => {
  const multi = parseStructuredFeedback(
    'Why: You picked D, but the ball loses height after bouncing.\nFix: Option B'
  );
  assert.equal(multi.why, 'You picked D, but the ball loses height after bouncing.');
  assert.equal(multi.fix, 'Option B');

  const inline = parseStructuredFeedback(
    'Mistake: Missing unit on acceleration Fix: Write m/s²'
  );
  assert.equal(inline.why, 'Missing unit on acceleration');
  assert.equal(inline.fix, 'Write m/s²');

  const legacy = parseStructuredFeedback('Good working on force balance.');
  assert.equal(legacy.why, undefined);
  assert.equal(legacy.fix, undefined);
  assert.equal(legacy.raw, 'Good working on force balance.');
});
