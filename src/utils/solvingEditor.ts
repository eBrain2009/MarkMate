export type SolvingTool =
  | 'select'
  | 'pen'
  | 'highlighter'
  | 'text'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'circle'
  | 'eraser';

export type PageGuidePattern = 'none' | 'lined' | 'grid';

export type SolveFontFamily =
  | 'sans'
  | 'display'
  | 'serif'
  | 'mono'
  | 'handwriting';

export type SolveTextWeight = 'normal' | 'bold';
export type SolveTextStyle = 'normal' | 'italic';
export type SolveTextBoxStyle = 'plain' | 'card' | 'tinted';

export interface TextFormattingState {
  fontFamily: SolveFontFamily;
  fontSize: number;
  fontWeight: SolveTextWeight;
  fontStyle: SolveTextStyle;
  boxStyle: SolveTextBoxStyle;
}

export interface NormPoint {
  x: number;
  y: number;
}

export interface StrokeSolveElement {
  id: string;
  kind: 'pen' | 'highlighter';
  color: string;
  strokeWidth: number;
  opacity: number;
  points: NormPoint[];
}

export interface ShapeSolveElement {
  id: string;
  kind: 'line' | 'arrow' | 'rect' | 'circle';
  color: string;
  strokeWidth: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TextSolveElement {
  id: string;
  kind: 'text';
  color: string;
  fontSize: number;
  fontFamily?: SolveFontFamily;
  fontWeight?: SolveTextWeight;
  fontStyle?: SolveTextStyle;
  boxStyle?: SolveTextBoxStyle;
  x: number;
  y: number;
  width?: number;
  text: string;
}

export type SolveElement =
  | StrokeSolveElement
  | ShapeSolveElement
  | TextSolveElement;

export interface PageEditHistory {
  past: SolveElement[][];
  present: SolveElement[];
  future: SolveElement[][];
}

export interface SolvePageItem {
  pageNumber: number;
  imageDataUrl: string;
  width: number;
  height: number;
  guide: PageGuidePattern;
}

export const NORM_SPACE_WIDTH = 1000;
export const MAX_HISTORY_STEPS = 40;
export const ZOOM_STEPS: ReadonlyArray<number> = [50, 75, 100, 125, 150, 200];

export const MIN_TEXT_FONT_SIZE = 12;
export const MAX_TEXT_FONT_SIZE = 48;
export const MIN_PEN_STROKE_WIDTH = 1.5;
export const MAX_PEN_STROKE_WIDTH = 12;
export const MIN_HIGHLIGHTER_WIDTH = 12;
export const MAX_HIGHLIGHTER_WIDTH = 48;

export const DEFAULT_TEXT_FORMATTING: TextFormattingState = {
  fontFamily: 'sans',
  fontSize: 20,
  fontWeight: 'bold',
  fontStyle: 'normal',
  boxStyle: 'plain',
};

export const SOLVE_COLORS: ReadonlyArray<{
  label: string;
  hex: string;
}> = [
  { label: 'Ink Black', hex: '#0f172a' },
  { label: 'Royal Blue', hex: '#1d4ed8' },
  { label: 'Crimson Red', hex: '#dc2626' },
  { label: 'Emerald Green', hex: '#047857' },
  { label: 'Highlight Yellow', hex: '#eab308' },
  { label: 'Highlight Cyan', hex: '#0284c7' },
];

export const STROKE_PRESETS: ReadonlyArray<{
  id: 'thin' | 'medium' | 'thick';
  label: string;
  penWidth: number;
  highlighterWidth: number;
  fontSize: number;
}> = [
  { id: 'thin', label: 'Fine', penWidth: 2.2, highlighterWidth: 16, fontSize: 16 },
  { id: 'medium', label: 'Med', penWidth: 3.8, highlighterWidth: 26, fontSize: 20 },
  { id: 'thick', label: 'Bold', penWidth: 6.4, highlighterWidth: 38, fontSize: 28 },
];

export const SOLVE_FONT_OPTIONS: ReadonlyArray<{
  id: SolveFontFamily;
  label: string;
  cssFamily: string;
}> = [
  { id: 'sans', label: 'Clean Sans', cssFamily: '"DM Sans", system-ui, sans-serif' },
  {
    id: 'display',
    label: 'Modern Display',
    cssFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
  },
  {
    id: 'serif',
    label: 'Academic Serif',
    cssFamily: 'Georgia, "Times New Roman", serif',
  },
  {
    id: 'mono',
    label: 'Math Mono',
    cssFamily: '"JetBrains Mono", ui-monospace, monospace',
  },
  {
    id: 'handwriting',
    label: 'Handwritten',
    cssFamily: '"Segoe Print", "Bradley Hand", "Chalkboard SE", cursive',
  },
];

export const SOLVE_TEXT_BOX_OPTIONS: ReadonlyArray<{
  id: SolveTextBoxStyle;
  label: string;
}> = [
  { id: 'plain', label: 'Plain' },
  { id: 'card', label: 'Outline' },
  { id: 'tinted', label: 'Soft Tint' },
];

export const QUICK_MATH_SYMBOLS: ReadonlyArray<string> = [
  '±',
  '×',
  '÷',
  '√',
  'π',
  'θ',
  '°',
  '≤',
  '≥',
  '≠',
  '→',
  '²',
  '³',
  'Δ',
  '∑',
];

export function resolveSolveFontCss(family?: SolveFontFamily): string {
  const found = SOLVE_FONT_OPTIONS.find((opt) => opt.id === family);
  return found ? found.cssFamily : SOLVE_FONT_OPTIONS[0].cssFamily;
}

export function clampFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_TEXT_FORMATTING.fontSize;
  return Math.max(MIN_TEXT_FONT_SIZE, Math.min(MAX_TEXT_FONT_SIZE, Math.round(size)));
}

