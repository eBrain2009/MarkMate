import type { OcrLineBox, OcrWordBox, PageOcrLayout } from '../types';
import { sanitizeOcrLayout } from './ocrGrounding';

interface OcrWorkerLike {
  recognize: (
    image: HTMLCanvasElement,
    options?: Record<string, unknown>,
    output?: { blocks?: boolean }
  ) => Promise<{
    data?: {
      blocks?: Array<{
        paragraphs?: Array<{
          lines?: Array<{
            text?: string;
            confidence?: number;
            bbox?: { x0: number; y0: number; x1: number; y1: number };
            words?: Array<{
              text?: string;
              confidence?: number;
              bbox?: { x0: number; y0: number; x1: number; y1: number };
            }>;
          }>;
        }>;
      }> | null;
    };
  }>;
}

let workerPromise: Promise<OcrWorkerLike> | null = null;
let ocrQueue: Promise<unknown> = Promise.resolve();

async function getOcrWorker(): Promise<OcrWorkerLike> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const mod = await import('tesseract.js');
      const createWorker = mod.createWorker || (mod as unknown as { default?: { createWorker?: typeof mod.createWorker } }).default?.createWorker;
      if (!createWorker) {
        throw new Error('Tesseract worker unavailable');
      }
      return (await createWorker('eng')) as unknown as OcrWorkerLike;
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load page image for OCR'));
    img.src = src;
  });
}

function drawScaledToCanvas(img: HTMLImageElement, maxDim = 1400): {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
} {
  const natW = img.naturalWidth || img.width || 1000;
  const natH = img.naturalHeight || img.height || 1400;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const width = Math.max(1, Math.round(natW * scale));
  const height = Math.max(1, Math.round(natH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
  }
  return { canvas, width, height };
}

function normalizeBox(
  bbox: { x0: number; y0: number; x1: number; y1: number } | undefined,
  imgW: number,
  imgH: number
): { x0: number; y0: number; x1: number; y1: number } | null {
  if (!bbox || imgW <= 0 || imgH <= 0) return null;
  const x0 = Math.max(0, Math.min(1000, Math.round((bbox.x0 / imgW) * 1000)));
  const y0 = Math.max(0, Math.min(1000, Math.round((bbox.y0 / imgH) * 1000)));
  const x1 = Math.max(0, Math.min(1000, Math.round((bbox.x1 / imgW) * 1000)));
  const y1 = Math.max(0, Math.min(1000, Math.round((bbox.y1 / imgH) * 1000)));
  if (x1 <= x0 || y1 <= y0) return null;
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  return { x0, y0, x1, y1 };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`OCR timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function runPageOcrInternal(
  imageUrl: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<PageOcrLayout | undefined> {
  if (signal?.aborted) return undefined;
  const img = await loadImage(imageUrl);
  let canvas: HTMLCanvasElement | null = null;
  let width = 0;
  let height = 0;
  let result: Awaited<ReturnType<OcrWorkerLike['recognize']>>;
  try {
    if (signal?.aborted) return undefined;
    const scaled = drawScaledToCanvas(img, 1400);
    canvas = scaled.canvas;
    width = scaled.width;
    height = scaled.height;
    const worker = await getOcrWorker();
    if (signal?.aborted) return undefined;
    result = await withTimeout(
      worker.recognize(canvas, {}, { blocks: true }),
      timeoutMs
    );
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
      canvas = null;
    }
    img.src = '';
  }

  const blocks = result?.data?.blocks;
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return undefined;
  }

  const lines: OcrLineBox[] = [];
  const words: OcrWordBox[] = [];
  let lineIdx = 0;

  for (const block of blocks) {
    const paragraphs = block?.paragraphs;
    if (!Array.isArray(paragraphs)) continue;
    for (const paragraph of paragraphs) {
      const pLines = paragraph?.lines;
      if (!Array.isArray(pLines)) continue;
      for (const line of pLines) {
        const lineText = (line?.text || '').replace(/\s+/g, ' ').trim();
        const lineBox = normalizeBox(line?.bbox, width, height);
        const lineConf = typeof line?.confidence === 'number' ? line.confidence : 0;
        if (!lineText || !lineBox || lineConf < 28) continue;

        const lineId = `L${++lineIdx}`;
        lines.push({
          id: lineId,
          text: lineText.slice(0, 140),
          x0: lineBox.x0,
          y0: lineBox.y0,
          x1: lineBox.x1,
          y1: lineBox.y1,
        });

        const lineWords = line?.words;
        if (Array.isArray(lineWords)) {
          for (const word of lineWords) {
            const wordText = (word?.text || '').replace(/\s+/g, ' ').trim();
            const wordBox = normalizeBox(word?.bbox, width, height);
            const wordConf = typeof word?.confidence === 'number' ? word.confidence : lineConf;
            if (!wordText || !wordBox || wordConf < 28) continue;
            words.push({
              text: wordText.slice(0, 60),
              x0: wordBox.x0,
              y0: wordBox.y0,
              x1: wordBox.x1,
              y1: wordBox.y1,
              confidence: Math.round(wordConf),
            });
          }
        }
      }
    }
  }

  if (lines.length === 0 && words.length === 0) {
    return undefined;
  }

  return sanitizeOcrLayout({
    lines,
    words,
  });
}

/**
 * Extracts normalized 0..1000 OCR word and line bounding boxes from a rendered
 * page image using a lazily loaded, shared Tesseract.js worker.
 * Always resolves gracefully to `undefined` on timeout or error so AI checking
 * is never blocked.
 */
export function extractPageOcrLayout(
  imageUrl: string,
  options?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<PageOcrLayout | undefined> {
  if (typeof window === 'undefined' || !imageUrl || options?.signal?.aborted) {
    return Promise.resolve(undefined);
  }
  const timeoutMs = options?.timeoutMs ?? 18000;
  const signal = options?.signal;

  const task = ocrQueue.then(
    () => runPageOcrInternal(imageUrl, timeoutMs, signal),
    () => runPageOcrInternal(imageUrl, timeoutMs, signal)
  );
  ocrQueue = task.catch(() => undefined);

  return task.catch(() => undefined);
}
