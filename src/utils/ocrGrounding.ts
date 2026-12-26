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

const BOILERPLATE_LINE_RE =
  /do not write in this area|total for section|total for question|turn over|blank page|\bpmt\b|\bphysicsandmathstutor\b|^p\s*\d(?:\s*[a-z0-9]){6,}$|^[p\d\s]{8,}$/i;

const GENERIC_OVERLAP_STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'to', 'in', 'is', 'are', 'and', 'for', 'or', 'that',
  'with', 'this', 'which', 'following', 'correct', 'correctly', 'incorrect',
  'wrong', 'right', 'choice', 'option', 'answer', 'question', 'mark', 'marks',
  'from', 'not', 'on', 'at', 'by', 'as', 'be', 'it', 'its', 'could', 'would',
]);

export function isBoilerplateExamLine(text: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  return BOILERPLATE_LINE_RE.test(clean);
}

function meaningfulTokens(tokens: string[]): string[] {
  const filtered = tokens.filter((t) => !GENERIC_OVERLAP_STOPWORDS.has(t) && t.length > 0);
  return filtered.length > 0 ? filtered : tokens;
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
  return dy * 1.8 + dx * 0.3;
}

/**
 * Finds the best real OCR bounding box matching an annotation's anchorText and/or vision hint coordinates.
 */
