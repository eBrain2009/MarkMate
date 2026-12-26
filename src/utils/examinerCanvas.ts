import type {
  AnnotationTone,
  ExaminerAnnotation,
  ExaminerGraphSpec,
} from '../types.ts';
import { sampleGraphSeriesSegments } from './graphMath.ts';
import { cleanNoteLabel, dedupeAnnotations } from './ocrGrounding.ts';

interface InkPalette {
  stroke: string;
  secondary: string;
  wash: string;
  text: string;
}

function getInkPalette(tone: AnnotationTone): InkPalette {
  if (tone === 'awarded') {
    return {
      stroke: 'rgba(21, 128, 61, 0.90)',
      secondary: 'rgba(22, 101, 52, 0.55)',
      wash: 'rgba(255, 255, 255, 0.80)',
      text: '#14532d',
    };
  }
  if (tone === 'deducted') {
    return {
      stroke: 'rgba(200, 30, 30, 0.92)',
      secondary: 'rgba(185, 28, 28, 0.50)',
      wash: 'rgba(255, 252, 252, 0.84)',
      text: '#991b1b',
    };
  }
  return {
    stroke: 'rgba(29, 78, 216, 0.88)',
    secondary: 'rgba(30, 64, 175, 0.48)',
    wash: 'rgba(248, 251, 255, 0.84)',
    text: '#1e3a8a',
  };
}

/** Deterministic PRNG seeded by annotation metadata so ink wobble looks natural without flickering. */
export function createInkRng(seedInput: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedInput.length; i += 1) {
    h ^= seedInput.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function jitter(rng: () => number, amplitude: number): number {
  return (rng() - 0.5) * 2 * amplitude;
}

function strokeWobblySegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rng: () => number,
  wobble = 1.6
): void {
  const mx = (x0 + x1) / 2 + jitter(rng, wobble);
  const my = (y0 + y1) / 2 + jitter(rng, wobble);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(mx, my, x1, y1);
  ctx.stroke();
}

function drawHandTick(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  scale: number,
  rng: () => number
): void {
  const startX = px - 14 * scale + jitter(rng, 1.4);
  const startY = py + 1 * scale + jitter(rng, 1.4);
  const midX = px - 4 * scale + jitter(rng, 1.5);
  const midY = py + 12 * scale + jitter(rng, 1.6);
  const endX = px + 21 * scale + jitter(rng, 2.2);
  const endY = py - 16 * scale + jitter(rng, 2.0);

  // Primary confident examiner down-up sweep
  ctx.lineWidth = 3.2 * scale;
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.quadraticCurveTo(
    (startX + midX) / 2 + jitter(rng, 1.0),
    (startY + midY) / 2 + 1.5 * scale,
    midX,
    midY
  );
  ctx.quadraticCurveTo(
    (midX + endX) / 2 - 2.0 * scale + jitter(rng, 1.4),
    (midY + endY) / 2 + 2.4 * scale,
    endX,
    endY
  );
  ctx.stroke();

  // Subtle pen-nib feather stroke for organic ink texture
  ctx.save();
  ctx.globalAlpha *= 0.28;
  ctx.lineWidth = 1.4 * scale;
  ctx.beginPath();
  ctx.moveTo(startX + 1, startY + 0.6);
  ctx.lineTo(midX + 0.5, midY + 1);
  ctx.lineTo(endX - 1.5, endY + 2);
  ctx.stroke();
  ctx.restore();
}

function drawHandCross(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  scale: number,
  rng: () => number
): void {
  const r = 11.5 * scale;
  ctx.lineWidth = 3.0 * scale;
  strokeWobblySegment(
    ctx,
    px - r + jitter(rng, 1.5),
    py - r + jitter(rng, 1.5),
    px + r + jitter(rng, 1.8),
    py + r + jitter(rng, 1.8),
    rng,
    2.1 * scale
  );
  strokeWobblySegment(
    ctx,
    px + r + jitter(rng, 1.8),
    py - r + jitter(rng, 1.5),
    px - r - 1 + jitter(rng, 1.8),
    py + r + 1 + jitter(rng, 1.8),
    rng,
    2.1 * scale
  );
}

function drawHandCircleLoop(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rng: () => number,
  scale: number,
  doubleLoop = false
): void {
  const tilt = jitter(rng, 0.055);
  const startAngle = -0.35 + jitter(rng, 0.45);
  const sweep = Math.PI * (doubleLoop ? 2.28 : 2.14) + rng() * 0.14;
  const steps = 34;

  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = startAngle + t * sweep;
    // Slight inward/outward spiral offset so start & end don't snap together unnaturally
    const spiral = 1 + (t - 0.5) * 0.045;
    const wave =
      Math.sin(angle * 3 + startAngle) * 0.025 +
      jitter(rng, 0.018);
    const localX = Math.cos(angle) * rx * (spiral + wave);
    const localY = Math.sin(angle) * ry * (spiral + wave * 1.2);
    const wx = cx + localX * cosT - localY * sinT;
    const wy = cy + localX * sinT + localY * cosT;
    if (i === 0) ctx.moveTo(wx, wy);
    else ctx.lineTo(wx, wy);
  }
  ctx.lineWidth = (doubleLoop ? 2.2 : 2.7) * scale;
  ctx.stroke();
}