export function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(29, 78, 216, ${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export type SolveZoomSetting = 'fit' | number;

export function computeNormHeight(width: number, height: number): number {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  return Math.max(200, Math.round((NORM_SPACE_WIDTH * safeH) / safeW));
}

export function computeFitPageWidth(
  availableWidth: number,
  availableHeight: number,
  pageWidth: number,
  pageHeight: number,
  padding = 24
): number {
  const availW = Math.max(240, availableWidth - padding);
  const availH = Math.max(220, availableHeight - padding);
  const safePageW = Math.max(1, pageWidth);
  const safePageH = Math.max(1, pageHeight);
  const aspect = safePageW / safePageH;
  return Math.max(240, Math.floor(Math.min(availW, availH * aspect)));
}

export function createEmptyHistory(
  initial: SolveElement[] = []
): PageEditHistory {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

export function commitPageElements(
  history: PageEditHistory | undefined,
  nextElements: SolveElement[]
): PageEditHistory {
  const current = history ?? createEmptyHistory();
  const nextPast = [...current.past, current.present].slice(-MAX_HISTORY_STEPS);
  return {
    past: nextPast,
    present: nextElements,
    future: [],
  };
}

export function undoPageHistory(
  history: PageEditHistory | undefined
): PageEditHistory {
  if (!history || history.past.length === 0) {
    return history ?? createEmptyHistory();
  }
  const previous = history.past[history.past.length - 1];
  const remainingPast = history.past.slice(0, -1);
  return {
    past: remainingPast,
    present: previous,
    future: [history.present, ...history.future].slice(0, MAX_HISTORY_STEPS),
  };
}

export function redoPageHistory(
  history: PageEditHistory | undefined
): PageEditHistory {
  if (!history || history.future.length === 0) {
    return history ?? createEmptyHistory();
  }
  const next = history.future[0];
  const remainingFuture = history.future.slice(1);
  return {
    past: [...history.past, history.present].slice(-MAX_HISTORY_STEPS),
    present: next,
    future: remainingFuture,
  };
}

export function clearPageHistory(
  history: PageEditHistory | undefined
): PageEditHistory {
  if (!history || history.present.length === 0) {
    return history ?? createEmptyHistory();
  }
  return commitPageElements(history, []);
}

export function appendStrokePointIfDistinct(
  points: NormPoint[],
  nextPt: NormPoint,
  minDist = 0.85
): boolean {
  if (points.length === 0) {
    points.push(nextPt);
    return true;
  }
  const prev = points[points.length - 1];
  const dx = nextPt.x - prev.x;
  const dy = nextPt.y - prev.y;
  if (dx * dx + dy * dy < minDist * minDist) {
    return false;
  }
  points.push(nextPt);
  return true;
}

export function simplifyStrokePoints(
  points: NormPoint[],
  minDist = 1.05
): NormPoint[] {
  if (points.length <= 2) return points;
  const result: NormPoint[] = [points[0]];
  let last = points[0];
  const minDistSq = minDist * minDist;

  for (let i = 1; i < points.length - 1; i++) {
    const pt = points[i];
    const dx = pt.x - last.x;
    const dy = pt.y - last.y;
    if (dx * dx + dy * dy >= minDistSq) {
      result.push(pt);
      last = pt;
    }
  }
  result.push(points[points.length - 1]);
  return result;
}

export function snapShapeEndPoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: ShapeSolveElement['kind']
): NormPoint {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (kind === 'rect' || kind === 'circle') {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return {
      x: x1 + (dx >= 0 ? side : -side),
      y: y1 + (dy >= 0 ? side : -side),
    };
  }

  // Snap line or arrow to nearest 45-degree angle
  const angle = Math.atan2(dy, dx);
  const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  const dist = Math.hypot(dx, dy);
  return {
    x: x1 + Math.cos(snappedAngle) * dist,
    y: y1 + Math.sin(snappedAngle) * dist,
  };
}

export function getSmoothSvgPath(points: NormPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.1).toFixed(1)} ${(p.y + 0.1).toFixed(1)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

export function computeArrowHeadPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokeWidth: number
): { left: NormPoint; right: NormPoint } {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(14, strokeWidth * 4.2);
  const spread = Math.PI / 6.5;
  return {
    left: {
      x: x2 - headLen * Math.cos(angle - spread),
      y: y2 - headLen * Math.sin(angle - spread),
    },
    right: {
      x: x2 - headLen * Math.cos(angle + spread),
      y: y2 - headLen * Math.sin(angle + spread),
    },
  };
}

function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function estimateSolveCharWidth(
  fontSize: number,
  fontFamily?: SolveFontFamily,
  fontWeight?: SolveTextWeight
): number {
  const charFactor =
    fontFamily === 'mono'
      ? 0.6
      : fontFamily === 'handwriting'
        ? 0.56
        : fontFamily === 'serif'
          ? 0.49
          : 0.51;
  const weightFactor = fontWeight === 'normal' ? 0.95 : 1.02;
  return Math.max(4, fontSize * charFactor * weightFactor);
}

export function wrapSolveTextLines(
  text: string,
  maxWidthNorm: number | undefined,
  fontSize: number,
  fontFamily?: SolveFontFamily,
  fontWeight?: SolveTextWeight,
  measureWidthNorm?: (sample: string) => number
): string[] {
  const rawParagraphs = (text || ' ').split('\n');
  if (!maxWidthNorm || !Number.isFinite(maxWidthNorm) || maxWidthNorm <= 0) {
    return rawParagraphs;
  }

  const charWidth = estimateSolveCharWidth(fontSize, fontFamily, fontWeight);
  const measure =
    measureWidthNorm ?? ((sample: string) => sample.length * charWidth);
  const wrapped: string[] = [];

  for (const para of rawParagraphs) {
    if (!para) {
      wrapped.push('');
      continue;
    }
    const tokens = para.split(/(\s+)/);
    let current = '';

    for (const token of tokens) {
      if (!token) continue;
      if (measure(current + token) <= maxWidthNorm) {
        current += token;
        continue;
      }

      if (/^\s+$/.test(token)) {
        if (current.trim().length > 0) {
          wrapped.push(current.trimEnd());
          current = '';
        }
        continue;
      }

      if (current.trim().length > 0) {
        wrapped.push(current.trimEnd());
        current = '';
      }

      if (measure(token) <= maxWidthNorm) {
        current = token;
      } else {
        for (const ch of token) {
          if (current.length > 0 && measure(current + ch) > maxWidthNorm) {
            wrapped.push(current);
            current = ch;
          } else {
            current += ch;
          }
        }
      }
    }

    wrapped.push(current);
  }

  return wrapped.length > 0 ? wrapped : [' '];
}

export function getTextCardRect(
  el: TextSolveElement,
  measureWidthNorm?: (sample: string) => number
): {
  x: number;
  y: number;
  width: number;
  height: number;
  padX: number;
  padY: number;
} {
  const boxStyle = el.boxStyle ?? 'plain';
  const padX = boxStyle === 'plain' ? 4 : 10;
  const padY = boxStyle === 'plain' ? 2 : 7;
  const contentWidthAvail = el.width
    ? Math.max(48, el.width - padX * 2)
    : undefined;
  const lines = wrapSolveTextLines(
    el.text || ' ',
    contentWidthAvail,
    el.fontSize,
    el.fontFamily,
    el.fontWeight,
    measureWidthNorm
  );
  const charWidth = estimateSolveCharWidth(
    el.fontSize,
    el.fontFamily,
    el.fontWeight
  );
  const measure =
    measureWidthNorm ?? ((sample: string) => sample.length * charWidth);
  const longestWidth = lines.reduce(
    (max, line) => Math.max(max, measure(line || ' ')),
    40
  );

  const measuredWidth = Math.max(40, longestWidth);
  const textWidth = contentWidthAvail
    ? Math.max(contentWidthAvail, measuredWidth)
    : measuredWidth;
  const textHeight = Math.max(
    el.fontSize * 1.25,
    lines.length * el.fontSize * 1.28
  );

  return {
    x: el.x - padX,
    y: el.y - padY,
    width: textWidth + padX * 2,
    height: textHeight + padY * 2,
    padX,
    padY,
  };
}

export function estimateTextBounds(el: TextSolveElement): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} {
  const card = getTextCardRect(el);
  return {
    x1: card.x - 2,
    y1: card.y - 2,
    x2: card.x + card.width + 2,
    y2: card.y + card.height + 2,
  };
}

