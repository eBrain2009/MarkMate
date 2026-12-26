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

test('Cloudflare admin overview returns 401 when unauthenticated and 403 for non-admin users', async () => {
  const db = createFakeD1(() => ({}));
  const req = new Request('https://markmate.dev/api/data/admin/overview', {
    method: 'GET',
  });

  const unauthRes = await handleCloudflareDataRequest({
    request: req,
    pathname: '/api/data/admin/overview',
    method: 'GET',
    env: { DB: db },
    verifyUser: async () => null,
  });
  assert.ok(unauthRes);
  assert.equal(unauthRes.status, 401);

  const nonAdminRes = await handleCloudflareDataRequest({
    request: req,
    pathname: '/api/data/admin/overview',
    method: 'GET',
    env: { DB: db },
    adminEmails: 'owner@markmate.dev',
    verifyUser: async () => VERIFIED_USER,
  });
  assert.ok(nonAdminRes);
  assert.equal(nonAdminRes.status, 403);
});

test('Cloudflare admin overview aggregates referrals for verified admin and falls back when referred_by column is missing', async () => {
  const adminUser = {
    uid: 'uid_admin',
    email: 'owner@markmate.dev',
    emailVerified: true,
    displayName: 'Owner',
  };

  // Case 1: referred_by column exists
  const fullDb = createFakeD1((sql) => {
    if (sql.includes('FROM user_profiles')) {
      return {
        results: [
          {
            uid: 'u1',
            email: 'p1@example.com',
            display_name: 'Student 1',
            plan_id: 'pro_20',
            subscription_status: 'active',
            checks_limit: 500,
            checks_used: 20,
            referred_by: 'yt_math',
            created_at: '2026-12-25T10:00:00.000Z',
            updated_at: '2026-12-25T10:00:00.000Z',
          },
        ],
      };
    }
    if (sql.includes('FROM check_ledger')) {
      return { first: { cnt: 20 } };
    }
    if (sql.includes('FROM papers')) {
      return { first: { cnt: 4 } };
    }
    return {};
  });

  const okRes = await handleCloudflareDataRequest({
    request: new Request('https://markmate.dev/api/data/admin/overview', { method: 'GET' }),
    pathname: '/api/data/admin/overview',
    method: 'GET',
    env: { DB: fullDb },
    adminEmails: 'owner@markmate.dev',
    verifyUser: async () => adminUser,
  });
  assert.ok(okRes);
  assert.equal(okRes.status, 200);
  const okData = (await okRes.json()) as {
    referralColumnReady: boolean;
    summary: { activeProUsers: number; estimatedMrrUsd: number; totalPapers: number };
    referrals: Array<{ creatorRef: string; activeProUsers: number }>;
  };
  assert.equal(okData.referralColumnReady, true);
  assert.equal(okData.summary.activeProUsers, 1);
  assert.equal(okData.summary.estimatedMrrUsd, 20);
  assert.equal(okData.summary.totalPapers, 4);
  assert.equal(okData.referrals[0].creatorRef, 'yt_math');

  // Case 2: D1 without migration 0002 (missing referred_by column)
  const legacyDb = createFakeD1((sql) => {
    if (sql.includes('referred_by')) {
      throw new Error('D1_ERROR: no such column: referred_by');
    }
    if (sql.includes('FROM user_profiles')) {
      return {
        results: [
          {
            uid: 'u2',
            email: 'p2@example.com',
            display_name: 'Student 2',
            plan_id: 'starter_free',
            subscription_status: 'active',
            checks_limit: 15,
            checks_used: 3,
            created_at: '2026-12-24T10:00:00.000Z',
            updated_at: '2026-12-24T10:00:00.000Z',
          },
        ],
      };
    }
    if (sql.includes('FROM check_ledger')) {
      return { first: { cnt: 3 } };
    }
    if (sql.includes('FROM papers')) {
      return { first: { cnt: 1 } };
    }
    return {};
  });

  const fallbackRes = await handleCloudflareDataRequest({
    request: new Request('https://markmate.dev/api/data/admin/overview', { method: 'GET' }),
    pathname: '/api/data/admin/overview',
    method: 'GET',
    env: { DB: legacyDb },
    adminEmails: 'owner@markmate.dev',
    verifyUser: async () => adminUser,
  });
  assert.ok(fallbackRes);
  assert.equal(fallbackRes.status, 200);
  const fallbackData = (await fallbackRes.json()) as {
    referralColumnReady: boolean;
    summary: { totalUsers: number; referredUsers: number };
    referrals: Array<{ creatorRef: string; isOrganic: boolean }>;
  };
  assert.equal(fallbackData.referralColumnReady, false);
  assert.equal(fallbackData.summary.totalUsers, 1);
  assert.equal(fallbackData.summary.referredUsers, 0);
  assert.equal(fallbackData.referrals[0].creatorRef, 'organic');
  assert.equal(fallbackData.referrals[0].isOrganic, true);
});

