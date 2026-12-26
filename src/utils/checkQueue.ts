export const CHECK_CONCURRENCY = 4;

export type PageCheckStatus =
  | 'queued'
  | 'preparing'
  | 'checking'
  | 'done'
  | 'failed';

export interface PageQueueEntry {
  pageNumber: number;
  status: PageCheckStatus;
  error?: string;
  attempt?: number;
}

export interface CheckQueueSummary {
  total: number;
  queued: number;
  preparing: number;
  checking: number;
  done: number;
  failed: number;
  inProgress: number;
}

export function summarizePageQueue(
  entries: Iterable<PageQueueEntry>
): CheckQueueSummary {
  let total = 0;
  let queued = 0;
  let preparing = 0;
  let checking = 0;
  let done = 0;
  let failed = 0;

  for (const entry of entries) {
    total += 1;
    if (entry.status === 'queued') queued += 1;
    else if (entry.status === 'preparing') preparing += 1;
    else if (entry.status === 'checking') checking += 1;
    else if (entry.status === 'done') done += 1;
    else if (entry.status === 'failed') failed += 1;
  }

  return {
    total,
    queued,
    preparing,
    checking,
    done,
    failed,
    inProgress: preparing + checking,
  };
}

export function extractErrorStatus(err: unknown): number {
  if (!err || typeof err !== 'object') return 0;
  const status = (err as { status?: unknown }).status;
  return typeof status === 'number' && Number.isFinite(status) ? status : 0;
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return err.name === 'AbortError';
  }
  if (err instanceof Error && err.name === 'AbortError') return true;
  return false;
}

export function isOutOfCreditsError(err: unknown): boolean {
  return extractErrorStatus(err) === 402;
}

/**
 * Only retry transient HTTP 429 (rate limit) and 5xx (upstream/gateway) failures.
 * Never retry 400, 401, 402, 403, 404, 405, invalid JSON, or user cancellations.
 */
export function isTransientRetryableError(err: unknown): boolean {
  if (isAbortError(err)) return false;
  const status = extractErrorStatus(err);
  if (status === 429) return true;
  if (status >= 500 && status <= 599) return true;
  return false;
}

export function createAbortError(message = 'Operation cancelled.'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function defaultAbortableSleep(
  ms: number,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));

    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export async function retryWithBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  options?: {
    maxRetries?: number;
    baseDelayMs?: number;
    signal?: AbortSignal;
    shouldRetry?: (err: unknown) => boolean;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    onRetry?: (attempt: number, delayMs: number, err: unknown) => void;
  }
): Promise<T> {
  const maxRetries = Math.max(0, options?.maxRetries ?? 2);
  const baseDelayMs = Math.max(0, options?.baseDelayMs ?? 800);
  const signal = options?.signal;
  const shouldRetry = options?.shouldRetry ?? isTransientRetryableError;
  const sleep = options?.sleep ?? defaultAbortableSleep;

  let attempt = 0;
  while (true) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    try {
      return await fn(attempt);
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) {
        throw createAbortError();
      }
      if (attempt >= maxRetries || !shouldRetry(err)) {
        throw err;
      }
      const jitter = Math.round(Math.random() * Math.min(250, baseDelayMs * 0.25));
      const delayMs = baseDelayMs * Math.pow(2, attempt) + jitter;
      attempt += 1;
      options?.onRetry?.(attempt, delayMs, err);
      await sleep(delayMs, signal);
    }
  }
}

