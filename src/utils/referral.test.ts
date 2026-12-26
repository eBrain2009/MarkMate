import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_DISCOUNT_CODE_LENGTH,
  MAX_REFERRAL_SLUG_LENGTH,
  REFERRAL_STORAGE_KEY,
  captureReferralFromUrl,
  parseReferralFromSearch,
  sanitizeDiscountCode,
  sanitizeReferralSlug,
} from './referral.ts';

test('sanitizeReferralSlug lowercases, strips invalid chars, trims dashes, and caps at 40 chars', () => {
  assert.equal(sanitizeReferralSlug('  Ali_Maths-YT!  '), 'ali_maths-yt');
  assert.equal(sanitizeReferralSlug('---creator!!---'), 'creator');
  assert.equal(sanitizeReferralSlug('!!!@@@'), null);
  assert.equal(sanitizeReferralSlug(''), null);
  assert.equal(sanitizeReferralSlug(123), null);
  const longSlug = sanitizeReferralSlug('a'.repeat(80));
  assert.equal(longSlug?.length, MAX_REFERRAL_SLUG_LENGTH);
});

test('sanitizeDiscountCode uppercases valid promo codes and caps length', () => {
  assert.equal(sanitizeDiscountCode('  youtube-10! '), 'YOUTUBE-10');
  assert.equal(sanitizeDiscountCode(''), null);
  assert.equal(sanitizeDiscountCode('x'.repeat(60))?.length, MAX_DISCOUNT_CODE_LENGTH);
});

test('parseReferralFromSearch extracts sanitized ?ref= parameter safely', () => {
  assert.equal(parseReferralFromSearch('?ref=DrNadira_YT&foo=bar'), 'drnadira_yt');
  assert.equal(parseReferralFromSearch('ref=maths-hub'), 'maths-hub');
  assert.equal(parseReferralFromSearch('?other=123'), null);
  assert.equal(parseReferralFromSearch('?ref=<script>alert(1)</script>'), 'scriptalert1script');
});

test('captureReferralFromUrl preserves first-touch localStorage value', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    location: { search: '?ref=first-creator' },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };

  try {
    assert.equal(captureReferralFromUrl(), 'first-creator');
    assert.equal(store.get(REFERRAL_STORAGE_KEY), 'first-creator');

    // Second visit with a different ref must NOT overwrite first-touch attribution
    assert.equal(captureReferralFromUrl('?ref=second-creator'), 'first-creator');
    assert.equal(store.get(REFERRAL_STORAGE_KEY), 'first-creator');
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});
