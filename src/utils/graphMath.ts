import type {
  ExaminerGraphAsymptote,
  ExaminerGraphKeyPoint,
  ExaminerGraphPoint,
  ExaminerGraphSeries,
  ExaminerGraphSpec,
} from '../types.ts';

const MAX_EXPRESSION_LEN = 120;
const MAX_RECURSION_DEPTH = 24;
const MAX_SERIES = 4;
const MAX_POINTS_PER_SERIES = 80;
const MAX_KEY_POINTS = 8;
const MAX_ASYMPTOTES = 4;
const VALID_STYLES = new Set(['solid', 'dashed', 'dotted']);
const VALID_COLORS = new Set(['blue', 'red', 'green', 'emerald', 'amber', 'slate']);

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
};

const FUNCTIONS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: (v) => Math.log10(v),
  log10: (v) => Math.log10(v),
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
};

function tokenize(raw: string): Token[] | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/\*\*/g, '^')
    .replace(/^y\s*=\s*/i, '')
    .replace(/^f\s*\(\s*x\s*\)\s*=\s*/i, '');

  if (!cleaned || cleaned.length > MAX_EXPRESSION_LEN) return null;

  const rawTokens: Token[] = [];
  let i = 0;

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < cleaned.length && /[0-9.]/.test(cleaned[i])) {
        if (cleaned[i] === '.') dotCount += 1;
        if (dotCount > 1) return null;
        numStr += cleaned[i];
        i += 1;
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) return null;
      rawTokens.push({ type: 'number', value });
      continue;
    }
    if (/[a-z]/.test(ch)) {
      let ident = '';
      while (i < cleaned.length && /[a-z0-9]/.test(cleaned[i])) {
        ident += cleaned[i];
        i += 1;
      }
      // Split common compact math like "2x" handled below; handle "xe" or unknown idents safely
      if (ident === 'x' || ident in CONSTANTS || ident in FUNCTIONS) {
        rawTokens.push({ type: 'ident', value: ident });
      } else {
        return null;
      }
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      rawTokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      rawTokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      rawTokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    return null;
  }

  // Insert implicit multiplication tokens (e.g. 2x -> 2 * x, 3(x+1) -> 3 * (x+1), x(x-1) -> x * (x-1))
  const tokens: Token[] = [];
  for (let idx = 0; idx < rawTokens.length; idx += 1) {
    const cur = rawTokens[idx];
    if (tokens.length > 0) {
      const prev = tokens[tokens.length - 1];
      const prevIsValue =
        prev.type === 'number' ||
        prev.type === 'rparen' ||
        (prev.type === 'ident' && (prev.value === 'x' || prev.value in CONSTANTS));
      const curStartsValue =
        cur.type === 'lparen' || cur.type === 'number' || cur.type === 'ident';
      if (prevIsValue && curStartsValue) {
        tokens.push({ type: 'op', value: '*' });
      }
    }
    tokens.push(cur);
  }

  return tokens.length > 0 ? tokens : null;
}

/**
 * Safely compiles a simple single-variable math expression f(x) without using eval() or Function().
 * Returns null if the expression contains unsupported syntax or functions.
 */
