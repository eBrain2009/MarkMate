export const SUPPORT_EMAIL_PLACEHOLDER = '[YOUR_SUPPORT_EMAIL]';
export const COPYRIGHT_EMAIL_PLACEHOLDER = '[YOUR_COPYRIGHT_EMAIL]';
export const COUNTRY_PLACEHOLDER = '[YOUR_COUNTRY]';

export const NON_AFFILIATION_DISCLAIMER =
  'MarkMate is an independent study tool and is not affiliated with, sponsored by, or endorsed by Cambridge Assessment International Education (CAIE), Pearson Edexcel, OCR, International Baccalaureate (IB), WJEC, or any examination board.';

export const AI_ACCURACY_DISCLAIMER =
  'AI marks are study estimates only and may differ from official examiner marking.';

export const RIGHTS_CONFIRMATION_LABEL =
  'I confirm I own this file or have the right to upload and share it, and I agree to the Terms of Service and Copyright Policy.';

export type ReportReason = 'copyright' | 'spam' | 'metadata';

export const REPORT_REASON_OPTIONS: ReadonlyArray<{
  id: ReportReason;
  label: string;
  description: string;
}> = [
  {
    id: 'copyright',
    label: 'Copyright / unauthorized PDF',
    description:
      'Rights-holder takedown request or unauthorized copyrighted examination material.',
  },
  {
    id: 'spam',
    label: 'Spam / inappropriate',
    description:
      'Unrelated uploads, spam links, offensive text, or abusive content.',
  },
  {
    id: 'metadata',
    label: 'Wrong exam board / metadata',
    description:
      'Incorrect exam board, subject, paper code, or session label.',
  },
];

export interface PaperReportInput {
  kind?: 'paper_report' | 'dmca_takedown';
  paperId?: string;
  paperTitle?: string;
  paperUrl?: string;
  reason?: string;
  claimantName?: string;
  organization?: string;
  reporterEmail?: string;
  workDescription?: string;
  note?: string;
  goodFaithConfirmed?: boolean;
}

export interface ValidatedComplianceRecord {
  id: string;
  kind: 'paper_report' | 'dmca_takedown';
  paperId: string;
  paperTitle: string;
  paperUrl: string;
  reason: ReportReason;
  claimantName: string;
  organization: string;
  reporterEmail: string;
  note: string;
  createdAt: string;
}

function cleanField(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function isValidEmailFormat(raw: string): boolean {
  if (!raw) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw);
}

export function validateComplianceReportPayload(
  input: PaperReportInput,
  nowIso = new Date().toISOString()
): { ok: true; record: ValidatedComplianceRecord } | { ok: false; error: string } {
  const kind = input.kind === 'dmca_takedown' ? 'dmca_takedown' : 'paper_report';
  const paperId = cleanField(input.paperId, 128);
  const paperTitle = cleanField(input.paperTitle, 160);
  const paperUrl = cleanField(input.paperUrl, 300);
  const reporterEmail = cleanField(input.reporterEmail, 160);
  const claimantName = cleanField(input.claimantName, 120);
  const organization = cleanField(input.organization, 120);
  const workDescription = cleanField(input.workDescription, 600);
  const note = cleanField(input.note, 800);

  if (kind === 'dmca_takedown') {
    if (!claimantName) {
      return { ok: false, error: 'Please enter the claimant or authorized agent name.' };
    }
    if (!isValidEmailFormat(reporterEmail)) {
      return { ok: false, error: 'Please provide a valid contact email address.' };
    }
    if (!paperId && !paperUrl) {
      return {
        ok: false,
        error: 'Please enter the URL or Paper ID of the material to remove.',
      };
    }
    if (!workDescription && !note) {
      return {
        ok: false,
        error: 'Please describe the copyrighted work being claimed.',
      };
    }
    if (!input.goodFaithConfirmed) {
      return {
        ok: false,
        error:
          'Please confirm the good-faith belief and accuracy statement before submitting.',
      };
    }
  } else {
    const validReasons = new Set<string>(['copyright', 'spam', 'metadata']);
    if (!input.reason || !validReasons.has(input.reason)) {
      return { ok: false, error: 'Please select a report reason.' };
    }
    if (!paperId && !paperTitle) {
      return { ok: false, error: 'Missing paper reference for this report.' };
    }
    if (reporterEmail && !isValidEmailFormat(reporterEmail)) {
      return { ok: false, error: 'Please enter a valid email address or leave it blank.' };
    }
  }

  const reason: ReportReason =
    kind === 'dmca_takedown'
      ? 'copyright'
      : (input.reason as ReportReason);

  const id = `cmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  return {
    ok: true,
    record: {
      id,
      kind,
      paperId: paperId || 'unspecified',
      paperTitle: paperTitle || 'Reported Paper',
      paperUrl,
      reason,
      claimantName,
      organization,
      reporterEmail,
      note: workDescription || note,
      createdAt: nowIso,
    },
  };
}

export function buildDmcaMailtoHref(params: {
  paperId?: string;
  paperTitle?: string;
  paperUrl?: string;
  claimantName?: string;
  organization?: string;
  reporterEmail?: string;
  description?: string;
}): string {
  const subject = `[MarkMate DMCA Takedown] ${
    params.paperTitle || params.paperId || 'Copyright Removal Request'
  }`.slice(0, 140);

  const lines = [
    'To: MarkMate Designated Copyright Agent',
    `Email: ${COPYRIGHT_EMAIL_PLACEHOLDER}`,
    '',
    '1. Identification of copyrighted work claimed to have been infringed:',
    params.description?.trim() || '[Describe copyrighted work / syllabus / paper]',
    '',
    '2. Material claimed to be infringing (URL / Paper ID):',
    params.paperUrl?.trim() || params.paperId?.trim() || '[Paste MarkMate URL or Paper ID]',
    params.paperTitle ? `Title: ${params.paperTitle}` : '',
    '',
    '3. Rights holder / authorized agent contact information:',
    `Name: ${params.claimantName?.trim() || '[Your full name]'}`,
    params.organization?.trim() ? `Organization: ${params.organization.trim()}` : '',
    `Email: ${params.reporterEmail?.trim() || '[Your email address]'}`,
    '',
    '4. Statements:',
    '- I have a good-faith belief that use of the material in the manner complained of is not authorized by the copyright owner, its agent, or the law.',
    '- The information in this notice is accurate, and under penalty of perjury, I am authorized to act on behalf of the owner of an exclusive right that is allegedly infringed.',
  ].filter((l) => l !== '');

  return `mailto:${COPYRIGHT_EMAIL_PLACEHOLDER}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(lines.join('\n'))}`;
}
