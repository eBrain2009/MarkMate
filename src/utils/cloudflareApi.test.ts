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
  assert.equal(body.aiModel, 'openrouter/free');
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

test('Cloudflare edge POST /api/examiner/mark-scheme uses OpenRouter web fetching by default and extracts citations', async () => {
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
      const reqBody = JSON.parse(String(init?.body || '{}')) as {
        model?: string;
        plugins?: Array<{ id?: string; max_results?: number }>;
      };
      assert.equal(reqBody.model, 'google/gemma-4-31b-it:free');
      assert.deepEqual(reqBody.plugins, [{ id: 'web', max_results: 4 }]);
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
                      url: 'https://qualifications.pearson.com/wph11-01-ms',
                      title: 'Pearson Edexcel WPH11/01 Mark Scheme',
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
    assert.match(data.markSchemeSources[0].uri, /pearson\.com/);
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

test('Cloudflare edge drops OpenRouter web plugin on 402 empty wallet and continues via free fallback', async () => {
  const originalFetch = globalThis.fetch;
  let openrouterCalls = 0;
  let webPluginCalls = 0;
  let pluginFreeCalls = 0;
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
    if (url.includes('bing.com/search')) {
      return new Response(
        `<li class="b_algo"><h2><a href="https://www.cambridgeinternational.org/9709">Cambridge 9709 Mark Scheme</a></h2><div class="b_caption"><p>Official Cambridge CAIE 9709 mark scheme M1 A1 steps.</p></div></li>`,
        { status: 200 }
      );
    }
    if (url.includes('wikipedia.org/w/api.php')) {
      return new Response(JSON.stringify({ query: { search: [] } }), {
        status: 200,
      });
    }
    if (url.includes('openrouter.ai/api/v1/chat/completions')) {
      openrouterCalls += 1;
      const body = JSON.parse(String(init?.body || '{}')) as {
        model?: string;
        plugins?: unknown[];
      };
      if (Array.isArray(body.plugins) && body.plugins.length > 0) {
        webPluginCalls += 1;
        return new Response(
          JSON.stringify({ error: { message: 'Insufficient credits for web search', code: 402 } }),
          { status: 402 }
        );
      }
      pluginFreeCalls += 1;
      if (body.model?.includes('deepseek')) {
        return new Response(
          JSON.stringify({ error: { message: 'No endpoints found' } }),
          { status: 404 }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Continued cleanly without OpenRouter web plugin after empty-wallet 402.',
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
          aiModelPreference: 'deepseek-free',
        }),
      }
    );
    const res = await handleEdgeApiRequest(
      req,
      { ...TEST_ENV, OPENROUTER_MODEL: 'meta/muse-ember-1.1:online' },
      'firebase-key'
    );
    assert.equal(res.status, 200);
    assert.equal(webPluginCalls, 1);
    assert.ok(pluginFreeCalls >= 2);
    assert.ok(openrouterCalls >= 3);
    const data = (await res.json()) as {
      markSchemeSummary: string;
      markSchemeSources: Array<{ title: string; uri: string }>;
    };
    assert.match(data.markSchemeSummary, /Continued cleanly without OpenRouter web plugin/);
    assert.equal(data.markSchemeSources.length, 1);
    assert.match(data.markSchemeSources[0].uri, /cambridgeinternational\.org/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare edge continues cleanly model-only when wallet is empty (402) and public web search is unreachable', async () => {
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
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.includes('bing.com') || url.includes('wikipedia.org')) {
      return new Response('Rate limited', { status: 429 });
    }
    if (url.includes('openrouter.ai/api/v1/chat/completions')) {
      const body = JSON.parse(String(init?.body || '{}')) as {
        plugins?: unknown[];
      };
      if (Array.isArray(body.plugins) && body.plugins.length > 0) {
        return new Response(
          JSON.stringify({ error: { message: 'Insufficient credits' } }),
          { status: 402 }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Model-only criteria generated cleanly with zero web sources.',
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
    assert.match(data.markSchemeSummary, /Model-only criteria generated cleanly/);
    assert.equal(data.markSchemeSources.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare edge /api/examiner/check-batch falls back to plain JSON completion when response_format is unsupported', async () => {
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
        response_format?: unknown;
      };
      if (body.response_format) {
        return new Response(
          JSON.stringify({ error: { message: 'response_format unsupported' } }),
          { status: 400 }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  pageResults: [
                    {
                      pageNumber: 1,
                      annotations: [
                        {
                          kind: 'tick',
                          markCode: 'M1',
                          label: 'Correct derivative',
                          x: 700,
                          y: 300,
                          tone: 'awarded',
                        },
                      ],
                      criteria: [
                        {
                          question: 'Q1',
                          awardedMarks: 2,
                          maxMarks: 2,
                          schemePoints: ['M1', 'A1'],
                          examinerNote: 'Full marks',
                        },
                      ],
                    },
                  ],
                }),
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
      'https://markmate.pages.dev/api/examiner/check-batch',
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
          markSchemeSummary: 'M1 A1 guidance',
          pages: [
            {
              pageNumber: 1,
              rasterImageDataUrl: 'data:image/png;base64,AAAA',
            },
          ],
        }),
      }
    );
    const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
    assert.equal(res.status, 200);
    assert.equal(openrouterCalls, 3);
    const data = (await res.json()) as {
      pageResults: Array<{
        pageNumber: number;
        pageScoreAwarded: number;
        pageScoreTotal: number;
      }>;
    };
    assert.equal(data.pageResults.length, 1);
    assert.equal(data.pageResults[0].pageScoreAwarded, 2);
    assert.equal(data.pageResults[0].pageScoreTotal, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare edge immediately drops web plugin on non-402 error (503) and continues using own syllabus knowledge', async () => {
  const originalFetch = globalThis.fetch;
  let webPluginCalls = 0;
  let capturedPrompt = '';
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
    if (url.includes('bing.com') || url.includes('wikipedia.org')) {
      throw new Error('Network unreachable');
    }
    if (url.includes('openrouter.ai/api/v1/chat/completions')) {
      const body = JSON.parse(String(init?.body || '{}')) as {
        plugins?: unknown[];
        messages?: Array<{ content?: unknown }>;
      };
      if (Array.isArray(body.plugins) && body.plugins.length > 0) {
        webPluginCalls += 1;
        return new Response(
          JSON.stringify({ error: { message: 'Web fetch upstream error' } }),
          { status: 503 }
        );
      }
      capturedPrompt = String(body.messages?.[0]?.content ?? '');
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Syllabus-based M1 A1 B1 criteria from model knowledge.',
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
            subject: 'Physics',
            paperCode: '9702/22',
            session: 'May/June 2024',
            level: 'A-Level',
          },
        }),
      }
    );
    const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
    assert.equal(res.status, 200);
    assert.equal(webPluginCalls, 1);
    assert.match(capturedPrompt, /Web search is unavailable/i);
    const data = (await res.json()) as {
      markSchemeSummary: string;
      markSchemeSources: Array<{ title: string; uri: string }>;
      groundingMode?: string;
    };
    assert.match(data.markSchemeSummary, /Syllabus-based M1 A1 B1/);
    assert.equal(data.markSchemeSources.length, 0);
    assert.equal(data.groundingMode, 'model-knowledge');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare edge /api/examiner/mark-scheme falls back to built-in syllabus rubric when all web & scheme calls fail transiently', async () => {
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
    if (url.includes('bing.com') || url.includes('wikipedia.org')) {
      throw new Error('Offline');
    }
    if (url.includes('openrouter.ai/api/v1/chat/completions')) {
      return new Response(
        JSON.stringify({ error: { message: 'Temporary provider outage' } }),
        { status: 400 }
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
            subject: 'Mathematics',
            paperCode: '9MA0/01',
            session: 'June 2024',
            level: 'A-Level',
          },
          focusNote: 'Check integration constant',
        }),
      }
    );
    const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      markSchemeSummary: string;
      markSchemeSources: Array<{ title: string; uri: string }>;
      groundingMode?: string;
    };
    assert.match(data.markSchemeSummary, /AI Examiner self-knowledge rubric/);
    assert.match(data.markSchemeSummary, /Check integration constant/);
    assert.equal(data.markSchemeSources.length, 0);
    assert.equal(data.groundingMode, 'model-knowledge');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare edge GET /api/email/status reflects whether RESEND_API_KEY is configured', async () => {
  const unconfiguredRes = await handleEdgeApiRequest(
    new Request('https://markmate.pages.dev/api/email/status', { method: 'GET' }),
    TEST_ENV,
    'firebase-key'
  );
  assert.equal(unconfiguredRes.status, 200);
  const unconfigured = (await unconfiguredRes.json()) as {
    configured: boolean;
    provider: string;
  };
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.provider, 'none');

  const configuredRes = await handleEdgeApiRequest(
    new Request('https://markmate.pages.dev/api/email/status', { method: 'GET' }),
    { ...TEST_ENV, RESEND_API_KEY: 're_test_123' },
    'firebase-key'
  );
  assert.equal(configuredRes.status, 200);
  const configured = (await configuredRes.json()) as {
    configured: boolean;
    provider: string;
  };
  assert.equal(configured.configured, true);
  assert.equal(configured.provider, 'resend');
});