test('Cloudflare data API blocks non-owner from saving checks or toggling share on another user community-shared paper', async () => {
  let wroteAnything = false;
  const db = createFakeD1((sql) => {
    if (/^(INSERT|UPDATE|DELETE)/i.test(sql.trim())) {
      wroteAnything = true;
    }
    if (sql.includes('FROM papers')) {
      return {
        first: {
          id: 'paper-shared-1',
          owner_id: 'uid_alice',
          is_community_shared: 1,
          title: 'Shared Physics Paper',
          board: 'Edexcel',
          paper_code: 'WPH11',
        },
      };
    }
    return {};
  });

  const checkRes = await handleCloudflareDataRequest({
    request: new Request('https://markmate.dev/api/storage/papers/paper-shared-1/checks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pages: [{ pageNumber: 1, pageScoreAwarded: 5, pageScoreTotal: 10 }],
      }),
    }),
    pathname: '/api/storage/papers/paper-shared-1/checks',
    method: 'POST',
    env: { DB: db },
    verifyUser: async () => ({
      uid: 'uid_bob',
      email: 'bob@example.com',
      emailVerified: true,
    }),
  });
  assert.ok(checkRes);
  assert.equal(checkRes.status, 403);

  const shareRes = await handleCloudflareDataRequest({
    request: new Request('https://markmate.dev/api/storage/papers/paper-shared-1/share', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isCommunityShared: false }),
    }),
    pathname: '/api/storage/papers/paper-shared-1/share',
    method: 'PATCH',
    env: { DB: db },
    verifyUser: async () => ({
      uid: 'uid_bob',
      email: 'bob@example.com',
      emailVerified: true,
    }),
  });
  assert.ok(shareRes);
  assert.equal(shareRes.status, 403);
  assert.equal(wroteAnything, false);
});

