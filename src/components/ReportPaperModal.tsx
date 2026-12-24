import { CheckCircle2, Flag, Loader2, Mail, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { PastPaper } from '../types';
import { parseApiJsonResponse } from '../utils/apiResponse';
import {
  buildDmcaMailtoHref,
  COPYRIGHT_EMAIL_PLACEHOLDER,
  REPORT_REASON_OPTIONS,
  type ReportReason,
} from '../utils/compliance';

interface ReportPaperModalProps {
  paper: PastPaper;
  onClose: () => void;
  onOpenDmcaPage?: () => void;
}

export function ReportPaperModal({
  paper,
  onClose,
  onOpenDmcaPage,
}: ReportPaperModalProps) {
  const [reason, setReason] = useState<ReportReason>('copyright');
  const [note, setNote] = useState('');
  const [reporterEmail, setReporterEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const paperUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/studio/${encodeURIComponent(paper.id)}`
      : `/studio/${paper.id}`;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/compliance/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'paper_report',
          paperId: paper.id,
          paperTitle: paper.title,
          paperUrl,
          reason,
          reporterEmail,
          note,
        }),
      });
      const payload = await parseApiJsonResponse<{
        ok?: boolean;
        referenceId?: string;
        error?: string;
      }>(res, 'Could not submit report');

      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || 'Could not submit report.');
      }

      setSubmittedRef(payload.referenceId || 'LOGGED');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to send report right now.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 shrink-0">
              <Flag className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="report-modal-title"
                className="font-display text-base font-bold text-slate-900"
              >
                Report / Takedown
              </h2>
              <p className="text-xs text-slate-500 truncate max-w-[260px]">
                {paper.title}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {submittedRef ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  Report received (Ref: <span className="font-mono">{submittedRef}</span>)
                </p>
                <p className="mt-1 leading-relaxed">
                  Our moderation review queue has logged this paper. If you are a copyright owner requesting formal DMCA removal, you can also open our DMCA form or send a signed notice directly.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                {onOpenDmcaPage && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDmcaPage();
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Open DMCA Form
                  </button>
                )}
                <a
                  href={buildDmcaMailtoHref({
                    paperId: paper.id,
                    paperTitle: paper.title,
                    paperUrl,
                    reporterEmail,
                    description: note,
                  })}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Email Notice</span>
                </a>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
              >
                {errorMsg}
              </div>
            )}

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-slate-700 mb-1.5">
                Reason for report
              </legend>
              {REPORT_REASON_OPTIONS.map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                    reason === opt.id
                      ? 'border-blue-800 bg-blue-50/60'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="report-reason"
                    checked={reason === opt.id}
                    onChange={() => setReason(opt.id)}
                    className="mt-0.5 h-3.5 w-3.5 border-slate-300 text-blue-800 focus:ring-blue-800"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-900">
                      {opt.label}
                    </span>
                    <span className="block text-[11px] text-slate-500 leading-snug">
                      {opt.description}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>

            <div>
              <label
                htmlFor="report-note"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Additional details <span className="text-slate-400">(optional)</span>
              </label>
              <textarea
                id="report-note"
                rows={2}
                maxLength={600}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Include copyrighted work title, metadata fix, or context..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="report-email"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Your contact email <span className="text-slate-400">(optional)</span>
              </label>
              <input
                id="report-email"
                type="email"
                value={reporterEmail}
                onChange={(e) => setReporterEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
              <span>Urgent copyright claim? Email {COPYRIGHT_EMAIL_PLACEHOLDER}</span>
              {onOpenDmcaPage && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDmcaPage();
                  }}
                  className="font-semibold text-blue-800 hover:underline whitespace-nowrap shrink-0"
                >
                  DMCA Form
                </button>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {submitting && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>{submitting ? 'Sending...' : 'Submit Report'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
