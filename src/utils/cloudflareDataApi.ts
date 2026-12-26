import type { ExamBoard, ProfileAccentTheme } from '../types.ts';
import {
  makeSafeFolderId,
  sanitizeFolderName,
  validateFolderColor,
} from './bookmarks.ts';
import {
  buildR2PageObjectKey,
  decodeDataUrlToBytes,
  mapPaperRowToClient,
  sanitizeStorageKeySegment,
  type CloudflareStorageEnv,
  type StoragePaperRow,
} from './cloudflareStorage.ts';
import { EXAM_BOARDS } from './papers.ts';
import { normalizeHandle } from './profiles.ts';
import {
  FREE_PLAN_MONTHLY_LIMIT,
  FREE_PLAN_PRICE_USD,
  PRO_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_PRICE_USD,
  computeOneMonthBillingCycle,
  isBillingCycleExpired,
} from './quota.ts';
import { sanitizeReferralSlug } from './referral.ts';
import {
  buildAdminOverviewFromRows,
  isAdminEmail,
  type AdminProfileDbRow,
} from './adminStats.ts';

export interface VerifiedDataUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

const VALID_BOARDS = new Set<string>(EXAM_BOARDS);
const VALID_ACCENTS = new Set<string>(['slate', 'blue', 'emerald', 'amber']);

function jsonRes(body: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  });
}

async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface UserProfileRow {
  uid: string;
  email: string;
  display_name: string;
  handle: string;
  bio: string;
  specialty_boards_json: string;
  accent_theme: string;
  plan_id: string;
  plan_name: string;
  price_usd_monthly: number;
  checks_limit: number;
  checks_used: number;
  billing_cycle_start: string;
  billing_cycle_end: string;
  subscription_status: string;
  dodo_session_id: string | null;
  referred_by?: string | null;
  created_at: string;
  updated_at: string;
}

interface PaperPageRow {
  paper_id: string;
  page_number: number;
  owner_id: string;
  is_community_shared: number;
  original_r2_key: string | null;
  annotated_r2_key: string | null;
  annotations_json: string;
  criteria_json: string;
  page_score_awarded: number | null;
  page_score_total: number | null;
  last_checked_at: string | null;
}

interface LedgerRow {
  id: string;
  user_id: string;
  paper_id: string;
  paper_title: string;
  board: string;
  paper_code: string;
  page_number: number;
  checked_at: string;
  score_awarded: number;
  score_total: number;
  sources_count: number;
}

interface FolderRow {
  id: string;
  user_id: string;
  name: string;
  color: string;
  created_at: string;
  updated_at: string;
}

interface BookmarkRow {
  user_id: string;
  paper_id: string;
  folder_id: string | null;
  paper_title: string;
  board: string;
  paper_code: string;
  created_at: string;
  updated_at: string;
}

interface CommentRow {
  id: string;
  paper_id: string;
  paper_owner_id: string;
  author_id: string;
  author_name: string;
  author_handle: string;
  text: string;
  created_at: string;
}

function mapPublicProfile(row: UserProfileRow) {
  const boards = safeJsonParse<string[]>(row.specialty_boards_json, []).filter((b) =>
    VALID_BOARDS.has(b)
  ) as ExamBoard[];
  const accent: ProfileAccentTheme = VALID_ACCENTS.has(row.accent_theme)
    ? (row.accent_theme as ProfileAccentTheme)
    : 'slate';
  return {
    uid: row.uid,
    displayName: row.display_name,
    handle: row.handle,
    bio: row.bio,
    specialtyBoards: boards,
    accentTheme: accent,
    createdAt: row.created_at || row.updated_at,
    updatedAt: row.updated_at,
  };
}

function mapSubscription(row: UserProfileRow, ledgerRows: LedgerRow[]) {
  const planId = row.plan_id === 'pro_20' ? 'pro_20' : 'starter_free';
  return {
    planId,
    planName: planId === 'pro_20' ? 'MarkMate Pro' : 'Free Tier',
    priceUsdMonthly:
      planId === 'pro_20' ? PRO_PLAN_PRICE_USD : FREE_PLAN_PRICE_USD,
    checksLimit:
      Number.isFinite(Number(row.checks_limit)) && Number(row.checks_limit) > 0
        ? Number(row.checks_limit)
        : planId === 'pro_20'
          ? PRO_PLAN_MONTHLY_LIMIT
          : FREE_PLAN_MONTHLY_LIMIT,
    checksUsed: Math.max(0, Number(row.checks_used) || 0),
    billingCycleStart: row.billing_cycle_start || '',
    billingCycleEnd: row.billing_cycle_end || '',
    status: row.subscription_status === 'limit_reached' ? 'limit_reached' : 'active',
    dodoSessionId: row.dodo_session_id ?? undefined,
    ledger: ledgerRows.map((l) => ({
      id: l.id,
      paperId: l.paper_id,
      paperTitle: l.paper_title,
      board: VALID_BOARDS.has(l.board) ? (l.board as ExamBoard) : 'Cambridge CAIE',
      paperCode: l.paper_code,
      pageNumber: l.page_number,
      checkedAt: l.checked_at,
      scoreAwarded: Number(l.score_awarded) || 0,
      scoreTotal: Number(l.score_total) || 0,
      sourcesCount: Number(l.sources_count) || 0,
    })),
  };
}

