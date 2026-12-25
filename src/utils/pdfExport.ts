import { PDFDocument, StandardFonts, rgb, type PDFPage } from 'pdf-lib';
import type {
  ExaminerAnnotation,
  PaperComment,
  PaperPage,
  PastPaper,
} from '../types.ts';

export type PdfExportScope = 'all' | 'checked' | 'current';

export interface PdfExportOptions {
  scope?: PdfExportScope;
  currentPageNumber?: number;
  includeAnnotationsOverlay?: boolean;
  includeCoverSummary?: boolean;
  includeCorrectionsLog?: boolean;
  includeMarkScheme?: boolean;
  includeComments?: boolean;
  includeFooter?: boolean;
  studentName?: string;
}

export interface PdfExportProgress {
  stage: string;
  current: number;
  total: number;
}

export interface PaperTotals {
  awarded: number;
  total: number;
  checkedPages: number;
  totalPages: number;
}

export interface CorrectionCounts {
  awarded: number;
  deducted: number;
  guidance: number;
  total: number;
}

export interface GradeBandInfo {
  grade: string;
  label: string;
  color: { r: number; g: number; b: number };
}

export function toWinAnsiSafeText(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/\u2192/g, '->')
    .replace(/\u2713/g, '[OK]')
    .replace(/\u2717/g, '[X]')
    .replace(/\u00D7/g, 'x')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isPageEvaluated(page: PaperPage): boolean {
  return (
    (typeof page.pageScoreAwarded === 'number' &&
      typeof page.pageScoreTotal === 'number') ||
    page.annotations.length > 0 ||
    page.criteria.length > 0 ||
    Boolean(page.annotatedImageUrl)
  );
}

export function computePaperTotals(paper: PastPaper): PaperTotals {
  let awarded = 0;
  let total = 0;
  let checkedPages = 0;

  for (const page of paper.pages) {
    if (isPageEvaluated(page)) {
      checkedPages += 1;
    }
    if (typeof page.pageScoreAwarded === 'number') {
      awarded += Math.max(0, Math.round(page.pageScoreAwarded));
    }
    if (typeof page.pageScoreTotal === 'number') {
      total += Math.max(0, Math.round(page.pageScoreTotal));
    }
  }

  return {
    awarded,
    total,
    checkedPages,
    totalPages: paper.pages.length,
  };
}

export function computeCorrectionCounts(pages: PaperPage[]): CorrectionCounts {
  let awarded = 0;
  let deducted = 0;
  let guidance = 0;

  for (const page of pages) {
    for (const ann of page.annotations) {
      if (ann.tone === 'awarded') awarded += 1;
      else if (ann.tone === 'deducted') deducted += 1;
      else guidance += 1;
    }
  }

  return {
    awarded,
    deducted,
    guidance,
    total: awarded + deducted + guidance,
  };
}

export function computeGradeBand(percentage: number): GradeBandInfo {
  const pct = Math.max(0, Math.min(100, Math.round(percentage)));
  if (pct >= 90) {
    return { grade: 'A*', label: 'Distinction', color: { r: 0.08, g: 0.5, b: 0.24 } };
  }
  if (pct >= 80) {
    return { grade: 'A', label: 'Strong Pass', color: { r: 0.08, g: 0.5, b: 0.24 } };
  }
  if (pct >= 70) {
    return { grade: 'B', label: 'Good', color: { r: 0.11, g: 0.31, b: 0.65 } };
  }
  if (pct >= 60) {
    return { grade: 'C', label: 'Satisfactory', color: { r: 0.72, g: 0.43, b: 0.05 } };
  }
  if (pct >= 50) {
    return { grade: 'D', label: 'Pass', color: { r: 0.72, g: 0.43, b: 0.05 } };
  }
  if (pct >= 40) {
    return { grade: 'E', label: 'Borderline', color: { r: 0.76, g: 0.18, b: 0.18 } };
  }
  return { grade: 'U', label: 'Needs Review', color: { r: 0.76, g: 0.14, b: 0.14 } };
}

