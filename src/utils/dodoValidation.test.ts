import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isDodoFailedOrCancelledStatus,
  isDodoPaidStatus,
  parseDodoReturnParams,
  resolveSafeReturnOrigin,
  sanitizeExternalCheckoutUrl,
  verifyPaymentOwnership,
  verifyProProductMatch,
} from './dodoValidation.ts';

test('parseDodoReturnParams extracts session, payment, subscription, and fallback IDs', () => {
  const withSession = parseDodoReturnParams(
    '?dodo_status=success&session_id=cks_abc123'
  );
  assert.deepEqual(withSession, {
    outcome: 'success',
    sessionId: 'cks_abc123',
    paymentId: undefined,
    subscriptionId: undefined,
  });

  const withPaymentOnly = parseDodoReturnParams(
    '?dodo_status=success&payment_id=pay_xyz789&status=succeeded'
  );
  assert.deepEqual(withPaymentOnly, {
    outcome: 'success',
    sessionId: undefined,
    paymentId: 'pay_xyz789',
    subscriptionId: undefined,
  });

  const withStoredFallback = parseDodoReturnParams(
    '?dodo_status=success',
    'cks_stored_999'
  );
  assert.deepEqual(withStoredFallback, {
    outcome: 'success',
    sessionId: 'cks_stored_999',
    paymentId: undefined,
    subscriptionId: undefined,
  });

  const cancelled = parseDodoReturnParams('?dodo_status=cancelled', 'cks_123');
  assert.equal(cancelled.outcome, 'cancelled');
  assert.equal(cancelled.sessionId, 'cks_123');

  const failed = parseDodoReturnParams('?status=failed&payment_id=pay_fail1');
  assert.equal(failed.outcome, 'failed');
  assert.equal(failed.paymentId, 'pay_fail1');
});

test('parseDodoReturnParams rejects malformed IDs outside safe identifier pattern', () => {
  const malicious = parseDodoReturnParams(
    '?dodo_status=success&session_id=cks_123%3Cscript%3E'
  );
  assert.equal(malicious.sessionId, undefined);
});

test('isDodoPaidStatus and isDodoFailedOrCancelledStatus classify payment states strictly', () => {
  assert.equal(isDodoPaidStatus('succeeded'), true);
  assert.equal(isDodoPaidStatus('PAID'), true);
  assert.equal(isDodoPaidStatus('active'), true);
  assert.equal(isDodoPaidStatus('processing'), false);
  assert.equal(isDodoPaidStatus('failed'), false);

  assert.equal(isDodoFailedOrCancelledStatus('cancelled'), true);
  assert.equal(isDodoFailedOrCancelledStatus('failed'), true);
  assert.equal(isDodoFailedOrCancelledStatus('expired'), true);
  assert.equal(isDodoFailedOrCancelledStatus('succeeded'), false);
});

test('verifyPaymentOwnership prevents cross-user session or payment replay', () => {
  assert.equal(
    verifyPaymentOwnership({
      expectedUid: 'user-a',
      metadataUid: 'user-a',
      sessionOwnerUid: 'user-a',
    }),
    true
  );

  // Reject User B trying to replay User A session even if email matches somehow
  assert.equal(
    verifyPaymentOwnership({
      expectedUid: 'user-b',
      expectedEmail: 'b@example.com',
      metadataUid: 'user-a',
      customerEmail: 'b@example.com',
    }),
    false
  );

  assert.equal(
    verifyPaymentOwnership({
      expectedUid: 'user-b',
      sessionOwnerUid: 'user-a',
    }),
    false
  );

  // Email fallback works only when metadata/session UID are absent
  assert.equal(
    verifyPaymentOwnership({
      expectedUid: 'user-a',
      expectedEmail: 'User@Example.com ',
      customerEmail: 'user@example.com',
    }),
    true
  );

  assert.equal(
    verifyPaymentOwnership({
      expectedUid: 'user-a',
      expectedEmail: 'user@example.com',
      customerEmail: 'other@example.com',
    }),
    false
  );
});

test('verifyProProductMatch validates product ID when line items are present', () => {
  assert.equal(
    verifyProProductMatch({
      expectedProductId: 'pdt_pro_20',
      cartProductIds: ['pdt_pro_20'],
    }),
    true
  );
  assert.equal(
    verifyProProductMatch({
      expectedProductId: 'pdt_pro_20',
      cartProductIds: ['pdt_other'],
    }),
    false
  );
  assert.equal(
    verifyProProductMatch({
      expectedProductId: 'pdt_pro_20',
      productId: 'pdt_other',
    }),
    false
  );
});

test('resolveSafeReturnOrigin and sanitizeExternalCheckoutUrl guard redirect URLs', () => {
  assert.equal(
    resolveSafeReturnOrigin({
      originHeader: 'https://markmate.example.app/path?x=1',
      envAppUrl: 'MY_APP_URL',
    }),
    'https://markmate.example.app'
  );

  assert.equal(
    resolveSafeReturnOrigin({
      originHeader: 'javascript:alert(1)',
      envAppUrl: 'https://fallback.example.app',
    }),
    'https://fallback.example.app'
  );

  assert.equal(
    sanitizeExternalCheckoutUrl('https://checkout.dodopayments.com/session/123'),
    'https://checkout.dodopayments.com/session/123'
  );
  assert.equal(
    sanitizeExternalCheckoutUrl('http://insecure.example.com/pay'),
    null
  );
  assert.equal(sanitizeExternalCheckoutUrl('javascript:alert(1)'), null);
});