export async function persistProActivationToD1(
  env: CloudflareStorageEnv,
  params: {
    uid: string;
    dodoSessionId?: string;
    dodoPaymentId?: string;
    dodoSubscriptionId?: string;
    dodoCustomerId?: string;
  }
): Promise<boolean> {
  if (!env.DB) return false;
  const cycle = computeOneMonthBillingCycle(new Date());
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE user_profiles
     SET plan_id = 'pro_20',
         plan_name = 'MarkMate Pro',
         price_usd_monthly = ?,
         checks_limit = ?,
         checks_used = 0,
         billing_cycle_start = ?,
         billing_cycle_end = ?,
         subscription_status = 'active',
         dodo_session_id = COALESCE(?, dodo_session_id),
         dodo_payment_id = COALESCE(?, dodo_payment_id),
         dodo_subscription_id = COALESCE(?, dodo_subscription_id),
         dodo_customer_id = COALESCE(?, dodo_customer_id),
         updated_at = ?
     WHERE uid = ?`
  )
    .bind(
      PRO_PLAN_PRICE_USD,
      PRO_PLAN_MONTHLY_LIMIT,
      cycle.start,
      cycle.end,
      params.dodoSessionId ? sanitizeStorageKeySegment(params.dodoSessionId, 120) : null,
      params.dodoPaymentId ? sanitizeStorageKeySegment(params.dodoPaymentId, 120) : null,
      params.dodoSubscriptionId
        ? sanitizeStorageKeySegment(params.dodoSubscriptionId, 120)
        : null,
      params.dodoCustomerId ? sanitizeStorageKeySegment(params.dodoCustomerId, 120) : null,
      now,
      params.uid
    )
    .run();
  return true;
}

export type CreditReserveResult =
  | { ok: true; checksUsed: number; checksLimit: number }
  | { ok: false; status: 402; error: string };

/**
 * Atomically reserves `count` check credits for a user in Cloudflare D1 using a
 * single conditional UPDATE so concurrent requests cannot race past checks_limit.
 */
export async function reserveUserCheckCreditsInD1(
  db: NonNullable<CloudflareStorageEnv['DB']>,
  user: VerifiedDataUser,
  count = 1
): Promise<CreditReserveResult> {
  const safeCount = Math.max(1, Math.min(60, Math.floor(count)));
  const userRow = await ensureUserRowInD1(db, user);
  const now = new Date().toISOString();

  const updateRes = await db
    .prepare(
      `UPDATE user_profiles
       SET checks_used = checks_used + ?,
           subscription_status = CASE WHEN checks_used + ? >= checks_limit THEN 'limit_reached' ELSE 'active' END,
           updated_at = ?
       WHERE uid = ? AND (checks_used + ?) <= checks_limit`
    )
    .bind(safeCount, safeCount, now, user.uid, safeCount)
    .run();

  const changes =
    typeof updateRes?.meta?.changes === 'number' ? updateRes.meta.changes : null;

  if (changes !== null) {
    if (changes !== 1) {
      return {
        ok: false,
        status: 402,
        error: 'Monthly check credit limit reached.',
      };
    }
  } else if (userRow.checks_used + safeCount > userRow.checks_limit) {
    return {
      ok: false,
      status: 402,
      error: 'Monthly check credit limit reached.',
    };
  }

  const fresh = await db
    .prepare(`SELECT checks_used, checks_limit FROM user_profiles WHERE uid = ? LIMIT 1`)
    .bind(user.uid)
    .first<{ checks_used: number; checks_limit: number }>();

  return {
    ok: true,
    checksUsed: Number(fresh?.checks_used ?? userRow.checks_used + safeCount),
    checksLimit: Number(fresh?.checks_limit ?? userRow.checks_limit),
  };
}

/**
 * Cleanly refunds `count` previously reserved check credits in D1 when an AI
 * request fails, times out, or returns invalid/incomplete output.
 */
export async function refundUserCheckCreditsInD1(
  db: NonNullable<CloudflareStorageEnv['DB']>,
  userUid: string,
  count = 1
): Promise<void> {
  const safeCount = Math.max(1, Math.min(60, Math.floor(count)));
  const now = new Date().toISOString();
  await db
    .prepare(
      `UPDATE user_profiles
       SET checks_used = MAX(0, checks_used - ?),
           subscription_status = CASE WHEN MAX(0, checks_used - ?) < checks_limit THEN 'active' ELSE subscription_status END,
           updated_at = ?
       WHERE uid = ?`
    )
    .bind(safeCount, safeCount, now, userUid)
    .run();
}

/**
 * Records a single-use server-issued credit reservation in check_ledger
 * (marked with sources_count = -1) so saving the annotated page later
 * claims this reservation instead of double-charging user_profiles.checks_used.
 */
export async function recordCheckReservationLedgerInD1(
  db: NonNullable<CloudflareStorageEnv['DB']>,
  params: {
    userUid: string;
    paperId: string;
    paperTitle: string;
    board: string;
    paperCode: string;
    pageNumber: number;
    scoreAwarded: number;
    scoreTotal: number;
  }
): Promise<string> {
  const safePaperId = sanitizeStorageKeySegment(params.paperId, 96);
  const safePage = Math.max(1, Math.min(60, Math.floor(params.pageNumber)));
  const id = sanitizeStorageKeySegment(
    `chk-rsv-${Date.now()}-${safePage}-${Math.random().toString(36).slice(2, 10)}`,
    96
  );
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO check_ledger (
        id, user_id, paper_id, paper_title, board, paper_code,
        page_number, checked_at, score_awarded, score_total, sources_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, -1)`
    )
    .bind(
      id,
      params.userUid,
      safePaperId,
      String(params.paperTitle || 'Past Paper').slice(0, 200),
      String(params.board || 'Cambridge CAIE').slice(0, 80),
      String(params.paperCode || '').slice(0, 60),
      safePage,
      now,
      Math.max(0, Math.round(Number(params.scoreAwarded) || 0)),
      Math.max(0, Math.round(Number(params.scoreTotal) || 0))
    )
    .run();
  return id;
}

