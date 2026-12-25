import assert from 'node:assert/strict';
import test from 'node:test';
import { handleCloudflareDataRequest } from './cloudflareDataApi.ts';
import type { D1DatabaseLike, D1PreparedStatementLike } from './cloudflareStorage.ts';

function createFakeD1(handler: (sql: string, args: unknown[]) => { first?: unknown; results?: unknown[] }): D1DatabaseLike {
  return {
    prepare(sql: string): D1PreparedStatementLike {
      let args: unknown[] = [];
      const stmt: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        all: async <T>() => ({ results: (handler(sql, args).results ?? []) as T[] }),
        first: async <T>() => (handler(sql, args).first ?? null) as T | null,
        run: async () => {
          handler(sql, args);
          return { success: true };
        },
      };
      return stmt;
    },
  };
}

const VERIFIED_USER = {
  uid: 'uid_owner',
  email: 'student@example.com',
  emailVerified: true,
  displayName: 'Muhammad Ibrahim',
};

test('Cloudflare data API returns 401 for unauthenticated folder and bookmark mutations', async () => {
  const db = createFakeD1(() => ({}));
  const req = new Request('https://markmate.pages.dev/api/data/folders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Mock Week', color: 'blue' }),
  });
  const res = await handleCloudflareDataRequest({
    request: req,
    pathname: '/api/data/folders',
    method: 'POST',
    env: { DB: db },
    verifyUser: async () => null,
  });
  assert.ok(res);
  assert.equal(res.status, 401);
});

test('Cloudflare data API public profile endpoint never exposes email or billing fields', async () => {
  const db = createFakeD1((sql) => {
    assert.ok(!sql.includes('email'), 'Public profile SQL must not select email');
    assert.ok(!sql.includes('dodo_'), 'Public profile SQL must not select billing ids');
    return {
      first: {
        uid: 'uid_owner',
        display_name: 'Muhammad Ibrahim',
        handle: 'ibrahim',
        bio: 'Physics tutor',
        specialty_boards_json: '["Edexcel"]',
        accent_theme: 'blue',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
    };
  });

  const req = new Request('https://markmate.pages.dev/api/data/profile/uid_owner', {
    method: 'GET',
  });
  const res = await handleCloudflareDataRequest({
    request: req,
    pathname: '/api/data/profile/uid_owner',
    method: 'GET',
    env: { DB: db },
    verifyUser: async () => null,
  });
  assert.ok(res);
  assert.equal(res.status, 200);
  const data = (await res.json()) as { profile: Record<string, unknown> };
  assert.equal(data.profile.displayName, 'Muhammad Ibrahim');
  assert.equal('email' in data.profile, false);
  assert.equal('dodoSessionId' in data.profile, false);
});

test('Cloudflare data API blocks bookmarking another user private paper', async () => {
  const db = createFakeD1((sql) => {
    if (sql.includes('FROM papers')) {
      return { first: { owner_id: 'uid_other', is_community_shared: 0 } };
    }
    return {};
  });

  const req = new Request('https://markmate.pages.dev/api/data/bookmarks/paper-secret', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paperTitle: 'Secret', board: 'Edexcel', paperCode: 'WPH11' }),
  });
  const res = await handleCloudflareDataRequest({
    request: req,
    pathname: '/api/data/bookmarks/paper-secret',
    method: 'PUT',
    env: { DB: db },
    verifyUser: async () => VERIFIED_USER,
  });
  assert.ok(res);
  assert.equal(res.status, 404);
});

test('Cloudflare data API creates folder and returns normalized fields', async () => {
  const executed: Array<{ sql: string; args: unknown[] }> = [];
  const db = createFakeD1((sql, args) => {
    executed.push({ sql, args });
    return {};
  });

  const req = new Request('https://markmate.pages.dev/api/data/folders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Mock Week', color: 'blue' }),
  });
  const res = await handleCloudflareDataRequest({
    request: req,
    pathname: '/api/data/folders',
    method: 'POST',
    env: { DB: db },
    verifyUser: async () => VERIFIED_USER,
  });
  assert.ok(res);
  assert.equal(res.status, 201);
  const data = (await res.json()) as {
    folder: { name: string; color: string; userId: string };
  };
  assert.equal(data.folder.name, 'Mock Week');
  assert.equal(data.folder.color, 'blue');
  assert.equal(data.folder.userId, 'uid_owner');
  assert.ok(executed[0].sql.includes('INSERT INTO study_folders'));
  assert.equal(executed[0].args[1], 'uid_owner');
});

test('Cloudflare data API toggles paper likes and enforces author/owner check on comment delete', async () => {
  let hasLike = false;
  const db = createFakeD1((sql) => {
    if (sql.includes('FROM papers')) {
      return { first: { owner_id: 'uid_owner', is_community_shared: 1 } };
    }
    if (sql.includes('SELECT 1 AS hit FROM paper_likes')) {
      return { first: hasLike ? { hit: 1 } : null };
    }
    if (sql.includes('INSERT INTO paper_likes')) {
      hasLike = true;
      return {};
    }
    if (sql.includes('SELECT COUNT(*) AS cnt FROM paper_likes')) {
      return { first: { cnt: hasLike ? 1 : 0 } };
    }
    if (sql.includes('FROM paper_comments')) {
      return { first: { author_id: 'uid_author', paper_owner_id: 'uid_other' } };
    }
    return {};
  });

  const likeReq = new Request('https://markmate.pages.dev/api/data/papers/paper-1/likes/toggle', {
    method: 'POST',
  });
  const likeRes = await handleCloudflareDataRequest({
    request: likeReq,
    pathname: '/api/data/papers/paper-1/likes/toggle',
    method: 'POST',
    env: { DB: db },
    verifyUser: async () => VERIFIED_USER,
  });
  assert.ok(likeRes);
  assert.equal(likeRes.status, 200);
  const likeData = (await likeRes.json()) as { likedByMe: boolean; likeCount: number };
  assert.equal(likeData.likedByMe, true);
  assert.equal(likeData.likeCount, 1);

  const delReq = new Request('https://markmate.pages.dev/api/data/papers/paper-1/comments/cmt-1', {
    method: 'DELETE',
  });
  const delRes = await handleCloudflareDataRequest({
    request: delReq,
    pathname: '/api/data/papers/paper-1/comments/cmt-1',
    method: 'DELETE',
    env: { DB: db },
    verifyUser: async () => VERIFIED_USER,
  });
  assert.ok(delRes);
  assert.equal(delRes.status, 403);
});

test('Cloudflare data API returns 503 cleanly when D1 binding is missing', async () => {
  const req = new Request('https://markmate.pages.dev/api/data/folders', {
    method: 'GET',
  });
  const res = await handleCloudflareDataRequest({
    request: req,
    pathname: '/api/data/folders',
    method: 'GET',
    env: {},
    verifyUser: async () => VERIFIED_USER,
  });
  assert.ok(res);
  assert.equal(res.status, 503);
});
