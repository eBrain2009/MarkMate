import type {
  ExaminerAnnotation,
  OcrLineBox,
  OcrWordBox,
  PageOcrLayout,
} from '../types.ts';

const MAX_OCR_WORDS = 350;
const MAX_OCR_LINES = 120;
const MAX_TOKEN_LEN = 64;
const MAX_LINE_LEN = 160;

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function normalizeOcrToken(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9=+\-*/.^()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTokens(input: string): string[] {
  const norm = normalizeOcrToken(input);
  return norm ? norm.split(' ').filter(Boolean) : [];
}

function isValidBox(raw: unknown): raw is {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence?: number;
  id?: string;
} {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.text === 'string' &&
    r.text.trim().length > 0 &&
    typeof r.x0 === 'number' &&
    typeof r.y0 === 'number' &&
    typeof r.x1 === 'number' &&
    typeof r.y1 === 'number'
  );
}

/**
 * Validates and clamps untrusted client-supplied OCR bounding boxes onto the 0..1000 grid.
 */
export function sanitizeOcrLayout(raw: unknown): PageOcrLayout | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as { words?: unknown; lines?: unknown };

  const words: OcrWordBox[] = [];
  if (Array.isArray(obj.words)) {
    for (const item of obj.words) {
      if (words.length >= MAX_OCR_WORDS) break;
      if (!isValidBox(item)) continue;
      const x0 = clamp(item.x0, 0, 995);
      const y0 = clamp(item.y0, 0, 995);
      const x1 = clamp(item.x1, x0 + 2, 1000);
      const y1 = clamp(item.y1, y0 + 2, 1000);
      const conf =
        typeof item.confidence === 'number' && Number.isFinite(item.confidence)
          ? Math.max(0, Math.min(100, Math.round(item.confidence)))
          : undefined;
      words.push({
        text: item.text.trim().slice(0, MAX_TOKEN_LEN),
        x0,
        y0,
        x1,
        y1,
        ...(conf !== undefined ? { confidence: conf } : {}),
      });
    }
  }

  const lines: OcrLineBox[] = [];
  if (Array.isArray(obj.lines)) {
    for (let i = 0; i < obj.lines.length; i += 1) {
      if (lines.length >= MAX_OCR_LINES) break;
      const item = obj.lines[i];
      if (!isValidBox(item)) continue;
      const x0 = clamp(item.x0, 0, 995);
      const y0 = clamp(item.y0, 0, 995);
      const x1 = clamp(item.x1, x0 + 2, 1000);
      const y1 = clamp(item.y1, y0 + 2, 1000);
      lines.push({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim().slice(0, 16)
            : `L${lines.length + 1}`,
        text: item.text.trim().slice(0, MAX_LINE_LEN),
        x0,
        y0,
        x1,
        y1,
      });
    }
  }

  if (words.length === 0 && lines.length === 0) return undefined;
  return { words, lines };
}

/**
 * Formats OCR line bounding boxes into a compact spatial index injected into the AI vision prompt.
 */
export function formatOcrPromptMap(
  layout?: PageOcrLayout,
  maxLines = 60
): string {
  if (!layout || layout.lines.length === 0) return '';
  return layout.lines
    .slice(0, Math.max(1, maxLines))
    .map(
      (line) =>
        `${line.id} [x=${line.x0}..${line.x1}, y=${line.y0}..${line.y1}] "${line.text.replace(/"/g, "'")}"`
    )
    .join('\n');
}

export interface MatchedOcrSpan {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  source: 'word_exact' | 'line_overlap' | 'nearest_line';
  matchedText: string;
}

function centerDistPenalty(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  hintX: number,
  hintY: number
): number {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const dy = Math.abs(cy - hintY);
  const dx = Math.abs(cx - hintX);
  return dy * 1.4 + dx * 0.25;
}

/**
 * Finds the best real OCR bounding box matching an annotation's anchorText and/or vision hint coordinates.
 */