async function ensureUserRowInD1(
  db: NonNullable<CloudflareStorageEnv['DB']>,
  user: VerifiedDataUser,
  referredByInput?: unknown
): Promise<UserProfileRow> {
  const sanitizedRef = sanitizeReferralSlug(referredByInput);
  const existing = await db
    .prepare(`SELECT * FROM user_profiles WHERE uid = ? LIMIT 1`)
    .bind(user.uid)
    .first<UserProfileRow>();

  const now = new Date().toISOString();
  if (!existing) {
    const cycle = computeOneMonthBillingCycle(new Date());
    const displayName = (
      user.displayName ||
      user.email.split('@')[0] ||
      'MarkMate Member'
    ).slice(0, 80);
    const handle = normalizeHandle(user.email.split('@')[0] || displayName, user.uid);
    try {
      await db
        .prepare(
          `INSERT INTO user_profiles (
            uid, email, display_name, handle, bio, specialty_boards_json, accent_theme,
            plan_id, plan_name, price_usd_monthly, checks_limit, checks_used,
            billing_cycle_start, billing_cycle_end, subscription_status, referred_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '', '[]', 'slate', 'starter_free', 'Free Tier', ?, ?, 0, ?, ?, 'active', ?, ?, ?)`
        )
        .bind(
          user.uid,
          user.email.slice(0, 160),
          displayName,
          handle,
          FREE_PLAN_PRICE_USD,
          FREE_PLAN_MONTHLY_LIMIT,
          cycle.start,
          cycle.end,
          sanitizedRef,
          now,
          now
        )
        .run();
    } catch {
      // Fallback for D1 instances where migration 0002_add_referred_by.sql has not been applied yet
      await db
        .prepare(
          `INSERT INTO user_profiles (
            uid, email, display_name, handle, bio, specialty_boards_json, accent_theme,
            plan_id, plan_name, price_usd_monthly, checks_limit, checks_used,
            billing_cycle_start, billing_cycle_end, subscription_status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '', '[]', 'slate', 'starter_free', 'Free Tier', ?, ?, 0, ?, ?, 'active', ?, ?)`
        )
        .bind(
          user.uid,
          user.email.slice(0, 160),
          displayName,
          handle,
          FREE_PLAN_PRICE_USD,
          FREE_PLAN_MONTHLY_LIMIT,
          cycle.start,
          cycle.end,
          now,
          now
        )
        .run();
    }

    return {
      uid: user.uid,
      email: user.email.slice(0, 160),
      display_name: displayName,
      handle,
      bio: '',
      specialty_boards_json: '[]',
      accent_theme: 'slate',
      plan_id: 'starter_free',
      plan_name: 'Free Tier',
      price_usd_monthly: FREE_PLAN_PRICE_USD,
      checks_limit: FREE_PLAN_MONTHLY_LIMIT,
      checks_used: 0,
      billing_cycle_start: cycle.start,
      billing_cycle_end: cycle.end,
      subscription_status: 'active',
      dodo_session_id: null,
      referred_by: sanitizedRef,
      created_at: now,
      updated_at: now,
    };
  }

  let nextReferredBy = existing.referred_by ?? null;
  if (sanitizedRef && !existing.referred_by) {
    try {
      await db
        .prepare(
          `UPDATE user_profiles
           SET referred_by = ?, updated_at = ?
           WHERE uid = ? AND (referred_by IS NULL OR referred_by = '')`
        )
        .bind(sanitizedRef, now, user.uid)
        .run();
      nextReferredBy = sanitizedRef;
    } catch {
      // Ignore if migration 0002_add_referred_by.sql has not been applied yet
    }
  }

  if (isBillingCycleExpired(existing.billing_cycle_end)) {
    const planId = existing.plan_id === 'pro_20' ? 'pro_20' : 'starter_free';
    const isPro = planId === 'pro_20';
    const cycle = computeOneMonthBillingCycle(new Date());
    const nextLimit = isPro ? PRO_PLAN_MONTHLY_LIMIT : FREE_PLAN_MONTHLY_LIMIT;
    await db
      .prepare(
        `UPDATE user_profiles
         SET checks_used = 0,
             checks_limit = ?,
             billing_cycle_start = ?,
             billing_cycle_end = ?,
             subscription_status = 'active',
             updated_at = ?
         WHERE uid = ?`
      )
      .bind(nextLimit, cycle.start, cycle.end, now, user.uid)
      .run();
    return {
      ...existing,
      referred_by: nextReferredBy,
      checks_used: 0,
      checks_limit: nextLimit,
      billing_cycle_start: cycle.start,
      billing_cycle_end: cycle.end,
      subscription_status: 'active',
      updated_at: now,
    };
  }

  return {
    ...existing,
    referred_by: nextReferredBy,
  };
}