function drawHandUnderline(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  width: number,
  rng: () => number,
  scale: number,
  double = false
): void {
  const half = width / 2;
  const x0 = cx - half + jitter(rng, 2.5);
  const x1 = cx + half + jitter(rng, 3.0);
  const slope = jitter(rng, 3.2);
  ctx.lineWidth = 2.4 * scale;

  const segs = 4;
  ctx.beginPath();
  ctx.moveTo(x0, y + jitter(rng, 1.0));
  for (let i = 1; i <= segs; i += 1) {
    const t = i / segs;
    const tx = x0 + (x1 - x0) * t;
    const ty = y + slope * (t - 0.5) + Math.sin(t * Math.PI * 2) * 1.2 * scale + jitter(rng, 1.1);
    const prevT = (i - 0.5) / segs;
    const cpx = x0 + (x1 - x0) * prevT;
    const cpy = y + slope * (prevT - 0.5) + jitter(rng, 2.2);
    ctx.quadraticCurveTo(cpx, cpy, tx, ty);
  }
  ctx.stroke();

  if (double) {
    ctx.save();
    ctx.lineWidth = 1.9 * scale;
    strokeWobblySegment(
      ctx,
      x0 + 4 * scale,
      y + 6 * scale,
      x1 - 2 * scale,
      y + 5.5 * scale + slope * 0.5,
      rng,
      1.6 * scale
    );
    ctx.restore();
  }
}

function getHighlightFill(tone: AnnotationTone): string {
  if (tone === 'awarded') return 'rgba(110, 231, 183, 0.44)';
  if (tone === 'deducted') return 'rgba(252, 165, 165, 0.44)';
  return 'rgba(253, 224, 71, 0.52)';
}

