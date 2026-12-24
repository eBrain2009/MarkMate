import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPhotoPaperMetadata,
  formatBytesLabel,
  isHeicFile,
  isSupportedPhotoFile,
  movePhotoItem,
  reorderPhotoItems,
  rotateAngleDegrees,
} from './photoUpload.ts';

test('isSupportedPhotoFile detects common mobile and desktop image formats', () => {
  assert.equal(isSupportedPhotoFile({ name: 'page1.jpg', type: 'image/jpeg' }), true);
  assert.equal(isSupportedPhotoFile({ name: 'page2.PNG', type: '' }), true);
  assert.equal(isSupportedPhotoFile({ name: 'IMG_001.HEIC', type: '' }), true);
  assert.equal(isSupportedPhotoFile({ name: 'scan.webp', type: 'image/webp' }), true);
  assert.equal(isSupportedPhotoFile({ name: 'paper.pdf', type: 'application/pdf' }), false);
  assert.equal(isHeicFile({ name: 'photo.heic', type: '' }), true);
});

test('rotateAngleDegrees wraps cleanly through 0, 90, 180, 270', () => {
  assert.equal(rotateAngleDegrees(0, 90), 90);
  assert.equal(rotateAngleDegrees(270, 90), 0);
  assert.equal(rotateAngleDegrees(0, -90), 270);
});

test('reorderPhotoItems and movePhotoItem preserve array boundaries', () => {
  assert.deepEqual(reorderPhotoItems(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(movePhotoItem(['p1', 'p2', 'p3'], 1, 'up'), ['p2', 'p1', 'p3']);
  assert.deepEqual(movePhotoItem(['p1', 'p2', 'p3'], 0, 'up'), ['p1', 'p2', 'p3']);
  assert.deepEqual(movePhotoItem(['p1', 'p2', 'p3'], 1, 'down'), ['p1', 'p3', 'p2']);
});

test('buildPhotoPaperMetadata uses clean defaults and infers exam metadata when present', () => {
  const generic = buildPhotoPaperMetadata({
    firstFileName: 'IMG_4521.jpg',
    now: new Date('2026-05-12T10:00:00.000Z'),
  });
  assert.match(generic.title, /^Handwritten Paper/);
  assert.equal(generic.board, 'Cambridge CAIE');

  const inferred = buildPhotoPaperMetadata({
    title: 'My Solved Physics Q1-Q3',
    board: 'Edexcel',
    subject: 'Physics',
    paperCode: 'WPH11/01',
  });
  assert.equal(inferred.title, 'My Solved Physics Q1-Q3');
  assert.equal(inferred.board, 'Edexcel');
  assert.equal(inferred.paperCode, 'WPH11/01');
});

test('formatBytesLabel formats estimated decoded bytes cleanly', () => {
  assert.equal(formatBytesLabel(1024), '768 B');
  assert.equal(formatBytesLabel(100_000), '73 KB');
});
