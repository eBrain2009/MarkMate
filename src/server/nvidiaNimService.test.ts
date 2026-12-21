import assert from 'node:assert/strict';
import test from 'node:test';
import type { PastPaper } from '../types.ts';
import {
  DEFAULT_NVIDIA_NIM_BASE_URL,
  NvidiaNimApiError,
  isNvidiaNimConfigured,
  resolveNvidiaNimBaseUrl,
  runNvidiaExaminerCheck,
} from './nvidiaNimService.ts';

const SAMPLE_PAPER: PastPaper = {
  id: 'paper-test',
  title: 'Pure Maths 1',
  board: 'Cambridge CAIE',
  subject: 'Mathematics',
  paperCode: '9709/12',
  session: 'May/June 2024',
  level: 'A-Level',
  sharedBy: 'Tester',
  isCommunityShared: false,
  createdAt: '2025-01-01T00:00:00.000Z',
  totalMarks: 75,
  pages: [],
  checkCount: 0,
};

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

test('isNvidiaNimConfigured reflects server env presence without leaking values', () => {
  assert.equal(isNvidiaNimConfigured({ NVIDIA_NIM_API_KEY: '' }), false);
  assert.equal(isNvidiaNimConfigured({ NVIDIA_NIM_API_KEY: '   ' }), false);
  assert.equal(isNvidiaNimConfigured({ NVIDIA_NIM_API_KEY: 'nvapi-test-key' }), true);
});

test('resolveNvidiaNimBaseUrl enforces https and defaults cleanly', () => {
  assert.equal(resolveNvidiaNimBaseUrl(''), DEFAULT_NVIDIA_NIM_BASE_URL);
  assert.equal(
    resolveNvidiaNimBaseUrl('https://integrate.api.nvidia.com/v1/'),
    'https://integrate.api.nvidia.com/v1'
  );
  assert.throws(
    () => resolveNvidiaNimBaseUrl('http://insecure.example.com/v1'),
    NvidiaNimApiError
  );
  assert.throws(() => resolveNvidiaNimBaseUrl('not-a-url'), NvidiaNimApiError);
});

test('runNvidiaExaminerCheck fails cleanly when NVIDIA_NIM_API_KEY is missing', async () => {
  const prev = process.env.NVIDIA_NIM_API_KEY;
  delete process.env.NVIDIA_NIM_API_KEY;
  try {
    await assert.rejects(
      () =>
        runNvidiaExaminerCheck({
          paper: SAMPLE_PAPER,
          pageNumber: 1,
          pageImageDataUrl: TINY_PNG,
          env: { NVIDIA_NIM_API_KEY: '' },
        }),
      /NVIDIA_NIM_API_KEY is not configured/
    );
  } finally {
    if (prev !== undefined) process.env.NVIDIA_NIM_API_KEY = prev;
  }
});

test('runNvidiaExaminerCheck parses structured JSON including safe graphSpec and falls back if response_format rejected', async () => {
  const calls: Array<{ url: string; hasResponseFormat: boolean; auth: string }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      response_format?: unknown;
    };
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url: String(input),
      hasResponseFormat: Boolean(body.response_format),
      auth: headers.Authorization ?? '',
    });

    if (calls.length === 1) {
      // Mark scheme call
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'M1 correct vertex, A1 correct x-intercepts.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (calls.length === 2) {
      // Simulate NIM model rejecting response_format
      return new Response(
        JSON.stringify({ detail: 'response_format json_object unsupported' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Retry without response_format succeeds
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                annotations: [
                  {
                    kind: 'graph',
                    markCode: 'GRAPH',
                    label: 'Correct parabola with vertex at (2, -1)',
                    x: 420,
                    y: 520,
                    width: 340,
                    height: 220,
                    tone: 'guidance',
                    graphSpec: {
                      title: 'y = x^2 - 4x + 3',
                      xLabel: 'x',
                      yLabel: 'y',
                      xMin: -1,
                      xMax: 5,
                      yMin: -2,
                      yMax: 5,
                      series: [
                        { label: 'y = x^2 - 4x + 3', expression: 'x^2 - 4x + 3', color: 'red' },
                        { label: 'bad', expression: 'globalThis.hack()', color: 'slate' },
                      ],
                      keyPoints: [{ x: 2, y: -1, label: '(2, -1)' }],
                    },
                  },
                ],
                criteria: [
                  {
                    question: 'Q1',
                    awardedMarks: 1,
                    maxMarks: 2,
                    schemePoints: ['M1 vertex', 'A0 wrong intercept'],
                    examinerNote: 'Check roots where y = 0.',
                  },
                ],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const result = await runNvidiaExaminerCheck({
    paper: SAMPLE_PAPER,
    pageNumber: 1,
    pageImageDataUrl: TINY_PNG,
    env: {
      NVIDIA_NIM_API_KEY: 'nvapi-demo',
      NVIDIA_NIM_BASE_URL: 'https://integrate.api.nvidia.com/v1',
      NVIDIA_NIM_MODEL: 'meta/llama-3.3-70b-instruct',
      NVIDIA_NIM_VISION_MODEL: 'meta/llama-3.2-90b-vision-instruct',
    },
    fetchImpl: fakeFetch,
  });

  assert.equal(calls.length, 3);
  assert.equal(calls[0].auth, 'Bearer nvapi-demo');
  assert.equal(calls[1].hasResponseFormat, true);
  assert.equal(calls[2].hasResponseFormat, false);
  assert.equal(result.annotations.length, 1);
  assert.equal(result.annotations[0].kind, 'graph');
  assert.equal(result.annotations[0].graphSpec?.series.length, 1);
  assert.equal(result.pageScoreAwarded, 1);
  assert.equal(result.pageScoreTotal, 2);
});