function drawHandHighlight(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  height: number,
  tone: AnnotationTone,
  rng: () => number,
  scale: number
): void {
  const halfW = width / 2;
  const halfH = height / 2;
  const tilt = jitter(rng, 0.022);
  const skew = (2.8 + rng() * 3.5) * scale;
  const waveTop = jitter(rng, 1.8 * scale);
  const waveBottom = jitter(rng, 1.8 * scale);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = getHighlightFill(tone);

  ctx.beginPath();
  ctx.moveTo(-halfW + skew, -halfH + jitter(rng, 1.4 * scale));
  ctx.quadraticCurveTo(0, -halfH + waveTop, halfW + skew * 0.7, -halfH + jitter(rng, 1.4 * scale));
  ctx.lineTo(halfW - skew * 0.5, halfH + jitter(rng, 1.4 * scale));
  ctx.quadraticCurveTo(0, halfH + waveBottom, -halfW - skew * 0.8, halfH + jitter(rng, 1.4 * scale));
  ctx.closePath();
  ctx.fill();

  // Second lighter offset chisel-tip pass for realistic marker ink overlap
  ctx.globalAlpha = 0.36;
  ctx.beginPath();
  ctx.moveTo(-halfW + skew * 0.4, -halfH * 0.78);
  ctx.lineTo(halfW + skew * 0.3, -halfH * 0.88);
  ctx.lineTo(halfW - skew * 0.7, halfH * 0.82);
  ctx.lineTo(-halfW - skew * 0.5, halfH * 0.74);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawHandStrike(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  height: number,
  rng: () => number,
  scale: number,
  correction?: string
): void {
  const halfW = width / 2;
  const liftY = Math.min(10 * scale, height * 0.28);

  // Primary confident diagonal red-pen slash across the wrong word/equation
  ctx.save();
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.90)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.1 * scale;
  strokeWobblySegment(
    ctx,
    cx - halfW - 5 * scale + jitter(rng, 2.0),
    cy + liftY * 0.65 + jitter(rng, 2.0),
    cx + halfW + 5 * scale + jitter(rng, 2.0),
    cy - liftY * 0.75 + jitter(rng, 2.0),
    rng,
    2.4 * scale
  );

  // Secondary rushed horizontal cross-stroke matching InkStrike aesthetic
  ctx.globalAlpha = 0.82;
  ctx.lineWidth = 2.2 * scale;
  strokeWobblySegment(
    ctx,
    cx - halfW + 2 * scale + jitter(rng, 1.5),
    cy - liftY * 0.08 + jitter(rng, 1.8),
    cx + halfW - 2 * scale + jitter(rng, 1.5),
    cy + liftY * 0.14 + jitter(rng, 1.8),
    rng,
    1.8 * scale
  );
  ctx.restore();

  // Optional rushed handwritten correction scribbled directly above the slashed term
  const cleanFix = (correction || '').trim();
  if (cleanFix) {
    ctx.save();
    const fixSize = Math.round(26 * scale);
    ctx.font = `700 ${fixSize}px "Caveat", "Comic Sans MS", cursive, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    const fixX = cx + jitter(rng, 4 * scale);
    const fixY = cy - Math.max(12 * scale, height * 0.36);
    const tilt = -0.072 + jitter(rng, 0.022);

    ctx.translate(fixX, fixY);
    ctx.rotate(tilt);

    // Whisper-thin translucent paper halo so green ink stays razor-sharp over ruled lines
    ctx.lineWidth = 4.2 * scale;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.strokeText(cleanFix, 0, 0);

    ctx.fillStyle = '#15803d';
    ctx.fillText(cleanFix, 0, 0);
    ctx.restore();
  }
}

function drawHandLeaderArrow(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  rng: () => number,
  scale: number
): void {
  const cpx = (fromX + toX) / 2 + jitter(rng, 6);
  const cpy = Math.min(fromY, toY) - 10 * scale + jitter(rng, 8);

  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  ctx.quadraticCurveTo(cpx, cpy, toX, toY);
  ctx.stroke();

  // Tiny open hand-drawn arrowhead pointing into the marked step
  const tangentX = toX - cpx;
  const tangentY = toY - cpy;
  const angle = Math.atan2(tangentY, tangentX);
  const headLen = 6.5 * scale;
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(
    toX - headLen * Math.cos(angle - 0.5),
    toY - headLen * Math.sin(angle - 0.5)
  );
  ctx.moveTo(toX, toY);
  ctx.lineTo(
    toX - headLen * Math.cos(angle + 0.5),
    toY - headLen * Math.sin(angle + 0.5)
  );
  ctx.stroke();
}

export function getSeriesStroke(color?: string, index = 0): string {
  switch (color) {
    case 'blue':
      return '#1d4ed8';
    case 'green':
    case 'emerald':
      return '#15803d';
    case 'amber':
      return '#b45309';
    case 'slate':
      return '#334155';
    case 'red':
      return '#dc2626';
    default: {
      const cycle = ['#dc2626', '#15803d', '#1d4ed8', '#b45309'];
      return cycle[index % cycle.length];
    }
  }
}

function formatTickValue(value: number): string {
  const rounded = Math.abs(value) < 1e-6 ? 0 : value;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-3) {
    return String(Math.round(rounded));
  }
  return Number(rounded.toFixed(1)).toString();
}

function drawExaminerGraph(
  ctx: CanvasRenderingContext2D,
  spec: ExaminerGraphSpec,
  anchorX: number,
  anchorY: number,
  desiredW: number,
  desiredH: number,
  pageWidth: number,
  pageHeight: number,
  maxRightX: number,
  scale: number,
  rng: () => number
): { left: number; top: number; right: number; bottom: number } {
  const cardW = Math.min(
    Math.max(220 * scale, desiredW),
    Math.max(220 * scale, maxRightX - 24 * scale),
    pageWidth * 0.44
  );
  const hasLegend = spec.series.some((s) => Boolean(s.label && s.label.trim()));
  const titleH = spec.title ? 26 * scale : 10 * scale;
  const legendH = hasLegend ? 20 * scale : 6 * scale;
  const cardH = Math.min(
    Math.max(170 * scale, desiredH),
    pageHeight * 0.36
  );

  const left = Math.max(
    18 * scale,
    Math.min(maxRightX - cardW, anchorX - cardW * 0.5)
  );
  const top = Math.max(
    54 * scale,
    Math.min(pageHeight - cardH - 22 * scale, anchorY - cardH * 0.5)
  );
  const right = left + cardW;
  const bottom = top + cardH;

  const padLeft = 36 * scale;
  const padRight = 22 * scale;
  const padTop = titleH + 14 * scale;
  const padBottom = 26 * scale + legendH;
  const plotLeft = left + padLeft;
  const plotRight = right - padRight;
  const plotTop = top + padTop;
  const plotBottom = bottom - padBottom;
  const plotW = Math.max(80 * scale, plotRight - plotLeft);
  const plotH = Math.max(70 * scale, plotBottom - plotTop);

  const xSpan = Math.max(1e-6, spec.xMax - spec.xMin);
  const ySpan = Math.max(1e-6, spec.yMax - spec.yMin);
  const mapX = (x: number) => plotLeft + ((x - spec.xMin) / xSpan) * plotW;
  const mapY = (y: number) => plotBottom - ((y - spec.yMin) / ySpan) * plotH;

  ctx.save();
  // Clean off-white graph card so curves read clearly even over faint printed lines
  ctx.fillStyle = 'rgba(255, 253, 248, 0.96)';
  ctx.strokeStyle = 'rgba(185, 28, 28, 0.32)';
  ctx.lineWidth = 1.4 * scale;
  ctx.shadowColor = 'rgba(15, 23, 42, 0.1)';
  ctx.shadowBlur = 10 * scale;
  ctx.shadowOffsetY = 2 * scale;
  ctx.beginPath();
  ctx.roundRect(left, top, cardW, cardH, 10 * scale);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.stroke();

  // Subtle corner tape / title header
  if (spec.title) {
    ctx.fillStyle = '#991b1b';
    ctx.font = `700 ${Math.round(15 * scale)}px "Caveat", "Inter", cursive, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.title, left + 12 * scale, top + 14 * scale, cardW - 24 * scale);
  }

  // Light 4x4 grid inside the plot box
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.18)';
  ctx.lineWidth = 0.9 * scale;
  const gridSteps = 4;
  for (let i = 0; i <= gridSteps; i++) {
    const gx = plotLeft + (plotW * i) / gridSteps;
    const gy = plotTop + (plotH * i) / gridSteps;
    ctx.beginPath();
    ctx.moveTo(gx, plotTop);
    ctx.lineTo(gx, plotBottom);
    ctx.moveTo(plotLeft, gy);
    ctx.lineTo(plotRight, gy);
    ctx.stroke();
  }

  // Axis coordinates (use x=0 / y=0 when inside bounds, else plot edge)
  const yAxisX =
    spec.xMin <= 0 && spec.xMax >= 0 ? mapX(0) : plotLeft;
  const xAxisY =
    spec.yMin <= 0 && spec.yMax >= 0 ? mapY(0) : plotBottom;

  // Hand-drawn axes with arrows
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.6 * scale;
  strokeWobblySegment(ctx, plotLeft - 4 * scale, xAxisY, plotRight + 8 * scale, xAxisY, rng, 0.7 * scale);
  strokeWobblySegment(ctx, yAxisX, plotBottom + 4 * scale, yAxisX, plotTop - 8 * scale, rng, 0.7 * scale);
  ctx.beginPath();
  ctx.moveTo(plotRight + 8 * scale, xAxisY);
  ctx.lineTo(plotRight + 2 * scale, xAxisY - 3.5 * scale);
  ctx.moveTo(plotRight + 8 * scale, xAxisY);
  ctx.lineTo(plotRight + 2 * scale, xAxisY + 3.5 * scale);
  ctx.moveTo(yAxisX, plotTop - 8 * scale);
  ctx.lineTo(yAxisX - 3.5 * scale, plotTop - 2 * scale);
  ctx.moveTo(yAxisX, plotTop - 8 * scale);
  ctx.lineTo(yAxisX + 3.5 * scale, plotTop - 2 * scale);
  ctx.stroke();

  // Numeric tick labels at min/max with subtle paper backing for readability over curves
  const drawBackedText = (
    text: string,
    x: number,
    y: number,
    align: CanvasTextAlign,
    baseline: CanvasTextBaseline
  ) => {
    const tw = ctx.measureText(text).width;
    const th = 10 * scale;
    const bx =
      align === 'center' ? x - tw / 2 - 2 * scale : align === 'right' ? x - tw - 2 * scale : x - 2 * scale;
    const by =
      baseline === 'middle' ? y - th / 2 - 1 * scale : baseline === 'bottom' ? y - th - 1 * scale : y - 1 * scale;
    ctx.fillStyle = 'rgba(255, 253, 248, 0.92)';
    ctx.fillRect(bx, by, tw + 4 * scale, th + 2 * scale);
    ctx.fillStyle = '#475569';
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillText(text, x, y);
  };

  ctx.font = `600 ${Math.round(9.5 * scale)}px "JetBrains Mono", monospace`;
  const tickY = Math.min(plotBottom + 4 * scale, xAxisY + 5 * scale);
  drawBackedText(formatTickValue(spec.xMin), plotLeft + 2 * scale, tickY, 'left', 'top');
  drawBackedText(formatTickValue(spec.xMax), plotRight - 2 * scale, tickY, 'right', 'top');
  drawBackedText(formatTickValue(spec.yMax), plotLeft - 5 * scale, plotTop, 'right', 'middle');
  drawBackedText(formatTickValue(spec.yMin), plotLeft - 5 * scale, plotBottom, 'right', 'middle');

  // Axis names
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${Math.round(11 * scale)}px "Caveat", "Inter", cursive, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(spec.xLabel || 'x', plotRight + 10 * scale, xAxisY);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(spec.yLabel || 'y', yAxisX, plotTop - 9 * scale);

  // Clip plot contents (asymptotes & curves) to plot box
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotLeft - 2 * scale, plotTop - 2 * scale, plotW + 4 * scale, plotH + 4 * scale);
  ctx.clip();

  // Dashed asymptotes
  for (const asym of spec.asymptotes ?? []) {
    ctx.save();
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.78)';
    ctx.lineWidth = 1.2 * scale;
    ctx.setLineDash([4 * scale, 4 * scale]);
    ctx.beginPath();
    if (asym.axis === 'x') {
      const ax = mapX(asym.value);
      ctx.moveTo(ax, plotTop);
      ctx.lineTo(ax, plotBottom);
      ctx.stroke();
      if (asym.label) {
        ctx.setLineDash([]);
        ctx.fillStyle = '#475569';
        ctx.font = `600 ${Math.round(9 * scale)}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(asym.label, ax + 3 * scale, plotTop + 3 * scale);
      }
    } else {
      const ay = mapY(asym.value);
      ctx.moveTo(plotLeft, ay);
      ctx.lineTo(plotRight, ay);
      ctx.stroke();
      if (asym.label) {
        ctx.setLineDash([]);
        ctx.fillStyle = '#475569';
        ctx.font = `600 ${Math.round(9 * scale)}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(asym.label, plotRight - 3 * scale, ay - 2 * scale);
      }
    }
    ctx.restore();
  }

  // Curves (safe math parser — zero eval)
  spec.series.forEach((series, idx) => {
    const stroke = getSeriesStroke(series.color, idx);
    const segments = sampleGraphSeriesSegments(series, spec);
    if (segments.length === 0) return;

    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = (series.style === 'dashed' ? 1.9 : 2.3) * scale;
    if (series.style === 'dashed') {
      ctx.setLineDash([6 * scale, 4 * scale]);
    } else if (series.style === 'dotted') {
      ctx.setLineDash([2 * scale, 4 * scale]);
    }

    for (const seg of segments) {
      if (seg.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(mapX(seg[0].x), mapY(seg[0].y));
      for (let i = 1; i < seg.length; i++) {
        ctx.lineTo(mapX(seg[i].x), mapY(seg[i].y));
      }
      ctx.stroke();
    }
    ctx.restore();
  });

  ctx.restore(); // unclip

  // Labeled key points (roots, turning points, intercepts)
  for (const kp of spec.keyPoints ?? []) {
    if (
      kp.x < spec.xMin ||
      kp.x > spec.xMax ||
      kp.y < spec.yMin ||
      kp.y > spec.yMax
    ) {
      continue;
    }
    const kx = mapX(kp.x);
    const ky = mapY(kp.y);
    ctx.save();
    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#fffdf8';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.arc(kx, ky, 3.6 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (kp.label) {
      ctx.font = `600 ${Math.round(9.5 * scale)}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(kp.label).width;
      const lx = kx + tw + 10 * scale > plotRight ? kx - tw - 6 * scale : kx + 6 * scale;
      const ly = ky < plotTop + 14 * scale ? ky + 10 * scale : ky - 8 * scale;
      ctx.fillStyle = 'rgba(255, 253, 248, 0.92)';
      ctx.fillRect(lx - 2 * scale, ly - 6 * scale, tw + 4 * scale, 12 * scale);
      ctx.fillStyle = '#991b1b';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(kp.label, lx, ly);
    }
    ctx.restore();
  }

  // Bottom series legend
  if (hasLegend) {
    let curX = left + 12 * scale;
    const ly = bottom - 12 * scale;
    ctx.font = `600 ${Math.round(9.5 * scale)}px "Inter", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    spec.series.forEach((series, idx) => {
      if (!series.label) return;
      const stroke = getSeriesStroke(series.color, idx);
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.2 * scale;
      if (series.style === 'dashed') ctx.setLineDash([4 * scale, 3 * scale]);
      ctx.beginPath();
      ctx.moveTo(curX, ly);
      ctx.lineTo(curX + 14 * scale, ly);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#334155';
      const label = series.label.slice(0, 20);
      ctx.fillText(label, curX + 18 * scale, ly);
      curX += ctx.measureText(label).width + 30 * scale;
    });
  }

  ctx.restore();
  return { left, top, right, bottom };
}

function wrapNoteLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);

  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    const tail = kept[maxLines - 1];
    kept[maxLines - 1] = tail.length > 3 ? `${tail.replace(/[.,;:\s]+$/, '')}…` : tail;
    return kept;
  }
  return lines;
}

export interface MarginSlotRequest {
  id: string;
  desiredY: number;
  height: number;
}

export interface PlacedMarginSlot {
  id: string;
  y: number;
  height: number;
}

/**
 * Pure non-overlapping vertical layout solver for right-margin handwritten examiner notes.
 * Keeps every note inside [minY, maxY] while staying as close as possible to its anchored line.
 */
export function planMarginNoteSlots(
  items: MarginSlotRequest[],
  options: { minY: number; maxY: number; gap?: number }
): Map<string, PlacedMarginSlot> {
  const gap = options.gap ?? 10;
  const sorted = [...items].sort((a, b) => a.desiredY - b.desiredY);
  const placed: PlacedMarginSlot[] = [];

  for (const item of sorted) {
    const clampedTop = Math.max(
      options.minY,
      Math.min(options.maxY - item.height, item.desiredY - item.height / 2)
    );
    let y = clampedTop;
    if (placed.length > 0) {
      const prev = placed[placed.length - 1];
      if (y < prev.y + prev.height + gap) {
        y = prev.y + prev.height + gap;
      }
    }
    placed.push({ id: item.id, y, height: item.height });
  }

  // Push back upward from bottom boundary if the last notes overflowed the page
  for (let i = placed.length - 1; i >= 0; i -= 1) {
    const cur = placed[i];
    const limit =
      i === placed.length - 1
        ? options.maxY
        : placed[i + 1].y - gap;
    if (cur.y + cur.height > limit) {
      cur.y = Math.max(options.minY, limit - cur.height);
    }
  }

  const map = new Map<string, PlacedMarginSlot>();
  for (const slot of placed) {
    map.set(slot.id, slot);
  }
  return map;
}