test('Cloudflare edge POST /api/examiner/email-result rejects unauthenticated requests with 401', async () => {
  const req = new Request('https://markmate.pages.dev/api/examiner/email-result', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipientEmail: 'student@example.com',
      paper: { title: 'Test Paper', pages: [] },
    }),
  });
  const res = await handleEdgeApiRequest(
    req,
    { ...TEST_ENV, RESEND_API_KEY: 're_test_123' },
    'firebase-key'
  );
  assert.equal(res.status, 401);
});

test('Cloudflare edge POST /api/examiner/email-result returns not_configured when RESEND_API_KEY is missing', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('identitytoolkit.googleapis.com')) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_123',
              email: 'teacher@example.com',
              emailVerified: true,
            },
          ],
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    const req = new Request('https://markmate.pages.dev/api/examiner/email-result', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fake-firebase-token',
      },
      body: JSON.stringify({
        recipientEmail: 'student@example.com',
        paper: {
          paperId: 'paper-1',
          title: 'Physics Paper 1',
          board: 'Edexcel',
          subject: 'Physics',
          paperCode: 'WPH11/01',
          session: 'May/June 2024',
          level: 'IAS',
          pages: [],
        },
      }),
    });
    const res = await handleEdgeApiRequest(req, TEST_ENV, 'firebase-key');
    assert.equal(res.status, 400);
    const data = (await res.json()) as { code?: string; error: string };
    assert.equal(data.code, 'not_configured');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare edge POST /api/examiner/email-result validates inputs and sends checked paper via Resend', async () => {
  const originalFetch = globalThis.fetch;
  let resendPayload: Record<string, unknown> | null = null;
  let resendAuthHeader = '';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('identitytoolkit.googleapis.com')) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_123',
              email: 'teacher@example.com',
              emailVerified: true,
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (url === 'https://api.resend.com/emails') {
      const headers = new Headers(init?.headers);
      resendAuthHeader = headers.get('Authorization') || '';
      resendPayload = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: 'email_msg_001' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  const pdfBase64 = btoa('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
  const envWithEmail: EdgeRuntimeEnv = {
    ...TEST_ENV,
    RESEND_API_KEY: 're_test_secret_key',
    EMAIL_FROM: 'MarkMate <results@example.com>',
  };

  try {
    // Reject invalid recipient email
    const badEmailRes = await handleEdgeApiRequest(
      new Request('https://markmate.pages.dev/api/examiner/email-result', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
        },
        body: JSON.stringify({
          recipientEmail: 'not-an-email',
          paper: { title: 'Physics Paper 1', pages: [] },
        }),
      }),
      envWithEmail,
      'firebase-key'
    );
    assert.equal(badEmailRes.status, 400);

    // Reject non-PDF attachment
    const badPdfRes = await handleEdgeApiRequest(
      new Request('https://markmate.pages.dev/api/examiner/email-result', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
        },
        body: JSON.stringify({
          recipientEmail: 'student@example.com',
          paper: { title: 'Physics Paper 1', pages: [] },
          pdfBase64: btoa('NOT_A_PDF_FILE_CONTENT'),
          pdfFilename: 'evil.exe',
        }),
      }),
      envWithEmail,
      'firebase-key'
    );
    assert.equal(badPdfRes.status, 400);

    // Valid send with PDF attachment
    const okRes = await handleEdgeApiRequest(
      new Request('https://markmate.pages.dev/api/examiner/email-result', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
        },
        body: JSON.stringify({
          recipientEmail: 'student@example.com',
          studentName: 'Amina',
          paper: {
            paperId: 'paper-42',
            title: 'Mechanics <b>1</b>',
            board: 'Edexcel',
            subject: 'Physics',
            paperCode: 'WPH11/01',
            session: 'May/June 2024',
            level: 'IAS',
            pages: [
              {
                pageNumber: 1,
                scoreAwarded: 7,
                scoreTotal: 10,
                notes: ['[M1] Good free-body diagram'],
                criteriaSummary: ['Q1: 7/10 — Strong method'],
              },
            ],
          },
          pdfBase64,
          pdfFilename: 'WPH11 Marked Report',
        }),
      }),
      envWithEmail,
      'firebase-key'
    );
    assert.equal(okRes.status, 200);
    const data = (await okRes.json()) as {
      ok: boolean;
      id: string;
      to: string;
      attachedPdf: boolean;
    };
    assert.equal(data.ok, true);
    assert.equal(data.id, 'email_msg_001');
    assert.equal(data.to, 'student@example.com');
    assert.equal(data.attachedPdf, true);

    assert.equal(resendAuthHeader, 'Bearer re_test_secret_key');
    if (!resendPayload) {
      assert.fail('Expected Resend API payload to be sent');
    }
    const sent = resendPayload as Record<string, unknown>;
    assert.deepEqual(sent.to, ['student@example.com']);
    assert.equal(sent.from, 'MarkMate <results@example.com>');
    assert.equal(sent.reply_to, 'teacher@example.com');
    assert.match(String(sent.subject), /WPH11\/01/);
    assert.match(String(sent.html), /&lt;b&gt;1&lt;\/b&gt;/);
    assert.equal(String(sent.html).includes('<b>1</b>'), false);
    const attachments = sent.attachments as Array<{
      filename: string;
      content: string;
    }>;
    assert.equal(attachments.length, 1);
    assert.equal(attachments[0].filename, 'wph11-marked-report.pdf');
    assert.equal(attachments[0].content, pdfBase64);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare edge POST /api/payments/dodo/checkout includes referred_by from D1 user_profiles and optional discount_code', async () => {
  const originalFetch = globalThis.fetch;
  let capturedDodoBody: Record<string, unknown> | null = null;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('identitytoolkit.googleapis.com')) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_creator_fan',
              email: 'viewer@example.com',
              emailVerified: true,
              displayName: 'Viewer',
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.includes('/checkouts')) {
      capturedDodoBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          checkout_url: 'https://checkout.dodopayments.com/session/cks_ref_1',
          session_id: 'cks_ref_1',
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  const mockDb = {
    prepare(sql: string) {
      const stmt = {
        bind(..._args: unknown[]) {
          return stmt;
        },
        async first<T>(): Promise<T | null> {
          if (sql.includes('SELECT referred_by FROM user_profiles')) {
            return { referred_by: 'dr_nadira_yt' } as T;
          }
          return null;
        },
        async all<T>() {
          return { results: [] as T[] };
        },
        async run() {
          return { success: true };
        },
      };
      return stmt;
    },
  };

  try {
    const res = await handleEdgeApiRequest(
      new Request('https://markmate.dev/api/payments/dodo/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
          Origin: 'https://markmate.dev',
        },
        body: JSON.stringify({
          referredBy: 'should_not_override_d1',
          discountCode: ' yt-save10! ',
        }),
      }),
      { ...TEST_ENV, DB: mockDb },
      'firebase-key'
    );
    assert.equal(res.status, 200);
    if (!capturedDodoBody) {
      assert.fail('Expected Dodo checkout request body');
    }
    const body = capturedDodoBody as {
      metadata?: Record<string, string>;
      discount_code?: string;
      feature_flags?: { allow_discount_code?: boolean };
    };
    assert.equal(body.metadata?.referred_by, 'dr_nadira_yt');
    assert.equal(body.metadata?.promo_code, 'YT-SAVE10');
    assert.equal(body.discount_code, 'YT-SAVE10');
    assert.equal(body.feature_flags?.allow_discount_code, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('Cloudflare edge POST /api/payments/dodo/checkout includes referred_by from D1 user_profiles and optional discount_code', async () => {
  const originalFetch = globalThis.fetch;
  let capturedDodoBody: Record<string, unknown> | null = null;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('identitytoolkit.googleapis.com')) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_creator_fan',
              email: 'viewer@example.com',
              emailVerified: true,
              displayName: 'Viewer',
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.includes('/checkouts')) {
      capturedDodoBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          checkout_url: 'https://checkout.dodopayments.com/session/cks_ref_1',
          session_id: 'cks_ref_1',
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  const mockDb = {
    prepare(sql: string) {
      const stmt = {
        bind(..._args: unknown[]) {
          return stmt;
        },
        async first<T>(): Promise<T | null> {
          if (sql.includes('SELECT referred_by FROM user_profiles')) {
            return { referred_by: 'dr_nadira_yt' } as T;
          }
          return null;
        },
        async all<T>() {
          return { results: [] as T[] };
        },
        async run() {
          return { success: true };
        },
      };
      return stmt;
    },
  };

  try {
    const res = await handleEdgeApiRequest(
      new Request('https://markmate.dev/api/payments/dodo/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
          Origin: 'https://markmate.dev',
        },
        body: JSON.stringify({
          referredBy: 'should_not_override_d1',
          discountCode: ' yt-save10! ',
        }),
      }),
      { ...TEST_ENV, DB: mockDb },
      'firebase-key'
    );
    assert.equal(res.status, 200);
    if (!capturedDodoBody) {
      assert.fail('Expected Dodo checkout request body');
    }
    const body = capturedDodoBody as {
      metadata?: Record<string, string>;
      discount_code?: string;
      feature_flags?: { allow_discount_code?: boolean };
    };
    assert.equal(body.metadata?.referred_by, 'dr_nadira_yt');
    assert.equal(body.metadata?.promo_code, 'YT-SAVE10');
    assert.equal(body.discount_code, 'YT-SAVE10');
    assert.equal(body.feature_flags?.allow_discount_code, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare edge blocks non-owner from overwriting another user paper or page image with 403', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('identitytoolkit.googleapis.com')) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_attacker',
              email: 'attacker@example.com',
              emailVerified: true,
            },
          ],
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  let wroteToD1 = false;
  let wroteToR2 = false;
  const mockDb = {
    prepare(sql: string) {
      const stmt = {
        bind() {
          return stmt;
        },
        async first<T>() {
          if (sql.includes('FROM papers')) {
            return { owner_id: 'uid_victim' } as T;
          }
          if (sql.includes('FROM paper_pages')) {
            return { owner_id: 'uid_victim' } as T;
          }
          return null;
        },
        async all<T>() {
          return { results: [] as T[] };
        },
        async run() {
          wroteToD1 = true;
          return { success: true };
        },
      };
      return stmt;
    },
  };
  const mockBucket = {
    async get() {
      return null;
    },
    async put() {
      wroteToR2 = true;
    },
    async delete() {
      // no-op
    },
  };

  try {
    const paperRes = await handleEdgeApiRequest(
      new Request('https://markmate.dev/api/storage/papers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
        },
        body: JSON.stringify({
          id: 'paper-victim-1',
          title: 'Hijacked Title',
          board: 'Edexcel',
        }),
      }),
      { ...TEST_ENV, DB: mockDb, PAPERS_BUCKET: mockBucket },
      'firebase-key'
    );
    assert.equal(paperRes.status, 403);

    const pageRes = await handleEdgeApiRequest(
      new Request('https://markmate.dev/api/storage/pages/paper-victim-1/1', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-firebase-token',
        },
        body: JSON.stringify({
          dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        }),
      }),
      { ...TEST_ENV, DB: mockDb, PAPERS_BUCKET: mockBucket },
      'firebase-key'
    );
    assert.equal(pageRes.status, 403);
    assert.equal(wroteToD1, false);
    assert.equal(wroteToR2, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
