import type { PaperPage, PastPaper } from '../types.ts';
import { isValidEmailFormat } from './compliance.ts';
import { sanitizeHttpUrl } from './openrouter.ts';
import { computeCorrectionCounts, computeGradeBand, computePaperTotals } from './pdfExport.ts';

export const MAX_EMAIL_PDF_ATTACHMENT_BYTES = 8 * 1024 * 1024; // 8 MB raw (~10.7 MB base64)
export const MAX_RECIPIENT_EMAIL_LENGTH = 160;
export const DEFAULT_EMAIL_FROM = 'MarkMate AI Examiner <markmate@markmate.dev>';

export interface EmailPaperSummaryPage {
  pageNumber: number;
  scoreAwarded?: number;
  scoreTotal?: number;
  notes: string[];
  criteriaSummary: string[];
}

export interface EmailPaperPayloadInput {
  paperId: string;
  title: string;
  board: string;
  subject: string;
  paperCode: string;
  session: string;
  level: string;
  totalMarks?: number;
  markSchemeSummary?: string;
  pages: EmailPaperSummaryPage[];
}

export interface BuiltResultEmail {
  subject: string;
  html: string;
  text: string;
}

export function normalizeRecipientEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().slice(0, MAX_RECIPIENT_EMAIL_LENGTH);
}

export function isValidRecipientEmail(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > MAX_RECIPIENT_EMAIL_LENGTH) return false;
  if (/[\r\n\0]/.test(cleaned)) return false;
  return isValidEmailFormat(cleaned);
}