export function findBestOcrSpan(
  anchorText: string | undefined,
  hintX: number,
  hintY: number,
  layout?: PageOcrLayout,
  options?: { allowNearestFallback?: boolean }
): MatchedOcrSpan | null {
  if (!layout) return null;
  const queryTokens = anchorText ? splitTokens(anchorText) : [];
  const hasAnchorQuery = queryTokens.length > 0;
  const allowNearestFallback = options?.allowNearestFallback ?? !hasAnchorQuery;
  const coreQueryTokens = meaningfulTokens(queryTokens);

  // Stage 1: Exact contiguous word-sequence match across OCR words
  if (hasAnchorQuery && layout.words.length > 0) {
    const wordNorms = layout.words.map((w) => splitTokens(w.text)[0] ?? '');
    let best: { span: MatchedOcrSpan; dist: number } | null = null;
    const maxDy = queryTokens.length <= 1 ? 140 : 210;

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

      const cy = (y0 + y1) / 2;
      // Avoid jumping to an unrelated occurrence far away on another question
      if (Math.abs(cy - hintY) > maxDy) continue;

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

  // Stage 2: Token-overlap match against non-boilerplate OCR lines (strict vertical proximity)
  if (coreQueryTokens.length > 0 && layout.lines.length > 0) {
    const querySet = new Set(coreQueryTokens);
    let best: { span: MatchedOcrSpan; score: number } | null = null;

    for (const line of layout.lines) {
      if (isBoilerplateExamLine(line.text)) continue;
      const cy = (line.y0 + line.y1) / 2;
      const dy = Math.abs(cy - hintY);
      // Never hijack an annotation across distant questions
      if (dy > 165) continue;

      const lineTokens = meaningfulTokens(splitTokens(line.text));
      if (lineTokens.length === 0) continue;
      const relaxSign = (tok: string) => tok.replace(/^[+-](?=\d)/, '');
      const lineSet = new Set(lineTokens);
      const lineRelaxedSet = new Set(lineTokens.map(relaxSign));
      let hits = 0;
      for (const tok of querySet) {
        if (lineSet.has(tok) || lineRelaxedSet.has(relaxSign(tok))) hits += 1;
      }
      if (hits === 0) continue;

      const coverage = hits / querySet.size;
      // Require meaningful overlap so generic words never hijack placement
      if (coverage < 0.6 && hits < 2) continue;

      const yPenalty = (dy / 165) * 1.45;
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

  // Stage 3: Tight vertical nearest-line snap (only when allowed & skipping exam boilerplate)
  if (allowNearestFallback && layout.lines.length > 0) {
    let nearest: { span: MatchedOcrSpan; dy: number } | null = null;
    for (const line of layout.lines) {
      if (isBoilerplateExamLine(line.text)) continue;
      const cy = (line.y0 + line.y1) / 2;
      const dy = Math.abs(cy - hintY);
      if (dy > 42) continue;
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
    // Never blindly snap any mark onto an unrelated nearby line if anchorText missed
    const allowNearestFallback = !ann.anchorText?.trim();
    const match = findBestOcrSpan(ann.anchorText, ann.x, ann.y, layout, {
      allowNearestFallback,
    });
    if (!match) {
      return { ...ann, ocrGrounded: false };
    }

    const cy = clamp((match.y0 + match.y1) / 2, 40, 915);
    const boxW = Math.max(24, match.x1 - match.x0);
    const boxH = Math.max(20, match.y1 - match.y0);

    if (ann.kind === 'circle') {
      const cx = clamp((match.x0 + match.x1) / 2, 45, 700);
      return {
        ...ann,
        x: cx,
        y: cy,
        width: clamp(boxW + 22, 48, 380),
        height: clamp(boxH + 14, 28, 100),
        anchorText: ann.anchorText || match.matchedText.slice(0, 100),
        ocrGrounded: true,
      };
    }

    if (ann.kind === 'strike' || ann.kind === 'highlight') {
      const cx = clamp((match.x0 + match.x1) / 2, 45, 700);
      return {
        ...ann,
        x: cx,
        y: cy,
        width: clamp(boxW + 14, 44, 400),
        height: clamp(boxH + 10, 24, 72),
        anchorText: ann.anchorText || match.matchedText.slice(0, 100),
        ocrGrounded: true,
      };
    }

    if (ann.kind === 'underline') {
      const cx = clamp((match.x0 + match.x1) / 2, 45, 700);
      return {
        ...ann,
        x: cx,
        y: clamp(match.y1, 40, 920),
        width: clamp(boxW + 12, 44, 400),
        anchorText: ann.anchorText || match.matchedText.slice(0, 100),
        ocrGrounded: true,
      };
    }

    if (ann.kind === 'tick' || ann.kind === 'cross') {
      // Sit neatly right beside the matched text/checkbox without flying across diagrams
      const besideLineX = match.x1 < 680 ? match.x1 + 26 : Math.min(705, match.x1 + 18);
      return {
        ...ann,
        x: clamp(besideLineX, 45, 705),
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

/**
 * Strips redundant mark-code prefixes and repeated boilerplate from examiner note labels
 * (e.g. "0/1: Q9: 0/1 – D is incorrect" -> "Q9: D is incorrect").
 */
export function cleanNoteLabel(rawLabel: string, markCode?: string): string {
  let text = (rawLabel || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';

  const cleanCode = (markCode || '').trim();
  if (cleanCode) {
    const escaped = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Remove leading "0/1:" or "B1 -"
    text = text.replace(new RegExp(`^${escaped}\\s*[:\\-–—]\\s*`, 'i'), '');
    // Remove duplicate "Q9: 0/1 –" style mid-prefix
    text = text.replace(
      new RegExp(`^(Q\\s*\\d+[a-z()0-9]*\\s*[:\\-–—]\\s*)${escaped}\\s*[:\\-–—]\\s*`, 'i'),
      '$1'
    );
  }
  return text.trim();
}

const MARK_PRIORITY: Record<ExaminerAnnotation['kind'], number> = {
  strike: 6,
  circle: 5,
  cross: 4,
  tick: 4,
  underline: 3,
  highlight: 2,
  stamp: 1,
  note: 0,
  graph: 7,
};

function normKey(val?: string): string {
  return (val || '').toLowerCase().replace(/[^a-z0-9/]+/g, '').trim();
}

/**
 * Collapses redundant overlapping marks and duplicate margin notes emitted for the same line/question.
 */
export function dedupeAnnotations(
  annotations: ExaminerAnnotation[]
): ExaminerAnnotation[] {
  const keptMarks: ExaminerAnnotation[] = [];
  const keptNotes: ExaminerAnnotation[] = [];
  const keptOthers: ExaminerAnnotation[] = [];
  const seenNoteText = new Set<string>();

  const cleaned = annotations.map((ann) => ({
    ...ann,
    label: ann.kind === 'note' ? cleanNoteLabel(ann.label, ann.markCode) : ann.label.trim(),
  }));

  for (const ann of cleaned) {
    if (ann.kind === 'graph') {
      keptOthers.push(ann);
      continue;
    }

    if (ann.kind === 'stamp') {
      const codeKey = normKey(ann.markCode || ann.label);
      const dupStamp = keptOthers.find(
        (other) =>
          other.kind === 'stamp' &&
          Math.abs(other.y - ann.y) <= 55 &&
          (!codeKey || normKey(other.markCode || other.label) === codeKey)
      );
      if (!dupStamp) keptOthers.push(ann);
      continue;
    }

    if (ann.kind === 'note') {
      const textNorm = normKey(ann.label);
      if (!textNorm) continue;
      if (seenNoteText.has(textNorm)) continue;

      const existingIdx = keptNotes.findIndex(
        (other) =>
          other.tone === ann.tone &&
          Math.abs(other.y - ann.y) <= 46 &&
          (normKey(other.markCode) === normKey(ann.markCode) || !other.markCode || !ann.markCode)
      );
      if (existingIdx >= 0) {
        // Keep the more informative (longer) note
        if (ann.label.length > keptNotes[existingIdx].label.length) {
          seenNoteText.delete(normKey(keptNotes[existingIdx].label));
          keptNotes[existingIdx] = ann;
          seenNoteText.add(textNorm);
        }
        continue;
      }
      seenNoteText.add(textNorm);
      keptNotes.push(ann);
      continue;
    }

    // Primary marks (tick, cross, circle, strike, underline, highlight)
    const codeKey = normKey(ann.markCode);
    const anchorKey = normKey(ann.anchorText);
    const dupIdx = keptMarks.findIndex((other) => {
      if (other.tone !== ann.tone) return false;
      const closeY = Math.abs(other.y - ann.y) <= 45;
      if (!closeY) return false;
      const sameCode = Boolean(codeKey && codeKey === normKey(other.markCode));
      const sameAnchor = Boolean(anchorKey && anchorKey === normKey(other.anchorText));
      const nearXY = Math.abs(other.x - ann.x) <= 75;
      return sameCode || sameAnchor || (nearXY && other.kind === ann.kind);
    });

    if (dupIdx >= 0) {
      const prev = keptMarks[dupIdx];
      const prevScore = (MARK_PRIORITY[prev.kind] ?? 0) + (prev.ocrGrounded ? 1.5 : 0);
      const nextScore = (MARK_PRIORITY[ann.kind] ?? 0) + (ann.ocrGrounded ? 1.5 : 0);
      if (nextScore > prevScore) {
        keptMarks[dupIdx] = {
          ...ann,
          markCode: ann.markCode || prev.markCode,
          label: ann.label.length >= prev.label.length ? ann.label : prev.label,
        };
      } else if (!prev.markCode && ann.markCode) {
        keptMarks[dupIdx] = { ...prev, markCode: ann.markCode };
      }
      continue;
    }

    keptMarks.push(ann);
  }

  return [...keptMarks, ...keptOthers, ...keptNotes];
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

