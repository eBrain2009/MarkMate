import { sanitizeSecretValue } from '../utils/openrouter.ts';
import {
  buildCheckedPaperEmailContent,
  DEFAULT_EMAIL_FROM,
  isValidPdfBase64Payload,
  isValidRecipientEmail,
  sanitizeAttachmentFilename,
  sanitizeEmailHeaderValue,
  type EmailPaperPayloadInput,
} from '../utils/resultEmail.ts';

export const RESEND_EMAILS_API_URL = 'https://api.resend.com/emails';

export interface EmailRuntimeEnv {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  APP_URL?: string;
}

function getRuntimeEnv(env?: EmailRuntimeEnv): EmailRuntimeEnv {
  if (env) return env;
  if (typeof process !== 'undefined' && process.env) {
    return process.env;
  }
  return {};
}

export function getEmailServiceStatus(env?: EmailRuntimeEnv): {
  configured: boolean;
  provider: 'resend' | 'none';
} {
  const resolved = getRuntimeEnv(env);
  const apiKey = sanitizeSecretValue(resolved.RESEND_API_KEY);
  const ready = Boolean(apiKey && apiKey !== 'MY_RESEND_API_KEY');
  return {
    configured: ready,
    provider: ready ? 'resend' : 'none',
  };
}

export interface SendCheckedPaperEmailResult {
  ok: true;
  id: string;
  to: string;
  attachedPdf: boolean;
}

export class EmailServiceError extends Error {
  status: number;
  code: 'not_configured' | 'invalid_input' | 'provider_error';
  constructor(
    status: number,
    code: 'not_configured' | 'invalid_input' | 'provider_error',
    message: string
  ) {
    super(message);
    this.name = 'EmailServiceError';
    this.status = status;
    this.code = code;
  }
}

export async function sendCheckedPaperEmail(params: {
  recipientEmail: string;
  studentName?: string;
  paper: EmailPaperPayloadInput;
  pdfBase64?: string;
  pdfFilename?: string;
  replyToEmail?: string;
  env?: EmailRuntimeEnv;
}): Promise<SendCheckedPaperEmailResult> {
  const resolved = getRuntimeEnv(params.env);
  const apiKey = sanitizeSecretValue(resolved.RESEND_API_KEY);
  if (!apiKey || apiKey === 'MY_RESEND_API_KEY') {
    throw new EmailServiceError(
      400,
      'not_configured',
      'Email delivery is not configured yet. Add RESEND_API_KEY in Settings > Secrets (or Cloudflare Worker Secrets) to send checked papers directly by email.'
    );
  }

  if (!isValidRecipientEmail(params.recipientEmail)) {
    throw new EmailServiceError(
      400,
      'invalid_input',
      'Enter a valid student email address.'
    );
  }

  const toEmail = params.recipientEmail.trim().toLowerCase();
  const fromAddress =
    sanitizeEmailHeaderValue(resolved.EMAIL_FROM, 140) || DEFAULT_EMAIL_FROM;

  let attachedPdf = false;
  let cleanedPdfBase64: string | undefined;
  let safeFilename = 'markmate-checked-paper.pdf';

  if (typeof params.pdfBase64 === 'string' && params.pdfBase64.trim()) {
    const compact = params.pdfBase64.replace(/\s+/g, '');
    if (!isValidPdfBase64Payload(compact)) {
      throw new EmailServiceError(
        400,
        'invalid_input',
        'Attached PDF file is invalid or exceeds the 8 MB email limit.'
      );
    }
    cleanedPdfBase64 = compact;
    safeFilename = sanitizeAttachmentFilename(params.pdfFilename);
    attachedPdf = true;
  }

  const built = buildCheckedPaperEmailContent({
    paper: params.paper,
    studentName: params.studentName,
    hasPdfAttachment: attachedPdf,
    appUrl: sanitizeSecretValue(resolved.APP_URL),
  });

  const payload: Record<string, unknown> = {
    from: fromAddress,
    to: [toEmail],
    subject: built.subject,
    html: built.html,
    text: built.text,
  };

  if (params.replyToEmail && isValidRecipientEmail(params.replyToEmail)) {
    payload.reply_to = params.replyToEmail.trim().toLowerCase();
  }

  if (attachedPdf && cleanedPdfBase64) {
    payload.attachments = [
      {
        filename: safeFilename,
        content: cleanedPdfBase64,
      },
    ];
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  let res: Response;
  try {
    res = await fetch(RESEND_EMAILS_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Email delivery timed out. Please try again.'
        : 'Unable to reach email delivery service. Please try again.';
    throw new EmailServiceError(500, 'provider_error', msg);
  } finally {
    clearTimeout(timer);
  }

  const rawText = await res.text();
  let data: { id?: string; message?: string; name?: string } = {};
  try {
    data = rawText ? (JSON.parse(rawText) as typeof data) : {};
  } catch {
    // non-JSON response
  }

  if (!res.ok) {
    const status = res.status === 429 ? 429 : 400;
    const msg =
      data.message ||
      (res.status === 401
        ? 'Email delivery authentication failed. Check RESEND_API_KEY in Settings > Secrets.'
        : `Email delivery failed (HTTP ${res.status}).`);
    throw new EmailServiceError(status, 'provider_error', msg.slice(0, 260));
  }

  return {
    ok: true,
    id: data.id || `email-${Date.now()}`,
    to: toEmail,
    attachedPdf,
  };
}