export function compileSafeMathExpression(
  expression: string
): ((x: number) => number) | null {
  const tokens = tokenize(expression);
  if (!tokens) return null;

  // Validate syntax once with a dry parse at x = 1
  const evaluateWithTokens = (x: number): number => {
    let pos = 0;

    const parseExpr = (depth: number): number => {
      if (depth > MAX_RECURSION_DEPTH) throw new Error('depth');
      let left = parseTerm(depth + 1);
      while (pos < tokens.length) {
        const tok = tokens[pos];
        if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
          pos += 1;
          const right = parseTerm(depth + 1);
          left = tok.value === '+' ? left + right : left - right;
        } else {
          break;
        }
      }
      return left;
    };

    const parseTerm = (depth: number): number => {
      if (depth > MAX_RECURSION_DEPTH) throw new Error('depth');
      let left = parsePower(depth + 1);
      while (pos < tokens.length) {
        const tok = tokens[pos];
        if (tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
          pos += 1;
          const right = parsePower(depth + 1);
          left = tok.value === '*' ? left * right : left / right;
        } else {
          break;
        }
      }
      return left;
    };

    const parsePower = (depth: number): number => {
      if (depth > MAX_RECURSION_DEPTH) throw new Error('depth');
      const base = parseUnary(depth + 1);
      const tok = tokens[pos];
      if (tok && tok.type === 'op' && tok.value === '^') {
        pos += 1;
        const exp = parsePower(depth + 1);
        return Math.pow(base, exp);
      }
      return base;
    };

    const parseUnary = (depth: number): number => {
      if (depth > MAX_RECURSION_DEPTH) throw new Error('depth');
      const tok = tokens[pos];
      if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        pos += 1;
        const val = parseUnary(depth + 1);
        return tok.value === '-' ? -val : val;
      }
      return parsePrimary(depth + 1);
    };

    const parsePrimary = (depth: number): number => {
      if (depth > MAX_RECURSION_DEPTH) throw new Error('depth');
      const tok = tokens[pos];
      if (!tok) throw new Error('eof');

      if (tok.type === 'number') {
        pos += 1;
        return tok.value;
      }

      if (tok.type === 'ident') {
        pos += 1;
        if (tok.value === 'x') return x;
        if (tok.value in CONSTANTS) return CONSTANTS[tok.value];
        const fn = FUNCTIONS[tok.value];
        if (fn) {
          const next = tokens[pos];
          if (!next || next.type !== 'lparen') throw new Error('fn_paren');
          pos += 1;
          const arg = parseExpr(depth + 1);
          const close = tokens[pos];
          if (!close || close.type !== 'rparen') throw new Error('rparen');
          pos += 1;
          return fn(arg);
        }
        throw new Error('ident');
      }

      if (tok.type === 'lparen') {
        pos += 1;
        const val = parseExpr(depth + 1);
        const close = tokens[pos];
        if (!close || close.type !== 'rparen') throw new Error('rparen');
        pos += 1;
        return val;
      }

      throw new Error('unexpected');
    };

    const result = parseExpr(0);
    if (pos !== tokens.length) throw new Error('trailing');
    return result;
  };

  try {
    evaluateWithTokens(1.23);
  } catch {
    return null;
  }

  return (x: number) => {
    try {
      const y = evaluateWithTokens(x);
      return Number.isFinite(y) ? y : NaN;
    } catch {
      return NaN;
    }
  };
}

/**
 * Samples a graph series into contiguous polylines, splitting segments across
 * undefined regions or sharp vertical asymptote jumps (e.g. 1/x or tan(x)).
 */
