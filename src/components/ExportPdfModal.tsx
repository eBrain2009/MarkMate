import {
  CheckCircle2,
  FileDown,
  FileText,
  Loader2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { PastPaper } from '../types';
import { renderExaminerAnnotatedImage } from '../utils/examinerCanvas';
import {
  buildAnnotatedPdfBytes,
  buildExportFilename,
  computeCorrectionCounts,
  computeGradeBand,
  computePaperTotals,
  estimateExportPdfPageCount,
  getExportScopePages,
  triggerPdfDownload,
  type PdfExportScope,
} from '../utils/pdfExport';
import { rasterizeImageToPngDataUrl } from '../utils/pdfExtractor';

interface ExportPdfModalProps {
  open: boolean;
  paper: PastPaper;
  currentPageNumber?: number;
  onClose: () => void;
}

export function ExportPdfModal({
  open,
  paper,
  currentPageNumber = 1,
  onClose,
}: ExportPdfModalProps) {
  const fullTotals = useMemo(() => computePaperTotals(paper), [paper]);
  const hasCheckedPages = fullTotals.checkedPages > 0;
  const hasPartialChecks =
    hasCheckedPages && fullTotals.checkedPages < fullTotals.totalPages;
  const hasSchemeData = Boolean(
    paper.markSchemeSummary ||
      (paper.markSchemeSources && paper.markSchemeSources.length > 0)
  );

  const [scope, setScope] = useState<PdfExportScope>('all');
  const [includeAnnotationsOverlay, setIncludeAnnotationsOverlay] =
    useState(true);
  const [includeCoverSummary, setIncludeCoverSummary] = useState(true);
  const [includeCorrectionsLog, setIncludeCorrectionsLog] = useState(true);
  const [includeMarkScheme, setIncludeMarkScheme] = useState(true);
  const [includeFooter, setIncludeFooter] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setDoneMessage(null);
    setProgressLabel(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, exporting, onClose]);

  const scopedPages = useMemo(
    () => getExportScopePages(paper, scope, currentPageNumber),
    [paper, scope, currentPageNumber]
  );

  const scopedTotals = useMemo(
    () => computePaperTotals({ ...paper, pages: scopedPages }),
    [paper, scopedPages]
  );

  const scopedCorrections = useMemo(
    () => computeCorrectionCounts(scopedPages),
    [scopedPages]
  );

  const hasScopedDetails = useMemo(
    () =>
      scopedPages.some(
        (p) => p.annotations.length > 0 || p.criteria.length > 0
      ),
    [scopedPages]
  );

  const accuracyPct =
    scopedTotals.total > 0
      ? Math.round((scopedTotals.awarded / scopedTotals.total) * 100)
      : null;

  const gradeBand = accuracyPct !== null ? computeGradeBand(accuracyPct) : null;

  const estimatedPages = useMemo(
    () =>
      estimateExportPdfPageCount(paper, {
        scope,
        currentPageNumber,
        includeAnnotationsOverlay,
        includeCoverSummary,
        includeCorrectionsLog,
        includeMarkScheme: hasSchemeData ? includeMarkScheme : false,
        includeFooter,
      }),
    [
      paper,
      scope,
      currentPageNumber,
      includeAnnotationsOverlay,
      includeCoverSummary,
      includeCorrectionsLog,
      includeMarkScheme,
      hasSchemeData,
      includeFooter,
    ]
  );

  const filename = useMemo(
    () => buildExportFilename(paper, scope, currentPageNumber),
    [paper, scope, currentPageNumber]
  );

  if (!open) return null;

  async function handleExport() {
    setErrorMsg(null);
    setDoneMessage(null);
    setExporting(true);

    try {
      let preparedPaper = paper;

      if (includeAnnotationsOverlay) {
        const pagesNeedingRender = scopedPages.filter(
          (p) => !p.annotatedImageUrl && p.annotations.length > 0
        );

        if (pagesNeedingRender.length > 0) {
          setProgressLabel(
            `Drawing examiner marks on ${pagesNeedingRender.length} ${
              pagesNeedingRender.length === 1 ? 'page' : 'pages'
            }...`
          );
          const renderedMap = new Map<number, string>();
          for (const p of pagesNeedingRender) {
            const annotatedImageUrl = await renderExaminerAnnotatedImage({
              originalImageUrl: p.originalImageUrl,
              annotations: p.annotations,
              scoreAwarded: p.pageScoreAwarded,
              scoreTotal: p.pageScoreTotal,
              board: paper.board,
              paperCode: paper.paperCode,
            });
            renderedMap.set(p.pageNumber, annotatedImageUrl);
          }

          preparedPaper = {
            ...paper,
            pages: paper.pages.map((p) => {
              const rendered = renderedMap.get(p.pageNumber);
              return rendered ? { ...p, annotatedImageUrl: rendered } : p;
            }),
          };
        }
      }

      setProgressLabel('Assembling PDF report & score breakdowns...');
      const pdfBytes = await buildAnnotatedPdfBytes({
        paper: preparedPaper,
        rasterizeFallback: (url) => rasterizeImageToPngDataUrl(url, 1080),
        options: {
          scope,
          currentPageNumber,
          includeAnnotationsOverlay,
          includeCoverSummary,
          includeCorrectionsLog,
          includeMarkScheme: hasSchemeData ? includeMarkScheme : false,
          includeFooter,
        },
      });

      triggerPdfDownload(pdfBytes, filename);
      setDoneMessage(`Downloaded ${filename}`);
      setProgressLabel(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to export annotated PDF file.'
      );
      setProgressLabel(null);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-pdf-modal-title"
      data-testid="export-pdf-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting) onClose();
      }}
    >
      <div className="flex w-full sm:max-w-lg max-h-[88dvh] sm:max-h-[90vh] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 px-5 py-3.5 sm:py-4">
          <div className="min-w-0">
            <h2
              id="export-pdf-modal-title"
              className="font-display text-base font-bold text-slate-900"
            >
              Export Annotated PDF
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {paper.title} · {paper.board} · {paper.paperCode}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Close export dialog"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-4 sm:space-y-5 px-5 py-3.5 sm:py-4">
          {/* Paper Score & Corrections Snapshot */}
          <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Score
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900">
                {scopedTotals.total > 0
                  ? `${scopedTotals.awarded}/${scopedTotals.total}`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-500">
                {accuracyPct !== null && gradeBand
                  ? `${accuracyPct}% · Band ${gradeBand.grade}`
                  : 'Unscored'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Corrections
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900">
                {scopedCorrections.total}
              </div>
              <div className="text-[11px] text-slate-500">
                {scopedCorrections.awarded} ok · {scopedCorrections.deducted} lost
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Export Size
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900">
                ~{estimatedPages} {estimatedPages === 1 ? 'pg' : 'pgs'}
              </div>
              <div className="text-[11px] text-slate-500">
                {scopedPages.length}{' '}
                {scopedPages.length === 1 ? 'paper page' : 'paper pages'}
              </div>
            </div>
          </div>

          {/* Scope Selector */}
          <div>
            <div className="text-xs font-semibold text-slate-900">
              Pages to include
            </div>
            <div
              role="radiogroup"
              aria-label="PDF export page scope"
              className="mt-2 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1"
            >
              {(
                [
                  {
                    id: 'all' as const,
                    label: 'Full Paper',
                    sub: `${paper.pages.length} pgs`,
                    disabled: false,
                  },
                  {
                    id: 'checked' as const,
                    label: 'Checked Only',
                    sub: `${fullTotals.checkedPages} pgs`,
                    disabled: !hasCheckedPages || !hasPartialChecks,
                  },
                  {
                    id: 'current' as const,
                    label: `Page ${currentPageNumber}`,
                    sub: 'Single page',
                    disabled: false,
                  },
                ]
              ).map((opt) => {
                const active = scope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={opt.disabled}
                    onClick={() => setScope(opt.id)}
                    className={`rounded-md px-2 py-2 text-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <div className="text-xs font-semibold whitespace-nowrap">
                      {opt.label}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-500">
                      {opt.sub}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Export Content Toggles */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-900">
              Included annotations &amp; report sections
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              <label className="flex items-start gap-3 px-3.5 py-3 cursor-pointer hover:bg-slate-50/70">
                <input
                  type="checkbox"
                  checked={includeAnnotationsOverlay}
                  onChange={(e) => setIncludeAnnotationsOverlay(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Marked corrections overlay on paper pages
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Draws red-ink ticks, crosses, mark codes, margin notes, and score stamps onto each page.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 px-3.5 py-3 ${
                  hasCheckedPages || hasSchemeData
                    ? 'cursor-pointer hover:bg-slate-50/70'
                    : 'opacity-50 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  checked={includeCoverSummary && (hasCheckedPages || hasSchemeData)}
                  disabled={!hasCheckedPages && !hasSchemeData}
                  onChange={(e) => setIncludeCoverSummary(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Score summary cover &amp; page-by-page table
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Adds overall marks, grade band, visual accuracy bars, and per-page score breakdown.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 px-3.5 py-3 ${
                  hasScopedDetails
                    ? 'cursor-pointer hover:bg-slate-50/70'
                    : 'opacity-50 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  checked={includeCorrectionsLog && hasScopedDetails}
                  disabled={!hasScopedDetails}
                  onChange={(e) => setIncludeCorrectionsLog(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Detailed marked corrections &amp; criteria breakdown
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Lists every awarded, deducted, and guidance note alongside question criteria and scheme points.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 px-3.5 py-3 ${
                  hasSchemeData
                    ? 'cursor-pointer hover:bg-slate-50/70'
                    : 'opacity-50 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  checked={includeMarkScheme && hasSchemeData}
                  disabled={!hasSchemeData}
                  onChange={(e) => setIncludeMarkScheme(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Marking scheme summary &amp; reference sources
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Includes the full syllabus marking guidance and source citations at the end of the PDF.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 px-3.5 py-3 cursor-pointer hover:bg-slate-50/70">
                <input
                  type="checkbox"
                  checked={includeFooter}
                  onChange={(e) => setIncludeFooter(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Running page footers &amp; page numbers
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Stamps paper code, per-page score, and PDF page numbers along a margin strip below each page.
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Filename Preview */}
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate font-mono">{filename}</span>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900"
            >
              {errorMsg}
            </div>
          )}

          {doneMessage && !errorMsg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-900"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span className="truncate">{doneMessage}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="min-h-[40px] sm:min-h-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            {doneMessage ? 'Done' : 'Cancel'}
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            data-testid="confirm-export-pdf-btn"
            className="inline-flex min-h-[42px] sm:min-h-0 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {exporting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>{progressLabel ?? 'Building PDF...'}</span>
              </>
            ) : (
              <>
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download PDF Report</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
