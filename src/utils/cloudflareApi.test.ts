import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type EdgeRuntimeEnv,
  handleEdgeApiRequest,
  verifyStandardWebhookSignature,
} from './cloudflareApi.ts';

const TEST_ENV: EdgeRuntimeEnv = {
  OPENROUTER_API_KEY: 'sk-or-test-key',
  DODO_PAYMENTS_API_KEY: 'dp_test_key',
  DODO_PRO_PRODUCT_ID: 'pdt_pro_20',
  DODO_PAYMENTS_ENV: 'test_mode',
  APP_URL: 'https://markmate.pages.dev',
};

test('Cloudflare edge /api/health returns OpenRouter Muse Ember 1.1 metadata', async () => {
  const req = new Request('https://markmate.pages.dev/api/health', {
    method: 'GET',
  });
  const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    ok: boolean;
    runtime: string;
    aiProvider: string;
    aiModel: string;
  };
  assert.equal(body.ok, true);
  assert.equal(body.runtime, 'cloudflare-pages');
  assert.equal(body.aiProvider, 'openrouter');
  assert.equal(body.aiModel, 'meta/muse-ember-1.1:free');
});

test('Cloudflare edge POST /api/examiner/mark-scheme rejects unauthenticated requests with 401 instead of 405', async () => {
  const req = new Request('https://markmate.pages.dev/api/examiner/mark-scheme', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paper: { board: 'Edexcel', paperCode: 'WPH11/01' } }),
  });
  const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
  assert.equal(res.status, 401);
  const body = (await res.json()) as { error: string };
  assert.match(body.error, /Sign in/i);
});

test('Cloudflare edge POST /api/examiner/mark-scheme queries OpenRouter and returns mark scheme + sources', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('identitytoolkit.googleapis.com')) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_123',
              email: 'student@example.com',
              emailVerified: true,
              displayName: 'Student',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('openrouter.ai/api/v1/chat/completions')) {
      const reqBody = JSON.parse(String(init?.body || '{}')) as { model?: string };
      assert.equal(reqBody.model, 'meta/muse-ember-1.1:free');
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Official Edexcel WPH11/01 mark scheme steps M1 A1.',
                annotations: [
                  {
                    type: 'url_citation',
                    url_citation: {
                      url: 'https://qualifications.pearson.com/wph11-ms',
                      title: 'Edexcel WPH11 Mark Scheme',
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    const req = new Request(
      'https://markmate.pages.dev/api/examiner/mark-scheme',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
        },
        body: JSON.stringify({
          paper: {
            board: 'Edexcel',
            subject: 'Physics',
            paperCode: 'WPH11/01',
            session: 'May/June 2020',
            level: 'IAS',
          },
        }),
      }
    );

    const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      markSchemeSummary: string;
      markSchemeSources: Array<{ title: string; uri: string }>;
    };
    assert.match(data.markSchemeSummary, /M1 A1/);
    assert.equal(data.markSchemeSources.length, 1);
    assert.equal(
      data.markSchemeSources[0].uri,
      'https://qualifications.pearson.com/wph11-ms'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare edge POST /api/payments/dodo/checkout falls back from test_mode 401 to live_mode', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('identitytoolkit.googleapis.com')) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_123',
              email: 'student@example.com',
              emailVerified: true,
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.startsWith('https://test.dodopayments.com/checkouts')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
      });
    }
    if (url.startsWith('https://live.dodopayments.com/checkouts')) {
      return new Response(
        JSON.stringify({
          checkout_url: 'https://checkout.dodopayments.com/session/cks_edge_1',
          session_id: 'cks_edge_1',
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    const req = new Request(
      'https://markmate.pages.dev/api/payments/dodo/checkout',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
          Origin: 'https://markmate.pages.dev',
        },
      }
    );
    const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      checkoutUrl: string;
      sessionId: string;
    };
    assert.equal(
      data.checkoutUrl,
      'https://checkout.dodopayments.com/session/cks_edge_1'
    );
    assert.equal(data.sessionId, 'cks_edge_1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('verifyStandardWebhookSignature validates valid HMAC-SHA256 Standard Webhook header', async () => {
  const secretRaw = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  const secretB64 = btoa(String.fromCharCode(...secretRaw));
  const webhookSecret = `whsec_${secretB64}`;
  const webhookId = 'msg_test_1';
  const webhookTimestamp = '1734100000';
  const rawBody = '{"type":"payment.succeeded"}';

  const key = await crypto.subtle.importKey(
    'raw',
    secretRaw,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBytes = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${webhookId}.${webhookTimestamp}.${rawBody}`)
  );
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sigBytes)));

  const valid = await verifyStandardWebhookSignature({
    rawBody,
    webhookId,
    webhookTimestamp,
    webhookSignature: `v1,${sigB64}`,
    webhookSecret,
  });
  assert.equal(valid, true);

  const tampered = await verifyStandardWebhookSignature({
    rawBody: '{"type":"payment.failed"}',
    webhookId,
    webhookTimestamp,
    webhookSignature: `v1,${sigB64}`,
    webhookSecret,
  });
  assert.equal(tampered, false);
});

test('Cloudflare edge returns 404 JSON for unknown /api routes', async () => {
  const req = new Request('https://markmate.pages.dev/api/does-not-exist', {
    method: 'POST',
  });
  const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
  assert.equal(res.status, 404);
  const data = (await res.json()) as { error: string };
  assert.equal(data.error, 'API endpoint not found.');
});

test('Cloudflare edge falls back to free Meta Muse Ember 1.1 inference if web plugin returns 402', async () => {
  const originalFetch = globalThis.fetch;
  let openrouterCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('identitytoolkit.googleapis.com')) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_123',
              email: 'student@example.com',
              emailVerified: true,
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.includes('openrouter.ai/api/v1/chat/completions')) {
      openrouterCalls += 1;
      const body = JSON.parse(String(init?.body || '{}')) as {
        plugins?: unknown[];
      };
      if (Array.isArray(body.plugins) && body.plugins.length > 0) {
        return new Response(
          JSON.stringify({ error: { message: 'Insufficient credits for web plugin' } }),
          { status: 402 }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Fallback marking scheme guidance without paid web plugin.',
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    const req = new Request(
      'https://markmate.pages.dev/api/examiner/mark-scheme',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
        },
        body: JSON.stringify({
          paper: {
            board: 'Cambridge CAIE',
            subject: 'Mathematics',
            paperCode: '9709/12',
            session: 'May/June 2024',
            level: 'A-Level',
          },
        }),
      }
    );
    const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
    assert.equal(res.status, 200);
    assert.equal(openrouterCalls, 2);
    const data = (await res.json()) as { markSchemeSummary: string };
    assert.match(data.markSchemeSummary, /Fallback marking scheme guidance/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