export function getElementBounds(el: SolveElement): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} {
  switch (el.kind) {
    case 'pen':
    case 'highlighter': {
      if (el.points.length === 0) return { x1: 0, y1: 0, x2: 0, y2: 0 };
      let minX = el.points[0].x;
      let minY = el.points[0].y;
      let maxX = el.points[0].x;
      let maxY = el.points[0].y;
      for (const pt of el.points) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
      const pad = Math.max(6, el.strokeWidth * 0.6);
      return { x1: minX - pad, y1: minY - pad, x2: maxX + pad, y2: maxY + pad };
    }
    case 'text':
      return estimateTextBounds(el);
    case 'line':
    case 'arrow':
    case 'rect':
    case 'circle': {
      const minX = Math.min(el.x1, el.x2);
      const minY = Math.min(el.y1, el.y2);
      const maxX = Math.max(el.x1, el.x2);
      const maxY = Math.max(el.y1, el.y2);
      const pad = Math.max(6, el.strokeWidth);
      return { x1: minX - pad, y1: minY - pad, x2: maxX + pad, y2: maxY + pad };
    }
  }
}

export function hitTestSolveElement(
  elements: SolveElement[],
  point: NormPoint,
  hitRadius = 14
): SolveElement | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    const bounds = getElementBounds(el);
    if (
      point.x < bounds.x1 - hitRadius ||
      point.x > bounds.x2 + hitRadius ||
      point.y < bounds.y1 - hitRadius ||
      point.y > bounds.y2 + hitRadius
    ) {
      continue;
    }

    if (el.kind === 'pen' || el.kind === 'highlighter') {
      const tol = hitRadius + el.strokeWidth * 0.55;
      if (el.points.length === 1) {
        if (Math.hypot(point.x - el.points[0].x, point.y - el.points[0].y) <= tol) {
          return el;
        }
      }
      for (let j = 0; j < el.points.length - 1; j++) {
        const d = pointToSegmentDistance(
          point.x,
          point.y,
          el.points[j].x,
          el.points[j].y,
          el.points[j + 1].x,
          el.points[j + 1].y
        );
        if (d <= tol) return el;
      }
      continue;
    }

    if (el.kind === 'text') {
      const b = estimateTextBounds(el);
      if (
        point.x >= b.x1 - hitRadius * 0.4 &&
        point.x <= b.x2 + hitRadius * 0.4 &&
        point.y >= b.y1 - hitRadius * 0.4 &&
        point.y <= b.y2 + hitRadius * 0.4
      ) {
        return el;
      }
      continue;
    }

    if (el.kind === 'line' || el.kind === 'arrow') {
      const d = pointToSegmentDistance(
        point.x,
        point.y,
        el.x1,
        el.y1,
        el.x2,
        el.y2
      );
      if (d <= hitRadius + el.strokeWidth * 0.6) return el;
      continue;
    }

    if (el.kind === 'rect') {
      const minX = Math.min(el.x1, el.x2);
      const maxX = Math.max(el.x1, el.x2);
      const minY = Math.min(el.y1, el.y2);
      const maxY = Math.max(el.y1, el.y2);
      const tol = hitRadius + el.strokeWidth * 0.5;
      const nearEdges =
        pointToSegmentDistance(point.x, point.y, minX, minY, maxX, minY) <= tol ||
        pointToSegmentDistance(point.x, point.y, maxX, minY, maxX, maxY) <= tol ||
        pointToSegmentDistance(point.x, point.y, maxX, maxY, minX, maxY) <= tol ||
        pointToSegmentDistance(point.x, point.y, minX, maxY, minX, minY) <= tol;
      if (nearEdges) return el;
      continue;
    }

    if (el.kind === 'circle') {
      const cx = (el.x1 + el.x2) / 2;
      const cy = (el.y1 + el.y2) / 2;
      const rx = Math.max(4, Math.abs(el.x2 - el.x1) / 2);
      const ry = Math.max(4, Math.abs(el.y2 - el.y1) / 2);
      const nx = (point.x - cx) / rx;
      const ny = (point.y - cy) / ry;
      const normDist = Math.hypot(nx, ny);
      const avgRadius = (rx + ry) / 2;
      const tolNorm = (hitRadius + el.strokeWidth * 0.5) / Math.max(10, avgRadius);
      if (Math.abs(normDist - 1) <= tolNorm) return el;
    }
  }

  return null;
}