async function waitForHandwritingFont(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      document.fonts.load('600 24px "Caveat"'),
      new Promise((resolve) => window.setTimeout(resolve, 650)),
    ]);
  } catch {
    // Gracefully fall back to cursive/sans font stack
  }
}

export async function renderExaminerAnnotatedImage(params: {
  originalImageUrl: string;
  annotations: ExaminerAnnotation[];
  scoreAwarded?: number;
  scoreTotal?: number;
  board?: string;
  paperCode?: string;
}): Promise<string> {
  const [img] = await Promise.all([
    new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      if (
        !params.originalImageUrl.startsWith('data:') &&
        !params.originalImageUrl.startsWith('blob:')
      ) {
        el.crossOrigin = 'anonymous';
      }
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('Could not load source image for annotation rendering.'));
      el.src = params.originalImageUrl;
    }),
    waitForHandwritingFont(),
  ]);

  const width = Math.max(960, img.naturalWidth || 960);
  const ratio = (img.naturalHeight || 1358) / Math.max(1, img.naturalWidth || 960);
  const height = Math.round(width * ratio);
  const scale = Math.max(0.95, Math.min(1.6, width / 1000));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const renderAnnotations = dedupeAnnotations(params.annotations);

  const noteFontSize = Math.round(19 * scale);
  const noteLineHeight = Math.round(21 * scale);
  const noteFont = `600 ${noteFontSize}px "Caveat", "Comic Sans MS", cursive, sans-serif`;
  const codeFont = `700 ${Math.round(21 * scale)}px "Caveat", "JetBrains Mono", cursive, monospace`;

  // Keep right margin lane strictly LEFT of typical "DO NOT WRITE IN THIS AREA" vertical strip
  const marginPadRight = Math.round(Math.max(40 * scale, width * 0.048));
  const noteMaxW = Math.round(width * 0.232);
  const noteLaneX = width - noteMaxW - marginPadRight;

  // Ultra-subtle faint examiner margin tick rule (looks like a clean scanned script)
  ctx.save();
  ctx.strokeStyle = 'rgba(185, 28, 28, 0.09)';
  ctx.lineWidth = 1.1 * scale;
  ctx.beginPath();
  ctx.moveTo(noteLaneX - 10 * scale, 26 * scale);
  ctx.lineTo(noteLaneX - 10 * scale, height - 26 * scale);
  ctx.stroke();
  ctx.restore();

  // Slightly tilted hand-drawn Top-Right Examiner Score Stamp (inset from PMT corner)
  if (
    typeof params.scoreAwarded === 'number' &&
    typeof params.scoreTotal === 'number' &&
    params.scoreTotal > 0
  ) {
    const stampW = Math.round(126 * scale);
    const stampH = Math.round(58 * scale);
    const bx = width - stampW - marginPadRight;
    const by = Math.round(20 * scale);
    const stampRng = createInkRng(
      `stamp-${params.paperCode ?? ''}-${params.scoreAwarded}-${params.scoreTotal}`
    );

    ctx.save();
    ctx.translate(bx + stampW / 2, by + stampH / 2);
    ctx.rotate(-0.042 + jitter(stampRng, 0.014));
    ctx.fillStyle = 'rgba(255, 252, 252, 0.90)';
    ctx.beginPath();
    ctx.roundRect(-stampW / 2, -stampH / 2, stampW, stampH, 6 * scale);
    ctx.fill();

    // Hand-drawn double red border loop
    ctx.strokeStyle = 'rgba(200, 30, 30, 0.88)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawHandCircleLoop(
      ctx,
      0,
      0,
      stampW * 0.51,
      stampH * 0.51,
      stampRng,
      scale,
      false
    );

    ctx.fillStyle = 'rgba(185, 28, 28, 0.88)';
    ctx.font = `700 ${Math.round(10 * scale)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText('TOTAL', 0, -Math.round(11 * scale));

    ctx.font = `700 ${Math.round(31 * scale)}px "Caveat", "JetBrains Mono", cursive, monospace`;
    ctx.fillText(
      `${params.scoreAwarded} / ${params.scoreTotal}`,
      0,
      Math.round(18 * scale)
    );
    ctx.restore();
  }

  // First pass: keep ONLY crisp, non-redundant margin notes (prefer explicit 'note' items; never stack filler cards)
  const preparedNotes: Array<{
    ann: ExaminerAnnotation;
    displayText: string;
    lines: string[];
    height: number;
    anchorX: number;
    anchorY: number;
  }> = [];

  const FILLER_LABEL_RE =
    /^(\d+\s*\/\s*\d+|[mabcf][0-9]|ft|wrong option|incorrect choice(\s+[a-d])?|correct option(\s+[a-d])?|correct choice(\s+[a-d])?|wrong answer|correct answer)$/i;

  const explicitNotes = renderAnnotations.filter((a) => a.kind === 'note');
  const noteCandidates = [
    ...explicitNotes,
    ...renderAnnotations.filter((a) => {
      if (a.kind === 'note' || a.kind === 'stamp' || a.kind === 'graph') return false;
      const cleaned = cleanNoteLabel(a.label, a.markCode);
      if (!cleaned || FILLER_LABEL_RE.test(cleaned)) return false;
      if (
        a.kind === 'strike' &&
        a.correction &&
        cleaned.toLowerCase() === a.correction.trim().toLowerCase()
      ) {
        return false;
      }
      // Skip if an explicit note already covers this vertical band with the same tone
      const aY = (a.y / 1000) * height;
      const coveredByNote = explicitNotes.some(
        (n) => n.tone === a.tone && Math.abs((n.y / 1000) * height - aY) <= height * 0.095
      );
      return !coveredByNote;
    }),
  ];

  ctx.save();
  ctx.font = noteFont;
  for (const ann of noteCandidates) {
    const cleaned = cleanNoteLabel(ann.label, ann.markCode);
    if (!cleaned) continue;
    const displayText =
      ann.kind === 'note' && ann.markCode && !cleaned.toLowerCase().startsWith(ann.markCode.toLowerCase())
        ? `${ann.markCode}: ${cleaned}`
        : cleaned;

    const lines = wrapNoteLines(ctx, displayText, noteMaxW - 22 * scale, 4);
    if (lines.length === 0) continue;

    const anchorX = (ann.x / 1000) * width;
    const anchorY = (ann.y / 1000) * height;
    const cardH = lines.length * noteLineHeight + Math.round(12 * scale);
    preparedNotes.push({
      ann,
      displayText,
      lines,
      height: cardH,
      anchorX,
      anchorY,
    });
  }
  ctx.restore();

  const hasTopStamp =
    typeof params.scoreAwarded === 'number' &&
    typeof params.scoreTotal === 'number' &&
    params.scoreTotal > 0;
  const slotMap = planMarginNoteSlots(
    preparedNotes.map((n) => ({
      id: n.ann.id,
      desiredY: n.anchorY,
      height: n.height,
    })),
    {
      minY: hasTopStamp ? Math.round(98 * scale) : Math.round(32 * scale),
      maxY: height - Math.round(32 * scale),
      gap: Math.round(12 * scale),
    }
  );

  const stampBounds: Array<{ left: number; right: number; top: number; bottom: number }> = [];
  const graphBounds = new Map<
    string,
    { left: number; top: number; right: number; bottom: number }
  >();

  // Pass 1.5: render translucent marker highlights underneath all ink marks
  for (const ann of renderAnnotations) {
    if (ann.kind !== 'highlight') continue;
    const rng = createInkRng(`${ann.id}:highlight:${ann.x}:${ann.y}`);
    const px = (ann.x / 1000) * width;
    const py = (ann.y / 1000) * height;
    const hw = Math.max(44 * scale, ((ann.width ?? 190) / 1000) * width);
    const hh = Math.max(24 * scale, ((ann.height ?? 34) / 1000) * height);
    drawHandHighlight(ctx, px, py, hw, hh, ann.tone, rng, scale);
  }

  // Second pass: render primary hand-drawn marks & plotted graphs directly on the paper
  for (const ann of renderAnnotations) {
    const palette = getInkPalette(ann.tone);
    const rng = createInkRng(`${ann.id}:${ann.kind}:${ann.x}:${ann.y}`);
    const px = (ann.x / 1000) * width;
    const py = (ann.y / 1000) * height;

    ctx.save();
    ctx.strokeStyle = palette.stroke;
    ctx.fillStyle = palette.stroke;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (ann.kind === 'tick') {
      drawHandTick(ctx, px, py, scale, rng);
    } else if (ann.kind === 'cross') {
      drawHandCross(ctx, px, py, scale, rng);
    } else if (ann.kind === 'circle') {
      const rw = Math.max(24 * scale, ((ann.width ?? 160) / 1000) * width * 0.52);
      const rh = Math.max(17 * scale, ((ann.height ?? 42) / 1000) * height * 0.56);
      drawHandCircleLoop(ctx, px, py, rw, rh, rng, scale, true);
    } else if (ann.kind === 'strike') {
      const sw = Math.max(38 * scale, ((ann.width ?? 120) / 1000) * width);
      const sh = Math.max(24 * scale, ((ann.height ?? 34) / 1000) * height);
      drawHandStrike(ctx, px, py, sw, sh, rng, scale, ann.correction);
    } else if (ann.kind === 'underline') {
      const uw = Math.max(36 * scale, ((ann.width ?? 180) / 1000) * width);
      drawHandUnderline(
        ctx,
        px,
        py + 5 * scale,
        uw,
        rng,
        scale,
        ann.tone === 'awarded' && Boolean(ann.markCode)
      );
    } else if (ann.kind === 'stamp') {
      const stampText = (ann.markCode || ann.label || '').slice(0, 12);
      ctx.font = `700 ${Math.round(24 * scale)}px "Caveat", "JetBrains Mono", cursive, monospace`;
      const textW = Math.max(40 * scale, ctx.measureText(stampText).width + 22 * scale);
      const sx = Math.min(noteLaneX - textW * 0.65, Math.max(textW * 0.65, px));
      ctx.save();
      ctx.translate(sx, py);
      ctx.rotate(jitter(rng, 0.055));
      ctx.fillStyle = palette.wash;
      ctx.beginPath();
      ctx.ellipse(0, 0, textW / 2, 18 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      drawHandCircleLoop(ctx, 0, 0, textW / 2, 18 * scale, rng, scale, false);
      ctx.fillStyle = palette.stroke;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stampText, 0, 1 * scale);
      ctx.restore();
      stampBounds.push({
        left: sx - textW / 2 - 8 * scale,
        right: sx + textW / 2 + 8 * scale,
        top: py - 22 * scale,
        bottom: py + 22 * scale,
      });
    } else if (ann.kind === 'graph' && ann.graphSpec) {
      const gw = ((ann.width ?? 340) / 1000) * width;
      const gh = ((ann.height ?? 215) / 1000) * height;
      const rect = drawExaminerGraph(
        ctx,
        ann.graphSpec,
        px,
        py,
        gw,
        gh,
        width,
        height,
        noteLaneX - 18 * scale,
        scale,
        rng
      );
      graphBounds.set(ann.id, rect);
    }

    // Inline hand-written mark code (M1, A1, B1, A0, 0/1) right next to the mark
    if (ann.markCode && ann.kind !== 'stamp' && ann.kind !== 'graph') {
      ctx.save();
      ctx.font = codeFont;
      ctx.fillStyle = palette.stroke;
      ctx.textBaseline = 'middle';
      const codeOffset =
        ann.kind === 'circle'
          ? Math.max(28 * scale, ((ann.width ?? 160) / 1000) * width * 0.52) + 10 * scale
          : ann.kind === 'strike'
            ? Math.max(22 * scale, ((ann.width ?? 120) / 1000) * width * 0.5) + 12 * scale
            : ann.kind === 'highlight'
              ? Math.max(26 * scale, ((ann.width ?? 190) / 1000) * width * 0.5) + 10 * scale
              : ann.kind === 'underline'
                ? Math.max(26 * scale, ((ann.width ?? 180) / 1000) * width * 0.5) + 8 * scale
                : ann.kind === 'note'
                  ? 0
                  : 25 * scale;
      if (ann.kind !== 'note') {
        const badgeX = Math.min(noteLaneX - 42 * scale, px + codeOffset);
        ctx.translate(badgeX, py + jitter(rng, 1.5));
        ctx.rotate(jitter(rng, 0.045));
        ctx.fillText(ann.markCode, 0, 0);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  // Third pass: draw natural handwritten examiner margin notes + curved leader arrows
  for (const item of preparedNotes) {
    const slot = slotMap.get(item.ann.id);
    if (!slot) continue;
    const palette = getInkPalette(item.ann.tone);
    const rng = createInkRng(`note-${item.ann.id}-${item.ann.label.slice(0, 16)}`);
    const noteY = slot.y;
    const noteCenterY = noteY + slot.height / 2;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Delicate hand-curved leader arrow stopping cleanly outside the mark code (never crossing text)
    ctx.save();
    ctx.font = codeFont;
    const codeW =
      item.ann.markCode && item.ann.kind !== 'note' && item.ann.kind !== 'stamp'
        ? ctx.measureText(item.ann.markCode).width + 12 * scale
        : 0;
    ctx.restore();

    const graphRect = graphBounds.get(item.ann.id);
    const baseRightX = graphRect
      ? graphRect.right
      : item.ann.kind === 'circle'
        ? item.anchorX + Math.max(24 * scale, ((item.ann.width ?? 160) / 1000) * width * 0.52) + 10 * scale + codeW
        : item.ann.kind === 'strike'
          ? item.anchorX + Math.max(22 * scale, ((item.ann.width ?? 120) / 1000) * width * 0.5) + 12 * scale + codeW
          : item.ann.kind === 'highlight'
            ? item.anchorX + Math.max(26 * scale, ((item.ann.width ?? 190) / 1000) * width * 0.5) + 10 * scale + codeW
            : item.ann.kind === 'underline'
              ? item.anchorX + Math.max(28 * scale, ((item.ann.width ?? 180) / 1000) * width * 0.5) + 8 * scale + codeW
              : item.ann.kind === 'stamp'
                ? item.anchorX + 36 * scale
                : item.ann.kind === 'note'
                  ? item.anchorX
                  : item.anchorX + 25 * scale + codeW;

    const arrowTargetX = Math.min(noteLaneX - 22 * scale, baseRightX + 8 * scale);
    const arrowSpanX = noteLaneX - 8 * scale - arrowTargetX;
    const hitsStamp = stampBounds.some(
      (b) =>
        Math.min(noteCenterY, item.anchorY) <= b.bottom &&
        Math.max(noteCenterY, item.anchorY) >= b.top &&
        arrowTargetX <= b.right &&
        noteLaneX - 8 * scale >= b.left
    );
    const tooLongSpan = arrowSpanX > width * 0.32 || arrowSpanX < 16 * scale;
    const shouldDrawArrow =
      item.ann.kind !== 'note' &&
      !hitsStamp &&
      !tooLongSpan &&
      Math.abs(noteCenterY - item.anchorY) > 16 * scale &&
      arrowTargetX < noteLaneX - 18 * scale &&
      arrowTargetX > (graphRect ? graphRect.right - 2 : item.anchorX + 10 * scale);

    if (shouldDrawArrow) {
      ctx.save();
      ctx.strokeStyle = palette.secondary;
      ctx.lineWidth = 1.15 * scale;
      drawHandLeaderArrow(
        ctx,
        noteLaneX - 8 * scale,
        noteCenterY,
        arrowTargetX,
        item.anchorY,
        rng,
        scale
      );
      ctx.restore();
    }

    // Soft opaque-enough paper-safe backing so handwritten notes remain legible over borders/rules
    ctx.save();
    const tilt = jitter(rng, 0.008);
    ctx.translate(noteLaneX + noteMaxW / 2, noteCenterY);
    ctx.rotate(tilt);

    ctx.fillStyle =
      item.ann.tone === 'deducted'
        ? 'rgba(255, 250, 250, 0.94)'
        : item.ann.tone === 'awarded'
          ? 'rgba(248, 254, 250, 0.94)'
          : 'rgba(250, 252, 255, 0.94)';
    ctx.beginPath();
    ctx.roundRect(
      -noteMaxW / 2,
      -slot.height / 2,
      noteMaxW,
      slot.height,
      4 * scale
    );
    ctx.fill();

    // Clean handwritten left accent bracket
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 2.4 * scale;
    strokeWobblySegment(
      ctx,
      -noteMaxW / 2 + 2 * scale,
      -slot.height / 2 + 5 * scale,
      -noteMaxW / 2 + 2 * scale,
      slot.height / 2 - 5 * scale,
      rng,
      0.8 * scale
    );

    ctx.fillStyle = palette.text;
    ctx.font = noteFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const textStartX = -noteMaxW / 2 + 11 * scale;
    const textStartY = -slot.height / 2 + 5 * scale;
    const lineMaxDrawW = noteMaxW - 18 * scale;

    item.lines.forEach((line, idx) => {
      ctx.fillText(line, textStartX, textStartY + idx * noteLineHeight, lineMaxDrawW);
    });
    ctx.restore();

    ctx.restore();
  }

  let outputUrl = canvas.toDataURL('image/png');
  if (outputUrl.length > 720_000) {
    outputUrl = canvas.toDataURL('image/jpeg', 0.89);
  }
  return outputUrl;
}
