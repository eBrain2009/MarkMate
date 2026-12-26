import {
  annotatePaperPageBatch,
  runExaminerCheckWithWebSearch,
  searchPaperMarkScheme,
} from '../server/openrouterService.ts';
import {
  EmailServiceError,
  getEmailServiceStatus,
  sendCheckedPaperEmail,
} from '../server/emailService.ts';
import { sanitizeEmailPaperPayload } from './resultEmail.ts';
import type {
  AiModelPreference,
  ExamBoard,
  PageOcrLayout,
  PastPaper,
} from '../types.ts';
import {
  isDodoFailedOrCancelledStatus,
  isDodoPaidStatus,
  resolveSafeReturnOrigin,
  sanitizeExternalCheckoutUrl,
  verifyPaymentOwnership,
  verifyProProductMatch,
} from './dodoValidation.ts';
import { isDeepSeekSearchConfigured } from './freeWebSearch.ts';
import { sanitizeOcrLayout } from './ocrGrounding.ts';
import {
  classifySafeApiError,
  normalizeOpenRouterModel,
  sanitizeSecretValue,
} from './openrouter.ts';
import { EXAM_BOARDS } from './papers.ts';
import { validateComplianceReportPayload } from './compliance.ts';
import {
  buildR2PageObjectKey,
  decodeDataUrlToBytes,
  getCloudflareStorageStatus,
  mapPaperRowToClient,
  sanitizeStorageKeySegment,
  type CloudflareStorageEnv,
  type StoragePaperRow,
} from './cloudflareStorage.ts';
import {
  handleCloudflareDataRequest,
  persistProActivationToD1,
  recordCheckReservationLedgerInD1,
  refundUserCheckCreditsInD1,
  reserveUserCheckCreditsInD1,
} from './cloudflareDataApi.ts';
import { sanitizeDiscountCode, sanitizeReferralSlug } from './referral.ts';

export interface EdgeRuntimeEnv extends CloudflareStorageEnv {
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
  DEEPSEEK_API_KEY?: string;
  APP_URL?: string;
  DODO_PAYMENTS_API_KEY?: string;
  DODO_PRO_PRODUCT_ID?: string;
  DODO_PAYMENTS_WEBHOOK_KEY?: string;
  DODO_PAYMENTS_ENV?: string;
  FIREBASE_WEB_API_KEY?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  ADMIN_EMAILS?: string;
}

export interface EdgeVerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

const VALID_BOARD_SET = new Set<string>(EXAM_BOARDS);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function isValidImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  return (
    url.startsWith('data:image/png;base64,') ||
    url.startsWith('data:image/jpeg;base64,') ||
    url.startsWith('data:image/webp;base64,') ||
    url.startsWith('data:image/svg+xml')
  );
}

function buildPaperStub(
  rawPaper: Partial<PastPaper>,
  verifiedUser: EdgeVerifiedUser
): PastPaper {
  return {
    id: String(rawPaper.id || 'paper'),
    title: String(rawPaper.title || 'Past Paper'),
    board: VALID_BOARD_SET.has(String(rawPaper.board))
      ? (rawPaper.board as ExamBoard)
      : 'Cambridge CAIE',
    subject: String(rawPaper.subject || 'Mathematics'),
    paperCode: String(rawPaper.paperCode || '9709'),
    session: String(rawPaper.session || '2024'),
    level: String(rawPaper.level || 'A-Level'),
    sharedBy: verifiedUser.displayName || verifiedUser.email,
    isCommunityShared: Boolean(rawPaper.isCommunityShared),
    createdAt: new Date().toISOString(),
    totalMarks: Number(rawPaper.totalMarks) || 75,
    pages: [],
    checkCount: 0,
  };
}

export async function verifyFirebaseIdTokenEdge(
  authHeader: string | null,
  firebaseApiKey: string
): Promise<EdgeVerifiedUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  const apiKey = sanitizeSecretValue(firebaseApiKey);
  if (!idToken || !apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return null;

    const data = (await res.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
      }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user?.email) return null;

    return {
      uid: user.localId,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      displayName: user.displayName,
    };
  } catch {
    return null;
  }
}

class DodoEdgeHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'DodoEdgeHttpError';
    this.status = status;
  }
}

function getDodoEnvMode(env: EdgeRuntimeEnv): 'test_mode' | 'live_mode' {
  const raw = sanitizeSecretValue(env.DODO_PAYMENTS_ENV).toLowerCase();
  return raw === 'live_mode' || raw === 'live' ? 'live_mode' : 'test_mode';
}

function getDodoStatusEdge(env: EdgeRuntimeEnv) {
  const hasApiKey = Boolean(sanitizeSecretValue(env.DODO_PAYMENTS_API_KEY));
  const hasProductId = Boolean(sanitizeSecretValue(env.DODO_PRO_PRODUCT_ID));
  const hasWebhookKey = Boolean(
    sanitizeSecretValue(env.DODO_PAYMENTS_WEBHOOK_KEY)
  );
  return {
    configured: hasApiKey && hasProductId,
    webhookConfigured: hasWebhookKey,
    environment: getDodoEnvMode(env),
    priceUsd: 20,
    monthlyLimit: 1000,
  };
}