function segmentsIntersect(
  a1: NormPoint,
  a2: NormPoint,
  b1: NormPoint,
  b2: NormPoint
): boolean {
  const ccw = (p1: NormPoint, p2: NormPoint, p3: NormPoint) =>
    (p3.y - p1.y) * (p2.x - p1.x) - (p2.y - p1.y) * (p3.x - p1.x);
  const d1 = ccw(a1, a2, b1);
  const d2 = ccw(a1, a2, b2);
  const d3 = ccw(b1, b2, a1);
  const d4 = ccw(b1, b2, a2);
  return (
    ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  );
}

function segmentToSegmentDistance(
  a1: NormPoint,
  a2: NormPoint,
  b1: NormPoint,
  b2: NormPoint
): number {
  if (segmentsIntersect(a1, a2, b1, b2)) return 0;
  return Math.min(
    pointToSegmentDistance(a1.x, a1.y, b1.x, b1.y, b2.x, b2.y),
    pointToSegmentDistance(a2.x, a2.y, b1.x, b1.y, b2.x, b2.y),
    pointToSegmentDistance(b1.x, b1.y, a1.x, a1.y, a2.x, a2.y),
    pointToSegmentDistance(b2.x, b2.y, a1.x, a1.y, a2.x, a2.y)
  );
}