export function findBestOcrSpan(
  anchorText: string | undefined,
  hintX: number,
  hintY: number,
  layout?: PageOcrLayout
): MatchedOcrSpan | null {
  if (!layout) return null;
  const queryTokens = anchorText ? splitTokens(anchorText) : [];

  // Stage 1: Exact contiguous word-sequence match across OCR words
  if (queryTokens.length > 0 && layout.words.length > 0) {
    const wordNorms = layout.words.map((w) => splitTokens(w.text)[0] ?? '');
    let best: { span: MatchedOcrSpan; dist: number } | null = null;

    for (let i = 0; i <= layout.words.length - queryTokens.length; i += 1) {
      let allMatch = true;
      for (let j = 0; j < queryTokens.length; j += 1) {
        if (wordNorms[i + j] !== queryTokens[j]) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;

      const slice = layout.words.slice(i, i + queryTokens.length);
      const x0 = Math.min(...slice.map((w) => w.x0));
      const y0 = Math.min(...slice.map((w) => w.y0));
      const x1 = Math.max(...slice.map((w) => w.x1));
      const y1 = Math.max(...slice.map((w) => w.y1));

      // Guard against accidental multi-line wrap spanning huge height
      if (y1 - y0 > 120) continue;

      const dist = centerDistPenalty(x0, y0, x1, y1, hintX, hintY);
      if (!best || dist < best.dist) {
        best = {
          dist,
          span: {
            x0,
            y0,
            x1,
            y1,
            source: 'word_exact',
            matchedText: slice.map((w) => w.text).join(' '),
          },
        };
      }
    }

    if (best) return best.span;
  }

  // Stage 2: Token-overlap match against OCR lines (weighted with vertical proximity to hintY)
  if (queryTokens.length > 0 && layout.lines.length > 0) {
    const querySet = new Set(queryTokens);
    let best: { span: MatchedOcrSpan; score: number } | null = null;

    for (const line of layout.lines) {
      const lineTokens = splitTokens(line.text);
      if (lineTokens.length === 0) continue;
      let hits = 0;
      for (const tok of querySet) {
        if (lineTokens.includes(tok)) hits += 1;
      }
      if (hits === 0) continue;

      const coverage = hits / querySet.size;
      // Require meaningful overlap so generic words like "the" don't hijack placement
      if (coverage < 0.5 && hits < 2) continue;

      const cy = (line.y0 + line.y1) / 2;
      const yPenalty = Math.min(0.6, Math.abs(cy - hintY) / 1000);
      const score = coverage * 2 + hits * 0.15 - yPenalty;

      if (!best || score > best.score) {
        best = {
          score,
          span: {
            x0: line.x0,
            y0: line.y0,
            x1: line.x1,
            y1: line.y1,
            source: 'line_overlap',
            matchedText: line.text,
          },
        };
      }
    }

    if (best) return best.span;
  }

  // Stage 3: Safe vertical nearest-line snap (within 65 units on 0..1000 scale)
  if (layout.lines.length > 0) {
    let nearest: { span: MatchedOcrSpan; dy: number } | null = null;
    for (const line of layout.lines) {
      const cy = (line.y0 + line.y1) / 2;
      const dy = Math.abs(cy - hintY);
      if (dy > 65) continue;
      if (!nearest || dy < nearest.dy) {
        nearest = {
          dy,
          span: {
            x0: line.x0,
            y0: line.y0,
            x1: line.x1,
            y1: line.y1,
            source: 'nearest_line',
            matchedText: line.text,
          },
        };
      }
    }
    if (nearest) return nearest.span;
  }

  return null;
}

/**
 * Deterministically snaps examiner annotations to real OCR word/line bounding boxes
 * so ticks/crosses sit cleanly beside the matching line and circles/underlines wrap the exact error.
 */
export function groundAnnotationsWithOcr(
  annotations: ExaminerAnnotation[],
  layout?: PageOcrLayout
): ExaminerAnnotation[] {
  if (!layout || (layout.words.length === 0 && layout.lines.length === 0)) {
    return annotations;
  }

  return annotations.map((ann) => {
    if (ann.kind === 'graph') {
      return ann;
    }
    const match = findBestOcrSpan(ann.anchorText, ann.x, ann.y, layout);
    if (!match) {
      return { ...ann, ocrGrounded: false };
    }

    const cy = clamp((match.y0 + match.y1) / 2, 40, 940);
    const boxW = Math.max(24, match.x1 - match.x0);
    const boxH = Math.max(20, match.y1 - match.y0);

    if (ann.kind === 'circle') {
      const cx = clamp((match.x0 + match.x1) / 2, 45, 920);
      return {
        ...ann,
        x: cx,
        y: cy,
        width: clamp(boxW + 24, 48, 420),
        height: clamp(boxH + 16, 30, 120),
        anchorText: ann.anchorText || match.matchedText.slice(0, 100),
        ocrGrounded: true,
      };
    }

    if (ann.kind === 'strike' || ann.kind === 'highlight') {
      const cx = clamp((match.x0 + match.x1) / 2, 45, 920);
      return {
        ...ann,
        x: cx,
        y: cy,
        width: clamp(boxW + 16, 44, 440),
        height: clamp(boxH + 12, 26, 96),
        anchorText: ann.anchorText || match.matchedText.slice(0, 100),
        ocrGrounded: true,
      };
    }

    if (ann.kind === 'underline') {
      const cx = clamp((match.x0 + match.x1) / 2, 45, 920);
      return {
        ...ann,
        x: cx,
        y: clamp(match.y1, 40, 945),
        width: clamp(boxW + 12, 44, 440),
        anchorText: ann.anchorText || match.matchedText.slice(0, 100),
        ocrGrounded: true,
      };
    }

    if (ann.kind === 'tick' || ann.kind === 'cross') {
      // Place tick/cross cleanly beside the matched line without covering printed text
      const besideLineX =
        match.x1 < 640 ? Math.min(690, Math.max(match.x1 + 28, 620)) : Math.min(910, match.x1 + 24);
      return {
        ...ann,
        x: clamp(besideLineX, 40, 920),
        y: cy,
        anchorText: ann.anchorText || match.matchedText.slice(0, 100),
        ocrGrounded: true,
      };
    }

    // note / stamp: align vertically to the matched OCR line centerline
    return {
      ...ann,
      y: cy,
      anchorText: ann.anchorText || match.matchedText.slice(0, 100),
      ocrGrounded: true,
    };
  });
}

export function countGroundedAnnotations(
  annotations: ExaminerAnnotation[]
): { grounded: number; total: number } {
  let grounded = 0;
  for (const ann of annotations) {
    if (ann.ocrGrounded) grounded += 1;
  }
  return { grounded, total: annotations.length };
}