async function callDodoRestWithFallback<T>(
  env: EdgeRuntimeEnv,
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<T> {
  const apiKey = sanitizeSecretValue(env.DODO_PAYMENTS_API_KEY);
  if (!apiKey) {
    throw new DodoEdgeHttpError(
      400,
      'DODO_PAYMENTS_API_KEY is not configured. Add it in Cloudflare Secrets to enable Dodo Payments checkout.'
    );
  }

  const primaryEnv = getDodoEnvMode(env);
  const alternateEnv = primaryEnv === 'live_mode' ? 'test_mode' : 'live_mode';

  const execute = async (mode: 'test_mode' | 'live_mode'): Promise<T> => {
    const base =
      mode === 'live_mode'
        ? 'https://live.dodopayments.com'
        : 'https://test.dodopayments.com';
    const res = await fetch(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      // ignore non-JSON body
    }

    if (!res.ok) {
      const msg =
        data &&
        typeof data === 'object' &&
        'message' in data &&
        typeof (data as { message?: unknown }).message === 'string'
          ? (data as { message: string }).message
          : text.slice(0, 200) || `HTTP ${res.status}`;
      throw new DodoEdgeHttpError(res.status, msg);
    }
    return data as T;
  };

  try {
    return await execute(primaryEnv);
  } catch (err) {
    if (err instanceof DodoEdgeHttpError && err.status === 401) {
      try {
        return await execute(alternateEnv);
      } catch (altErr) {
        if (altErr instanceof DodoEdgeHttpError && altErr.status === 401) {
          throw new DodoEdgeHttpError(
            401,
            'Dodo Payments authentication failed (401 Unauthorized). Check that DODO_PAYMENTS_API_KEY in Cloudflare Secrets is valid.'
          );
        }
        throw altErr;
      }
    }
    throw err;
  }
}

function decodeBase64Bytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeBase64Bytes(bytes: ArrayBuffer): string {
  const arr = new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyStandardWebhookSignature(params: {
  rawBody: string;
  webhookId: string;
  webhookTimestamp: string;
  webhookSignature: string;
  webhookSecret: string;
}): Promise<boolean> {
  const secret = sanitizeSecretValue(params.webhookSecret);
  if (!secret || !params.webhookId || !params.webhookTimestamp || !params.webhookSignature) {
    return false;
  }
  const secretB64 = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  let keyBytes: Uint8Array;
  try {
    keyBytes = decodeBase64Bytes(secretB64);
  } catch {
    return false;
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signedContent = new TextEncoder().encode(
    `${params.webhookId}.${params.webhookTimestamp}.${params.rawBody}`
  );
  const mac = await crypto.subtle.sign('HMAC', cryptoKey, signedContent);
  const expectedB64 = encodeBase64Bytes(mac);

  const candidates = params.webhookSignature.trim().split(/\s+/);
  for (const candidate of candidates) {
    const [version, sig] = candidate.split(',');
    if (version === 'v1' && sig && timingSafeEqualString(sig, expectedB64)) {
      return true;
    }
  }
  return false;
}

async function parseJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

export async function handleEdgeApiRequest(
  request: Request,
  env: EdgeRuntimeEnv,
  defaultFirebaseApiKey: string
): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  const firebaseApiKey =
    sanitizeSecretValue(env.FIREBASE_WEB_API_KEY) || defaultFirebaseApiKey;

  if (pathname === '/api/health' && method === 'GET') {
    const webSearchReady = isDeepSeekSearchConfigured(env.DEEPSEEK_API_KEY);
    const storage = getCloudflareStorageStatus(env);
    return jsonResponse({
      ok: true,
      runtime: 'cloudflare-pages',
      storage,
      aiProvider: 'openrouter',
      aiModel: normalizeOpenRouterModel(env.OPENROUTER_MODEL),
      webSearchConfigured: webSearchReady,
      webSearchProvider: webSearchReady ? 'deepseek' : 'fallback',
    });
  }

  if (pathname === '/api/storage/status' && method === 'GET') {
    return jsonResponse(getCloudflareStorageStatus(env));
  }

  const dataResponse = await handleCloudflareDataRequest({
    request,
    pathname,
    method,
    env,
    adminEmails: env.ADMIN_EMAILS,
    verifyUser: () =>
      verifyFirebaseIdTokenEdge(
        request.headers.get('Authorization'),
        firebaseApiKey
      ),
  });
  if (dataResponse) {
    return dataResponse;
  }

  if (pathname === '/api/storage/papers' && method === 'GET') {
    if (!env.DB) {
      return jsonResponse({
        papers: [],
        configured: false,
        hint: 'Bind Cloudflare D1 as DB in wrangler.toml to serve papers from the edge.',
      });
    }
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('Authorization'),
      firebaseApiKey
    );
    const stmt = verifiedUser?.uid
      ? env.DB.prepare(
          `SELECT * FROM papers WHERE is_community_shared = 1 OR owner_id = ? ORDER BY created_at DESC LIMIT 40`
        ).bind(verifiedUser.uid)
      : env.DB.prepare(
          `SELECT * FROM papers WHERE is_community_shared = 1 ORDER BY created_at DESC LIMIT 40`
        );
    const { results = [] } = await stmt.all<StoragePaperRow>();
    return new Response(
      JSON.stringify({
        configured: true,
        papers: results.map(mapPaperRowToClient),
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': verifiedUser
            ? 'private, max-age=60'
            : 'public, max-age=120, s-maxage=300',
        },
      }
    );
  }

  if (pathname === '/api/storage/papers' && method === 'POST') {
    if (!env.DB) {
      return jsonResponse(
        { error: 'Cloudflare D1 binding DB is not configured yet.' },
        503
      );
    }
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('Authorization'),
      firebaseApiKey
    );
    if (!verifiedUser || !verifiedUser.emailVerified) {
      return jsonResponse(
        { error: 'Sign in with a verified account to save papers.' },
        401
      );
    }
    const body = await parseJsonBody<Record<string, unknown>>(request);
    const paperId = sanitizeStorageKeySegment(String(body?.id || ''));
    const title = String(body?.title || '').trim().slice(0, 120);
    if (!title) {
      return jsonResponse({ error: 'Paper title is required.' }, 400);
    }
    const existingPaper = await env.DB.prepare(
      `SELECT owner_id FROM papers WHERE id = ? LIMIT 1`
    )
      .bind(paperId)
      .first<{ owner_id: string }>();
    if (existingPaper && existingPaper.owner_id !== verifiedUser.uid) {
      return jsonResponse(
        { error: 'Only the paper owner can update this paper.' },
        403
      );
    }
    const now = new Date().toISOString();
    const board = VALID_BOARD_SET.has(String(body?.board))
      ? String(body?.board)
      : 'Cambridge CAIE';
    const pageCount = Math.max(1, Math.min(60, Number(body?.pageCount) || 1));
    await env.DB.prepare(
      `INSERT INTO papers (
        id, owner_id, shared_by, title, board, subject, paper_code, session, level,
        is_community_shared, total_marks, page_count, check_count, cover_r2_key,
        mark_scheme_summary, mark_scheme_sources_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        is_community_shared = excluded.is_community_shared,
        check_count = excluded.check_count,
        mark_scheme_summary = excluded.mark_scheme_summary,
        mark_scheme_sources_json = excluded.mark_scheme_sources_json,
        updated_at = excluded.updated_at
      WHERE papers.owner_id = excluded.owner_id`
    )
      .bind(
        paperId,
        verifiedUser.uid,
        (verifiedUser.displayName || verifiedUser.email || 'MarkMate Member').slice(0, 60),
        title,
        board,
        String(body?.subject || 'General').slice(0, 60),
        String(body?.paperCode || 'PAPER').slice(0, 24),
        String(body?.session || '2025').slice(0, 40),
        String(body?.level || 'A-Level').slice(0, 30),
        body?.isCommunityShared ? 1 : 0,
        Math.max(1, Math.min(300, Number(body?.totalMarks) || 75)),
        pageCount,
        Math.max(0, Number(body?.checkCount) || 0),
        typeof body?.coverR2Key === 'string' ? body.coverR2Key.slice(0, 200) : null,
        typeof body?.markSchemeSummary === 'string'
          ? body.markSchemeSummary.slice(0, 4000)
          : null,
        Array.isArray(body?.markSchemeSources)
          ? JSON.stringify(body.markSchemeSources.slice(0, 10))
          : null,
        now,
        now
      )
      .run();
    return jsonResponse({ ok: true, id: paperId, updatedAt: now });
  }

  const pageRouteMatch = pathname.match(
    /^\/api\/storage\/pages\/([a-zA-Z0-9_-]+)\/(\d+)$/
  );
  if (pageRouteMatch) {
    const [, rawPaperId, rawPageNum] = pageRouteMatch;
    const paperId = sanitizeStorageKeySegment(rawPaperId);
    const pageNumber = Math.max(1, Math.min(60, Number(rawPageNum) || 1));
    const variant =
      url.searchParams.get('variant') === 'annotated' ? 'annotated' : 'original';

    if (!env.PAPERS_BUCKET) {
      return jsonResponse(
        { error: 'Cloudflare R2 binding PAPERS_BUCKET is not configured yet.' },
        503
      );
    }

    const r2Key = buildR2PageObjectKey(paperId, pageNumber, variant);

    if (method === 'GET') {
      const obj = await env.PAPERS_BUCKET.get(r2Key);
      if (!obj) {
        return jsonResponse({ error: 'Page image not found in R2.' }, 404);
      }
      const bytes = await obj.arrayBuffer();
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
          'Cache-Control': 'public, max-age=86400, s-maxage=604800, immutable',
        },
      });
    }

    if (method === 'PUT') {
      const verifiedUser = await verifyFirebaseIdTokenEdge(
        request.headers.get('Authorization'),
        firebaseApiKey
      );
      if (!verifiedUser || !verifiedUser.emailVerified) {
        return jsonResponse(
          { error: 'Sign in with a verified account to upload page images.' },
          401
        );
      }
      if (env.DB) {
        const ownerRow = await env.DB.prepare(
          `SELECT owner_id FROM papers WHERE id = ? LIMIT 1`
        )
          .bind(paperId)
          .first<{ owner_id: string }>();
        if (ownerRow && ownerRow.owner_id !== verifiedUser.uid) {
          return jsonResponse({ error: 'Only the paper owner can overwrite pages.' }, 403);
        }
        const pageOwnerRow = await env.DB.prepare(
          `SELECT owner_id FROM paper_pages WHERE paper_id = ? AND page_number = ? LIMIT 1`
        )
          .bind(paperId, pageNumber)
          .first<{ owner_id: string }>();
        if (pageOwnerRow && pageOwnerRow.owner_id !== verifiedUser.uid) {
          return jsonResponse({ error: 'Only the paper owner can overwrite pages.' }, 403);
        }
      }
      const body = await parseJsonBody<{ dataUrl?: unknown }>(request);
      const decoded =
        typeof body?.dataUrl === 'string'
          ? decodeDataUrlToBytes(body.dataUrl)
          : null;
      if (!decoded || decoded.bytes.byteLength > 2_000_000) {
        return jsonResponse(
          { error: 'Valid base64 PNG/JPEG/WebP image under 2MB is required.' },
          400
        );
      }
      await env.PAPERS_BUCKET.put(r2Key, decoded.bytes, {
        httpMetadata: { contentType: decoded.contentType },
      });
      if (env.DB) {
        const keyCol = variant === 'annotated' ? 'annotated_r2_key' : 'original_r2_key';
        await env.DB.prepare(
          `INSERT INTO paper_pages (
            paper_id, page_number, owner_id, is_community_shared, ${keyCol}
          ) VALUES (?, ?, ?, 0, ?)
          ON CONFLICT(paper_id, page_number) DO UPDATE SET ${keyCol} = excluded.${keyCol}
          WHERE paper_pages.owner_id = excluded.owner_id`
        )
          .bind(paperId, pageNumber, verifiedUser.uid, r2Key)
          .run();
        if (variant === 'original' && pageNumber === 1) {
          await env.DB.prepare(
            `UPDATE papers SET cover_r2_key = ? WHERE id = ? AND owner_id = ?`
          )
            .bind(r2Key, paperId, verifiedUser.uid)
            .run();
        }
      }
      return jsonResponse({
        ok: true,
        r2Key,
        url: `/api/storage/pages/${encodeURIComponent(paperId)}/${pageNumber}?variant=${variant}`,
      });
    }
  }

  if (pathname === '/api/payments/dodo/status' && method === 'GET') {
    return jsonResponse(getDodoStatusEdge(env));
  }

  if (pathname === '/api/payments/dodo/webhook' && method === 'POST') {
    const webhookSecret = sanitizeSecretValue(env.DODO_PAYMENTS_WEBHOOK_KEY);
    if (!webhookSecret) {
      return jsonResponse(
        { error: 'DODO_PAYMENTS_WEBHOOK_KEY is not configured.' },
        400
      );
    }
    const rawBody = await request.text();
    const ok = await verifyStandardWebhookSignature({
      rawBody,
      webhookId: request.headers.get('webhook-id') || '',
      webhookTimestamp: request.headers.get('webhook-timestamp') || '',
      webhookSignature: request.headers.get('webhook-signature') || '',
      webhookSecret,
    });
    if (!ok) {
      return jsonResponse({ error: 'Invalid webhook signature.' }, 401);
    }
    let parsed: { type?: string; data?: Record<string, unknown> } = {};
    try {
      parsed = JSON.parse(rawBody) as typeof parsed;
    } catch {
      return jsonResponse({ error: 'Invalid webhook JSON.' }, 400);
    }
    const eventType = parsed.type || 'unknown';
    if (
      env.DB &&
      (eventType === 'payment.succeeded' ||
        eventType === 'subscription.active' ||
        eventType === 'subscription.renewed')
    ) {
      const metadata = parsed.data?.metadata as Record<string, unknown> | undefined;
      const firebaseUid =
        typeof metadata?.firebase_uid === 'string' ? metadata.firebase_uid.trim() : '';
      if (firebaseUid) {
        await persistProActivationToD1(env, {
          uid: firebaseUid,
          dodoSessionId:
            typeof parsed.data?.checkout_session_id === 'string'
              ? parsed.data.checkout_session_id
              : undefined,
          dodoPaymentId:
            typeof parsed.data?.payment_id === 'string'
              ? parsed.data.payment_id
              : undefined,
          dodoSubscriptionId:
            typeof parsed.data?.subscription_id === 'string'
              ? parsed.data.subscription_id
              : undefined,
        });
      }
    }
    return jsonResponse({
      received: true,
      eventType,
    });
  }

  if (pathname === '/api/payments/dodo/checkout' && method === 'POST') {
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('authorization'),
      firebaseApiKey
    );
    if (!verifiedUser || !verifiedUser.emailVerified) {
      return jsonResponse(
        {
          error:
            'Please sign in with a verified MarkMate account before starting checkout.',
        },
        401
      );
    }

    const productId = sanitizeSecretValue(env.DODO_PRO_PRODUCT_ID);
    if (!productId) {
      return jsonResponse(
        {
          error:
            'DODO_PRO_PRODUCT_ID is not configured. Set your $20/mo MarkMate Pro product ID in Cloudflare Secrets.',
        },
        400
      );
    }

    const checkoutBody = await parseJsonBody<{
      referredBy?: unknown;
      discountCode?: unknown;
    }>(request);
    const clientRefSlug = sanitizeReferralSlug(checkoutBody?.referredBy);
    const discountCode = sanitizeDiscountCode(checkoutBody?.discountCode);

    let referredBy: string | null = null;
    if (env.DB) {
      try {
        const refRow = await env.DB.prepare(
          `SELECT referred_by FROM user_profiles WHERE uid = ? LIMIT 1`
        )
          .bind(verifiedUser.uid)
          .first<{ referred_by?: string | null }>();
        referredBy = sanitizeReferralSlug(refRow?.referred_by);
        if (!referredBy && clientRefSlug) {
          await env.DB.prepare(
            `UPDATE user_profiles
             SET referred_by = ?, updated_at = ?
             WHERE uid = ? AND (referred_by IS NULL OR referred_by = '')`
          )
            .bind(clientRefSlug, new Date().toISOString(), verifiedUser.uid)
            .run();
          referredBy = clientRefSlug;
        }
      } catch {
        // Migration 0002_add_referred_by.sql may not be applied yet; continue checkout safely
        referredBy = clientRefSlug;
      }
    } else {
      referredBy = clientRefSlug;
    }

    const baseUrl = resolveSafeReturnOrigin({
      originHeader: request.headers.get('origin') || undefined,
      protocol: url.protocol.replace(':', ''),
      host: request.headers.get('host') || url.host,
      envAppUrl: env.APP_URL,
    });

    const checkoutMetadata: Record<string, string> = {
      firebase_uid: verifiedUser.uid,
      plan_id: 'pro_20',
    };
    if (referredBy) {
      checkoutMetadata.referred_by = referredBy;
    }
    if (discountCode) {
      checkoutMetadata.promo_code = discountCode;
    }

    const checkoutPayload: Record<string, unknown> = {
      product_cart: [{ product_id: productId, quantity: 1 }],
      customer: {
        email: verifiedUser.email,
        name: verifiedUser.displayName || 'MarkMate Member',
      },
      metadata: checkoutMetadata,
      feature_flags: {
        allow_discount_code: true,
      },
      return_url: `${baseUrl}/?dodo_status=success`,
      cancel_url: `${baseUrl}/?dodo_status=cancelled`,
    };
    if (discountCode) {
      checkoutPayload.discount_code = discountCode;
    }

    try {
      const session = await callDodoRestWithFallback<{
        checkout_url?: string;
        session_id?: string;
      }>(env, '/checkouts', {
        method: 'POST',
        body: checkoutPayload,
      });

      const checkoutUrl = sanitizeExternalCheckoutUrl(session.checkout_url);
      if (!checkoutUrl || !session.session_id) {
        return jsonResponse(
          { error: 'Dodo Payments did not return a valid HTTPS checkout URL.' },
          500
        );
      }

      return jsonResponse({
        checkoutUrl,
        sessionId: session.session_id,
      });
    } catch (err) {
      const { status, message } = classifySafeApiError(
        err,
        'Could not create Dodo checkout.'
      );
      return jsonResponse({ error: message }, status);
    }
  }

  if (pathname === '/api/payments/dodo/confirm' && method === 'POST') {
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('authorization'),
      firebaseApiKey
    );
    if (!verifiedUser || !verifiedUser.emailVerified) {
      return jsonResponse({ error: 'Verified authentication required.' }, 401);
    }

    const body = await parseJsonBody<{
      sessionId?: unknown;
      paymentId?: unknown;
      subscriptionId?: unknown;
    }>(request);

    const sessionId =
      typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
    const paymentId =
      typeof body?.paymentId === 'string' ? body.paymentId.trim() : '';
    const subscriptionId =
      typeof body?.subscriptionId === 'string' ? body.subscriptionId.trim() : '';

    if (!sessionId && !paymentId && !subscriptionId) {
      return jsonResponse(
        {
          error:
            'Missing Dodo checkout session, payment, or subscription identifier.',
        },
        400
      );
    }

    const expectedProductId = sanitizeSecretValue(env.DODO_PRO_PRODUCT_ID);

    try {
      if (sessionId) {
        const session = await callDodoRestWithFallback<{
          payment_id?: string | null;
          customer_email?: string | null;
          payment_status?: string | null;
        }>(env, `/checkouts/${encodeURIComponent(sessionId)}`);

        let resolvedPaymentId = session.payment_id ?? undefined;
        let resolvedSubId: string | undefined;
        let resolvedCustomerId: string | undefined;
        let metadataUid: string | undefined;
        let customerEmail = session.customer_email ?? undefined;
        let paymentStatus: string | null | undefined = session.payment_status;
        let cartProductIds: string[] = [];

        if (resolvedPaymentId) {
          const payment = await callDodoRestWithFallback<{
            payment_id: string;
            subscription_id?: string | null;
            subscription_ids?: string[] | null;
            customer?: { customer_id?: string; email?: string } | null;
            metadata?: Record<string, unknown> | null;
            status?: string | null;
            product_cart?: Array<{ product_id: string }> | null;
          }>(env, `/payments/${encodeURIComponent(resolvedPaymentId)}`);

          resolvedPaymentId = payment.payment_id;
          resolvedSubId =
            payment.subscription_id ?? payment.subscription_ids?.[0] ?? undefined;
          resolvedCustomerId = payment.customer?.customer_id;
          customerEmail = payment.customer?.email ?? customerEmail;
          metadataUid =
            typeof payment.metadata?.firebase_uid === 'string'
              ? payment.metadata.firebase_uid
              : undefined;
          paymentStatus = payment.status ?? paymentStatus;
          cartProductIds = (payment.product_cart ?? []).map((p) => p.product_id);
        }

        if (
          !verifyPaymentOwnership({
            expectedUid: verifiedUser.uid,
            expectedEmail: verifiedUser.email,
            metadataUid,
            customerEmail,
          })
        ) {
          return jsonResponse({
            verified: false,
            status: 'forbidden',
            sessionId,
            error:
              'Unable to match this payment session to your signed-in MarkMate account.',
          });
        }

        if (!verifyProProductMatch({ expectedProductId, cartProductIds })) {
          return jsonResponse({
            verified: false,
            status: 'invalid_product',
            sessionId,
            error: 'Payment was not completed for the MarkMate Pro plan.',
          });
        }

        if (isDodoPaidStatus(paymentStatus)) {
          await persistProActivationToD1(env, {
            uid: verifiedUser.uid,
            dodoSessionId: sessionId,
            dodoPaymentId: resolvedPaymentId,
            dodoSubscriptionId: resolvedSubId,
            dodoCustomerId: resolvedCustomerId,
          });
          return jsonResponse({
            verified: true,
            status: 'active',
            sessionId,
            paymentId: resolvedPaymentId,
            subscriptionId: resolvedSubId,
            customerId: resolvedCustomerId,
          });
        }

        if (isDodoFailedOrCancelledStatus(paymentStatus)) {
          return jsonResponse({
            verified: false,
            status: String(paymentStatus),
            sessionId,
            paymentId: resolvedPaymentId,
            error: `Checkout payment status is ${paymentStatus}. No charge was applied.`,
          });
        }

        return jsonResponse({
          verified: false,
          status: paymentStatus ? String(paymentStatus) : 'pending',
          sessionId,
          paymentId: resolvedPaymentId,
        });
      }

      if (paymentId) {
        const payment = await callDodoRestWithFallback<{
          payment_id: string;
          checkout_session_id?: string | null;
          subscription_id?: string | null;
          subscription_ids?: string[] | null;
          customer?: { customer_id?: string; email?: string } | null;
          metadata?: Record<string, unknown> | null;
          status?: string | null;
          product_cart?: Array<{ product_id: string }> | null;
        }>(env, `/payments/${encodeURIComponent(paymentId)}`);

        if (
          !verifyPaymentOwnership({
            expectedUid: verifiedUser.uid,
            expectedEmail: verifiedUser.email,
            metadataUid:
              typeof payment.metadata?.firebase_uid === 'string'
                ? payment.metadata.firebase_uid
                : undefined,
            customerEmail: payment.customer?.email,
          })
        ) {
          return jsonResponse({
            verified: false,
            status: 'forbidden',
            paymentId,
            error: 'This payment record does not belong to your signed-in account.',
          });
        }

        if (
          !verifyProProductMatch({
            expectedProductId,
            cartProductIds: (payment.product_cart ?? []).map((p) => p.product_id),
          })
        ) {
          return jsonResponse({
            verified: false,
            status: 'invalid_product',
            paymentId,
            error: 'Payment does not match the MarkMate Pro subscription product.',
          });
        }

        if (isDodoPaidStatus(payment.status)) {
          const resolvedSubId =
            payment.subscription_id ?? payment.subscription_ids?.[0] ?? undefined;
          await persistProActivationToD1(env, {
            uid: verifiedUser.uid,
            dodoSessionId: payment.checkout_session_id ?? payment.payment_id,
            dodoPaymentId: payment.payment_id,
            dodoSubscriptionId: resolvedSubId,
            dodoCustomerId: payment.customer?.customer_id,
          });
          return jsonResponse({
            verified: true,
            status: 'active',
            sessionId: payment.checkout_session_id ?? payment.payment_id,
            paymentId: payment.payment_id,
            subscriptionId: resolvedSubId,
            customerId: payment.customer?.customer_id,
          });
        }

        return jsonResponse({
          verified: false,
          status: payment.status ? String(payment.status) : 'pending',
          paymentId: payment.payment_id,
        });
      }

      const sub = await callDodoRestWithFallback<{
        subscription_id: string;
        product_id?: string | null;
        status?: string | null;
        customer?: { customer_id?: string; email?: string } | null;
        metadata?: Record<string, unknown> | null;
      }>(env, `/subscriptions/${encodeURIComponent(subscriptionId)}`);

      if (
        !verifyPaymentOwnership({
          expectedUid: verifiedUser.uid,
          expectedEmail: verifiedUser.email,
          metadataUid:
            typeof sub.metadata?.firebase_uid === 'string'
              ? sub.metadata.firebase_uid
              : undefined,
          customerEmail: sub.customer?.email,
        })
      ) {
        return jsonResponse({
          verified: false,
          status: 'forbidden',
          subscriptionId,
          error:
            'This subscription does not belong to your signed-in MarkMate account.',
        });
      }

      if (
        !verifyProProductMatch({
          expectedProductId,
          productId: sub.product_id,
        })
      ) {
        return jsonResponse({
          verified: false,
          status: 'invalid_product',
          subscriptionId,
          error: 'Subscription product does not match MarkMate Pro.',
        });
      }

      if (isDodoPaidStatus(sub.status)) {
        await persistProActivationToD1(env, {
          uid: verifiedUser.uid,
          dodoSessionId: sub.subscription_id,
          dodoSubscriptionId: sub.subscription_id,
          dodoCustomerId: sub.customer?.customer_id,
        });
        return jsonResponse({
          verified: true,
          status: 'active',
          sessionId: sub.subscription_id,
          subscriptionId: sub.subscription_id,
          customerId: sub.customer?.customer_id,
        });
      }

      return jsonResponse({
        verified: false,
        status: String(sub.status ?? 'pending'),
        subscriptionId: sub.subscription_id,
      });
    } catch (err) {
      const { status, message } = classifySafeApiError(
        err,
        'Unable to verify Dodo payment session.'
      );
      return jsonResponse({ error: message }, status);
    }
  }

  if (pathname === '/api/payments/dodo/reconcile' && method === 'POST') {
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('authorization'),
      firebaseApiKey
    );
    if (!verifiedUser || !verifiedUser.emailVerified) {
      return jsonResponse({ error: 'Verified authentication required.' }, 401);
    }

    if (!sanitizeSecretValue(env.DODO_PAYMENTS_API_KEY)) {
      return jsonResponse({
        verified: false,
        status: 'unconfigured',
        error: 'Dodo Payments credentials are not yet configured on the server.',
      });
    }

    const expectedProductId = sanitizeSecretValue(env.DODO_PRO_PRODUCT_ID);

    try {
      const customersPage = await callDodoRestWithFallback<{
        items?: Array<{ customer_id: string; email: string }>;
      }>(
        env,
        `/customers?email=${encodeURIComponent(verifiedUser.email)}&page_size=10`
      );

      for (const customer of customersPage.items ?? []) {
        if (
          customer.email.trim().toLowerCase() !==
          verifiedUser.email.trim().toLowerCase()
        ) {
          continue;
        }
        const subsPage = await callDodoRestWithFallback<{
          items?: Array<{ subscription_id: string; product_id?: string | null }>;
        }>(
          env,
          `/subscriptions?customer_id=${encodeURIComponent(
            customer.customer_id
          )}&status=active&page_size=10`
        );
        for (const sub of subsPage.items ?? []) {
          if (
            !verifyProProductMatch({
              expectedProductId,
              productId: sub.product_id,
            })
          ) {
            continue;
          }
          await persistProActivationToD1(env, {
            uid: verifiedUser.uid,
            dodoSessionId: sub.subscription_id,
            dodoSubscriptionId: sub.subscription_id,
            dodoCustomerId: customer.customer_id,
          });
          return jsonResponse({
            verified: true,
            status: 'active',
            sessionId: sub.subscription_id,
            subscriptionId: sub.subscription_id,
            customerId: customer.customer_id,
          });
        }
      }

      return jsonResponse({
        verified: false,
        status: 'not_found',
        error:
          'No active MarkMate Pro subscription was found for your email in Dodo Payments.',
      });
    } catch (err) {
      const { status, message } = classifySafeApiError(
        err,
        'Unable to check Dodo subscription status.'
      );
      return jsonResponse({ error: message }, status);
    }
  }

  if (pathname === '/api/payments/dodo/portal' && method === 'POST') {
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('authorization'),
      firebaseApiKey
    );
    if (!verifiedUser || !verifiedUser.emailVerified) {
      return jsonResponse({ error: 'Verified authentication required.' }, 401);
    }

    const baseUrl = resolveSafeReturnOrigin({
      originHeader: request.headers.get('origin') || undefined,
      protocol: url.protocol.replace(':', ''),
      host: request.headers.get('host') || url.host,
      envAppUrl: env.APP_URL,
    });

    try {
      const customersPage = await callDodoRestWithFallback<{
        items?: Array<{ customer_id: string; email: string }>;
      }>(
        env,
        `/customers?email=${encodeURIComponent(verifiedUser.email)}&page_size=5`
      );
      const matched = (customersPage.items ?? []).find(
        (c) =>
          c.email.trim().toLowerCase() === verifiedUser.email.trim().toLowerCase()
      );
      if (!matched?.customer_id) {
        return jsonResponse(
          {
            error:
              'No Dodo customer billing profile found for your account yet. Complete checkout first to manage invoices and payment methods.',
          },
          400
        );
      }

      const portal = await callDodoRestWithFallback<{ link?: string }>(
        env,
        `/customers/${encodeURIComponent(
          matched.customer_id
        )}/customer-portal/session`,
        {
          method: 'POST',
          body: { return_url: `${baseUrl}/` },
        }
      );

      const portalUrl = sanitizeExternalCheckoutUrl(portal.link);
      if (!portalUrl) {
        return jsonResponse(
          { error: 'Dodo Payments did not return a valid customer portal URL.' },
          500
        );
      }
      return jsonResponse({ portalUrl });
    } catch (err) {
      const { status, message } = classifySafeApiError(
        err,
        'Unable to open Dodo billing portal.'
      );
      return jsonResponse({ error: message }, status);
    }
  }

  if (pathname === '/api/examiner/mark-scheme' && method === 'POST') {
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('authorization'),
      firebaseApiKey
    );
    if (!verifiedUser || !verifiedUser.emailVerified) {
      return jsonResponse(
        {
          error:
            'Sign in with a verified Firebase account to search marking schemes.',
        },
        401
      );
    }

    const body = await parseJsonBody<{
      paper?: Partial<PastPaper>;
      sampleImages?: unknown;
      focusNote?: unknown;
      aiModelPreference?: unknown;
    }>(request);

    if (!body?.paper) {
      return jsonResponse({ error: 'Paper metadata is required.' }, 400);
    }

    const paperStub = buildPaperStub(body.paper, verifiedUser);
    const sampleImages = Array.isArray(body.sampleImages)
      ? body.sampleImages.filter(isValidImageUrl).slice(0, 2)
      : [];
    const focusNote =
      typeof body.focusNote === 'string'
        ? body.focusNote.trim().slice(0, 300)
        : undefined;
    const aiModelPreference: AiModelPreference =
      body.aiModelPreference === 'deepseek-free' ? 'deepseek-free' : 'auto-free';

    try {
      const result = await searchPaperMarkScheme({
        paper: paperStub,
        sampleImages,
        focusNote,
        aiModelPreference,
        env,
      });
      return jsonResponse(result);
    } catch (err) {
      const { status, message } = classifySafeApiError(
        err,
        'Mark scheme check failed. Please try again.'
      );
      return jsonResponse({ error: message }, status);
    }
  }

  if (pathname === '/api/examiner/check-batch' && method === 'POST') {
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('authorization'),
      firebaseApiKey
    );
    if (!verifiedUser || !verifiedUser.emailVerified) {
      return jsonResponse(
        {
          error:
            'Sign in with a verified Firebase account to run AI Examiner checks.',
        },
        401
      );
    }

    const body = await parseJsonBody<{
      paper?: Partial<PastPaper>;
      markSchemeSummary?: unknown;
      pages?: Array<{
        pageNumber?: unknown;
        rasterImageDataUrl?: unknown;
        ocrLayout?: unknown;
      }>;
      focusNote?: unknown;
      aiModelPreference?: unknown;
    }>(request);

    if (!body?.paper || !Array.isArray(body.pages) || body.pages.length === 0) {
      return jsonResponse(
        { error: 'Paper metadata and at least one page are required.' },
        400
      );
    }
    if (body.pages.length > 6) {
      return jsonResponse(
        { error: 'Maximum 6 pages per AI annotation batch.' },
        400
      );
    }

    const validPages: Array<{
      pageNumber: number;
      pageImageDataUrl: string;
      ocrLayout?: PageOcrLayout;
    }> = [];
    for (const item of body.pages) {
      const pageNumber = Number(item?.pageNumber);
      if (
        !Number.isInteger(pageNumber) ||
        pageNumber < 1 ||
        pageNumber > 60 ||
        !isValidImageUrl(item?.rasterImageDataUrl)
      ) {
        return jsonResponse(
          { error: 'Invalid page number or page image data URL.' },
          400
        );
      }
      validPages.push({
        pageNumber,
        pageImageDataUrl: item.rasterImageDataUrl,
        ocrLayout: sanitizeOcrLayout(item?.ocrLayout),
      });
    }

    const paperStub = buildPaperStub(body.paper, verifiedUser);
    const markSchemeSummary =
      typeof body.markSchemeSummary === 'string' && body.markSchemeSummary.trim()
        ? body.markSchemeSummary.trim()
        : `Official ${paperStub.board} ${paperStub.paperCode} marking scheme.`;
    const focusNote =
      typeof body.focusNote === 'string'
        ? body.focusNote.trim().slice(0, 300)
        : undefined;
    const aiModelPreference: AiModelPreference =
      body.aiModelPreference === 'deepseek-free' ? 'deepseek-free' : 'auto-free';

    let reservedCount = 0;
    let checksUsed: number | undefined;
    if (env.DB) {
      const reserved = await reserveUserCheckCreditsInD1(
        env.DB,
        verifiedUser,
        validPages.length
      );
      if (!reserved.ok) {
        return jsonResponse(
          { error: reserved.error, code: 'OUT_OF_CREDITS' },
          402
        );
      }
      reservedCount = validPages.length;
      checksUsed = reserved.checksUsed;
    }

    try {
      const pageResults = await annotatePaperPageBatch({
        paper: paperStub,
        markSchemeSummary,
        pages: validPages,
        focusNote,
        aiModelPreference,
        env,
      });

      const returnedCount = Array.isArray(pageResults) ? pageResults.length : 0;
      if (env.DB && reservedCount > 0) {
        if (returnedCount < reservedCount) {
          const refundCount = reservedCount - returnedCount;
          await refundUserCheckCreditsInD1(env.DB, verifiedUser.uid, refundCount);
          if (typeof checksUsed === 'number') {
            checksUsed = Math.max(0, checksUsed - refundCount);
          }
        }
      }

      if (returnedCount === 0) {
        return jsonResponse(
          { error: 'Examiner returned no valid page results. Credit refunded.' },
          502
        );
      }

      const reservationIds: Record<number, string> = {};
      if (env.DB) {
        for (const r of pageResults) {
          try {
            const rid = await recordCheckReservationLedgerInD1(env.DB, {
              userUid: verifiedUser.uid,
              paperId: paperStub.id,
              paperTitle: paperStub.title,
              board: paperStub.board,
              paperCode: paperStub.paperCode,
              pageNumber: r.pageNumber,
              scoreAwarded: r.pageScoreAwarded,
              scoreTotal: r.pageScoreTotal,
            });
            reservationIds[r.pageNumber] = rid;
          } catch {
            // Non-fatal: saveChecks will atomically reserve if ledger write failed
          }
        }
      }

      return jsonResponse({
        pageResults,
        ...(env.DB
          ? {
              reservationIds,
              creditsCharged: returnedCount,
              checksUsed,
            }
          : {}),
      });
    } catch (err) {
      if (env.DB && reservedCount > 0) {
        try {
          await refundUserCheckCreditsInD1(env.DB, verifiedUser.uid, reservedCount);
        } catch {
          // Best-effort refund
        }
      }
      const { status, message } = classifySafeApiError(
        err,
        'Examiner check failed on this batch. Please try again.'
      );
      return jsonResponse({ error: message }, status);
    }
  }

  if (pathname === '/api/examiner/check' && method === 'POST') {
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('authorization'),
      firebaseApiKey
    );
    if (!verifiedUser) {
      return jsonResponse(
        {
          error:
            'Sign in with a verified Firebase account to run AI Examiner checks.',
        },
        401
      );
    }

    const body = await parseJsonBody<{
      paper?: Partial<PastPaper>;
      pageNumber?: unknown;
      rasterImageDataUrl?: unknown;
      ocrLayout?: unknown;
      focusNote?: unknown;
      aiModelPreference?: unknown;
    }>(request);

    const pageNumber = Number(body?.pageNumber);
    if (!body?.paper || !Number.isInteger(pageNumber) || pageNumber < 1) {
      return jsonResponse(
        { error: 'Invalid paper metadata or page number.' },
        400
      );
    }
    if (!isValidImageUrl(body.rasterImageDataUrl)) {
      return jsonResponse(
        { error: 'Valid extracted page image is required.' },
        400
      );
    }

    const paperStub = buildPaperStub(body.paper, verifiedUser);
    const focusNote =
      typeof body.focusNote === 'string'
        ? body.focusNote.trim().slice(0, 300)
        : undefined;
    const aiModelPreference: AiModelPreference =
      body.aiModelPreference === 'deepseek-free' ? 'deepseek-free' : 'auto-free';

    const ocrLayout = sanitizeOcrLayout(body.ocrLayout);

    let reservedSingle = false;
    let checksUsedSingle: number | undefined;
    if (env.DB) {
      const reserved = await reserveUserCheckCreditsInD1(
        env.DB,
        verifiedUser,
        1
      );
      if (!reserved.ok) {
        return jsonResponse(
          { error: reserved.error, code: 'OUT_OF_CREDITS' },
          402
        );
      }
      reservedSingle = true;
      checksUsedSingle = reserved.checksUsed;
    }

    try {
      const result = await runExaminerCheckWithWebSearch({
        paper: paperStub,
        pageNumber,
        pageImageDataUrl: body.rasterImageDataUrl,
        ocrLayout,
        focusNote,
        aiModelPreference,
        env,
      });

      let reservationId: string | undefined;
      if (env.DB && reservedSingle) {
        try {
          reservationId = await recordCheckReservationLedgerInD1(env.DB, {
            userUid: verifiedUser.uid,
            paperId: paperStub.id,
            paperTitle: paperStub.title,
            board: paperStub.board,
            paperCode: paperStub.paperCode,
            pageNumber,
            scoreAwarded: result.pageScoreAwarded,
            scoreTotal: result.pageScoreTotal,
          });
        } catch {
          // Non-fatal
        }
      }

      return jsonResponse({
        ...result,
        ...(env.DB
          ? {
              reservationId,
              creditsCharged: 1,
              checksUsed: checksUsedSingle,
            }
          : {}),
      });
    } catch (err) {
      if (env.DB && reservedSingle) {
        try {
          await refundUserCheckCreditsInD1(env.DB, verifiedUser.uid, 1);
        } catch {
          // Best-effort refund
        }
      }
      const { status, message } = classifySafeApiError(
        err,
        'Examiner check failed. Please try again.'
      );
      return jsonResponse({ error: message }, status);
    }
  }

  if (pathname === '/api/email/status' && method === 'GET') {
    return jsonResponse(getEmailServiceStatus(env));
  }

  if (pathname === '/api/examiner/email-result' && method === 'POST') {
    const verifiedUser = await verifyFirebaseIdTokenEdge(
      request.headers.get('authorization'),
      firebaseApiKey
    );
    if (!verifiedUser || !verifiedUser.emailVerified) {
      return jsonResponse(
        {
          error:
            'Sign in with a verified MarkMate account to email checked papers.',
        },
        401
      );
    }

    const body = await parseJsonBody<{
      recipientEmail?: unknown;
      studentName?: unknown;
      paper?: unknown;
      pdfBase64?: unknown;
      pdfFilename?: unknown;
    }>(request);

    const paperPayload = sanitizeEmailPaperPayload(body?.paper);
    if (!paperPayload) {
      return jsonResponse(
        { error: 'Valid checked paper summary is required.' },
        400
      );
    }

    try {
      const result = await sendCheckedPaperEmail({
        recipientEmail:
          typeof body?.recipientEmail === 'string' ? body.recipientEmail : '',
        studentName:
          typeof body?.studentName === 'string' ? body.studentName : undefined,
        paper: paperPayload,
        pdfBase64:
          typeof body?.pdfBase64 === 'string' ? body.pdfBase64 : undefined,
        pdfFilename:
          typeof body?.pdfFilename === 'string' ? body.pdfFilename : undefined,
        replyToEmail: verifiedUser.email,
        env,
      });
      return jsonResponse(result);
    } catch (err) {
      if (err instanceof EmailServiceError) {
        return jsonResponse({ error: err.message, code: err.code }, err.status);
      }
      const { status, message } = classifySafeApiError(
        err,
        'Unable to email the checked paper. Please try again.'
      );
      return jsonResponse({ error: message }, status);
    }
  }

  if (pathname === '/api/compliance/report' && method === 'POST') {
    const body = await parseJsonBody<Record<string, unknown>>(request);
    const validated = validateComplianceReportPayload(body ?? {});
    if (!validated.ok) {
      return jsonResponse({ error: validated.error }, 400);
    }

    const record = validated.record;
    if (env.DB) {
      try {
        await env.DB.prepare(
          `INSERT INTO compliance_reports (id, kind, paper_id, paper_title, paper_url, reason, claimant_name, organization, reporter_email, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            record.id,
            record.kind,
            record.paperId,
            record.paperTitle,
            record.paperUrl,
            record.reason,
            record.claimantName,
            record.organization,
            record.reporterEmail,
            record.note,
            record.createdAt
          )
          .run();
      } catch {
        // Table may not be migrated yet; still acknowledge notice cleanly
      }
    }

    return jsonResponse(
      {
        ok: true,
        referenceId: record.id,
        recordedAt: record.createdAt,
        persisted: Boolean(env.DB),
      },
      201
    );
  }

  return jsonResponse({ error: 'API endpoint not found.' }, 404);
}