export function findElementsHitByEraserSegment(
  elements: SolveElement[],
  fromPt: NormPoint,
  toPt: NormPoint,
  hitRadius = 22
): string[] {
  const hitIds: string[] = [];
  const segMinX = Math.min(fromPt.x, toPt.x);
  const segMaxX = Math.max(fromPt.x, toPt.x);
  const segMinY = Math.min(fromPt.y, toPt.y);
  const segMaxY = Math.max(fromPt.y, toPt.y);

  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    const bounds = getElementBounds(el);
    if (
      segMaxX < bounds.x1 - hitRadius ||
      segMinX > bounds.x2 + hitRadius ||
      segMaxY < bounds.y1 - hitRadius ||
      segMinY > bounds.y2 + hitRadius
    ) {
      continue;
    }

    if (el.kind === 'pen' || el.kind === 'highlighter') {
      const tol = hitRadius + el.strokeWidth * 0.55;
      if (el.points.length === 1) {
        if (
          pointToSegmentDistance(
            el.points[0].x,
            el.points[0].y,
            fromPt.x,
            fromPt.y,
            toPt.x,
            toPt.y
          ) <= tol
        ) {
          hitIds.push(el.id);
        }
        continue;
      }
      for (let j = 0; j < el.points.length - 1; j++) {
        if (
          segmentToSegmentDistance(
            fromPt,
            toPt,
            el.points[j],
            el.points[j + 1]
          ) <= tol
        ) {
          hitIds.push(el.id);
          break;
        }
      }
      continue;
    }

    if (el.kind === 'text') {
      const b = estimateTextBounds(el);
      const pad = hitRadius * 0.45;
      const rx1 = b.x1 - pad;
      const ry1 = b.y1 - pad;
      const rx2 = b.x2 + pad;
      const ry2 = b.y2 + pad;
      const inside =
        (fromPt.x >= rx1 && fromPt.x <= rx2 && fromPt.y >= ry1 && fromPt.y <= ry2) ||
        (toPt.x >= rx1 && toPt.x <= rx2 && toPt.y >= ry1 && toPt.y <= ry2);
      if (
        inside ||
        segmentsIntersect(fromPt, toPt, { x: rx1, y: ry1 }, { x: rx2, y: ry2 }) ||
        segmentsIntersect(fromPt, toPt, { x: rx2, y: ry1 }, { x: rx1, y: ry2 })
      ) {
        hitIds.push(el.id);
      }
      continue;
    }

    if (el.kind === 'line' || el.kind === 'arrow') {
      const tol = hitRadius + el.strokeWidth * 0.6;
      if (
        segmentToSegmentDistance(
          fromPt,
          toPt,
          { x: el.x1, y: el.y1 },
          { x: el.x2, y: el.y2 }
        ) <= tol
      ) {
        hitIds.push(el.id);
      }
      continue;
    }

    if (el.kind === 'rect') {
      const minX = Math.min(el.x1, el.x2);
      const maxX = Math.max(el.x1, el.x2);
      const minY = Math.min(el.y1, el.y2);
      const maxY = Math.max(el.y1, el.y2);
      const tol = hitRadius + el.strokeWidth * 0.5;
      if (
        segmentToSegmentDistance(fromPt, toPt, { x: minX, y: minY }, { x: maxX, y: minY }) <= tol ||
        segmentToSegmentDistance(fromPt, toPt, { x: maxX, y: minY }, { x: maxX, y: maxY }) <= tol ||
        segmentToSegmentDistance(fromPt, toPt, { x: maxX, y: maxY }, { x: minX, y: maxY }) <= tol ||
        segmentToSegmentDistance(fromPt, toPt, { x: minX, y: maxY }, { x: minX, y: minY }) <= tol
      ) {
        hitIds.push(el.id);
      }
      continue;
    }

    if (el.kind === 'circle') {
      const cx = (el.x1 + el.x2) / 2;
      const cy = (el.y1 + el.y2) / 2;
      const rx = Math.max(4, Math.abs(el.x2 - el.x1) / 2);
      const ry = Math.max(4, Math.abs(el.y2 - el.y1) / 2);
      const avgRadius = (rx + ry) / 2;
      const tolNorm = (hitRadius + el.strokeWidth * 0.5) / Math.max(10, avgRadius);
      const dist = Math.hypot(toPt.x - fromPt.x, toPt.y - fromPt.y);
      const steps = Math.max(1, Math.min(12, Math.ceil(dist / 12)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const px = fromPt.x + (toPt.x - fromPt.x) * t;
        const py = fromPt.y + (toPt.y - fromPt.y) * t;
        const normDist = Math.hypot((px - cx) / rx, (py - cy) / ry);
        if (Math.abs(normDist - 1) <= tolNorm) {
          hitIds.push(el.id);
          break;
        }
      }
    }
  }

  return hitIds;
}