export function getExportScopePages(
  paper: PastPaper,
  scope: PdfExportScope = 'all',
  currentPageNumber?: number
): PaperPage[] {
  const sorted = [...paper.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  if (sorted.length === 0) return [];

  if (scope === 'current' && typeof currentPageNumber === 'number') {
    const match = sorted.find((p) => p.pageNumber === currentPageNumber);
    return match ? [match] : [sorted[0]];
  }

  if (scope === 'checked') {
    const evaluated = sorted.filter(isPageEvaluated);
    return evaluated.length > 0 ? evaluated : sorted;
  }

  return sorted;
}

export function buildExportFilename(
  paper: PastPaper,
  scope: PdfExportScope = 'all',
  currentPageNumber?: number
): string {
  const rawBase = paper.paperCode || paper.title || 'paper';
  const cleanCode =
    rawBase
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'paper';

  if (scope === 'current' && typeof currentPageNumber === 'number') {
    return `${cleanCode}-page-${currentPageNumber}-markmate-annotated.pdf`;
  }
  if (scope === 'checked') {
    return `${cleanCode}-checked-pages-markmate.pdf`;
  }
  return `${cleanCode}-markmate-annotated.pdf`;
}

export function estimateExportPdfPageCount(
  paper: PastPaper,
  options?: PdfExportOptions & { commentsCount?: number }
): number {
  const scope = options?.scope ?? 'all';
  const selectedPages = getExportScopePages(
    paper,
    scope,
    options?.currentPageNumber
  );
  const includeCover = options?.includeCoverSummary ?? true;
  const includeCorrections = options?.includeCorrectionsLog ?? true;
  const includeScheme = options?.includeMarkScheme ?? true;
  const includeComments = options?.includeComments ?? true;
  const commentsCount = Math.max(0, options?.commentsCount ?? 0);

  const hasEval =
    selectedPages.some(isPageEvaluated) ||
    Boolean(paper.markSchemeSummary) ||
    commentsCount > 0;
  if (!hasEval) return selectedPages.length;

  let reportPages = 0;
  if (includeCover && (selectedPages.some(isPageEvaluated) || Boolean(paper.markSchemeSummary))) {
    reportPages += 1;
    if (selectedPages.length > 16) {
      reportPages += Math.ceil((selectedPages.length - 16) / 28);
    }
  }

  const correctionCount = selectedPages.reduce(
    (sum, p) => sum + p.annotations.length + p.criteria.length,
    0
  );
  if (includeCorrections && correctionCount > 0) {
    reportPages += Math.max(1, Math.ceil(correctionCount / 11));
  }

  if (
    includeScheme &&
    (paper.markSchemeSummary ||
      (paper.markSchemeSources && paper.markSchemeSources.length > 0))
  ) {
    reportPages += 1;
  }

  if (includeComments && commentsCount > 0) {
    reportPages += Math.max(1, Math.ceil(commentsCount / 8));
  }

  return selectedPages.length + reportPages;
}

function parseDataUrl(
  dataUrl: string
): { mimeType: 'image/png' | 'image/jpeg'; bytes: Uint8Array } | null {
  const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl
  );
  if (!match) return null;
  const mimeType = match[1] as 'image/png' | 'image/jpeg';
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { mimeType, bytes };
}

export function wrapAsciiLines(text: string, maxChars: number): string[] {
  const safeMax = Math.max(12, maxChars);
  const words = toWinAnsiSafeText(text).split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > safeMax) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += safeMax) {
        lines.push(word.slice(i, i + safeMax));
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= safeMax) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function toneRgb(tone: ExaminerAnnotation['tone']) {
  if (tone === 'awarded') {
    return {
      fg: rgb(0.08, 0.45, 0.22),
      bg: rgb(0.94, 0.99, 0.96),
      border: rgb(0.65, 0.87, 0.72),
      tag: 'AWARDED',
    };
  }
  if (tone === 'deducted') {
    return {
      fg: rgb(0.72, 0.14, 0.14),
      bg: rgb(0.996, 0.95, 0.95),
      border: rgb(0.93, 0.7, 0.7),
      tag: 'DEDUCTED',
    };
  }
  return {
    fg: rgb(0.11, 0.31, 0.65),
    bg: rgb(0.94, 0.965, 0.995),
    border: rgb(0.72, 0.81, 0.94),
    tag: 'GUIDANCE',
  };
}

function scoreColorRgb(pct: number) {
  if (pct >= 75) return rgb(0.08, 0.5, 0.24);
  if (pct >= 50) return rgb(0.72, 0.43, 0.05);
  return rgb(0.76, 0.15, 0.15);
}

function formatAnnotationKind(kind: ExaminerAnnotation['kind']): string {
  if (kind === 'tick') return 'Tick';
  if (kind === 'cross') return 'Cross';
  if (kind === 'circle') return 'Circle';
  if (kind === 'strike') return 'Strike / Fix';
  if (kind === 'highlight') return 'Highlight';
  if (kind === 'underline') return 'Underline';
  if (kind === 'stamp') return 'Stamp';
  if (kind === 'graph') return 'Graph';
  return 'Note';
}

