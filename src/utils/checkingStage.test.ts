import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveCheckingUiState,
  formatElapsedSeconds,
} from './checkingStage';

test('deriveCheckingUiState maps mark-scheme preparation to step 01 active', () => {
  const state = deriveCheckingUiState({
    checking: true,
    renderingComposite: false,
    stage: 'Preparing marking scheme & checking sources...',
    current: 0,
    total: 4,
    pageNumbers: [1, 2, 3, 4],
  });

  assert.equal(state.activeStep, 'scheme');
  assert.equal(state.steps[0].status, 'active');
  assert.equal(state.steps[1].status, 'pending');
  assert.equal(state.steps[2].status, 'pending');
  assert.equal(state.steps[3].status, 'pending');
  assert.equal(state.pageStates[0].status, 'active');
  assert.equal(state.pageStates[3].status, 'pending');
  assert.ok(state.percent >= 6 && state.percent <= 25);
});

test('deriveCheckingUiState maps OCR scan stage to step 02 with step 01 done', () => {
  const state = deriveCheckingUiState({
    checking: true,
    renderingComposite: false,
    stage: 'Scanning OCR word boxes (Page 2 of 4)...',
    current: 1,
    total: 4,
    pageNumbers: [1, 2, 3, 4],
  });

  assert.equal(state.activeStep, 'ocr');
  assert.equal(state.steps[0].status, 'done');
  assert.equal(state.steps[1].status, 'active');
  assert.equal(state.steps[2].status, 'pending');
  assert.equal(state.pageStates[0].status, 'done');
  assert.equal(state.pageStates[1].status, 'active');
});

test('deriveCheckingUiState maps batch grading stage to step 03 with progress advancement', () => {
  const early = deriveCheckingUiState({
    checking: true,
    renderingComposite: false,
    stage: 'Checking pages 1–2 of 6...',
    current: 0,
    total: 6,
  });
  const late = deriveCheckingUiState({
    checking: true,
    renderingComposite: false,
    stage: 'Checking pages 5–6 of 6...',
    current: 4,
    total: 6,
  });

  assert.equal(early.activeStep, 'grade');
  assert.equal(late.activeStep, 'grade');
  assert.equal(late.steps[0].status, 'done');
  assert.equal(late.steps[1].status, 'done');
  assert.equal(late.steps[2].status, 'active');
  assert.equal(late.steps[3].status, 'pending');
  assert.ok(late.percent > early.percent);
});

test('deriveCheckingUiState maps drawing and saving stages to step 04 ink', () => {
  const drawing = deriveCheckingUiState({
    checking: true,
    renderingComposite: false,
    stage: 'Drawing examiner annotations on pages 3–4...',
    current: 4,
    total: 4,
  });
  const saving = deriveCheckingUiState({
    checking: true,
    renderingComposite: false,
    stage: 'Saving all 4 annotated pages to library...',
    current: 4,
    total: 4,
  });

  assert.equal(drawing.activeStep, 'ink');
  assert.equal(saving.activeStep, 'ink');
  assert.equal(saving.steps[2].status, 'done');
  assert.equal(saving.steps[3].status, 'active');
  assert.ok(saving.percent >= 90 && saving.percent <= 100);
  assert.ok(saving.pageStates.every((p) => p.status === 'done'));
});

test('deriveCheckingUiState handles compositing-only mode cleanly', () => {
  const state = deriveCheckingUiState({
    checking: false,
    renderingComposite: true,
  });

  assert.equal(state.isCompositingOnly, true);
  assert.equal(state.activeStep, 'ink');
  assert.equal(state.headline, 'Compositing examiner red ink...');
  assert.ok(state.percent >= 70);
});

test('deriveCheckingUiState falls back gracefully when stage is omitted', () => {
  const state = deriveCheckingUiState({
    checking: true,
    renderingComposite: false,
    fallbackPageNumber: 3,
  });

  assert.equal(state.activeStep, 'grade');
  assert.equal(state.pageStates.length, 1);
  assert.equal(state.pageStates[0].pageNumber, 3);
  assert.equal(state.pageStates[0].status, 'active');
});

test('formatElapsedSeconds formats minutes and zero-padded seconds', () => {
  assert.equal(formatElapsedSeconds(0), '0:00');
  assert.equal(formatElapsedSeconds(9), '0:09');
  assert.equal(formatElapsedSeconds(64), '1:04');
  assert.equal(formatElapsedSeconds(-5), '0:00');
});