export interface RunQueueOptions<TItem, TPrepared, TResult> {
  items: TItem[];
  getPageNumber: (item: TItem) => number;
  concurrency?: number;
  /** Maximum prepared items held in memory waiting for an idle worker. */
  maxPreparedBuffer?: number;
  signal?: AbortSignal;
  preparePage: (item: TItem, signal: AbortSignal) => Promise<TPrepared>;
  checkPage: (
    item: TItem,
    prepared: TPrepared,
    signal: AbortSignal,
    attempt: number
  ) => Promise<TResult>;
  releasePrepared?: (prepared: TPrepared) => void;
  onPageStateChange?: (
    pageNumber: number,
    status: PageCheckStatus,
    info?: { error?: string; attempt?: number }
  ) => void;
  onPageDone?: (item: TItem, result: TResult) => Promise<void> | void;
  onOutOfCredits?: (err: unknown, pageNumber: number) => void;
  maxRetries?: number;
  baseDelayMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export interface RunQueueOutcome<TResult> {
  completed: Array<{ pageNumber: number; result: TResult }>;
  failed: Array<{ pageNumber: number; error: string }>;
  cancelled: boolean;
  outOfCredits: boolean;
}

/**
 * Runs a memory-safe sequential page-fetch/prepare producer feeding a bounded
 * parallel checking worker pool (default CHECK_CONCURRENCY = 4).
 *
 * - Prepares one page at a time with bounded backpressure so full-resolution
 *   buffers are never loaded all at once.
 * - Immediately releases prepared buffers after each page completes/fails.
 * - Retries only transient 429/5xx errors (max 2 retries with exponential backoff).
 * - Fails fast on HTTP 402 (out of credits) and pauses remaining queued pages.
 * - Cleanly aborts queued and in-flight work via AbortSignal.
 */
export async function runSequentialFetchParallelCheckQueue<
  TItem,
  TPrepared,
  TResult,
>(
  options: RunQueueOptions<TItem, TPrepared, TResult>
): Promise<RunQueueOutcome<TResult>> {
  const {
    items,
    getPageNumber,
    concurrency = CHECK_CONCURRENCY,
    maxPreparedBuffer = Math.max(2, concurrency + 1),
    signal: externalSignal,
    preparePage,
    checkPage,
    releasePrepared,
    onPageStateChange,
    onPageDone,
    onOutOfCredits,
    maxRetries = 2,
    baseDelayMs = 800,
    sleep,
  } = options;

  const safeConcurrency = Math.max(1, Math.min(8, Math.floor(concurrency)));
  const internalController = new AbortController();
  const signal = internalController.signal;

  const onExternalAbort = () => {
    internalController.abort();
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      internalController.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const readyQueue: Array<{ item: TItem; prepared: TPrepared }> = [];
  const completed: Array<{ pageNumber: number; result: TResult }> = [];
  const failed: Array<{ pageNumber: number; error: string }> = [];

  let producerDone = false;
  let outOfCredits = false;
  let paused = false;

  const workerWaiters: Array<() => void> = [];
  const producerWaiters: Array<() => void> = [];

  const wakeWorkers = () => {
    while (workerWaiters.length > 0) {
      const resolve = workerWaiters.shift();
      resolve?.();
    }
  };

  const wakeProducer = () => {
    while (producerWaiters.length > 0) {
      const resolve = producerWaiters.shift();
      resolve?.();
    }
  };

  const waitForQueueSpace = () =>
    new Promise<void>((resolve) => {
      if (paused || signal.aborted || readyQueue.length < maxPreparedBuffer) {
        resolve();
        return;
      }
      producerWaiters.push(resolve);
    });

  const waitForWork = () =>
    new Promise<void>((resolve) => {
      if (paused || signal.aborted || producerDone || readyQueue.length > 0) {
        resolve();
        return;
      }
      workerWaiters.push(resolve);
    });

  const onInternalAbort = () => {
    wakeWorkers();
    wakeProducer();
  };
  signal.addEventListener('abort', onInternalAbort, { once: true });

  // Mark all pages queued initially
  for (const item of items) {
    onPageStateChange?.(getPageNumber(item), 'queued');
  }

  const stopQueueForCredits = (err: unknown, pageNumber: number) => {
    if (outOfCredits) return;
    outOfCredits = true;
    paused = true;
    onOutOfCredits?.(err, pageNumber);
    internalController.abort();
    wakeWorkers();
    wakeProducer();
  };

  // Single sequential producer: prepares pages one by one to bound peak RAM
  const producerTask = (async () => {
    try {
      for (const item of items) {
        if (paused || signal.aborted) break;
        await waitForQueueSpace();
        if (paused || signal.aborted) break;

        const pageNumber = getPageNumber(item);
        onPageStateChange?.(pageNumber, 'preparing');

        let prepared: TPrepared;
        try {
          prepared = await preparePage(item, signal);
        } catch (err) {
          if (paused || signal.aborted || isAbortError(err)) {
            onPageStateChange?.(pageNumber, 'queued');
            break;
          }
          const msg =
            err instanceof Error ? err.message : 'Failed to prepare page.';
          failed.push({ pageNumber, error: msg });
          onPageStateChange?.(pageNumber, 'failed', { error: msg });
          continue;
        }

        if (paused || signal.aborted) {
          releasePrepared?.(prepared);
          onPageStateChange?.(pageNumber, 'queued');
          break;
        }

        readyQueue.push({ item, prepared });
        wakeWorkers();
      }
    } finally {
      producerDone = true;
      wakeWorkers();
    }
  })();

  // Bounded parallel worker pool
  const workerCount = Math.min(safeConcurrency, Math.max(1, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      if (paused || signal.aborted) break;
      const entry = readyQueue.shift();
      if (!entry) {
        if (producerDone) break;
        await waitForWork();
        continue;
      }

      // Free a slot immediately for the sequential producer
      wakeProducer();

      const pageNumber = getPageNumber(entry.item);
      onPageStateChange?.(pageNumber, 'checking', { attempt: 1 });

      try {
        const result = await retryWithBackoff(
          (attempt) => checkPage(entry.item, entry.prepared, signal, attempt),
          {
            maxRetries,
            baseDelayMs,
            signal,
            shouldRetry: isTransientRetryableError,
            sleep,
            onRetry: (attempt) => {
              if (!paused && !signal.aborted) {
                onPageStateChange?.(pageNumber, 'checking', {
                  attempt: attempt + 1,
                });
              }
            },
          }
        );

        // Release heavy temporary buffers right away once the check returns
        releasePrepared?.(entry.prepared);

        if (paused || signal.aborted) {
          // Keep results if check actually completed right as cancel triggered?
          // Only drop if aborted mid-flight; if we got a valid result, honor it.
          completed.push({ pageNumber, result });
          onPageStateChange?.(pageNumber, 'done');
          if (onPageDone) {
            await onPageDone(entry.item, result);
          }
          break;
        }

        completed.push({ pageNumber, result });
        onPageStateChange?.(pageNumber, 'done');
        if (onPageDone) {
          await onPageDone(entry.item, result);
        }
      } catch (err) {
        releasePrepared?.(entry.prepared);

        if (isOutOfCreditsError(err)) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Monthly check credit limit reached.';
          failed.push({ pageNumber, error: msg });
          onPageStateChange?.(pageNumber, 'failed', { error: msg });
          stopQueueForCredits(err, pageNumber);
          break;
        }

        if (paused || signal.aborted || isAbortError(err)) {
          onPageStateChange?.(pageNumber, 'queued');
          break;
        }

        const msg =
          err instanceof Error
            ? err.message
            : 'Examiner check failed for this page.';
        failed.push({ pageNumber, error: msg });
        onPageStateChange?.(pageNumber, 'failed', { error: msg });
      }
    }
  });

  await Promise.all([producerTask, ...workers]);

  // Drain and release any leftover prepared buffers if stopped early
  while (readyQueue.length > 0) {
    const leftover = readyQueue.shift();
    if (leftover) {
      releasePrepared?.(leftover.prepared);
      onPageStateChange?.(getPageNumber(leftover.item), 'queued');
    }
  }

  if (externalSignal) {
    externalSignal.removeEventListener('abort', onExternalAbort);
  }
  signal.removeEventListener('abort', onInternalAbort);

  const cancelled = Boolean(externalSignal?.aborted) && !outOfCredits;
  return {
    completed,
    failed,
    cancelled,
    outOfCredits,
  };
}
