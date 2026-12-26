import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiGatewayHtmlError } from './apiResponse.ts';
import {
  CHECK_CONCURRENCY,
  isOutOfCreditsError,
  isTransientRetryableError,
  retryWithBackoff,
  runSequentialFetchParallelCheckQueue,
  summarizePageQueue,
} from './checkQueue.ts';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('CHECK_CONCURRENCY is bounded between 4 and 5', () => {
  assert.ok(CHECK_CONCURRENCY >= 4 && CHECK_CONCURRENCY <= 5);
});

test('isTransientRetryableError retries only 429 and 5xx errors', () => {
  assert.equal(isTransientRetryableError(new ApiGatewayHtmlError(429, 'Rate limit')), true);
  assert.equal(isTransientRetryableError(new ApiGatewayHtmlError(500, 'Server error')), true);
  assert.equal(isTransientRetryableError(new ApiGatewayHtmlError(503, 'Unavailable')), true);
  assert.equal(isTransientRetryableError(new ApiGatewayHtmlError(504, 'Timeout')), true);

  assert.equal(isTransientRetryableError(new ApiGatewayHtmlError(400, 'Bad request')), false);
  assert.equal(isTransientRetryableError(new ApiGatewayHtmlError(401, 'Unauthorized')), false);
  assert.equal(isTransientRetryableError(new ApiGatewayHtmlError(402, 'Out of credits')), false);
  assert.equal(isTransientRetryableError(new ApiGatewayHtmlError(403, 'Forbidden')), false);
  assert.equal(isTransientRetryableError(new ApiGatewayHtmlError(404, 'Not found')), false);
  assert.equal(isTransientRetryableError(new SyntaxError('Invalid JSON')), false);

  assert.equal(isOutOfCreditsError(new ApiGatewayHtmlError(402, 'Limit reached')), true);
  assert.equal(isOutOfCreditsError(new ApiGatewayHtmlError(429, 'Rate limit')), false);
});

test('retryWithBackoff retries transient errors up to maxRetries=2 with exponential backoff', async () => {
  let calls = 0;
  const delays: number[] = [];
  const result = await retryWithBackoff(
    async () => {
      calls += 1;
      if (calls < 3) {
        throw new ApiGatewayHtmlError(429, 'Too many requests');
      }
      return 'ok';
    },
    {
      maxRetries: 2,
      baseDelayMs: 100,
      sleep: async (ms) => {
        delays.push(ms);
      },
    }
  );
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.equal(delays.length, 2);
  assert.ok(delays[0] >= 100 && delays[0] < 130);
  assert.ok(delays[1] >= 200 && delays[1] < 230);

  // Never retries 402
  let nonRetryCalls = 0;
  await assert.rejects(
    retryWithBackoff(
      async () => {
        nonRetryCalls += 1;
        throw new ApiGatewayHtmlError(402, 'Out of credits');
      },
      { maxRetries: 2, sleep: async () => undefined }
    ),
    /Out of credits/
  );
  assert.equal(nonRetryCalls, 1);
});

