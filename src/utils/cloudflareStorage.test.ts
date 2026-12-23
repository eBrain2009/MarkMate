import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildR2PageObjectKey,
  decodeDataUrlToBytes,
  getCloudflareStorageStatus,
  mapPaperRowToClient,
  sanitizeStorageKeySegment,
} from './cloudflareStorage.ts';

test('getCloudflareStorageStatus reports fallback when bindings are missing', () => {
  const status = getCloudflareStorageStatus({});
  assert.equal(status.d1Configured, false);
  assert.equal(status.r2Configured, false);
  assert.equal(status.ready, false);
  assert.equal(status.mode, 'firestore-fallback');
});

test('getCloudflareStorageStatus detects full D1 + R2 configuration', () => {
  const status = getCloudflareStorageStatus({
    DB: {
      prepare: () => ({
        bind() {
          return this;
        },
        all: async () => ({ results: [] }),
        first: async () => null,
        run: async () => ({ success: true }),
      }),
    },
    PAPERS_BUCKET: {
      get: async () => null,
      put: async () => undefined,
    },
  });
  assert.equal(status.d1Configured, true);
  assert.equal(status.r2Configured, true);
  assert.equal(status.ready, true);
  assert.equal(status.mode, 'cloudflare-d1-r2');
});

test('sanitizeStorageKeySegment and buildR2PageObjectKey clamp and clean keys', () => {
  assert.equal(sanitizeStorageKeySegment('paper/../foo?bar'), 'paper----foo-bar');
  assert.equal(
    buildR2PageObjectKey('wph11_01', 99, 'annotated'),
    'papers/wph11_01/page-60-annotated.bin'
  );
  assert.equal(
    buildR2PageObjectKey('wph11_01', 0, 'original'),
    'papers/wph11_01/page-1-original.bin'
  );
});

test('decodeDataUrlToBytes parses valid base64 PNG and rejects invalid input', () => {
  const tinyPng = 'data:image/png;base64,iVBORw0KGgo=';
  const decoded = decodeDataUrlToBytes(tinyPng);
  assert.ok(decoded);
  assert.equal(decoded.contentType, 'image/png');
  assert.equal(decoded.bytes.byteLength, 8);
  assert.equal(decodeDataUrlToBytes('https://example.com/a.png'), null);
});

test('mapPaperRowToClient converts D1 row to API shape with R2 cover URL', () => {
  const mapped = mapPaperRowToClient({
    id: 'paper-1',
    owner_id: 'uid-1',
    shared_by: 'Imran Waheed',
    title: 'Physics 2020',
    board: 'Edexcel',
    subject: 'Physics',
    paper_code: 'WPH11/01',
    session: 'May 2020',
    level: 'IAS',
    is_community_shared: 1,
    total_marks: 80,
    page_count: 28,
    check_count: 2,
    cover_r2_key: 'papers/paper-1/page-1-original.bin',
    mark_scheme_summary: 'Clear rubric',
    mark_scheme_sources_json: '[{"title":"MS","url":"https://example.com"}]',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
  });
  assert.equal(mapped.isCommunityShared, true);
  assert.equal(mapped.coverUrl, '/api/storage/pages/paper-1/1?variant=original');
  assert.equal(mapped.markSchemeSources.length, 1);
});