export function moveSolveElement(
  el: SolveElement,
  dx: number,
  dy: number
): SolveElement {
  switch (el.kind) {
    case 'pen':
    case 'highlighter':
      return {
        ...el,
        points: el.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      };
    case 'text':
      return {
        ...el,
        x: el.x + dx,
        y: el.y + dy,
      };
    case 'line':
    case 'arrow':
    case 'rect':
    case 'circle':
      return {
        ...el,
        x1: el.x1 + dx,
        y1: el.y1 + dy,
        x2: el.x2 + dx,
        y2: el.y2 + dy,
      };
  }
}

export function createBlankWorksheetDataUrl(
  guide: PageGuidePattern = 'lined'
): { imageDataUrl: string; width: number; height: number } {
  const width = 960;
  const height = 1358;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize worksheet canvas.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  if (guide === 'lined') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    for (let y = 96; y < height - 48; y += 38) {
      ctx.beginPath();
      ctx.moveTo(48, y);
      ctx.lineTo(width - 48, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(116, 48);
    ctx.lineTo(116, height - 48);
    ctx.stroke();
  } else if (guide === 'grid') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    const step = 32;
    for (let x = 32; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 32; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return { imageDataUrl: dataUrl, width, height };
}

function drawGuidePatternOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  guide: PageGuidePattern
): void {
  if (guide === 'none') return;
  ctx.save();
  if (guide === 'lined') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1;
    const step = Math.round(width * 0.038);
    for (let y = step * 2; y < height - step; y += step) {
      ctx.beginPath();
      ctx.moveTo(width * 0.04, y);
      ctx.lineTo(width * 0.96, y);
      ctx.stroke();
    }
  } else if (guide === 'grid') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    const step = Math.round(width * 0.032);
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export async function renderSolvedPageDataUrl(params: {
  imageDataUrl: string;
  elements: SolveElement[];
  guide?: PageGuidePattern;
  targetWidth?: number;
  compressForFirestore?: boolean;
}): Promise<string> {
  const {
    imageDataUrl,
    elements,
    guide = 'none',
    targetWidth = 1100,
    compressForFirestore = false,
  } = params;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () =>
      reject(new Error('Could not load worksheet page image for export.'));
    el.src = imageDataUrl;
  });

  const width = Math.max(720, Math.min(1400, targetWidth));
  const ratio =
    (img.naturalHeight || 1358) / Math.max(1, img.naturalWidth || width);
  const height = Math.round(width * ratio);
  const scale = width / NORM_SPACE_WIDTH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for solved PDF export.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  if (guide !== 'none') {
    drawGuidePatternOnCanvas(ctx, width, height, guide);
  }

  for (const el of elements) {
    ctx.save();
    switch (el.kind) {
      case 'pen':
      case 'highlighter': {
        if (el.points.length === 0) {
          ctx.restore();
          continue;
        }
        ctx.strokeStyle = el.color;
        ctx.globalAlpha = el.opacity;
        ctx.lineWidth = el.strokeWidth * scale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();

        if (el.points.length === 1) {
          const p = el.points[0];
          ctx.arc(
            p.x * scale,
            p.y * scale,
            (el.strokeWidth * scale) / 2,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = el.color;
          ctx.fill();
        } else {
          ctx.moveTo(el.points[0].x * scale, el.points[0].y * scale);
          for (let i = 1; i < el.points.length - 1; i++) {
            const midX = ((el.points[i].x + el.points[i + 1].x) / 2) * scale;
            const midY = ((el.points[i].y + el.points[i + 1].y) / 2) * scale;
            ctx.quadraticCurveTo(
              el.points[i].x * scale,
              el.points[i].y * scale,
              midX,
              midY
            );
          }
          const last = el.points[el.points.length - 1];
          ctx.lineTo(last.x * scale, last.y * scale);
          ctx.stroke();
        }
        break;
      }
      case 'line': {
        ctx.strokeStyle = el.color;
        ctx.lineWidth = el.strokeWidth * scale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(el.x1 * scale, el.y1 * scale);
        ctx.lineTo(el.x2 * scale, el.y2 * scale);
        ctx.stroke();
        break;
      }
      case 'arrow': {
        ctx.strokeStyle = el.color;
        ctx.fillStyle = el.color;
        ctx.lineWidth = el.strokeWidth * scale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(el.x1 * scale, el.y1 * scale);
        ctx.lineTo(el.x2 * scale, el.y2 * scale);
        ctx.stroke();

        const head = computeArrowHeadPoints(
          el.x1,
          el.y1,
          el.x2,
          el.y2,
          el.strokeWidth
        );
        ctx.beginPath();
        ctx.moveTo(el.x2 * scale, el.y2 * scale);
        ctx.lineTo(head.left.x * scale, head.left.y * scale);
        ctx.lineTo(head.right.x * scale, head.right.y * scale);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'rect': {
        ctx.strokeStyle = el.color;
        ctx.lineWidth = el.strokeWidth * scale;
        ctx.lineJoin = 'round';
        const x = Math.min(el.x1, el.x2) * scale;
        const y = Math.min(el.y1, el.y2) * scale;
        const w = Math.abs(el.x2 - el.x1) * scale;
        const h = Math.abs(el.y2 - el.y1) * scale;
        ctx.strokeRect(x, y, w, h);
        break;
      }
      case 'circle': {
        ctx.strokeStyle = el.color;
        ctx.lineWidth = el.strokeWidth * scale;
        const cx = ((el.x1 + el.x2) / 2) * scale;
        const cy = ((el.y1 + el.y2) / 2) * scale;
        const rx = Math.max(2, (Math.abs(el.x2 - el.x1) / 2) * scale);
        const ry = Math.max(2, (Math.abs(el.y2 - el.y1) / 2) * scale);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'text': {
        const boxStyle = el.boxStyle ?? 'plain';
        const padX = boxStyle === 'plain' ? 4 : 10;
        const wrapLimit = el.width
          ? Math.max(48, el.width - padX * 2)
          : Math.max(120, NORM_SPACE_WIDTH - el.x - 16);

        const pxFont = Math.max(8, el.fontSize * scale);
        const weightNum = el.fontWeight === 'normal' ? '500' : '700';
        const stylePrefix = el.fontStyle === 'italic' ? 'italic ' : '';
        ctx.font = `${stylePrefix}${weightNum} ${pxFont}px ${resolveSolveFontCss(el.fontFamily)}`;
        const measureWidthNorm = (sample: string) =>
          ctx.measureText(sample).width / Math.max(0.01, scale);

        const lines = wrapSolveTextLines(
          el.text,
          wrapLimit,
          el.fontSize,
          el.fontFamily,
          el.fontWeight,
          measureWidthNorm
        );

        if (boxStyle === 'card' || boxStyle === 'tinted') {
          const card = getTextCardRect(
            {
              ...el,
              text: lines.join('\n'),
            },
            measureWidthNorm
          );
          drawRoundedRectPath(
            ctx,
            card.x * scale,
            card.y * scale,
            card.width * scale,
            card.height * scale,
            8 * scale
          );
          if (boxStyle === 'tinted') {
            ctx.fillStyle = hexToRgba(el.color, 0.08);
            ctx.fill();
          }
          ctx.strokeStyle =
            boxStyle === 'card'
              ? 'rgba(100, 116, 139, 0.65)'
              : hexToRgba(el.color, 0.36);
          ctx.lineWidth = 1.4 * scale;
          ctx.stroke();
        }

        ctx.fillStyle = el.color;
        ctx.textBaseline = 'top';
        const lineHeight = pxFont * 1.28;
        lines.forEach((line, idx) => {
          ctx.fillText(line, el.x * scale, el.y * scale + idx * lineHeight);
        });
        break;
      }
    }
    ctx.restore();
  }

  let output = canvas.toDataURL('image/png');
  const maxLen = compressForFirestore ? 760_000 : 1_800_000;
  if (output.length > maxLen) {
    output = canvas.toDataURL('image/jpeg', compressForFirestore ? 0.8 : 0.9);
  }
  if (compressForFirestore && output.length > 820_000) {
    output = canvas.toDataURL('image/jpeg', 0.68);
  }

  canvas.width = 0;
  canvas.height = 0;
  return output;
}
