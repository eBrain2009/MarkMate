import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PastPaper } from '../types.ts';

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

export function computePaperTotals(paper: PastPaper): {
  awarded: number;
  total: number;
  checkedPages: number;
  totalPages: number;
} {
  let awarded = 0;
  let total = 0;
  let checkedPages = 0;

  for (const page of paper.pages) {
    const hasMarks =
      typeof page.pageScoreAwarded === 'number' &&
      typeof page.pageScoreTotal === 'number';
    if (hasMarks || page.annotations.length > 0 || page.criteria.length > 0) {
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

function wrapAsciiLines(text: string, maxChars: number): string[] {
  const words = toWinAnsiSafeText(text).split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function buildAnnotatedPdfBytes(params: {
  paper: PastPaper;
  rasterizeFallback?: (url: string) => Promise<string>;
  documentKind?: 'annotated' | 'solved';
}): Promise<Uint8Array> {
  const { paper, rasterizeFallback, documentKind = 'annotated' } = params;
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

  const sortedPages = [...paper.pages].sort(
    (a, b) => a.pageNumber - b.pageNumber
  );

  for (const page of sortedPages) {
    const rawUrl = page.annotatedImageUrl || page.originalImageUrl;
    let parsed = parseDataUrl(rawUrl);

    if (!parsed && rasterizeFallback) {
      const pngUrl = await rasterizeFallback(rawUrl);
      parsed = parseDataUrl(pngUrl);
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

    // Scale into crisp standard portrait/landscape PDF points (max width ~595pt A4 reference or natural pixels scaled nicely)
    const targetWidth = 595;
    const scale = targetWidth / Math.max(1, embedded.width);
    const pageWidth = targetWidth;
    const pageHeight = Math.max(200, embedded.height * scale);

    const pdfPage = pdfDoc.addPage([pageWidth, pageHeight]);
    pdfPage.drawImage(embedded, {
      x: 0,
      y: 0,
      width: pageWidth,
      height: pageHeight,
    });
  }

  // Append Examiner Report Summary Page when checks or marking scheme exist
  const totals = computePaperTotals(paper);
  const hasAnyEvaluation =
    totals.checkedPages > 0 || Boolean(paper.markSchemeSummary);

  if (hasAnyEvaluation) {
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageW = 595;
    const pageH = 842;
    const margin = 44;
    let currentPdfPage = pdfDoc.addPage([pageW, pageH]);
    let y = pageH - margin;

    const ensureSpace = (needed: number) => {
      if (y - needed < margin) {
        currentPdfPage = pdfDoc.addPage([pageW, pageH]);
        y = pageH - margin;
      }
    };

    const drawLine = (
      text: string,
      opts: { size: number; bold?: boolean; color?: ReturnType<typeof rgb>; gap?: number }
    ) => {
      const safe = toWinAnsiSafeText(text);
      if (!safe) return;
      ensureSpace(opts.size + (opts.gap ?? 6));
      currentPdfPage.drawText(safe, {
        x: margin,
        y: y - opts.size,
        size: opts.size,
        font: opts.bold ? fontBold : fontRegular,
        color: opts.color ?? rgb(0.1, 0.14, 0.2),
      });
      y -= opts.size + (opts.gap ?? 6);
    };

    drawLine('MARKMATE AI EXAMINER REPORT', {
      size: 10,
      bold: true,
      color: rgb(0.12, 0.28, 0.65),
      gap: 4,
    });
    drawLine(paper.title, { size: 17, bold: true, gap: 4 });
    drawLine(
      `${paper.board} | ${paper.paperCode} | ${paper.level} | ${paper.session}`,
      { size: 10, color: rgb(0.35, 0.4, 0.48), gap: 10 }
    );

    if (totals.total > 0) {
      drawLine(
        `Total Assessed Marks: ${totals.awarded} / ${totals.total} (${Math.round(
          (totals.awarded / totals.total) * 100
        )}%) across ${totals.checkedPages} of ${totals.totalPages} pages`,
        {
          size: 12,
          bold: true,
          color: rgb(0.75, 0.14, 0.14),
          gap: 14,
        }
      );
    }

    if (paper.markSchemeSummary) {
      drawLine('Web-Grounded Marking Scheme Summary', {
        size: 12,
        bold: true,
        gap: 6,
      });
      const summaryLines = wrapAsciiLines(paper.markSchemeSummary, 88).slice(
        0,
        24
      );
      for (const line of summaryLines) {
        drawLine(line, { size: 9.5, color: rgb(0.22, 0.26, 0.32), gap: 4 });
      }
      y -= 8;
    }

    const pagesWithCriteria = sortedPages.filter((p) => p.criteria.length > 0);
    if (pagesWithCriteria.length > 0) {
      drawLine('Page-by-Page Examiner Breakdown', {
        size: 12,
        bold: true,
        gap: 8,
      });

      for (const p of pagesWithCriteria) {
        drawLine(
          `Page ${p.pageNumber}${
            typeof p.pageScoreAwarded === 'number' &&
            typeof p.pageScoreTotal === 'number'
              ? ` - ${p.pageScoreAwarded} / ${p.pageScoreTotal} marks`
              : ''
          }`,
          {
            size: 10.5,
            bold: true,
            color: rgb(0.1, 0.14, 0.2),
            gap: 4,
          }
        );

        for (const c of p.criteria) {
          drawLine(
            `  * ${c.question} (${c.awardedMarks}/${c.maxMarks}): ${c.examinerNote || 'Checked against scheme.'}`,
            { size: 9, color: rgb(0.25, 0.3, 0.36), gap: 4 }
          );
        }
        y -= 4;
      }
    }

    if (paper.markSchemeSources && paper.markSchemeSources.length > 0) {
      y -= 6;
      drawLine('Verified Marking Scheme Sources', {
        size: 11,
        bold: true,
        gap: 6,
      });
      for (const src of paper.markSchemeSources.slice(0, 8)) {
        drawLine(`- ${src.title}: ${src.uri}`, {
          size: 8.5,
          color: rgb(0.12, 0.28, 0.65),
          gap: 4,
        });
      }
    }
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
