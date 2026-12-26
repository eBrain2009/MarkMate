import type { User } from 'firebase/auth';
import type { PaperComment, PaperPage, PastPaper } from '../types';
import { parseApiJsonResponse } from './apiResponse';
import { renderExaminerAnnotatedImage } from './examinerCanvas';
import {
  buildAnnotatedPdfBytes,
  buildExportFilename,
  type PdfExportScope,
} from './pdfExport';
import { rasterizeImageToPngDataUrl } from './pdfExtractor';
import {
  MAX_EMAIL_PDF_ATTACHMENT_BYTES,
  summarizePaperForEmail,
  uint8ArrayToBase64,
} from './resultEmail';

export interface EmailServiceStatusResponse {
  configured: boolean;
  provider: 'resend' | 'none';
}

export interface SendCheckedPaperOutcome {
  ok: boolean;
  attachedPdf: boolean;
  pdfSkippedTooLarge: boolean;
  to: string;
  error?: string;
  code?: 'not_configured' | 'invalid_input' | 'provider_error' | 'network';
}

export async function fetchEmailServiceStatus(): Promise<EmailServiceStatusResponse> {
  try {
    const res = await fetch('/api/email/status', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) return { configured: false, provider: 'none' };
    const data = (await res.json()) as Partial<EmailServiceStatusResponse>;
    return {
      configured: Boolean(data.configured),
      provider: data.provider === 'resend' ? 'resend' : 'none',
    };
  } catch {
    return { configured: false, provider: 'none' };
  }
}

export async function sendCheckedPaperResultEmail(params: {
  user: User;
  paper: PastPaper;
  recipientEmail: string;
  studentName?: string;
  comments?: PaperComment[];
  includePdfAttachment: boolean;
  scope?: PdfExportScope;
  currentPageNumber?: number;
  onStatus?: (stage: string) => void;
}): Promise<SendCheckedPaperOutcome> {
  const {
    user,
    paper,
    recipientEmail,
    studentName,
    comments = [],
    includePdfAttachment,
    scope = 'all',
    currentPageNumber = 1,
    onStatus,
  } = params;

  const trimmedEmail = recipientEmail.trim().toLowerCase();
  let pdfBase64: string | undefined;
  let pdfFilename: string | undefined;
  let pdfSkippedTooLarge = false;

  if (includePdfAttachment) {
    try {
      onStatus?.('Preparing annotated PDF attachment...');
      const renderAnnotatedFallbackPage = (page: PaperPage) =>
        renderExaminerAnnotatedImage({
          originalImageUrl: page.originalImageUrl,
          annotations: page.annotations,
          scoreAwarded: page.pageScoreAwarded,
          scoreTotal: page.pageScoreTotal,
          board: paper.board,
          paperCode: paper.paperCode,
        });

      const pdfBytes = await buildAnnotatedPdfBytes({
        paper,
        comments,
        rasterizeFallback: (url) => rasterizeImageToPngDataUrl(url, 860),
        renderAnnotatedFallback: renderAnnotatedFallbackPage,
        options: {
          scope,
          currentPageNumber,
          includeAnnotationsOverlay: true,
          includeCoverSummary: true,
          includeCorrectionsLog: true,
          includeMarkScheme: true,
          includeComments: comments.length > 0,
          includeFooter: true,
          studentName: studentName?.trim() || undefined,
        },
      });

      if (pdfBytes.byteLength <= MAX_EMAIL_PDF_ATTACHMENT_BYTES) {
        pdfBase64 = uint8ArrayToBase64(pdfBytes);
        pdfFilename = buildExportFilename(paper, scope, currentPageNumber);
      } else {
        pdfSkippedTooLarge = true;
      }
    } catch {
      // If PDF attachment fails to encode, still send the formatted score email
      pdfBase64 = undefined;
    }
  }

  try {
    onStatus?.(`Sending checked paper to ${trimmedEmail}...`);
    const idToken = await user.getIdToken();
    const res = await fetch('/api/examiner/email-result', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        recipientEmail: trimmedEmail,
        studentName: studentName?.trim() || undefined,
        paper: summarizePaperForEmail(paper),
        pdfBase64,
        pdfFilename,
      }),
    });

    const data = await parseApiJsonResponse<{
      ok?: boolean;
      id?: string;
      to?: string;
      attachedPdf?: boolean;
      error?: string;
      code?: SendCheckedPaperOutcome['code'];
    }>(res, 'Failed to send checked paper email');

    return {
      ok: Boolean(data.ok),
      attachedPdf: Boolean(data.attachedPdf),
      pdfSkippedTooLarge,
      to: data.to || trimmedEmail,
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Unable to send email. Please try again.';
    const lower = message.toLowerCase();
    const code: SendCheckedPaperOutcome['code'] = lower.includes('not configured')
      ? 'not_configured'
      : lower.includes('valid student email')
        ? 'invalid_input'
        : 'provider_error';
    return {
      ok: false,
      attachedPdf: false,
      pdfSkippedTooLarge,
      to: trimmedEmail,
      error: message,
      code,
    };
  }
}
