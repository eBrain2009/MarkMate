import type { AnnotationTone, ExaminerAnnotation } from '../types.ts';

function toneColor(tone: AnnotationTone): {
  stroke: string;
  fill: string;
  text: string;
} {
  if (tone === 'awarded') {
    return {
      stroke: '#15803d',
      fill: 'rgba(240, 253, 244, 0.94)',
      text: '#14532d',
    };
  }
  if (tone === 'deducted') {
    return {
      stroke: '#dc2626',
      fill: 'rgba(254, 242, 242, 0.95)',
      text: '#7f1d1d',
    };
  }
  return {
    stroke: '#1d4ed8',
    fill: 'rgba(239, 246, 255, 0.94)',
    text: '#1e3a8a',
  };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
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
  return lines.slice(0, 3);
}

export async function renderExaminerAnnotatedImage(params: {
  originalImageUrl: string;
  annotations: ExaminerAnnotation[];
  scoreAwarded?: number;
  scoreTotal?: number;
  board?: string;
  paperCode?: string;
}): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not load source image for annotation rendering.'));
    el.src = params.originalImageUrl;
  });

  const width = Math.max(960, img.naturalWidth || 960);
  const ratio = (img.naturalHeight || 1358) / Math.max(1, img.naturalWidth || 960);
  const height = Math.round(width * ratio);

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

  // Subtle right-hand examiner margin guide line
  const marginX = Math.round(width * 0.72);
  ctx.save();
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.14)';
  ctx.setLineDash([5, 5]);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(marginX, 36);
  ctx.lineTo(marginX, height - 36);
  ctx.stroke();
  ctx.restore();

  // Top-right Examiner Score Stamp
  if (
    typeof params.scoreAwarded === 'number' &&
    typeof params.scoreTotal === 'number' &&
    params.scoreTotal > 0
  ) {
    const boxW = 148;
    const boxH = 56;
    const bx = width - boxW - 36;
    const by = 28;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#dc2626';
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('EXAMINER MARK', bx + 14, by + 20);

    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText(`${params.scoreAwarded} / ${params.scoreTotal}`, bx + 14, by + 44);
    ctx.restore();
  }

  // Track vertical positions of right-margin callouts to prevent label overlap
  const placedBoxes: Array<{ y1: number; y2: number }> = [];

  for (const ann of params.annotations) {
    const colors = toneColor(ann.tone);
    const px = (ann.x / 1000) * width;
    const py = (ann.y / 1000) * height;

    ctx.save();
    ctx.strokeStyle = colors.stroke;
    ctx.fillStyle = colors.stroke;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (ann.kind === 'tick') {
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(px - 14, py);
      ctx.lineTo(px - 4, py + 11);
      ctx.lineTo(px + 18, py - 14);
      ctx.stroke();
    } else if (ann.kind === 'cross') {
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(px - 11, py - 11);
      ctx.lineTo(px + 11, py + 11);
      ctx.moveTo(px + 11, py - 11);
      ctx.lineTo(px - 11, py + 11);
      ctx.stroke();
    } else if (ann.kind === 'circle') {
      const rw = ((ann.width ?? 160) / 1000) * width * 0.5;
      const rh = ((ann.height ?? 42) / 1000) * height * 0.5;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.ellipse(px, py, rw, rh, -0.04, 0, Math.PI * 2);
      ctx.stroke();
    } else if (ann.kind === 'underline') {
      const uw = ((ann.width ?? 180) / 1000) * width;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(px - uw / 2, py + 8);
      ctx.quadraticCurveTo(px, py + 14, px + uw / 2, py + 8);
      ctx.stroke();
    }

    // Mark Code badge (M1, A1, B1, 0/1)
    if (ann.markCode) {
      ctx.font = '700 14px "JetBrains Mono", monospace';
      const badgeX = ann.kind === 'circle' || ann.kind === 'underline' ? px + 92 : px + 26;
      ctx.fillStyle = colors.stroke;
      ctx.fillText(ann.markCode, Math.min(width - 90, badgeX), py + 5);
    }

    // Margin Callout Note
    const noteMaxW = Math.round(width * 0.24);
    const noteX = width - noteMaxW - 28;
    ctx.font = '500 12px "DM Sans", sans-serif';
    const lines = wrapTextLines(ctx, ann.label, noteMaxW - 20);
    const boxHeight = lines.length * 16 + 16;

    let noteY = Math.max(96, Math.min(height - boxHeight - 28, py - boxHeight / 2));
    for (const prev of placedBoxes) {
      if (noteY < prev.y2 + 8 && noteY + boxHeight > prev.y1 - 8) {
        noteY = prev.y2 + 10;
      }
    }
    noteY = Math.min(height - boxHeight - 24, noteY);
    placedBoxes.push({ y1: noteY, y2: noteY + boxHeight });

    // Connector line from stroke to margin callout
    ctx.strokeStyle = colors.stroke;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(Math.min(noteX - 6, px + 22), py);
    ctx.lineTo(noteX, noteY + boxHeight / 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Clean hairline bordered margin card
    ctx.fillStyle = colors.fill;
    ctx.strokeStyle = colors.stroke;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(noteX, noteY, noteMaxW, boxHeight, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = colors.text;
    ctx.font = '500 12px "DM Sans", sans-serif';
    lines.forEach((line, idx) => {
      ctx.fillText(line, noteX + 10, noteY + 19 + idx * 16);
    });

    ctx.restore();
  }

  let outputUrl = canvas.toDataURL('image/png');
  if (outputUrl.length > 700_000) {
    outputUrl = canvas.toDataURL('image/jpeg', 0.88);
  }
  return outputUrl;
}