test('Atomic D1 credit reservation prevents concurrent race conditions past checks_limit and refunds cleanly', async () => {
  const {
    reserveUserCheckCreditsInD1,
    refundUserCheckCreditsInD1,
  } = await import('./cloudflareDataApi.ts');

  const userState = {
    uid: 'uid_race',
    email: 'race@example.com',
    display_name: 'Race Tester',
    handle: 'race',
    bio: '',
    specialty_boards_json: '[]',
    accent_theme: 'slate',
    plan_id: 'starter_free',
    plan_name: 'Free Tier',
    price_usd_monthly: 0,
    checks_limit: 15,
    checks_used: 13,
    billing_cycle_start: '2026-12-01T00:00:00.000Z',
    billing_cycle_end: '2027-01-01T00:00:00.000Z',
    subscription_status: 'active',
    dodo_session_id: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };

  const db: D1DatabaseLike = {
    prepare(sql: string): D1PreparedStatementLike {
      let args: unknown[] = [];
      const stmt: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        all: async <T>() => ({ results: [] as T[] }),
        first: async <T>() => {
          if (sql.includes('FROM user_profiles')) {
            return { ...userState } as T;
          }
          return null;
        },
        run: async () => {
          // Simulate atomic SQLite single-writer conditional UPDATE
          if (sql.includes('checks_used = checks_used +')) {
            const count = Number(args[0]) || 1;
            if (userState.checks_used + count <= userState.checks_limit) {
              userState.checks_used += count;
              userState.subscription_status =
                userState.checks_used >= userState.checks_limit
                  ? 'limit_reached'
                  : 'active';
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          }
          if (sql.includes('MAX(0, checks_used -')) {
            const count = Number(args[0]) || 1;
            userState.checks_used = Math.max(0, userState.checks_used - count);
            if (userState.checks_used < userState.checks_limit) {
              userState.subscription_status = 'active';
            }
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };

  const user = {
    uid: 'uid_race',
    email: 'race@example.com',
    emailVerified: true,
    displayName: 'Race Tester',
  };

  // Fire 6 concurrent reservations when only 2 credits remain
  const results = await Promise.all(
    Array.from({ length: 6 }, () => reserveUserCheckCreditsInD1(db, user, 1))
  );

  const succeeded = results.filter((r) => r.ok);
  const rejected = results.filter((r) => !r.ok);
  assert.equal(succeeded.length, 2, 'Exactly 2 concurrent requests may succeed');
  assert.equal(rejected.length, 4, 'Remaining 4 concurrent requests must return 402');
  assert.equal(userState.checks_used, 15);
  assert.equal(userState.subscription_status, 'limit_reached');

  // Refund 1 failed AI check and confirm credit returns and status reactivates
  await refundUserCheckCreditsInD1(db, user.uid, 1);
  assert.equal(userState.checks_used, 14);
  assert.equal(userState.subscription_status, 'active');
});

test('POST /api/storage/papers/:id/checks claims single-use reservation without double-charging and blocks replay', async () => {
  const { recordCheckReservationLedgerInD1 } = await import('./cloudflareDataApi.ts');

  const userState = {
    uid: 'uid_owner',
    email: 'owner@example.com',
    display_name: 'Owner',
    handle: 'owner',
    bio: '',
    specialty_boards_json: '[]',
    accent_theme: 'slate',
    plan_id: 'starter_free',
    plan_name: 'Free Tier',
    price_usd_monthly: 0,
    checks_limit: 15,
    checks_used: 5,
    billing_cycle_start: '2026-12-01T00:00:00.000Z',
    billing_cycle_end: '2027-01-01T00:00:00.000Z',
    subscription_status: 'active',
    dodo_session_id: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };

  const ledger = new Map<string, { user_id: string; page_number: number; sources_count: number; paper_id: string }>();

  const db: D1DatabaseLike = {
    prepare(sql: string): D1PreparedStatementLike {
      let args: unknown[] = [];
      const stmt: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        all: async <T>() => ({ results: [] as T[] }),
        first: async <T>() => {
          if (sql.includes('FROM papers')) {
            return {
              id: 'paper-forked',
              owner_id: 'uid_owner',
              title: 'Forked Copy',
              board: 'Edexcel',
              paper_code: 'WPH11',
              is_community_shared: 0,
              mark_scheme_summary: '',
            } as T;
          }
          if (sql.includes('FROM user_profiles')) {
            return { ...userState } as T;
          }
          return null;
        },
        run: async () => {
          if (sql.includes('INSERT INTO check_ledger') && sql.includes('-1')) {
            const id = String(args[0]);
            ledger.set(id, {
              user_id: String(args[1]),
              paper_id: String(args[2]),
              page_number: Number(args[6]),
              sources_count: -1,
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE check_ledger') && sql.includes('sources_count = -1')) {
            const id = String(args[8]);
            const uid = String(args[9]);
            const pageNum = Number(args[10]);
            const row = ledger.get(id);
            if (row && row.user_id === uid && row.page_number === pageNum && row.sources_count === -1) {
              row.paper_id = String(args[0]);
              row.sources_count = Number(args[7]);
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          }
          if (sql.includes('checks_used = checks_used +')) {
            const count = Number(args[0]) || 1;
            if (userState.checks_used + count <= userState.checks_limit) {
              userState.checks_used += count;
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };

  // Issue a reservation originally tied to Alice's paper before forking
  const reservationId = await recordCheckReservationLedgerInD1(db, {
    userUid: 'uid_owner',
    paperId: 'paper-original',
    paperTitle: 'Original Shared Paper',
    board: 'Edexcel',
    paperCode: 'WPH11',
    pageNumber: 3,
    scoreAwarded: 4,
    scoreTotal: 5,
  });

  // First save to forked paper claims the reservation -> checks_used stays at 5 (no double-charge)
  const res1 = await handleCloudflareDataRequest({
    request: new Request('https://markmate.dev/api/storage/papers/paper-forked/checks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pages: [{ pageNumber: 3, pageScoreAwarded: 4, pageScoreTotal: 5, reservationId }],
      }),
    }),
    pathname: '/api/storage/papers/paper-forked/checks',
    method: 'POST',
    env: { DB: db },
    verifyUser: async () => ({ uid: 'uid_owner', email: 'owner@example.com', emailVerified: true }),
  });
  assert.ok(res1);
  assert.equal(res1.status, 200);
  const body1 = (await res1.json()) as { checksUsed: number; creditsCharged: number };
  assert.equal(body1.checksUsed, 5);
  assert.equal(body1.creditsCharged, 0);
  assert.equal(ledger.get(reservationId)?.paper_id, 'paper-forked');

  // Replaying the same reservationId must NOT claim it again -> charges 1 new credit
  const res2 = await handleCloudflareDataRequest({
    request: new Request('https://markmate.dev/api/storage/papers/paper-forked/checks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pages: [{ pageNumber: 3, pageScoreAwarded: 4, pageScoreTotal: 5, reservationId }],
      }),
    }),
    pathname: '/api/storage/papers/paper-forked/checks',
    method: 'POST',
    env: { DB: db },
    verifyUser: async () => ({ uid: 'uid_owner', email: 'owner@example.com', emailVerified: true }),
  });
  assert.ok(res2);
  assert.equal(res2.status, 200);
  const body2 = (await res2.json()) as { checksUsed: number; creditsCharged: number };
  assert.equal(body2.checksUsed, 6);
  assert.equal(body2.creditsCharged, 1);
});