export function sampleGraphSeriesSegments(
  series: ExaminerGraphSeries,
  spec: Pick<ExaminerGraphSpec, 'xMin' | 'xMax' | 'yMin' | 'yMax'>,
  sampleCount = 140
): ExaminerGraphPoint[][] {
  const ySpan = Math.max(1e-6, spec.yMax - spec.yMin);
  const clipMargin = ySpan * 2.5;
  const maxJump = ySpan * 1.45;

  if (series.expression) {
    const fn = compileSafeMathExpression(series.expression);
    if (!fn) return [];

    const count = Math.max(24, Math.min(200, Math.round(sampleCount)));
    const segments: ExaminerGraphPoint[][] = [];
    let current: ExaminerGraphPoint[] = [];
    let prevY: number | null = null;

    for (let i = 0; i <= count; i += 1) {
      const x = spec.xMin + ((spec.xMax - spec.xMin) * i) / count;
      const y = fn(x);
      const valid =
        Number.isFinite(y) &&
        y >= spec.yMin - clipMargin &&
        y <= spec.yMax + clipMargin;

      if (!valid) {
        if (current.length >= 2) segments.push(current);
        current = [];
        prevY = null;
        continue;
      }

      if (prevY !== null && Math.abs(y - prevY) > maxJump) {
        if (current.length >= 2) segments.push(current);
        current = [];
      }

      current.push({ x, y });
      prevY = y;
    }

    if (current.length >= 2) segments.push(current);
    return segments;
  }

  if (Array.isArray(series.points) && series.points.length >= 2) {
    const clean = series.points.filter(
      (p) => Number.isFinite(p.x) && Number.isFinite(p.y)
    );
    return clean.length >= 2 ? [clean] : [];
  }

  return [];
}

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeGraphSpec(raw: unknown): ExaminerGraphSpec | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;

  const rawXMin = clampFinite(obj.xMin, -1000, 999, -5);
  const rawXMax = clampFinite(obj.xMax, rawXMin + 0.1, 1000, 5);
  const rawYMin = clampFinite(obj.yMin, -1000, 999, -5);
  const rawYMax = clampFinite(obj.yMax, rawYMin + 0.1, 1000, 5);

  const series: ExaminerGraphSeries[] = [];
  if (Array.isArray(obj.series)) {
    for (const item of obj.series) {
      if (series.length >= MAX_SERIES) break;
      if (!item || typeof item !== 'object') continue;
      const s = item as Record<string, unknown>;
      const expr =
        typeof s.expression === 'string' && s.expression.trim()
          ? s.expression.trim().slice(0, MAX_EXPRESSION_LEN)
          : undefined;
      const validExpr = expr && compileSafeMathExpression(expr) ? expr : undefined;

      const points: ExaminerGraphPoint[] = [];
      if (Array.isArray(s.points)) {
        for (const p of s.points) {
          if (points.length >= MAX_POINTS_PER_SERIES) break;
          if (!p || typeof p !== 'object') continue;
          const pt = p as Record<string, unknown>;
          const px = Number(pt.x);
          const py = Number(pt.y);
          if (Number.isFinite(px) && Number.isFinite(py)) {
            points.push({ x: px, y: py });
          }
        }
      }

      if (!validExpr && points.length < 2) continue;

      const style =
        typeof s.style === 'string' && VALID_STYLES.has(s.style)
          ? (s.style as ExaminerGraphSeries['style'])
          : 'solid';
      const color =
        typeof s.color === 'string' && VALID_COLORS.has(s.color)
          ? (s.color as ExaminerGraphSeries['color'])
          : undefined;

      series.push({
        ...(typeof s.label === 'string' && s.label.trim()
          ? { label: s.label.trim().slice(0, 48) }
          : {}),
        ...(validExpr ? { expression: validExpr } : {}),
        ...(points.length >= 2 ? { points } : {}),
        style,
        ...(color ? { color } : {}),
      });
    }
  }

  if (series.length === 0) return undefined;

  const keyPoints: ExaminerGraphKeyPoint[] = [];
  if (Array.isArray(obj.keyPoints)) {
    for (const kp of obj.keyPoints) {
      if (keyPoints.length >= MAX_KEY_POINTS) break;
      if (!kp || typeof kp !== 'object') continue;
      const k = kp as Record<string, unknown>;
      const kx = Number(k.x);
      const ky = Number(k.y);
      if (!Number.isFinite(kx) || !Number.isFinite(ky)) continue;
      const label = typeof k.label === 'string' ? k.label.trim().slice(0, 32) : '';
      if (!label) continue;
      keyPoints.push({ x: kx, y: ky, label });
    }
  }

  const asymptotes: ExaminerGraphAsymptote[] = [];
  if (Array.isArray(obj.asymptotes)) {
    for (const asym of obj.asymptotes) {
      if (asymptotes.length >= MAX_ASYMPTOTES) break;
      if (!asym || typeof asym !== 'object') continue;
      const a = asym as Record<string, unknown>;
      const axis = a.axis === 'x' || a.axis === 'y' ? a.axis : null;
      const value = Number(a.value);
      if (!axis || !Number.isFinite(value)) continue;
      asymptotes.push({
        axis,
        value,
        ...(typeof a.label === 'string' && a.label.trim()
          ? { label: a.label.trim().slice(0, 24) }
          : {}),
      });
    }
  }

  return {
    ...(typeof obj.title === 'string' && obj.title.trim()
      ? { title: obj.title.trim().slice(0, 64) }
      : {}),
    ...(typeof obj.xLabel === 'string' && obj.xLabel.trim()
      ? { xLabel: obj.xLabel.trim().slice(0, 16) }
      : {}),
    ...(typeof obj.yLabel === 'string' && obj.yLabel.trim()
      ? { yLabel: obj.yLabel.trim().slice(0, 16) }
      : {}),
    xMin: rawXMin,
    xMax: rawXMax,
    yMin: rawYMin,
    yMax: rawYMax,
    series,
    ...(keyPoints.length > 0 ? { keyPoints } : {}),
    ...(asymptotes.length > 0 ? { asymptotes } : {}),
  };
}