export function sanitizeEmailHeaderValue(raw: unknown, maxLen = 180): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\0\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeAttachmentFilename(raw: unknown): string {
  const base = sanitizeEmailHeaderValue(raw, 100)
    .toLowerCase()
    .replace(/\.{2,}/g, '-')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  const safe = base || 'markmate-checked-paper.pdf';
  return safe.endsWith('.pdf') ? safe : `${safe}.pdf`;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function isValidPdfBase64Payload(
  base64: unknown,
  maxRawBytes = MAX_EMAIL_PDF_ATTACHMENT_BYTES
): boolean {
  if (typeof base64 !== 'string') return false;
  const cleaned = base64.replace(/\s+/g, '');
  if (!cleaned) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return false;
  const estimatedBytes = Math.floor((cleaned.length * 3) / 4);
  if (estimatedBytes < 8 || estimatedBytes > maxRawBytes) return false;
  try {
    // Check standard %PDF- magic header from the first 8 chars of base64
    const head = atob(cleaned.slice(0, 12));
    return head.startsWith('%PDF-');
  } catch {
    return false;
  }
}

export function summarizePaperForEmail(paper: PastPaper): EmailPaperPayloadInput {
  const pages: EmailPaperSummaryPage[] = [...paper.pages]
    .sort((a: PaperPage, b: PaperPage) => a.pageNumber - b.pageNumber)
    .map((p) => {
      const notes = p.annotations
        .filter((a) => a.label && a.label.trim().length > 0)
        .slice(0, 6)
        .map((a) => {
          const prefix = a.markCode ? `[${a.markCode}] ` : '';
          const fix = a.correction ? ` (Fix: ${a.correction})` : '';
          return sanitizeEmailHeaderValue(`${prefix}${a.label}${fix}`, 200);
        });
      const criteriaSummary = p.criteria.slice(0, 8).map((c) => {
        const note = c.examinerNote ? ` — ${c.examinerNote}` : '';
        return sanitizeEmailHeaderValue(
          `${c.question}: ${c.awardedMarks}/${c.maxMarks}${note}`,
          220
        );
      });
      return {
        pageNumber: p.pageNumber,
        scoreAwarded:
          typeof p.pageScoreAwarded === 'number'
            ? Math.max(0, Math.round(p.pageScoreAwarded))
            : undefined,
        scoreTotal:
          typeof p.pageScoreTotal === 'number'
            ? Math.max(0, Math.round(p.pageScoreTotal))
            : undefined,
        notes,
        criteriaSummary,
      };
    });

  return {
    paperId: sanitizeEmailHeaderValue(paper.id, 120),
    title: sanitizeEmailHeaderValue(paper.title, 140),
    board: sanitizeEmailHeaderValue(paper.board, 40),
    subject: sanitizeEmailHeaderValue(paper.subject, 60),
    paperCode: sanitizeEmailHeaderValue(paper.paperCode, 30),
    session: sanitizeEmailHeaderValue(paper.session, 40),
    level: sanitizeEmailHeaderValue(paper.level, 30),
    totalMarks: paper.totalMarks,
    markSchemeSummary: paper.markSchemeSummary
      ? sanitizeEmailHeaderValue(paper.markSchemeSummary, 900)
      : undefined,
    pages,
  };
}

export function sanitizeEmailPaperPayload(
  raw: unknown
): EmailPaperPayloadInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = sanitizeEmailHeaderValue(obj.title, 140);
  if (!title) return null;

  const rawPages = Array.isArray(obj.pages) ? obj.pages.slice(0, 60) : [];
  const pages: EmailPaperSummaryPage[] = [];
  for (const item of rawPages) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const pageNumber = Number(p.pageNumber);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 60) {
      continue;
    }
    const notes = Array.isArray(p.notes)
      ? p.notes
          .map((n) => sanitizeEmailHeaderValue(n, 200))
          .filter(Boolean)
          .slice(0, 6)
      : [];
    const criteriaSummary = Array.isArray(p.criteriaSummary)
      ? p.criteriaSummary
          .map((c) => sanitizeEmailHeaderValue(c, 220))
          .filter(Boolean)
          .slice(0, 8)
      : [];
    pages.push({
      pageNumber,
      scoreAwarded:
        typeof p.scoreAwarded === 'number' && Number.isFinite(p.scoreAwarded)
          ? Math.max(0, Math.round(p.scoreAwarded))
          : undefined,
      scoreTotal:
        typeof p.scoreTotal === 'number' && Number.isFinite(p.scoreTotal)
          ? Math.max(0, Math.round(p.scoreTotal))
          : undefined,
      notes,
      criteriaSummary,
    });
  }

  return {
    paperId: sanitizeEmailHeaderValue(obj.paperId, 120) || 'paper',
    title,
    board: sanitizeEmailHeaderValue(obj.board, 40) || 'Cambridge CAIE',
    subject: sanitizeEmailHeaderValue(obj.subject, 60) || 'Past Paper',
    paperCode: sanitizeEmailHeaderValue(obj.paperCode, 30) || 'PAPER',
    session: sanitizeEmailHeaderValue(obj.session, 40) || '',
    level: sanitizeEmailHeaderValue(obj.level, 30) || '',
    totalMarks:
      typeof obj.totalMarks === 'number' && Number.isFinite(obj.totalMarks)
        ? Math.max(1, Math.min(300, Math.round(obj.totalMarks)))
        : undefined,
    markSchemeSummary:
      typeof obj.markSchemeSummary === 'string' && obj.markSchemeSummary.trim()
        ? sanitizeEmailHeaderValue(obj.markSchemeSummary, 900)
        : undefined,
    pages,
  };
}

