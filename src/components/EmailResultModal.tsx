import type { User } from 'firebase/auth';
import { useEffect, useMemo, useState } from 'react';
import { AI_ACCURACY_DISCLAIMER } from '../utils/compliance';
import { computeGradeBand, computePaperTotals } from '../utils/pdfExport';
import {
  buildMailtoFallbackUrl,
  isValidRecipientEmail,
} from '../utils/resultEmail';
import {
  fetchEmailServiceStatus,
  sendCheckedPaperResultEmail,
} from '../utils/sendPaperEmailClient';
import type { PaperComment, PastPaper } from '../types';
import { AiCheckBurstMark, Mail, MailCheck, Send, X } from './HandIcons';
import { InkCircle, InkTick, MessyNote } from './HandMarks';

interface EmailResultModalProps {
  open: boolean;
  user: User | null;
  paper: PastPaper;
  comments?: PaperComment[];
  defaultRecipientEmail?: string;
  defaultStudentName?: string;
  currentPageNumber?: number;
  onClose: () => void;
  onRequireAuth: () => void;
  onEmailSent?: (to: string, attachedPdf: boolean) => void;
}

export function EmailResultModal({
  open,
  user,
  paper,
  comments = [],
  defaultRecipientEmail = '',
  defaultStudentName = '',
  currentPageNumber = 1,
  onClose,
  onRequireAuth,
  onEmailSent,
}: EmailResultModalProps) {
  const [recipientEmail, setRecipientEmail] = useState(defaultRecipientEmail);
  const [studentName, setStudentName] = useState(defaultStudentName);
  const [includePdfAttachment, setIncludePdfAttachment] = useState(true);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  const totals = useMemo(() => computePaperTotals(paper), [paper]);
  const accuracyPct =
    totals.total > 0 ? Math.round((totals.awarded / totals.total) * 100) : null;
  const gradeBand = accuracyPct !== null ? computeGradeBand(accuracyPct) : null;

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSentMessage(null);
    setStatusText(null);
    if (!recipientEmail && defaultRecipientEmail) {
      setRecipientEmail(defaultRecipientEmail);
    }
    if (!studentName && defaultStudentName) {
      setStudentName(defaultStudentName);
    }

    let cancelled = false;
    void fetchEmailServiceStatus().then((status) => {
      if (!cancelled) setEmailConfigured(status.configured);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    open,
    sending,
    onClose,
    defaultRecipientEmail,
    defaultStudentName,
    recipientEmail,
    studentName,
  ]);

  const mailtoUrl = useMemo(
    () =>
      buildMailtoFallbackUrl({
        recipientEmail,
        paper,
        studentName: studentName.trim() || undefined,
      }),
    [recipientEmail, paper, studentName]
  );

  if (!open) return null;

  const validEmail = isValidRecipientEmail(recipientEmail);

  async function handleSend() {
    setErrorMsg(null);
    setSentMessage(null);

    if (!user || !user.emailVerified) {
      onClose();
      onRequireAuth();
      return;
    }

    if (!validEmail) {
      setErrorMsg('Please enter a valid student email address.');
      return;
    }

    setSending(true);
    setStatusText('Preparing email report...');

    const outcome = await sendCheckedPaperResultEmail({
      user,
      paper,
      recipientEmail,
      studentName: studentName.trim() || undefined,
      comments,
      includePdfAttachment,
      scope: 'all',
      currentPageNumber,
      onStatus: (stage) => setStatusText(stage),
    });

    setSending(false);
    setStatusText(null);

    if (!outcome.ok) {
      setErrorMsg(
        outcome.error || 'Could not send email. You can also open it in your mail app below.'
      );
      return;
    }

    const attachmentNote = outcome.attachedPdf
      ? ' with annotated PDF attached'
      : outcome.pdfSkippedTooLarge
        ? ' (PDF exceeded 8 MB so the full summary was sent)'
        : '';
    const msg = `Emailed checked paper to ${outcome.to}${attachmentNote}.`;
    setSentMessage(msg);
    onEmailSent?.(outcome.to, outcome.attachedPdf);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-result-modal-title"
      data-testid="email-result-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) onClose();
      }}
    >
      <div className="flex w-full sm:max-w-lg max-h-[90dvh] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Ruled Exam-Sheet Header */}
        <div className="exam-lined-sheet flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 py-4 pr-4 pl-11 sm:pr-5 sm:pl-12">
          <div className="min-w-0 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-800 ring-1 ring-blue-200/80">
              {sentMessage ? (
                <MailCheck className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              ) : (
                <Mail className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2
                  id="email-result-modal-title"
                  className="font-hand text-[26px] font-bold leading-none text-slate-900"
                >
                  Email Checked Paper
                </h2>
                <MessyNote tone="red" rotate={-3} className="text-lg leading-none">
                  to inbox!
                </MessyNote>
              </div>
              <p className="mt-1 truncate text-xs text-slate-600">
                {paper.title} · {paper.board} · {paper.paperCode}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            aria-label="Close email dialog"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="subtle-scrollbar flex-1 overflow-y-auto space-y-4 px-5 py-4">
          {/* Score Strip */}
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div>
              <div className="text-[11px] font-medium text-slate-500">Score</div>
              <div className="mt-1">
                {totals.total > 0 ? (
                  <InkCircle tone="red" className="px-1.5 py-0">
                    <span className="font-mono text-sm font-bold tabular-nums text-[#dc2626] dark:text-[#ff5a5f]">
                      {totals.awarded}/{totals.total}
                    </span>
                  </InkCircle>
                ) : (
                  <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                    Checked
                  </span>
                )}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {accuracyPct !== null && gradeBand
                  ? `${accuracyPct}% · Band ${gradeBand.grade}`
                  : 'Ready to send'}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500">Pages</div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                {totals.checkedPages}/{totals.totalPages}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">marked</div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500">Includes</div>
              <div className="mt-1 text-xs font-semibold text-slate-900">
                {includePdfAttachment ? 'PDF + Summary' : 'Summary only'}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Red-ink report
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="email-result-recipient"
              className="block text-xs font-semibold text-slate-900"
            >
              Student email address
            </label>
            <input
              id="email-result-recipient"
              type="email"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              disabled={sending}
              placeholder="student@school.edu"
              autoComplete="email"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="email-result-student-name"
              className="block text-xs font-semibold text-slate-900"
            >
              Student name{' '}
              <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <input
              id="email-result-student-name"
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              disabled={sending}
              placeholder="e.g. Ali Hassan"
              maxLength={80}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none disabled:opacity-50"
            />
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
            <input
              type="checkbox"
              checked={includePdfAttachment}
              disabled={sending}
              onChange={(e) => setIncludePdfAttachment(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900">
                Attach annotated PDF report (up to 8 MB)
              </div>
              <div className="text-[11px] text-slate-500">
                Sends the marked red-ink pages, score summary table, and examiner notes as a PDF attachment.
              </div>
            </div>
          </label>

          {emailConfigured === false && !sentMessage && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-1.5">
              <p className="font-semibold">
                Direct inbox delivery isn&apos;t connected yet
              </p>
              <p className="text-[11px] leading-relaxed text-amber-900">
                Add <code className="font-mono font-semibold">RESEND_API_KEY</code> (and optional{' '}
                <code className="font-mono font-semibold">EMAIL_FROM</code>) in Secrets to send automatically from MarkMate. For now, use &ldquo;Open in Mail App&rdquo; below to send immediately.
              </p>
            </div>
          )}

          {sending && statusText && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-medium text-blue-900"
            >
              <AiCheckBurstMark className="check-burst-spin h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{statusText}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900"
            >
              {errorMsg}
            </div>
          )}

          {sentMessage && !errorMsg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-900"
            >
              <InkTick size={18} />
              <span>{sentMessage}</span>
            </div>
          )}

          <p className="text-[11px] text-slate-500 leading-snug">
            {AI_ACCURACY_DISCLAIMER}
          </p>
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:py-3.5">
          <a
            href={mailtoUrl}
            className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-3.5 py-2 font-hand text-[16px] font-bold leading-none text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open in Mail App</span>
          </a>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className="min-h-[40px] sm:min-h-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-hand text-[17px] font-bold leading-none text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              {sentMessage ? 'Done' : 'Cancel'}
            </button>

            <button
              type="button"
              disabled={sending || !validEmail}
              onClick={() => void handleSend()}
              data-testid="confirm-send-email-btn"
              className="inline-flex min-h-[42px] sm:min-h-0 items-center justify-center gap-2 rounded-lg bg-blue-800 px-5 py-2 font-hand text-[19px] font-bold leading-none tracking-wide text-white hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{sending ? 'Sending...' : 'Send Email'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
