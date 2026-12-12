export type DodoReturnOutcome = 'success' | 'cancelled' | 'failed' | 'none';

export interface ParsedDodoReturn {
  outcome: DodoReturnOutcome;
  sessionId?: string;
  paymentId?: string;
  subscriptionId?: string;
}

const PAID_STATUSES = new Set(['succeeded', 'paid', 'active']);
const FAILED_OR_CANCELLED_STATUSES = new Set([
  'failed',
  'cancelled',
  'canceled',
  'expired',
  'on_hold',
]);

function cleanQueryId(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) return undefined;
  return trimmed;
}

export function isDodoPaidStatus(status: unknown): boolean {
  if (typeof status !== 'string') return false;
  return PAID_STATUSES.has(status.trim().toLowerCase());
}

export function isDodoFailedOrCancelledStatus(status: unknown): boolean {
  if (typeof status !== 'string') return false;
  return FAILED_OR_CANCELLED_STATUSES.has(status.trim().toLowerCase());
}

export function parseDodoReturnParams(
  search: string,
  storedSessionId?: string | null
): ParsedDodoReturn {
  const params = new URLSearchParams(search);
  const dodoStatus = (params.get('dodo_status') || '').trim().toLowerCase();
  const gatewayStatus = (params.get('status') || '').trim().toLowerCase();

  const sessionId =
    cleanQueryId(params.get('session_id')) ||
    cleanQueryId(params.get('checkout_session_id')) ||
    undefined;
  const paymentId = cleanQueryId(params.get('payment_id'));
  const subscriptionId = cleanQueryId(params.get('subscription_id'));

  if (
    dodoStatus === 'cancelled' ||
    dodoStatus === 'canceled' ||
    gatewayStatus === 'cancelled' ||
    gatewayStatus === 'canceled'
  ) {
    return {
      outcome: 'cancelled',
      sessionId: sessionId || cleanQueryId(storedSessionId ?? null),
      paymentId,
      subscriptionId,
    };
  }

  if (dodoStatus === 'failed' || gatewayStatus === 'failed') {
    return {
      outcome: 'failed',
      sessionId: sessionId || cleanQueryId(storedSessionId ?? null),
      paymentId,
      subscriptionId,
    };
  }

  if (
    dodoStatus === 'success' ||
    isDodoPaidStatus(gatewayStatus) ||
    Boolean(sessionId || paymentId || subscriptionId)
  ) {
    const resolvedSessionId =
      sessionId || cleanQueryId(storedSessionId ?? null);
    if (resolvedSessionId || paymentId || subscriptionId) {
      return {
        outcome: 'success',
        sessionId: resolvedSessionId,
        paymentId,
        subscriptionId,
      };
    }
    if (dodoStatus === 'success') {
      return { outcome: 'success' };
    }
  }

  return { outcome: 'none' };
}

export function verifyPaymentOwnership(params: {
  expectedUid: string;
  expectedEmail?: string | null;
  metadataUid?: string | null;
  customerEmail?: string | null;
  sessionOwnerUid?: string | null;
}): boolean {
  const expectedUid = params.expectedUid.trim();
  if (!expectedUid) return false;

  const sessionOwnerUid = params.sessionOwnerUid?.trim();
  if (sessionOwnerUid && sessionOwnerUid !== expectedUid) {
    return false;
  }

  const metadataUid = params.metadataUid?.trim();
  if (metadataUid && metadataUid !== expectedUid) {
    return false;
  }

  if (sessionOwnerUid === expectedUid || metadataUid === expectedUid) {
    return true;
  }

  const expectedEmail = params.expectedEmail?.trim().toLowerCase();
  const customerEmail = params.customerEmail?.trim().toLowerCase();
  if (expectedEmail && customerEmail && expectedEmail === customerEmail) {
    return true;
  }

  return false;
}

export function verifyProProductMatch(params: {
  expectedProductId: string;
  cartProductIds?: string[];
  productId?: string | null;
}): boolean {
  const expected = params.expectedProductId.trim();
  if (!expected) return true;

  const cart = (params.cartProductIds ?? []).filter(Boolean);
  if (cart.length > 0) {
    return cart.includes(expected);
  }

  const single = params.productId?.trim();
  if (single) {
    return single === expected;
  }

  return true;
}

function toValidHttpOrigin(raw?: string | null): string | null {
  if (!raw || raw === 'MY_APP_URL') return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function resolveSafeReturnOrigin(params: {
  originHeader?: string;
  protocol?: string;
  host?: string;
  envAppUrl?: string;
}): string {
  const fromOrigin = toValidHttpOrigin(params.originHeader);
  if (fromOrigin) return fromOrigin;

  if (params.host) {
    const proto = params.protocol === 'https' ? 'https' : 'http';
    const fromHost = toValidHttpOrigin(`${proto}://${params.host}`);
    if (fromHost) return fromHost;
  }

  const fromEnv = toValidHttpOrigin(params.envAppUrl);
  if (fromEnv) return fromEnv;

  return 'http://localhost:3000';
}

export function sanitizeExternalCheckoutUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