export function buildCheckedPaperEmailContent(params: {
  paper: EmailPaperPayloadInput;
  studentName?: string;
  hasPdfAttachment?: boolean;
  appUrl?: string;
}): BuiltResultEmail {
  const { paper, hasPdfAttachment = false } = params;
  const studentName = sanitizeEmailHeaderValue(params.studentName, 80);

  let awardedTotal = 0;
  let maxTotal = 0;
  let checkedPages = 0;
  for (const p of paper.pages) {
    const hasScore =
      typeof p.scoreAwarded === 'number' &&
      typeof p.scoreTotal === 'number' &&
      p.scoreTotal > 0;
    if (hasScore || p.notes.length > 0 || p.criteriaSummary.length > 0) {
      checkedPages += 1;
    }
    if (typeof p.scoreAwarded === 'number') awardedTotal += p.scoreAwarded;
    if (typeof p.scoreTotal === 'number') maxTotal += p.scoreTotal;
  }

  const pct =
    maxTotal > 0 ? Math.round((awardedTotal / maxTotal) * 100) : null;
  const band = pct !== null ? computeGradeBand(pct) : null;

  const scoreTag = maxTotal > 0 ? ` — ${awardedTotal}/${maxTotal}` : '';
  const subject = sanitizeEmailHeaderValue(
    `Checked Paper: ${paper.paperCode} ${paper.title}${scoreTag} | MarkMate`,
    160
  );

  const safeBaseUrl = sanitizeHttpUrl(params.appUrl);
  const paperUrl =
    safeBaseUrl && paper.paperId
      ? `${safeBaseUrl.replace(/\/+$/, '')}/?paper=${encodeURIComponent(paper.paperId)}`
      : null;

  const metaLine = [paper.board, paper.level, paper.subject, paper.paperCode, paper.session]
    .filter(Boolean)
    .join(' · ');

  const greetingText = studentName ? `Hi ${studentName},` : 'Hello,';

  const pageRowsHtml = paper.pages
    .map((p) => {
      const scoreStr =
        typeof p.scoreAwarded === 'number' &&
        typeof p.scoreTotal === 'number' &&
        p.scoreTotal > 0
          ? `${p.scoreAwarded}/${p.scoreTotal}`
          : '—';
      const detailItems = [...p.criteriaSummary, ...p.notes].slice(0, 5);
      const detailsHtml =
        detailItems.length > 0
          ? detailItems
              .map(
                (line) =>
                  `<div style="margin-top:4px;font-size:12px;color:#334155;">• ${escapeHtml(
                    line
                  )}</div>`
              )
              .join('')
          : `<div style="font-size:12px;color:#64748b;">No remarks recorded</div>`;

      return `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;vertical-align:top;white-space:nowrap;">Page ${p.pageNumber}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#b91c1c;vertical-align:top;white-space:nowrap;">${escapeHtml(scoreStr)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;vertical-align:top;">${detailsHtml}</td>
        </tr>`;
    })
    .join('');

  const attachmentNoteHtml = hasPdfAttachment
    ? `<p style="margin:12px 0 0;font-size:13px;color:#065f46;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;padding:10px 12px;">Your annotated red-ink PDF report is attached to this email.</p>`
    : '';

  const schemeHtml = paper.markSchemeSummary
    ? `
      <div style="margin-top:20px;padding:14px 16px;background:#fffbeb;border:1px dashed #fcd34d;border-radius:10px;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#92400e;margin-bottom:6px;">Marking Scheme Summary</div>
        <div style="font-size:13px;line-height:1.5;color:#334155;white-space:pre-line;">${escapeHtml(
          paper.markSchemeSummary
        )}</div>
      </div>`
    : '';

  const openLinkHtml = paperUrl
    ? `<div style="margin-top:22px;"><a href="${escapeHtml(
        paperUrl
      )}" style="display:inline-block;background:#1e40af;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:10px 18px;border-radius:8px;">Open Checked Paper in MarkMate</a></div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#faf8f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:14px;overflow:hidden;">
    <div style="background:#fffdf8;border-bottom:2px solid #dc2626;padding:20px 24px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#dc2626;">MarkMate AI Examiner Report</div>
      <h1 style="margin:6px 0 4px;font-size:21px;line-height:1.25;color:#0f172a;">${escapeHtml(
        paper.title
      )}</h1>
      <div style="font-size:13px;color:#475569;">${escapeHtml(metaLine)}</div>
    </div>
    <div style="padding:22px 24px;">
      <p style="margin:0 0 14px;font-size:14px;color:#1e293b;">${escapeHtml(
        greetingText
      )} Your past paper has been checked and marked with red-ink examiner feedback.</p>
      <table role="presentation" style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        <tr>
          <td style="padding:14px 16px;text-align:center;border-right:1px solid #e2e8f0;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;">Total Score</div>
            <div style="margin-top:4px;font-size:22px;font-weight:800;color:#b91c1c;">${
              maxTotal > 0 ? `${awardedTotal}/${maxTotal}` : 'Checked'
            }</div>
          </td>
          <td style="padding:14px 16px;text-align:center;border-right:1px solid #e2e8f0;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;">Accuracy &amp; Band</div>
            <div style="margin-top:4px;font-size:20px;font-weight:800;color:#0f172a;">${
              pct !== null && band ? `${pct}% (${escapeHtml(band.grade)})` : '—'
            }</div>
          </td>
          <td style="padding:14px 16px;text-align:center;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;">Pages Marked</div>
            <div style="margin-top:4px;font-size:20px;font-weight:800;color:#0f172a;">${checkedPages}/${paper.pages.length}</div>
          </td>
        </tr>
      </table>
      ${attachmentNoteHtml}
      ${
        paper.pages.length > 0
          ? `<div style="margin-top:20px;">
              <div style="font-size:13px;font-weight:700;color:#0f172a;margin-bottom:8px;">Page-by-Page Breakdown</div>
              <table role="presentation" style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
                <thead>
                  <tr style="background:#0f172a;color:#ffffff;text-align:left;font-size:11px;text-transform:uppercase;">
                    <th style="padding:8px 12px;">Page</th>
                    <th style="padding:8px 12px;">Score</th>
                    <th style="padding:8px 12px;">Examiner Notes</th>
                  </tr>
                </thead>
                <tbody>${pageRowsHtml}</tbody>
              </table>
            </div>`
          : ''
      }
      ${schemeHtml}
      ${openLinkHtml}
      <p style="margin:24px 0 0;padding-top:14px;border-top:1px dashed #cbd5e1;font-size:11px;color:#64748b;line-height:1.5;">
        Note: AI marks, feedback, and annotations are study and practice estimates only and may differ from official exam board marking.
      </p>
    </div>
  </div>
</body>
</html>`;

  const textLines: string[] = [
    `MarkMate AI Examiner Report`,
    `${paper.title}`,
    metaLine,
    '',
    greetingText,
    `Your past paper has been checked.`,
    maxTotal > 0
      ? `Total Score: ${awardedTotal}/${maxTotal}${
          pct !== null && band ? ` (${pct}% · Grade Band ${band.grade})` : ''
        }`
      : `Pages marked: ${checkedPages}/${paper.pages.length}`,
    hasPdfAttachment
      ? 'Your annotated PDF report is attached to this email.'
      : '',
    '',
    ...paper.pages.map((p) => {
      const scoreStr =
        typeof p.scoreAwarded === 'number' &&
        typeof p.scoreTotal === 'number' &&
        p.scoreTotal > 0
          ? `${p.scoreAwarded}/${p.scoreTotal}`
          : 'checked';
      const detail = [...p.criteriaSummary, ...p.notes].slice(0, 4).join(' | ');
      return `Page ${p.pageNumber} (${scoreStr})${detail ? `: ${detail}` : ''}`;
    }),
  ];

  if (paper.markSchemeSummary) {
    textLines.push('', 'Marking Scheme Summary:', paper.markSchemeSummary);
  }
  if (paperUrl) {
    textLines.push('', `Open in MarkMate: ${paperUrl}`);
  }
  textLines.push(
    '',
    'Note: AI marks are study estimates only and may differ from official exam board marking.'
  );

  return {
    subject,
    html,
    text: textLines.filter((line) => line !== undefined).join('\n'),
  };
}

export function buildMailtoFallbackUrl(params: {
  recipientEmail: string;
  paper: PastPaper;
  studentName?: string;
}): string {
  const corrections = computeCorrectionCounts(params.paper.pages);

  const summary = summarizePaperForEmail(params.paper);
  const built = buildCheckedPaperEmailContent({
    paper: summary,
    studentName: params.studentName,
    hasPdfAttachment: false,
  });

  const bodyWithCounts = `${built.text}\n\nSummary counts: ${corrections.awarded} awarded, ${corrections.deducted} deducted, ${corrections.guidance} guidance notes.`;
  const recipient = isValidRecipientEmail(params.recipientEmail)
    ? encodeURIComponent(params.recipientEmail.trim())
    : '';
  return `mailto:${recipient}?subject=${encodeURIComponent(
    built.subject
  )}&body=${encodeURIComponent(bodyWithCounts.slice(0, 1800))}`;
}