export async function handleCloudflareDataRequest(params: {
  request: Request;
  pathname: string;
  method: string;
  env: CloudflareStorageEnv;
  adminEmails?: string;
  verifyUser: () => Promise<VerifiedDataUser | null>;
}): Promise<Response | null> {
  const { request, pathname, method, env, adminEmails, verifyUser } = params;

  const isDataRoute =
    pathname.startsWith('/api/data/') ||
    /^\/api\/storage\/papers\/[^/]+(\/(share|checks))?$/.test(pathname);
  if (!isDataRoute) return null;

  if (!env.DB) {
    return jsonRes(
      { error: 'Cloudflare D1 binding DB is not configured yet.' },
      503
    );
  }
  const db = env.DB;

  // --- Profile & Subscription ---
  if (pathname === '/api/data/profile/ensure' && method === 'POST') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const body = await readJson<{ referredBy?: unknown }>(request);
    const row = await ensureUserRowInD1(db, user, body?.referredBy);
    return jsonRes({
      ok: true,
      profile: mapPublicProfile(row),
      subscription: mapSubscription(row, []),
    });
  }

  const publicProfileMatch = pathname.match(/^\/api\/data\/profile\/([^/]+)$/);
  if (publicProfileMatch && method === 'GET') {
    const targetUid = decodeURIComponent(publicProfileMatch[1]).slice(0, 128);
    const row = await db
      .prepare(
        `SELECT uid, display_name, handle, bio, specialty_boards_json, accent_theme, created_at, updated_at
         FROM user_profiles WHERE uid = ? LIMIT 1`
      )
      .bind(targetUid)
      .first<UserProfileRow>();
    if (!row) {
      return jsonRes({ profile: null }, 200, 'private, max-age=30');
    }
    return jsonRes(
      { profile: mapPublicProfile(row) },
      200,
      'public, max-age=60'
    );
  }

  if (pathname === '/api/data/profile' && method === 'PUT') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const body = await readJson<Record<string, unknown>>(request);
    await ensureUserRowInD1(db, user);

    const displayName = (String(body?.displayName ?? '').trim() || 'MarkMate Member').slice(
      0,
      80
    );
    const handle = normalizeHandle(String(body?.handle ?? user.uid), user.uid);
    const bio = String(body?.bio ?? '').trim().slice(0, 300);
    const specialtyBoards = Array.isArray(body?.specialtyBoards)
      ? body.specialtyBoards
          .map((b) => String(b))
          .filter((b) => VALID_BOARDS.has(b))
          .slice(0, 6)
      : [];
    const accentTheme: ProfileAccentTheme = VALID_ACCENTS.has(String(body?.accentTheme))
      ? (String(body?.accentTheme) as ProfileAccentTheme)
      : 'slate';
    const now = new Date().toISOString();

    await db
      .prepare(
        `UPDATE user_profiles
         SET display_name = ?, handle = ?, bio = ?, specialty_boards_json = ?, accent_theme = ?, updated_at = ?
         WHERE uid = ?`
      )
      .bind(
        displayName,
        handle,
        bio,
        JSON.stringify(specialtyBoards),
        accentTheme,
        now,
        user.uid
      )
      .run();

    return jsonRes({
      ok: true,
      profile: {
        uid: user.uid,
        displayName,
        handle,
        bio,
        specialtyBoards,
        accentTheme,
        updatedAt: now,
      },
    });
  }

  if (pathname === '/api/data/subscription' && method === 'GET') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const row = await ensureUserRowInD1(db, user);
    const { results: ledgerRows = [] } = await db
      .prepare(
        `SELECT * FROM check_ledger WHERE user_id = ? ORDER BY checked_at DESC LIMIT 200`
      )
      .bind(user.uid)
      .all<LedgerRow>();
    return jsonRes({ subscription: mapSubscription(row, ledgerRows) });
  }

  if (pathname === '/api/data/subscription/plan' && method === 'POST') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const body = await readJson<{ planId?: unknown; action?: unknown }>(request);
    await ensureUserRowInD1(db, user);
    const cycle = computeOneMonthBillingCycle(new Date());
    const now = new Date().toISOString();

    if (body?.planId === 'starter_free' || body?.action === 'downgrade') {
      await db
        .prepare(
          `UPDATE user_profiles
           SET plan_id = 'starter_free',
               plan_name = 'Free Tier',
               price_usd_monthly = ?,
               checks_limit = ?,
               checks_used = 0,
               billing_cycle_start = ?,
               billing_cycle_end = ?,
               subscription_status = 'active',
               updated_at = ?
           WHERE uid = ?`
        )
        .bind(
          FREE_PLAN_PRICE_USD,
          FREE_PLAN_MONTHLY_LIMIT,
          cycle.start,
          cycle.end,
          now,
          user.uid
        )
        .run();
      return jsonRes({ ok: true, planId: 'starter_free' });
    }

    return jsonRes(
      { error: 'Pro plan activation requires a verified Dodo Payments session.' },
      400
    );
  }

  // --- Full Paper Detail + Share Toggle + Save Examiner Check ---
  const paperDetailMatch = pathname.match(/^\/api\/storage\/papers\/([^/]+)$/);
  if (paperDetailMatch && method === 'GET') {
    const paperId = sanitizeStorageKeySegment(decodeURIComponent(paperDetailMatch[1]));
    const user = await verifyUser();
    const row = await db
      .prepare(`SELECT * FROM papers WHERE id = ? LIMIT 1`)
      .bind(paperId)
      .first<StoragePaperRow>();
    if (!row) {
      return jsonRes({ error: 'Paper not found.' }, 404);
    }
    if (!row.is_community_shared && row.owner_id !== user?.uid) {
      return jsonRes({ error: 'This paper is private.' }, 403);
    }
    const { results: pageRows = [] } = await db
      .prepare(
        `SELECT * FROM paper_pages WHERE paper_id = ? ORDER BY page_number ASC LIMIT 60`
      )
      .bind(paperId)
      .all<PaperPageRow>();

    const pages = pageRows.map((p) => ({
      pageNumber: p.page_number,
      originalImageUrl: p.original_r2_key
        ? `/api/storage/pages/${encodeURIComponent(paperId)}/${p.page_number}?variant=original`
        : '',
      annotatedImageUrl: p.annotated_r2_key
        ? `/api/storage/pages/${encodeURIComponent(paperId)}/${p.page_number}?variant=annotated`
        : undefined,
      annotations: safeJsonParse<unknown[]>(p.annotations_json, []),
      criteria: safeJsonParse<unknown[]>(p.criteria_json, []),
      pageScoreAwarded:
        typeof p.page_score_awarded === 'number' ? p.page_score_awarded : undefined,
      pageScoreTotal:
        typeof p.page_score_total === 'number' ? p.page_score_total : undefined,
      lastCheckedAt: p.last_checked_at ?? undefined,
    }));

    return jsonRes(
      { paper: { ...mapPaperRowToClient(row), pages } },
      200,
      row.is_community_shared ? 'private, max-age=30' : 'no-store'
    );
  }

  const paperShareMatch = pathname.match(/^\/api\/storage\/papers\/([^/]+)\/share$/);
  if (paperShareMatch && method === 'PATCH') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const paperId = sanitizeStorageKeySegment(decodeURIComponent(paperShareMatch[1]));
    const body = await readJson<{ isCommunityShared?: unknown }>(request);
    const nextShared = body?.isCommunityShared ? 1 : 0;

    const existing = await db
      .prepare(`SELECT owner_id FROM papers WHERE id = ? LIMIT 1`)
      .bind(paperId)
      .first<{ owner_id: string }>();
    if (!existing) return jsonRes({ error: 'Paper not found.' }, 404);
    if (existing.owner_id !== user.uid) {
      return jsonRes({ error: 'Only the paper owner can change sharing.' }, 403);
    }
    const now = new Date().toISOString();
    await db
      .prepare(`UPDATE papers SET is_community_shared = ?, updated_at = ? WHERE id = ? AND owner_id = ?`)
      .bind(nextShared, now, paperId, user.uid)
      .run();
    await db
      .prepare(`UPDATE paper_pages SET is_community_shared = ? WHERE paper_id = ? AND owner_id = ?`)
      .bind(nextShared, paperId, user.uid)
      .run();
    return jsonRes({ ok: true, isCommunityShared: Boolean(nextShared) });
  }

  const paperChecksMatch = pathname.match(/^\/api\/storage\/papers\/([^/]+)\/checks$/);
  if (paperChecksMatch && method === 'POST') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const paperId = sanitizeStorageKeySegment(decodeURIComponent(paperChecksMatch[1]));
    const body = await readJson<{
      markSchemeSummary?: unknown;
      markSchemeSources?: unknown;
      pages?: Array<{
        pageNumber?: unknown;
        annotatedImageDataUrl?: unknown;
        annotations?: unknown;
        criteria?: unknown;
        pageScoreAwarded?: unknown;
        pageScoreTotal?: unknown;
      }>;
    }>(request);

    const paperRow = await db
      .prepare(`SELECT * FROM papers WHERE id = ? LIMIT 1`)
      .bind(paperId)
      .first<StoragePaperRow>();
    if (!paperRow) return jsonRes({ error: 'Paper not found.' }, 404);
    if (paperRow.owner_id !== user.uid) {
      return jsonRes({ error: 'Only the paper owner can save checks to this paper.' }, 403);
    }

    const pageInputs = Array.isArray(body?.pages) ? body.pages.slice(0, 60) : [];
    if (pageInputs.length === 0) {
      return jsonRes({ error: 'At least one checked page is required.' }, 400);
    }

    const now = new Date().toISOString();
    const sources = Array.isArray(body?.markSchemeSources)
      ? body.markSchemeSources.slice(0, 12)
      : [];
    const summary =
      typeof body?.markSchemeSummary === 'string'
        ? body.markSchemeSummary.slice(0, 4000)
        : paperRow.mark_scheme_summary;

    const savedPages: Array<{ pageNumber: number; annotatedImageUrl?: string }> = [];
    let latestChecksUsed: number | null = null;
    let newlyChargedCount = 0;

    for (const p of pageInputs) {
      const pageNum = Math.max(1, Math.min(60, Math.floor(Number(p.pageNumber) || 1)));
      const rawReservationId =
        typeof (p as { reservationId?: unknown }).reservationId === 'string'
          ? sanitizeStorageKeySegment(
              (p as { reservationId: string }).reservationId,
              96
            )
          : '';
      const scoreAwarded = Math.max(0, Math.round(Number(p.pageScoreAwarded) || 0));
      const scoreTotal = Math.max(0, Math.round(Number(p.pageScoreTotal) || 0));

      let claimedReservation = false;
      if (rawReservationId.startsWith('chk-rsv-')) {
        const claimRes = await db
          .prepare(
            `UPDATE check_ledger
             SET paper_id = ?, paper_title = ?, board = ?, paper_code = ?, checked_at = ?,
                 score_awarded = ?, score_total = ?, sources_count = ?
             WHERE id = ? AND user_id = ? AND page_number = ? AND sources_count = -1`
          )
          .bind(
            paperId,
            paperRow.title,
            paperRow.board,
            paperRow.paper_code,
            now,
            scoreAwarded,
            scoreTotal,
            sources.length,
            rawReservationId,
            user.uid,
            pageNum
          )
          .run();
        const claimChanges =
          typeof claimRes?.meta?.changes === 'number'
            ? claimRes.meta.changes
            : null;
        claimedReservation = claimChanges === 1;
      }

      if (!claimedReservation) {
        const reserved = await reserveUserCheckCreditsInD1(db, user, 1);
        if (!reserved.ok) {
          if (savedPages.length === 0) {
            return jsonRes(
              { error: reserved.error, code: 'OUT_OF_CREDITS' },
              402
            );
          }
          break;
        }
        latestChecksUsed = reserved.checksUsed;
        newlyChargedCount += 1;
      }

      let annotatedKey: string | null = null;
      let annotatedUrl: string | undefined;

      if (typeof p.annotatedImageDataUrl === 'string' && env.PAPERS_BUCKET) {
        const decoded = decodeDataUrlToBytes(p.annotatedImageDataUrl);
        if (decoded && decoded.bytes.byteLength <= 2_000_000) {
          annotatedKey = buildR2PageObjectKey(paperId, pageNum, 'annotated');
          await env.PAPERS_BUCKET.put(annotatedKey, decoded.bytes, {
            httpMetadata: { contentType: decoded.contentType },
          });
          annotatedUrl = `/api/storage/pages/${encodeURIComponent(paperId)}/${pageNum}?variant=annotated`;
        }
      }

      const annotationsJson = JSON.stringify(
        Array.isArray(p.annotations) ? p.annotations.slice(0, 120) : []
      );
      const criteriaJson = JSON.stringify(
        Array.isArray(p.criteria) ? p.criteria.slice(0, 40) : []
      );

      await db
        .prepare(
          `INSERT INTO paper_pages (
            paper_id, page_number, owner_id, is_community_shared, annotated_r2_key,
            annotations_json, criteria_json, page_score_awarded, page_score_total, last_checked_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(paper_id, page_number) DO UPDATE SET
            annotated_r2_key = COALESCE(excluded.annotated_r2_key, paper_pages.annotated_r2_key),
            annotations_json = excluded.annotations_json,
            criteria_json = excluded.criteria_json,
            page_score_awarded = excluded.page_score_awarded,
            page_score_total = excluded.page_score_total,
            last_checked_at = excluded.last_checked_at
          WHERE paper_pages.owner_id = excluded.owner_id`
        )
        .bind(
          paperId,
          pageNum,
          paperRow.owner_id,
          paperRow.is_community_shared,
          annotatedKey,
          annotationsJson,
          criteriaJson,
          scoreAwarded,
          scoreTotal,
          now
        )
        .run();

      if (!claimedReservation) {
        const ledgerId = sanitizeStorageKeySegment(
          `chk-${Date.now()}-${pageNum}-${Math.random().toString(36).slice(2, 6)}`,
          96
        );
        await db
          .prepare(
            `INSERT INTO check_ledger (
              id, user_id, paper_id, paper_title, board, paper_code,
              page_number, checked_at, score_awarded, score_total, sources_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            ledgerId,
            user.uid,
            paperId,
            paperRow.title,
            paperRow.board,
            paperRow.paper_code,
            pageNum,
            now,
            scoreAwarded,
            scoreTotal,
            sources.length
          )
          .run();
      }

      savedPages.push({ pageNumber: pageNum, annotatedImageUrl: annotatedUrl });
    }

    if (latestChecksUsed === null) {
      const freshRow = await db
        .prepare(`SELECT checks_used FROM user_profiles WHERE uid = ? LIMIT 1`)
        .bind(user.uid)
        .first<{ checks_used: number }>();
      latestChecksUsed = Number(freshRow?.checks_used ?? 0);
    }

    await db
      .prepare(
        `UPDATE papers
         SET check_count = check_count + 1,
             mark_scheme_summary = ?,
             mark_scheme_sources_json = ?,
             updated_at = ?
         WHERE id = ? AND owner_id = ?`
      )
      .bind(summary ?? null, JSON.stringify(sources), now, paperId, user.uid)
      .run();

    return jsonRes({
      ok: true,
      checkedAt: now,
      checksUsed: latestChecksUsed,
      creditsCharged: newlyChargedCount,
      savedPages,
    });
  }

  // --- Community Likes ---
  const likesMatch = pathname.match(/^\/api\/data\/papers\/([^/]+)\/likes(\/toggle)?$/);
  if (likesMatch) {
    const paperId = sanitizeStorageKeySegment(decodeURIComponent(likesMatch[1]));
    const isToggle = Boolean(likesMatch[2]);

    if (method === 'GET' && !isToggle) {
      const user = await verifyUser();
      const paper = await db
        .prepare(`SELECT owner_id, is_community_shared, like_count FROM papers WHERE id = ? LIMIT 1`)
        .bind(paperId)
        .first<{ owner_id: string; is_community_shared: number; like_count: number }>();
      if (!paper) return jsonRes({ likeCount: 0, likedByMe: false });
      if (!paper.is_community_shared && paper.owner_id !== user?.uid) {
        return jsonRes({ error: 'Access denied.' }, 403);
      }
      const likedRow = user?.uid
        ? await db
            .prepare(`SELECT 1 AS hit FROM paper_likes WHERE paper_id = ? AND user_id = ? LIMIT 1`)
            .bind(paperId, user.uid)
            .first<{ hit: number }>()
        : null;
      return jsonRes({
        likeCount: Number(paper.like_count) || 0,
        likedByMe: Boolean(likedRow),
      });
    }

    if (method === 'POST' && isToggle) {
      const user = await verifyUser();
      if (!user || !user.emailVerified) {
        return jsonRes({ error: 'Verified sign-in required.' }, 401);
      }
      const paper = await db
        .prepare(`SELECT owner_id, is_community_shared FROM papers WHERE id = ? LIMIT 1`)
        .bind(paperId)
        .first<{ owner_id: string; is_community_shared: number }>();
      if (!paper) return jsonRes({ error: 'Paper not found.' }, 404);
      if (!paper.is_community_shared && paper.owner_id !== user.uid) {
        return jsonRes({ error: 'Access denied.' }, 403);
      }

      const existing = await db
        .prepare(`SELECT 1 AS hit FROM paper_likes WHERE paper_id = ? AND user_id = ? LIMIT 1`)
        .bind(paperId, user.uid)
        .first<{ hit: number }>();

      let likedByMe = false;
      if (existing) {
        await db
          .prepare(`DELETE FROM paper_likes WHERE paper_id = ? AND user_id = ?`)
          .bind(paperId, user.uid)
          .run();
        likedByMe = false;
      } else {
        await db
          .prepare(`INSERT INTO paper_likes (paper_id, user_id, created_at) VALUES (?, ?, ?)`)
          .bind(paperId, user.uid, new Date().toISOString())
          .run();
        likedByMe = true;
      }

      const countRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM paper_likes WHERE paper_id = ?`)
        .bind(paperId)
        .first<{ cnt: number }>();
      const likeCount = Number(countRow?.cnt) || 0;
      await db
        .prepare(`UPDATE papers SET like_count = ? WHERE id = ?`)
        .bind(likeCount, paperId)
        .run();
      return jsonRes({ likedByMe, likeCount });
    }
  }

  // --- Community Comments ---
  const commentsMatch = pathname.match(
    /^\/api\/data\/papers\/([^/]+)\/comments(?:\/([^/]+))?$/
  );
  if (commentsMatch) {
    const paperId = sanitizeStorageKeySegment(decodeURIComponent(commentsMatch[1]));
    const commentId = commentsMatch[2]
      ? sanitizeStorageKeySegment(decodeURIComponent(commentsMatch[2]))
      : null;

    if (method === 'GET' && !commentId) {
      const user = await verifyUser();
      const paper = await db
        .prepare(`SELECT owner_id, is_community_shared FROM papers WHERE id = ? LIMIT 1`)
        .bind(paperId)
        .first<{ owner_id: string; is_community_shared: number }>();
      if (!paper) return jsonRes({ comments: [] });
      if (!paper.is_community_shared && paper.owner_id !== user?.uid) {
        return jsonRes({ error: 'Access denied.' }, 403);
      }
      const { results = [] } = await db
        .prepare(
          `SELECT * FROM paper_comments WHERE paper_id = ? ORDER BY created_at DESC LIMIT 100`
        )
        .bind(paperId)
        .all<CommentRow>();
      return jsonRes({
        comments: results.map((c) => ({
          id: c.id,
          paperId: c.paper_id,
          paperOwnerId: c.paper_owner_id,
          isCommunityShared: Boolean(paper.is_community_shared),
          authorId: c.author_id,
          authorName: c.author_name,
          authorHandle: c.author_handle,
          text: c.text,
          createdAt: c.created_at,
        })),
      });
    }

    if (method === 'POST' && !commentId) {
      const user = await verifyUser();
      if (!user || !user.emailVerified) {
        return jsonRes({ error: 'Verified sign-in required.' }, 401);
      }
      const paper = await db
        .prepare(`SELECT owner_id, is_community_shared FROM papers WHERE id = ? LIMIT 1`)
        .bind(paperId)
        .first<{ owner_id: string; is_community_shared: number }>();
      if (!paper) return jsonRes({ error: 'Paper not found.' }, 404);
      if (!paper.is_community_shared && paper.owner_id !== user.uid) {
        return jsonRes({ error: 'Access denied.' }, 403);
      }

      const body = await readJson<{
        text?: unknown;
        authorName?: unknown;
        authorHandle?: unknown;
      }>(request);
      const text = String(body?.text ?? '').trim().slice(0, 1000);
      if (!text) return jsonRes({ error: 'Comment text is required.' }, 400);

      const newId = sanitizeStorageKeySegment(
        `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        96
      );
      const authorName = (
        String(body?.authorName ?? '').trim() ||
        user.displayName ||
        user.email.split('@')[0] ||
        'MarkMate Member'
      ).slice(0, 80);
      const authorHandle = normalizeHandle(
        String(body?.authorHandle ?? '') || authorName,
        user.uid
      );
      const now = new Date().toISOString();

      await db
        .prepare(
          `INSERT INTO paper_comments (
            id, paper_id, paper_owner_id, author_id, author_name, author_handle, text, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(newId, paperId, paper.owner_id, user.uid, authorName, authorHandle, text, now)
        .run();

      const countRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM paper_comments WHERE paper_id = ?`)
        .bind(paperId)
        .first<{ cnt: number }>();
      await db
        .prepare(`UPDATE papers SET comment_count = ? WHERE id = ?`)
        .bind(Number(countRow?.cnt) || 0, paperId)
        .run();

      return jsonRes(
        {
          ok: true,
          comment: {
            id: newId,
            paperId,
            paperOwnerId: paper.owner_id,
            isCommunityShared: Boolean(paper.is_community_shared),
            authorId: user.uid,
            authorName,
            authorHandle,
            text,
            createdAt: now,
          },
        },
        201
      );
    }

    if (method === 'DELETE' && commentId) {
      const user = await verifyUser();
      if (!user || !user.emailVerified) {
        return jsonRes({ error: 'Verified sign-in required.' }, 401);
      }
      const existing = await db
        .prepare(
          `SELECT author_id, paper_owner_id FROM paper_comments WHERE id = ? AND paper_id = ? LIMIT 1`
        )
        .bind(commentId, paperId)
        .first<{ author_id: string; paper_owner_id: string }>();
      if (!existing) return jsonRes({ error: 'Comment not found.' }, 404);
      if (existing.author_id !== user.uid && existing.paper_owner_id !== user.uid) {
        return jsonRes({ error: 'Only the comment author or paper owner can delete.' }, 403);
      }

      await db
        .prepare(`DELETE FROM paper_comments WHERE id = ? AND paper_id = ?`)
        .bind(commentId, paperId)
        .run();
      const countRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM paper_comments WHERE paper_id = ?`)
        .bind(paperId)
        .first<{ cnt: number }>();
      await db
        .prepare(`UPDATE papers SET comment_count = ? WHERE id = ?`)
        .bind(Number(countRow?.cnt) || 0, paperId)
        .run();
      return jsonRes({ ok: true });
    }
  }

  // --- Private Study Folders ---
  if (pathname === '/api/data/folders' && method === 'GET') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const { results = [] } = await db
      .prepare(`SELECT * FROM study_folders WHERE user_id = ? ORDER BY name ASC LIMIT 50`)
      .bind(user.uid)
      .all<FolderRow>();
    return jsonRes({
      folders: results.map((f) => ({
        id: f.id,
        userId: f.user_id,
        name: f.name,
        color: validateFolderColor(f.color),
        createdAt: f.created_at,
        updatedAt: f.updated_at,
      })),
    });
  }

  if (pathname === '/api/data/folders' && method === 'POST') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const body = await readJson<{ name?: unknown; color?: unknown }>(request);
    const name = sanitizeFolderName(String(body?.name ?? ''));
    if (!name) return jsonRes({ error: 'Folder name cannot be empty.' }, 400);
    const color = validateFolderColor(body?.color);
    const id = sanitizeStorageKeySegment(makeSafeFolderId(name), 96);
    const now = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO study_folders (id, user_id, name, color, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, updated_at = excluded.updated_at
         WHERE study_folders.user_id = excluded.user_id`
      )
      .bind(id, user.uid, name, color, now, now)
      .run();

    return jsonRes(
      {
        folder: { id, userId: user.uid, name, color, createdAt: now, updatedAt: now },
      },
      201
    );
  }

  const folderDeleteMatch = pathname.match(/^\/api\/data\/folders\/([^/]+)$/);
  if (folderDeleteMatch && method === 'DELETE') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const folderId = sanitizeStorageKeySegment(decodeURIComponent(folderDeleteMatch[1]));
    const now = new Date().toISOString();
    await db
      .prepare(
        `UPDATE paper_bookmarks SET folder_id = NULL, updated_at = ? WHERE user_id = ? AND folder_id = ?`
      )
      .bind(now, user.uid, folderId)
      .run();
    await db
      .prepare(`DELETE FROM study_folders WHERE id = ? AND user_id = ?`)
      .bind(folderId, user.uid)
      .run();
    return jsonRes({ ok: true });
  }

  // --- Private Paper Bookmarks ---
  if (pathname === '/api/data/bookmarks' && method === 'GET') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const { results = [] } = await db
      .prepare(
        `SELECT * FROM paper_bookmarks WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200`
      )
      .bind(user.uid)
      .all<BookmarkRow>();
    return jsonRes({
      bookmarks: results.map((b) => ({
        paperId: b.paper_id,
        userId: b.user_id,
        folderId: b.folder_id || undefined,
        paperTitle: b.paper_title,
        board: VALID_BOARDS.has(b.board) ? (b.board as ExamBoard) : 'Cambridge CAIE',
        paperCode: b.paper_code,
        createdAt: b.created_at,
        updatedAt: b.updated_at,
      })),
    });
  }

  const bookmarkMatch = pathname.match(/^\/api\/data\/bookmarks\/([^/]+)$/);
  if (bookmarkMatch && method === 'PUT') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const paperId = sanitizeStorageKeySegment(decodeURIComponent(bookmarkMatch[1]));
    const paperRow = await db
      .prepare(`SELECT owner_id, is_community_shared FROM papers WHERE id = ? LIMIT 1`)
      .bind(paperId)
      .first<{ owner_id: string; is_community_shared: number }>();
    if (!paperRow || (!paperRow.is_community_shared && paperRow.owner_id !== user.uid)) {
      return jsonRes({ error: 'Paper not found or not accessible.' }, 404);
    }
    const body = await readJson<Record<string, unknown>>(request);
    const folderId =
      typeof body?.folderId === 'string' && body.folderId.trim()
        ? sanitizeStorageKeySegment(body.folderId.trim(), 96)
        : null;

    if (folderId) {
      const folder = await db
        .prepare(`SELECT id FROM study_folders WHERE id = ? AND user_id = ? LIMIT 1`)
        .bind(folderId, user.uid)
        .first<{ id: string }>();
      if (!folder) {
        return jsonRes({ error: 'Selected folder does not exist.' }, 404);
      }
    }

    const paperTitle = (String(body?.paperTitle ?? '').trim() || 'Past Paper').slice(0, 140);
    const board = VALID_BOARDS.has(String(body?.board))
      ? String(body?.board)
      : 'Cambridge CAIE';
    const paperCode = (String(body?.paperCode ?? '').trim() || 'PAPER').slice(0, 24);
    const now = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO paper_bookmarks (
          user_id, paper_id, folder_id, paper_title, board, paper_code, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, paper_id) DO UPDATE SET
          folder_id = excluded.folder_id,
          paper_title = excluded.paper_title,
          updated_at = excluded.updated_at`
      )
      .bind(user.uid, paperId, folderId, paperTitle, board, paperCode, now, now)
      .run();

    return jsonRes({ ok: true, paperId, folderId });
  }

  if (bookmarkMatch && method === 'DELETE') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    const paperId = sanitizeStorageKeySegment(decodeURIComponent(bookmarkMatch[1]));
    await db
      .prepare(`DELETE FROM paper_bookmarks WHERE user_id = ? AND paper_id = ?`)
      .bind(user.uid, paperId)
      .run();
    return jsonRes({ ok: true });
  }

  // --- Admin Overview (Referrals, Revenue & Usage) ---
  if (pathname === '/api/data/admin/overview' && method === 'GET') {
    const user = await verifyUser();
    if (!user || !user.emailVerified) {
      return jsonRes({ error: 'Verified sign-in required.' }, 401);
    }
    if (!isAdminEmail(user.email, adminEmails)) {
      return jsonRes({ error: 'Admin access required.' }, 403);
    }

    let referralColumnReady = true;
    let profiles: AdminProfileDbRow[] = [];
    try {
      const { results = [] } = await db
        .prepare(
          `SELECT uid, email, display_name, plan_id, subscription_status, checks_limit, checks_used, referred_by, created_at, updated_at
           FROM user_profiles
           ORDER BY created_at DESC
           LIMIT 2000`
        )
        .all<AdminProfileDbRow>();
      profiles = results;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/no such column.*referred_by|referred_by/i.test(msg)) {
        referralColumnReady = false;
        const { results = [] } = await db
          .prepare(
            `SELECT uid, email, display_name, plan_id, subscription_status, checks_limit, checks_used, created_at, updated_at
             FROM user_profiles
             ORDER BY created_at DESC
             LIMIT 2000`
          )
          .all<AdminProfileDbRow>();
        profiles = results;
      } else {
        throw err;
      }
    }

    let totalPagesChecked = 0;
    let checksLast30Days = 0;
    try {
      const totalRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM check_ledger`)
        .first<{ cnt: number }>();
      totalPagesChecked = Number(totalRow?.cnt ?? 0);

      const cutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const recentRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM check_ledger WHERE created_at >= ?`)
        .bind(cutoffIso)
        .first<{ cnt: number }>();
      checksLast30Days = Number(recentRow?.cnt ?? 0);
    } catch {
      totalPagesChecked = 0;
      checksLast30Days = 0;
    }

    let totalPapers = 0;
    try {
      const paperRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM papers`)
        .first<{ cnt: number }>();
      totalPapers = Number(paperRow?.cnt ?? 0);
    } catch {
      totalPapers = 0;
    }

    const overview = buildAdminOverviewFromRows({
      profiles,
      totalPagesChecked,
      checksLast30Days,
      totalPapers,
      referralColumnReady,
      source: 'cloudflare-d1',
    });

    return jsonRes(overview, 200, 'no-store');
  }

  return null;
}
