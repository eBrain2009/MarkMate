import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAppPath,
  buildWorkspacePath,
  normalizePathname,
  parseAppRoute,
} from './routing.ts';

test('normalizePathname trims trailing slashes and strips query/hash', () => {
  assert.equal(normalizePathname('/'), '/');
  assert.equal(normalizePathname('/library/'), '/library');
  assert.equal(normalizePathname('/studio/wph11-01?foo=1#top'), '/studio/wph11-01');
  assert.equal(normalizePathname('/plan///'), '/plan');
  assert.equal(normalizePathname('/terms/'), '/terms');
});

test('parseAppRoute parses core workspace, auth, and legal routes', () => {
  assert.deepEqual(parseAppRoute('/'), { kind: 'home' });
  assert.deepEqual(parseAppRoute('/signin'), { kind: 'auth', mode: 'signin' });
  assert.deepEqual(parseAppRoute('/signup'), { kind: 'auth', mode: 'signup' });
  assert.deepEqual(parseAppRoute('/terms'), { kind: 'legal', page: 'terms' });
  assert.deepEqual(parseAppRoute('/privacy'), { kind: 'legal', page: 'privacy' });
  assert.deepEqual(parseAppRoute('/dmca'), { kind: 'legal', page: 'dmca' });
  assert.deepEqual(parseAppRoute('/copyright'), { kind: 'legal', page: 'dmca' });
  assert.deepEqual(parseAppRoute('/refunds'), { kind: 'legal', page: 'refunds' });
  assert.deepEqual(parseAppRoute('/library'), { kind: 'workspace', tab: 'library' });
  assert.deepEqual(parseAppRoute('/studio'), {
    kind: 'workspace',
    tab: 'studio',
    paperId: null,
  });
  assert.deepEqual(parseAppRoute('/studio/paper-123'), {
    kind: 'workspace',
    tab: 'studio',
    paperId: 'paper-123',
  });
  assert.deepEqual(parseAppRoute('/studio/WPH11%2F01'), {
    kind: 'workspace',
    tab: 'studio',
    paperId: 'WPH11/01',
  });
  assert.deepEqual(parseAppRoute('/history'), { kind: 'workspace', tab: 'history' });
  assert.deepEqual(parseAppRoute('/channel'), {
    kind: 'workspace',
    tab: 'profile',
    profileUid: null,
  });
  assert.deepEqual(parseAppRoute('/channel/uid-abc'), {
    kind: 'workspace',
    tab: 'profile',
    profileUid: 'uid-abc',
  });
  assert.deepEqual(parseAppRoute('/plan'), { kind: 'workspace', tab: 'billing' });
  assert.deepEqual(parseAppRoute('/unknown/path'), { kind: 'home' });
});

test('buildWorkspacePath encodes ids and hides local-draft ids', () => {
  assert.equal(buildWorkspacePath('library'), '/library');
  assert.equal(buildWorkspacePath('studio'), '/studio');
  assert.equal(
    buildWorkspacePath('studio', { paperId: 'paper-99' }),
    '/studio/paper-99'
  );
  assert.equal(
    buildWorkspacePath('studio', { paperId: 'local-draft-170000' }),
    '/studio'
  );
  assert.equal(
    buildWorkspacePath('studio', { paperId: 'WPH11/01' }),
    '/studio/WPH11%2F01'
  );
  assert.equal(buildWorkspacePath('history'), '/history');
  assert.equal(buildWorkspacePath('billing'), '/plan');
  assert.equal(
    buildWorkspacePath('profile', { profileUid: 'me-1', currentUserUid: 'me-1' }),
    '/channel'
  );
  assert.equal(
    buildWorkspacePath('profile', { profileUid: 'other-2', currentUserUid: 'me-1' }),
    '/channel/other-2'
  );
  assert.equal(buildAppPath({ kind: 'auth', mode: 'signup' }), '/signup');
  assert.equal(buildAppPath({ kind: 'legal', page: 'terms' }), '/terms');
  assert.equal(buildAppPath({ kind: 'legal', page: 'dmca' }), '/dmca');
  assert.equal(buildAppPath({ kind: 'home' }), '/');
});