export async function buildAnnotatedPdfBytes(params: {
  paper: PastPaper;
  comments?: PaperComment[];
  rasterizeFallback?: (url: string) => Promise<string>;
  renderAnnotatedFallback?: (page: PaperPage) => Promise<string>;
  onProgress?: (progress: PdfExportProgress) => void;
  documentKind?: 'annotated' | 'solved';
  options?: PdfExportOptions;
}): Promise<Uint8Array> {
  const {
    paper,
    comments = [],
    rasterizeFallback,
    renderAnnotatedFallback,
    onProgress,
    documentKind = 'annotated',
    options,
  } = params;

  const scope = options?.scope ?? 'all';
  const includeAnnotationsOverlay = options?.includeAnnotationsOverlay ?? true;
  const includeCoverSummary =
    documentKind === 'annotated' ? (options?.includeCoverSummary ?? true) : false;
  const includeCorrectionsLog =
    documentKind === 'annotated' ? (options?.includeCorrectionsLog ?? true) : false;
  const includeMarkScheme =
    documentKind === 'annotated' ? (options?.includeMarkScheme ?? true) : false;
  const includeComments =
    documentKind === 'annotated' ? (options?.includeComments ?? true) : false;
  const includeFooter = options?.includeFooter ?? documentKind === 'annotated';
  const studentName = options?.studentName?.trim() || '';

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(
    toWinAnsiSafeText(
      `${paper.title} - MarkMate ${documentKind === 'solved' ? 'Solved' : 'Annotated'}`
    )
  );
  pdfDoc.setAuthor(
    documentKind === 'solved' ? 'MarkMate Worksheet Studio' : 'MarkMate AI Examiner'
  );
  pdfDoc.setSubject(toWinAnsiSafeText(`${paper.board} ${paper.paperCode}`));
  pdfDoc.setCreationDate(new Date());

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const selectedPages = getExportScopePages(
    paper,
    scope,
    options?.currentPageNumber
  );

  // Track which PDF pages are report pages so we can stamp clean "Page X of Y" footers at the end
  const examPageEntries: Array<{ pdfPage: PDFPage; paperPage: PaperPage }> = [];
  const reportPdfPages: PDFPage[] = [];
  const totalSteps = selectedPages.length + 1;

  for (let i = 0; i < selectedPages.length; i += 1) {
    const page = selectedPages[i];
    onProgress?.({
      stage: `Embedding page ${page.pageNumber} of ${selectedPages.length}...`,
      current: i,
      total: totalSteps,
    });

    const primaryUrl = includeAnnotationsOverlay
      ? page.annotatedImageUrl || page.originalImageUrl
      : page.originalImageUrl;

    let parsed = parseDataUrl(primaryUrl);

    if (!parsed && rasterizeFallback) {
      try {
        const pngUrl = await rasterizeFallback(primaryUrl);
        parsed = parseDataUrl(pngUrl);
      } catch {
        parsed = null;
      }
    }

    // Fallback: re-render annotations cleanly onto original image or embed original directly
    if (!parsed && includeAnnotationsOverlay && page.annotations.length > 0 && renderAnnotatedFallback) {
      try {
        const freshUrl = await renderAnnotatedFallback(page);
        parsed = parseDataUrl(freshUrl);
      } catch {
        parsed = null;
      }
    }

    if (!parsed && primaryUrl !== page.originalImageUrl) {
      parsed = parseDataUrl(page.originalImageUrl);
      if (!parsed && rasterizeFallback) {
        try {
          const origPng = await rasterizeFallback(page.originalImageUrl);
          parsed = parseDataUrl(origPng);
        } catch {
          parsed = null;
        }
      }
    }

    if (!parsed) {
      throw new Error(
        `Page ${page.pageNumber} image could not be encoded for PDF export.`
      );
    }

    const embedded =
      parsed.mimeType === 'image/png'
        ? await pdfDoc.embedPng(parsed.bytes)
        : await pdfDoc.embedJpg(parsed.bytes);

    const targetWidth = 595;
    const footerBand = includeFooter ? 24 : 0;
    const scale = targetWidth / Math.max(1, embedded.width);
    const pageWidth = targetWidth;
    const imgHeight = Math.max(200, embedded.height * scale);
    const pageHeight = imgHeight + footerBand;

    const pdfPage = pdfDoc.addPage([pageWidth, pageHeight]);
    pdfPage.drawImage(embedded, {
      x: 0,
      y: footerBand,
      width: pageWidth,
      height: imgHeight,
    });

    examPageEntries.push({ pdfPage, paperPage: page });
  }

  onProgress?.({
    stage: 'Formatting score summary & examiner comments...',
    current: selectedPages.length,
    total: totalSteps,
  });

  // Build totals strictly over exported pages when scoped, plus full paper reference
  const scopedPaper: PastPaper = { ...paper, pages: selectedPages };
  const totals = computePaperTotals(scopedPaper);
  const corrections = computeCorrectionCounts(selectedPages);
  const hasAnyEvaluation =
    totals.checkedPages > 0 || Boolean(paper.markSchemeSummary);

  const pageW = 595;
  const pageH = 842;
  const margin = 40;
  const contentW = pageW - margin * 2;
  const footerReserve = 34;

  const drawReportChrome = (p: PDFPage, sectionLabel: string) => {
    // Top subtle navy hairline & running header
    p.drawRectangle({
      x: 0,
      y: pageH - 6,
      width: pageW,
      height: 6,
      color: rgb(0.08, 0.21, 0.5),
    });
    p.drawText(
      toWinAnsiSafeText(`MARKMATE AI EXAMINER REPORT  |  ${paper.paperCode || paper.title}`),
      {
        x: margin,
        y: pageH - 26,
        size: 7.5,
        font: fontBold,
        color: rgb(0.4, 0.46, 0.55),
      }
    );
    const rightText = toWinAnsiSafeText(sectionLabel);
    const rightW = fontRegular.widthOfTextAtSize(rightText, 7.5);
    p.drawText(rightText, {
      x: pageW - margin - rightW,
      y: pageH - 26,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.45, 0.5, 0.58),
    });
    p.drawLine({
      start: { x: margin, y: pageH - 32 },
      end: { x: pageW - margin, y: pageH - 32 },
      thickness: 0.6,
      color: rgb(0.84, 0.87, 0.91),
    });
  };

  const addReportPage = (sectionLabel: string) => {
    const p = pdfDoc.addPage([pageW, pageH]);
    drawReportChrome(p, sectionLabel);
    reportPdfPages.push(p);
    return { page: p, y: pageH - 52 };
  };

  // ── SECTION 1: COVER SCORE SUMMARY & PAGE-BY-PAGE TABLE ──
  if (hasAnyEvaluation && includeCoverSummary) {
    let cursor = addReportPage('Score Summary');
    let cur = cursor.page;
    let y = cursor.y;

    const exportDate = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    // Title block
    cur.drawText('EXAMINER ASSESSMENT REPORT', {
      x: margin,
      y: y - 9,
      size: 8.5,
      font: fontBold,
      color: rgb(0.11, 0.31, 0.65),
    });
    y -= 16;

    const titleLines = wrapAsciiLines(paper.title, 48).slice(0, 2);
    for (const line of titleLines) {
      cur.drawText(line, {
        x: margin,
        y: y - 18,
        size: 18,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });
      y -= 23;
    }

    const metaParts = [
      paper.board,
      paper.paperCode,
      paper.level,
      paper.session,
      `Exported ${exportDate}`,
    ].filter(Boolean);
    const metaStr = toWinAnsiSafeText(metaParts.join('  |  '));
    cur.drawText(metaStr, {
      x: margin,
      y: y - 10,
      size: 9,
      font: fontRegular,
      color: rgb(0.36, 0.42, 0.5),
    });
    y -= 18;

    if (studentName) {
      cur.drawText(toWinAnsiSafeText(`Candidate: ${studentName}`), {
        x: margin,
        y: y - 8,
        size: 9.5,
        font: fontBold,
        color: rgb(0.08, 0.12, 0.2),
      });
      y -= 16;
    } else {
      y -= 4;
    }

    if (scope !== 'all') {
      const scopeLabel =
        scope === 'current'
          ? `Export Scope: Page ${selectedPages[0]?.pageNumber ?? 1} only`
          : `Export Scope: Checked pages only (${selectedPages.length} of ${paper.pages.length})`;
      cur.drawText(toWinAnsiSafeText(scopeLabel), {
        x: margin,
        y: y - 8,
        size: 8,
        font: fontBold,
        color: rgb(0.11, 0.31, 0.65),
      });
      y -= 16;
    }

    // 4-card KPI strip
    const kpiGap = 8;
    const kpiW = (contentW - kpiGap * 3) / 4;
    const kpiH = 62;
    const pct =
      totals.total > 0 ? Math.round((totals.awarded / totals.total) * 100) : null;
    const band = pct !== null ? computeGradeBand(pct) : null;

    const kpis = [
      {
        label: 'TOTAL MARKS',
        value: totals.total > 0 ? `${totals.awarded} / ${totals.total}` : '--',
        sub: totals.total > 0 ? 'Assessed marks' : 'No marks yet',
        valueColor: totals.total > 0 ? rgb(0.75, 0.14, 0.14) : rgb(0.25, 0.3, 0.38),
      },
      {
        label: 'ACCURACY & BAND',
        value: pct !== null && band ? `${pct}% (${band.grade})` : '--',
        sub: band ? band.label : 'Awaiting score',
        valueColor: band
          ? rgb(band.color.r, band.color.g, band.color.b)
          : rgb(0.25, 0.3, 0.38),
      },
      {
        label: 'CORRECTIONS',
        value: `${corrections.total}`,
        sub: `${corrections.awarded} ok / ${corrections.deducted} lost / ${corrections.guidance} note`,
        valueColor: rgb(0.06, 0.09, 0.16),
      },
      {
        label: 'PAGES CHECKED',
        value: `${totals.checkedPages} / ${totals.totalPages}`,
        sub: scope === 'all' ? 'Full paper' : 'Selected scope',
        valueColor: rgb(0.06, 0.09, 0.16),
      },
    ];

    kpis.forEach((k, idx) => {
      const kx = margin + idx * (kpiW + kpiGap);
      cur.drawRectangle({
        x: kx,
        y: y - kpiH,
        width: kpiW,
        height: kpiH,
        color: rgb(0.975, 0.982, 0.992),
        borderColor: rgb(0.84, 0.87, 0.91),
        borderWidth: 0.75,
      });
      cur.drawText(k.label, {
        x: kx + 10,
        y: y - 16,
        size: 6.8,
        font: fontBold,
        color: rgb(0.42, 0.48, 0.56),
      });
      cur.drawText(toWinAnsiSafeText(k.value), {
        x: kx + 10,
        y: y - 38,
        size: 14,
        font: fontBold,
        color: k.valueColor,
      });
      cur.drawText(toWinAnsiSafeText(k.sub), {
        x: kx + 10,
        y: y - 52,
        size: 7.2,
        font: fontRegular,
        color: rgb(0.42, 0.48, 0.56),
      });
    });
    y -= kpiH + 14;

    // Overall visual score bar
    if (pct !== null) {
      cur.drawText('OVERALL ACCURACY PROGRESS', {
        x: margin,
        y: y - 8,
        size: 7.5,
        font: fontBold,
        color: rgb(0.35, 0.41, 0.5),
      });
      const pctLabel = `${pct}% (${totals.awarded} of ${totals.total} marks awarded)`;
      const plW = fontBold.widthOfTextAtSize(pctLabel, 8);
      cur.drawText(pctLabel, {
        x: pageW - margin - plW,
        y: y - 8,
        size: 8,
        font: fontBold,
        color: scoreColorRgb(pct),
      });
      y -= 15;

      const barH = 9;
      cur.drawRectangle({
        x: margin,
        y: y - barH,
        width: contentW,
        height: barH,
        color: rgb(0.91, 0.93, 0.96),
      });
      const fillW = Math.max(2, (contentW * Math.max(0, Math.min(100, pct))) / 100);
      cur.drawRectangle({
        x: margin,
        y: y - barH,
        width: fillW,
        height: barH,
        color: scoreColorRgb(pct),
      });
      y -= barH + 22;
    }

    // Page-by-page score breakdown table
    cur.drawText('PAGE-BY-PAGE SCORE BREAKDOWN', {
      x: margin,
      y: y - 9,
      size: 9,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 16;

    const colPage = margin + 8;
    const colStatus = margin + 62;
    const colMarks = margin + 150;
    const colBar = margin + 225;
    const colPct = margin + 356;
    const colCorr = margin + 408;

    const drawTableHeader = () => {
      cur.drawRectangle({
        x: margin,
        y: y - 20,
        width: contentW,
        height: 20,
        color: rgb(0.09, 0.14, 0.22),
      });
      const headers = [
        { x: colPage, text: 'PAGE' },
        { x: colStatus, text: 'STATUS' },
        { x: colMarks, text: 'MARKS' },
        { x: colBar, text: 'SCORE BAR' },
        { x: colPct, text: 'ACC %' },
        { x: colCorr, text: 'MARKED ITEMS' },
      ];
      for (const h of headers) {
        cur.drawText(h.text, {
          x: h.x,
          y: y - 13.5,
          size: 7.2,
          font: fontBold,
          color: rgb(1, 1, 1),
        });
      }
      y -= 20;
    };

    drawTableHeader();

    const rowH = 22;
    selectedPages.forEach((p, idx) => {
      if (y - rowH < footerReserve + 16) {
        const next = addReportPage('Score Summary (cont.)');
        cur = next.page;
        y = next.y;
        drawTableHeader();
      }

      if (idx % 2 === 1) {
        cur.drawRectangle({
          x: margin,
          y: y - rowH,
          width: contentW,
          height: rowH,
          color: rgb(0.975, 0.982, 0.992),
        });
      }

      cur.drawLine({
        start: { x: margin, y: y - rowH },
        end: { x: pageW - margin, y: y - rowH },
        thickness: 0.4,
        color: rgb(0.88, 0.9, 0.93),
      });

      const evaluated = isPageEvaluated(p);
      const hasScore =
        typeof p.pageScoreAwarded === 'number' &&
        typeof p.pageScoreTotal === 'number' &&
        p.pageScoreTotal > 0;
      const pagePct = hasScore
        ? Math.round((p.pageScoreAwarded! / p.pageScoreTotal!) * 100)
        : null;

      const pc = computeCorrectionCounts([p]);
      const textY = y - 14;

      cur.drawText(`P${p.pageNumber}`, {
        x: colPage,
        y: textY,
        size: 8.5,
        font: fontBold,
        color: rgb(0.08, 0.12, 0.2),
      });
      cur.drawText(evaluated ? 'Checked' : 'Unchecked', {
        x: colStatus,
        y: textY,
        size: 8,
        font: evaluated ? fontBold : fontRegular,
        color: evaluated ? rgb(0.08, 0.45, 0.22) : rgb(0.5, 0.56, 0.64),
      });
      cur.drawText(
        hasScore ? `${p.pageScoreAwarded} / ${p.pageScoreTotal}` : '--',
        {
          x: colMarks,
          y: textY,
          size: 8.5,
          font: fontBold,
          color: rgb(0.1, 0.14, 0.22),
        }
      );

      // Mini progress bar
      const barW = 116;
      const miniH = 6;
      cur.drawRectangle({
        x: colBar,
        y: y - 14,
        width: barW,
        height: miniH,
        color: rgb(0.9, 0.92, 0.95),
      });
      if (pagePct !== null) {
        cur.drawRectangle({
          x: colBar,
          y: y - 14,
          width: Math.max(2, (barW * Math.max(0, Math.min(100, pagePct))) / 100),
          height: miniH,
          color: scoreColorRgb(pagePct),
        });
      }

      cur.drawText(pagePct !== null ? `${pagePct}%` : '--', {
        x: colPct,
        y: textY,
        size: 8.5,
        font: fontBold,
        color: pagePct !== null ? scoreColorRgb(pagePct) : rgb(0.5, 0.56, 0.64),
      });

      const corrSummary =
        pc.total > 0
          ? `${pc.awarded} ok, ${pc.deducted} lost, ${pc.guidance} note`
          : p.criteria.length > 0
            ? `${p.criteria.length} criteria`
            : '--';
      cur.drawText(corrSummary, {
        x: colCorr,
        y: textY,
        size: 7.8,
        font: fontRegular,
        color: rgb(0.32, 0.38, 0.46),
      });

      y -= rowH;
    });

    // Subtle study-estimate accuracy disclaimer at bottom of cover page
    const disclaimerText =
      'Note: AI marks, feedback, and annotations are study/practice estimates only and are not official exam board grades.';
    const discLines = wrapAsciiLines(disclaimerText, 92);
    const discBlockH = discLines.length * 10 + 6;
    if (y - discBlockH > footerReserve + 10) {
      let dy = footerReserve + 16 + (discLines.length - 1) * 10;
      for (const line of discLines) {
        cur.drawText(line, {
          x: margin,
          y: dy,
          size: 7.4,
          font: fontRegular,
          color: rgb(0.45, 0.5, 0.58),
        });
        dy -= 10;
      }
    }
  }

  // ── SECTION 2: DETAILED MARKED CORRECTIONS & QUESTION CRITERIA BREAKDOWN ──
  const pagesWithDetails = selectedPages.filter(
    (p) => p.annotations.length > 0 || p.criteria.length > 0
  );

  if (hasAnyEvaluation && includeCorrectionsLog && pagesWithDetails.length > 0) {
    let cursor = addReportPage('Corrections & Mark Breakdown');
    let cur = cursor.page;
    let y = cursor.y;

    const ensureSpace = (needed: number) => {
      if (y - needed < footerReserve + 8) {
        const next = addReportPage('Corrections & Mark Breakdown (cont.)');
        cur = next.page;
        y = next.y;
      }
    };

    cur.drawText('MARKED CORRECTIONS & QUESTION BREAKDOWN', {
      x: margin,
      y: y - 10,
      size: 11,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 16;
    cur.drawText(
      'Every examiner tick, deduction, margin correction, and question-level criterion recorded on this paper.',
      {
        x: margin,
        y: y - 8,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.4, 0.46, 0.55),
      }
    );
    y -= 20;

    for (const p of pagesWithDetails) {
      ensureSpace(58);

      // Page section banner
      cur.drawRectangle({
        x: margin,
        y: y - 24,
        width: contentW,
        height: 24,
        color: rgb(0.945, 0.96, 0.985),
        borderColor: rgb(0.8, 0.85, 0.92),
        borderWidth: 0.75,
      });
      cur.drawRectangle({
        x: margin,
        y: y - 24,
        width: 4,
        height: 24,
        color: rgb(0.11, 0.31, 0.65),
      });

      cur.drawText(`Page ${p.pageNumber}`, {
        x: margin + 12,
        y: y - 15.5,
        size: 10.5,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });

      const hasScore =
        typeof p.pageScoreAwarded === 'number' &&
        typeof p.pageScoreTotal === 'number' &&
        p.pageScoreTotal > 0;
      if (hasScore) {
        const pagePct = Math.round((p.pageScoreAwarded! / p.pageScoreTotal!) * 100);
        const badgeText = `${p.pageScoreAwarded} / ${p.pageScoreTotal} marks (${pagePct}%)`;
        const bW = fontBold.widthOfTextAtSize(badgeText, 9);
        cur.drawText(badgeText, {
          x: pageW - margin - 10 - bW,
          y: y - 15,
          size: 9,
          font: fontBold,
          color: scoreColorRgb(pagePct),
        });
      }
      y -= 32;

      // Marked Corrections subsection
      if (p.annotations.length > 0) {
        ensureSpace(22);
        cur.drawText(`MARKED CORRECTIONS (${p.annotations.length})`, {
          x: margin + 4,
          y: y - 8,
          size: 7.5,
          font: fontBold,
          color: rgb(0.38, 0.44, 0.52),
        });
        y -= 13;

        for (const ann of p.annotations) {
          const palette = toneRgb(ann.tone);
          const metaTag = [
            palette.tag,
            ann.markCode ? ann.markCode : null,
            formatAnnotationKind(ann.kind),
          ]
            .filter(Boolean)
            .join(' * ');
          const rawText = ann.correction
            ? `${ann.label || 'Correction applied.'}  ->  ${ann.correction}`
            : ann.label || 'Marked by examiner.';
          const labelLines = wrapAsciiLines(rawText, 78);
          const cardH = 14 + labelLines.length * 11.5 + 8;

          ensureSpace(cardH + 5);

          cur.drawRectangle({
            x: margin + 4,
            y: y - cardH,
            width: contentW - 8,
            height: cardH,
            color: palette.bg,
            borderColor: palette.border,
            borderWidth: 0.6,
          });
          cur.drawRectangle({
            x: margin + 4,
            y: y - cardH,
            width: 3.5,
            height: cardH,
            color: palette.fg,
          });

          cur.drawText(toWinAnsiSafeText(metaTag), {
            x: margin + 15,
            y: y - 12,
            size: 7.3,
            font: fontBold,
            color: palette.fg,
          });

          let ly = y - 24;
          for (const line of labelLines) {
            cur.drawText(line, {
              x: margin + 15,
              y: ly,
              size: 8.6,
              font: fontRegular,
              color: rgb(0.14, 0.18, 0.25),
            });
            ly -= 11.5;
          }

          y -= cardH + 5;
        }
        y -= 4;
      }

      // Question Criteria Breakdown subsection
      if (p.criteria.length > 0) {
        ensureSpace(22);
        cur.drawText(`QUESTION CRITERIA BREAKDOWN (${p.criteria.length})`, {
          x: margin + 4,
          y: y - 8,
          size: 7.5,
          font: fontBold,
          color: rgb(0.38, 0.44, 0.52),
        });
        y -= 13;

        for (const c of p.criteria) {
          const noteLines = c.examinerNote
            ? wrapAsciiLines(c.examinerNote, 82)
            : [];
          const schemeLines: string[] = [];
          for (const sp of c.schemePoints.slice(0, 6)) {
            const wrapped = wrapAsciiLines(`- ${sp}`, 78);
            schemeLines.push(...wrapped);
          }

          const cardH =
            20 +
            noteLines.length * 11 +
            (schemeLines.length > 0 ? 6 + schemeLines.length * 10.5 : 0) +
            8;

          ensureSpace(cardH + 6);

          const cPct =
            c.maxMarks > 0
              ? Math.round((c.awardedMarks / c.maxMarks) * 100)
              : 0;

          cur.drawRectangle({
            x: margin + 4,
            y: y - cardH,
            width: contentW - 8,
            height: cardH,
            color: rgb(1, 1, 1),
            borderColor: rgb(0.84, 0.87, 0.91),
            borderWidth: 0.65,
          });

          cur.drawText(toWinAnsiSafeText(c.question), {
            x: margin + 14,
            y: y - 14,
            size: 9.2,
            font: fontBold,
            color: rgb(0.08, 0.12, 0.2),
          });

          const markLabel = `${c.awardedMarks} / ${c.maxMarks} marks`;
          const mW = fontBold.widthOfTextAtSize(markLabel, 8.8);
          cur.drawText(markLabel, {
            x: pageW - margin - 14 - mW,
            y: y - 14,
            size: 8.8,
            font: fontBold,
            color: scoreColorRgb(cPct),
          });

          let cy = y - 27;
          for (const line of noteLines) {
            cur.drawText(line, {
              x: margin + 14,
              y: cy,
              size: 8.4,
              font: fontRegular,
              color: rgb(0.22, 0.27, 0.34),
            });
            cy -= 11;
          }

          if (schemeLines.length > 0) {
            cy -= 3;
            for (const line of schemeLines) {
              cur.drawText(line, {
                x: margin + 18,
                y: cy,
                size: 7.9,
                font: fontRegular,
                color: rgb(0.36, 0.42, 0.5),
              });
              cy -= 10.5;
            }
          }

          y -= cardH + 6;
        }
      }

      y -= 8;
    }
  }

  // ── SECTION 3: MARKING SCHEME SUMMARY & VERIFIED SOURCES ──
  const hasScheme = Boolean(paper.markSchemeSummary);
  const hasSources = Boolean(
    paper.markSchemeSources && paper.markSchemeSources.length > 0
  );

  if (hasAnyEvaluation && includeMarkScheme && (hasScheme || hasSources)) {
    let cursor = addReportPage('Marking Scheme & Sources');
    let cur = cursor.page;
    let y = cursor.y;

    const ensureSpace = (needed: number) => {
      if (y - needed < footerReserve + 8) {
        const next = addReportPage('Marking Scheme & Sources (cont.)');
        cur = next.page;
        y = next.y;
      }
    };

    if (paper.markSchemeSummary) {
      cur.drawText('MARKING SCHEME SUMMARY', {
        x: margin,
        y: y - 10,
        size: 11,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });
      y -= 20;

      const summaryParagraphs = paper.markSchemeSummary
        .split(/\r?\n+/)
        .map((s) => s.trim())
        .filter(Boolean);

      for (const para of summaryParagraphs) {
        const lines = wrapAsciiLines(para, 90);
        for (const line of lines) {
          ensureSpace(14);
          cur.drawText(line, {
            x: margin,
            y: y - 9,
            size: 9,
            font: fontRegular,
            color: rgb(0.18, 0.23, 0.3),
          });
          y -= 13;
        }
        y -= 4;
      }
      y -= 12;
    }

    if (paper.markSchemeSources && paper.markSchemeSources.length > 0) {
      ensureSpace(40);
      cur.drawText('REFERENCE MARKING SCHEME SOURCES', {
        x: margin,
        y: y - 10,
        size: 10.5,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });
      y -= 18;

      for (const src of paper.markSchemeSources) {
        const titleLines = wrapAsciiLines(src.title || 'Reference source', 82);
        const uriLines = wrapAsciiLines(src.uri || '', 92);
        const boxH = 8 + titleLines.length * 11 + uriLines.length * 10 + 6;
        ensureSpace(boxH + 6);

        cur.drawRectangle({
          x: margin,
          y: y - boxH,
          width: contentW,
          height: boxH,
          color: rgb(0.975, 0.982, 0.992),
          borderColor: rgb(0.84, 0.87, 0.91),
          borderWidth: 0.6,
        });

        let sy = y - 13;
        for (const tLine of titleLines) {
          cur.drawText(tLine, {
            x: margin + 10,
            y: sy,
            size: 8.6,
            font: fontBold,
            color: rgb(0.09, 0.14, 0.22),
          });
          sy -= 11;
        }
        for (const uLine of uriLines) {
          cur.drawText(uLine, {
            x: margin + 10,
            y: sy,
            size: 7.6,
            font: fontRegular,
            color: rgb(0.11, 0.31, 0.65),
          });
          sy -= 10;
        }

        y -= boxH + 6;
      }
    }
  }

  // ── SECTION 4: DISCUSSION & REVIEWER COMMENTS ──
  if (includeComments && comments.length > 0) {
    let cursor = addReportPage('Discussion & Review Comments');
    let cur = cursor.page;
    let y = cursor.y;

    const ensureSpace = (needed: number) => {
      if (y - needed < footerReserve + 8) {
        const next = addReportPage('Discussion & Review Comments (cont.)');
        cur = next.page;
        y = next.y;
      }
    };

    cur.drawText(`DISCUSSION & REVIEW COMMENTS (${comments.length})`, {
      x: margin,
      y: y - 10,
      size: 11,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 16;
    cur.drawText(
      'Saved notes and peer/reviewer comments attached to this script in Paper Studio.',
      {
        x: margin,
        y: y - 8,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.4, 0.46, 0.55),
      }
    );
    y -= 20;

    for (const comment of comments) {
      const commentLines = wrapAsciiLines(comment.text || '', 84);
      const cardH = 18 + Math.max(1, commentLines.length) * 11.5 + 8;
      ensureSpace(cardH + 6);

      cur.drawRectangle({
        x: margin,
        y: y - cardH,
        width: contentW,
        height: cardH,
        color: rgb(0.978, 0.985, 0.995),
        borderColor: rgb(0.84, 0.87, 0.91),
        borderWidth: 0.65,
      });

      const authorHeader = toWinAnsiSafeText(
        `${comment.authorName || 'Reviewer'}`
      );
      cur.drawText(authorHeader, {
        x: margin + 12,
        y: y - 13,
        size: 8.8,
        font: fontBold,
        color: rgb(0.08, 0.12, 0.2),
      });

      const dateLabel = comment.createdAt
        ? new Date(comment.createdAt).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        : '';
      if (dateLabel) {
        const dW = fontRegular.widthOfTextAtSize(dateLabel, 7.6);
        cur.drawText(dateLabel, {
          x: pageW - margin - 12 - dW,
          y: y - 13,
          size: 7.6,
          font: fontRegular,
          color: rgb(0.45, 0.5, 0.58),
        });
      }

      let cy = y - 26;
      for (const line of commentLines) {
        cur.drawText(line, {
          x: margin + 12,
          y: cy,
          size: 8.5,
          font: fontRegular,
          color: rgb(0.2, 0.25, 0.32),
        });
        cy -= 11.5;
      }

      y -= cardH + 6;
    }
  }

  onProgress?.({
    stage: 'Finalizing downloadable PDF...',
    current: totalSteps,
    total: totalSteps,
  });

  // ── STAMP RUNNING FOOTERS WITH TOTAL PDF PAGE COUNT ──
  const totalPdfPages = pdfDoc.getPageCount();

  if (includeFooter) {
    examPageEntries.forEach(({ pdfPage, paperPage }, idx) => {
      const pw = pdfPage.getWidth();
      pdfPage.drawRectangle({
        x: 0,
        y: 0,
        width: pw,
        height: 24,
        color: rgb(0.97, 0.978, 0.99),
      });
      pdfPage.drawLine({
        start: { x: 0, y: 24 },
        end: { x: pw, y: 24 },
        thickness: 0.6,
        color: rgb(0.83, 0.87, 0.92),
      });

      const scoreSnippet =
        typeof paperPage.pageScoreAwarded === 'number' &&
        typeof paperPage.pageScoreTotal === 'number' &&
        paperPage.pageScoreTotal > 0
          ? `  |  Score: ${paperPage.pageScoreAwarded}/${paperPage.pageScoreTotal}`
          : '';

      const leftText = toWinAnsiSafeText(
        `MarkMate AI Examiner  |  ${paper.paperCode || paper.title}  |  Paper p.${paperPage.pageNumber}${scoreSnippet}`
      );
      pdfPage.drawText(leftText, {
        x: 18,
        y: 8.5,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.35, 0.41, 0.5),
      });

      const rightText = `PDF ${idx + 1} / ${totalPdfPages}`;
      const rW = fontBold.widthOfTextAtSize(rightText, 7.5);
      pdfPage.drawText(rightText, {
        x: pw - 18 - rW,
        y: 8.5,
        size: 7.5,
        font: fontBold,
        color: rgb(0.22, 0.28, 0.36),
      });
    });

    reportPdfPages.forEach((p, idx) => {
      const pdfPageNumber = examPageEntries.length + idx + 1;
      p.drawLine({
        start: { x: margin, y: 28 },
        end: { x: pageW - margin, y: 28 },
        thickness: 0.5,
        color: rgb(0.85, 0.88, 0.92),
      });
      p.drawText(
        toWinAnsiSafeText(`Generated by MarkMate AI Examiner  |  ${paper.board}`),
        {
          x: margin,
          y: 16,
          size: 7.3,
          font: fontRegular,
          color: rgb(0.45, 0.5, 0.58),
        }
      );
      const rightText = `PDF ${pdfPageNumber} / ${totalPdfPages}`;
      const rW = fontBold.widthOfTextAtSize(rightText, 7.3);
      p.drawText(rightText, {
        x: pageW - margin - rW,
        y: 16,
        size: 7.3,
        font: fontBold,
        color: rgb(0.28, 0.34, 0.42),
      });
    });
  }

  return await pdfDoc.save();
}

export function triggerPdfDownload(pdfBytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