test('runSequentialFetchParallelCheckQueue prepares sequentially, bounds concurrency to 4, releases buffers, and streams completions', async () => {
  const pages = Array.from({ length: 12 }, (_, i) => i + 1);
  let activePrep = 0;
  let maxActivePrep = 0;
  let activeCheck = 0;
  let maxActiveCheck = 0;
  let releasedCount = 0;
  const doneOrder: number[] = [];
  const states: Record<number, string> = {};

  const outcome = await runSequentialFetchParallelCheckQueue<
    number,
    { page: number; buffer: string | null },
    { page: number }
  >({
    items: pages,
    getPageNumber: (p) => p,
    concurrency: CHECK_CONCURRENCY,
    preparePage: async (page) => {
      activePrep += 1;
      maxActivePrep = Math.max(maxActivePrep, activePrep);
      await delay(3);
      activePrep -= 1;
      return { page, buffer: `data:page-${page}` };
    },
    checkPage: async (page, prepared) => {
      assert.ok(prepared.buffer);
      activeCheck += 1;
      maxActiveCheck = Math.max(maxActiveCheck, activeCheck);
      // Make page 1 slower so page 2 finishes before it (proves immediate streaming)
      await delay(page === 1 ? 40 : 12);
      activeCheck -= 1;
      return { page };
    },
    releasePrepared: (prepared) => {
      prepared.buffer = null;
      releasedCount += 1;
    },
    onPageStateChange: (pageNumber, status) => {
      states[pageNumber] = status;
    },
    onPageDone: (_page, result) => {
      doneOrder.push(result.page);
    },
  });

  assert.equal(outcome.cancelled, false);
  assert.equal(outcome.outOfCredits, false);
  assert.equal(outcome.completed.length, 12);
  assert.equal(outcome.failed.length, 0);
  assert.equal(maxActivePrep, 1, 'Pages must be prepared sequentially (1 at a time)');
  assert.ok(
    maxActiveCheck > 1 && maxActiveCheck <= CHECK_CONCURRENCY,
    `Expected concurrency between 2 and ${CHECK_CONCURRENCY}, got ${maxActiveCheck}`
  );
  assert.equal(releasedCount, 12, 'Every prepared buffer must be released');
  assert.notEqual(doneOrder[0], 1, 'Faster pages must complete immediately without waiting for page 1');

  const summary = summarizePageQueue(
    Object.entries(states).map(([num, status]) => ({
      pageNumber: Number(num),
      status: status as 'done',
    }))
  );
  assert.equal(summary.done, 12);
  assert.equal(summary.inProgress, 0);
  assert.equal(summary.failed, 0);
});

test('runSequentialFetchParallelCheckQueue fails fast on HTTP 402 and pauses remaining queued pages', async () => {
  const pages = [1, 2, 3, 4, 5, 6, 7, 8];
  let outOfCreditsCalled = 0;
  let releasedCount = 0;
  const finalStates: Record<number, string> = {};

  const outcome = await runSequentialFetchParallelCheckQueue<
    number,
    { page: number },
    { page: number }
  >({
    items: pages,
    getPageNumber: (p) => p,
    concurrency: 4,
    preparePage: async (page) => {
      await delay(2);
      return { page };
    },
    checkPage: async (page) => {
      if (page === 2) {
        throw new ApiGatewayHtmlError(402, 'Monthly check credit limit reached.');
      }
      await delay(page === 1 ? 5 : 40);
      return { page };
    },
    releasePrepared: () => {
      releasedCount += 1;
    },
    onPageStateChange: (p, status) => {
      finalStates[p] = status;
    },
    onOutOfCredits: () => {
      outOfCreditsCalled += 1;
    },
  });

  assert.equal(outcome.outOfCredits, true);
  assert.equal(outOfCreditsCalled, 1);
  assert.ok(outcome.failed.some((f) => f.pageNumber === 2));
  assert.ok(outcome.completed.length < pages.length);
  assert.ok(releasedCount >= 1);
});

test('runSequentialFetchParallelCheckQueue cleanly cancels via AbortController without corrupting completed pages', async () => {
  const controller = new AbortController();
  const pages = [1, 2, 3, 4, 5, 6, 7, 8];
  const saved: number[] = [];

  const outcome = await runSequentialFetchParallelCheckQueue<
    number,
    { page: number },
    { page: number }
  >({
    items: pages,
    getPageNumber: (p) => p,
    concurrency: 4,
    signal: controller.signal,
    preparePage: async (page) => {
      await delay(2);
      return { page };
    },
    checkPage: async (page, _prep, signal) => {
      if (page === 1) {
        await delay(5);
        return { page };
      }
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 250);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          },
          { once: true }
        );
      });
      return { page };
    },
    onPageDone: async (_p, res) => {
      saved.push(res.page);
      if (res.page === 1) {
        controller.abort();
      }
    },
  });

  assert.equal(outcome.cancelled, true);
  assert.equal(outcome.outOfCredits, false);
  assert.deepEqual(saved, [1]);
  assert.equal(outcome.completed.length, 1);
  assert.equal(outcome.completed[0].pageNumber, 1);
});
