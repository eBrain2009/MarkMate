export const REFERRAL_STORAGE_KEY = 'markmate_referred_by';
export const MAX_REFERRAL_SLUG_LENGTH = 40;
export const MAX_DISCOUNT_CODE_LENGTH = 32;

/**
 * Sanitizes a creator referral slug to lowercase alphanumeric + hyphens/underscores, max 40 chars.
 * Returns null if invalid or empty after sanitization.
 */
export function sanitizeReferralSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, MAX_REFERRAL_SLUG_LENGTH)
    .replace(/^[_-]+|[_-]+$/g, '');
  if (!cleaned) return null;
  return cleaned;
}

/**
 * Sanitizes an optional Dodo promo/discount code entered at checkout.
 */
export function sanitizeDiscountCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '')
    .slice(0, MAX_DISCOUNT_CODE_LENGTH);
  if (!cleaned) return null;
  return cleaned;
}

/**
 * Extracts a sanitized ?ref=<slug> parameter from a URL query string.
 */
export function parseReferralFromSearch(search: string): string | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    return sanitizeReferralSlug(params.get('ref'));
  } catch {
    return null;
  }
}

export function getStoredReferral(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return sanitizeReferralSlug(window.localStorage.getItem(REFERRAL_STORAGE_KEY));
  } catch {
    return null;
  }
}

/**
 * Persists ?ref=<slug> on first touch only (does not overwrite an existing valid referral slug).
 */
export function captureReferralFromUrl(search?: string): string | null {
  if (typeof window === 'undefined') return null;
  const existing = getStoredReferral();
  if (existing) {
    return existing;
  }
  const incoming = parseReferralFromSearch(search ?? window.location.search);
  if (!incoming) return null;
  try {
    window.localStorage.setItem(REFERRAL_STORAGE_KEY, incoming);
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
  return incoming;
}
