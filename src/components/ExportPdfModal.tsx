import { useEffect, useMemo, useState } from 'react';
import type { PaperComment, PaperPage, PastPaper } from '../types';
import { renderExaminerAnnotatedImage } from '../utils/examinerCanvas';
import { AI_ACCURACY_DISCLAIMER } from '../utils/compliance';
import {
  buildAnnotatedPdfBytes,
  buildExportFilename,
  computeCorrectionCounts,
  computeGradeBand,
  computePaperTotals,
  estimateExportPdfPageCount,
  getExportScopePages,
  triggerPdfDownload,
  type PdfExportProgress,
  type PdfExportScope,
} from '../utils/pdfExport';
import { rasterizeImageToPngDataUrl } from '../utils/pdfExtractor';
import { AiCheckBurstMark, FileDown, FileText, X } from './HandIcons';
import { InkCircle, InkTick, MessyNote } from './HandMarks';

interface ExportPdfModalProps {
  open: boolean;
  paper: PastPaper;
  comments?: PaperComment[];
  defaultStudentName?: string;
  currentPageNumber?: number;
  onClose: () => void;
}

export function ExportPdfModal({
  open,
  paper,
  comments = [],
  defaultStudentName = '',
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
  const hasComments = comments.length > 0;

  const [scope, setScope] = useState<PdfExportScope>('all');
  const [studentName, setStudentName] = useState(defaultStudentName);
  const [includeAnnotationsOverlay, setIncludeAnnotationsOverlay] =
    useState(true);
  const [includeCoverSummary, setIncludeCoverSummary] = useState(true);
  const [includeCorrectionsLog, setIncludeCorrectionsLog] = useState(true);
  const [includeMarkScheme, setIncludeMarkScheme] = useState(true);
  const [includeComments, setIncludeComments] = useState(true);
  const [includeFooter, setIncludeFooter] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<PdfExportProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setDoneMessage(null);
    setProgress(null);
    if (!studentName && defaultStudentName) {
      setStudentName(defaultStudentName);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, exporting, onClose, defaultStudentName, studentName]);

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
        includeComments: hasComments ? includeComments : false,
        includeFooter,
        commentsCount: comments.length,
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
      includeComments,
      hasComments,
      comments.length,
      includeFooter,
    ]
  );

  const filename = useMemo(
    () => buildExportFilename(paper, scope, currentPageNumber),
    [paper, scope, currentPageNumber]
  );

  if (!open) return null;

  const progressPct =
    progress && progress.total > 0
      ? Math.max(8, Math.min(100, Math.round((progress.current / progress.total) * 100)))
      : 16;

  async function renderAnnotatedFallbackPage(page: PaperPage): Promise<string> {
    return renderExaminerAnnotatedImage({
      originalImageUrl: page.originalImageUrl,
      annotations: page.annotations,
      scoreAwarded: page.pageScoreAwarded,
      scoreTotal: page.pageScoreTotal,
      board: paper.board,
      paperCode: paper.paperCode,
    });
  }

  async function handleExport() {
    setErrorMsg(null);
    setDoneMessage(null);
    setExporting(true);
    setProgress({
      stage: 'Preparing annotated pages...',
      current: 0,
      total: Math.max(1, scopedPages.length + 1),
    });

    try {
      let preparedPaper = paper;

      if (includeAnnotationsOverlay) {
        const pagesNeedingRender = scopedPages.filter(
          (p) => !p.annotatedImageUrl && p.annotations.length > 0
        );

        if (pagesNeedingRender.length > 0) {
          setProgress({
            stage: `Drawing red-ink marks on ${pagesNeedingRender.length} ${
              pagesNeedingRender.length === 1 ? 'page' : 'pages'
            }...`,
            current: 0,
            total: pagesNeedingRender.length + scopedPages.length,
          });
          const renderedMap = new Map<number, string>();
          for (let i = 0; i < pagesNeedingRender.length; i += 1) {
            const p = pagesNeedingRender[i];
            const annotatedImageUrl = await renderAnnotatedFallbackPage(p);
            renderedMap.set(p.pageNumber, annotatedImageUrl);
            setProgress({
              stage: `Drawing marks on page ${p.pageNumber}...`,
              current: i + 1,
              total: pagesNeedingRender.length + scopedPages.length,
            });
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

      const pdfBytes = await buildAnnotatedPdfBytes({
        paper: preparedPaper,
        comments: hasComments && includeComments ? comments : [],
        rasterizeFallback: (url) => rasterizeImageToPngDataUrl(url, 1080),
        renderAnnotatedFallback: renderAnnotatedFallbackPage,
        onProgress: (nextProgress) => setProgress(nextProgress),
        options: {
          scope,
          currentPageNumber,
          includeAnnotationsOverlay,
          includeCoverSummary,
          includeCorrectionsLog,
          includeMarkScheme: hasSchemeData ? includeMarkScheme : false,
          includeComments: hasComments ? includeComments : false,
          includeFooter,
          studentName: studentName.trim() || undefined,
        },
      });

      triggerPdfDownload(pdfBytes, filename);
      setDoneMessage(`Downloaded ${filename}`);
      setProgress(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to export annotated PDF file.'
      );
      setProgress(null);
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting) onClose();
      }}
    >
      <div className="flex w-full sm:max-w-lg max-h-[90dvh] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Ruled Exam-Sheet Header */}
        <div className="exam-lined-sheet flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 py-4 pr-4 pl-11 sm:pr-5 sm:pl-12">
          <div className="min-w-0 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-[#dc2626] ring-1 ring-red-200/80 dark:text-[#ff5a5f]">
              <AiCheckBurstMark className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2
                  id="export-pdf-modal-title"
                  className="font-hand text-[26px] font-bold leading-none text-slate-900"
                >
                  Export Annotated PDF
                </h2>
                <MessyNote tone="red" rotate={-3} className="text-lg leading-none">
                  ready!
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
            disabled={exporting}
            aria-label="Close export dialog"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="subtle-scrollbar flex-1 overflow-y-auto space-y-4 px-5 py-4">
          {/* Compact Score & Marks Summary Strip */}
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                Score
              </div>
              <div className="mt-1">
                {scopedTotals.total > 0 ? (
                  <InkCircle tone="red" className="px-1.5 py-0">
                    <span className="font-mono text-sm font-bold tabular-nums text-[#dc2626] dark:text-[#ff5a5f]">
                      {scopedTotals.awarded}/{scopedTotals.total}
                    </span>
                  </InkCircle>
                ) : (
                  <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                    —
                  </span>
                )}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {accuracyPct !== null && gradeBand
                  ? `${accuracyPct}% · Band ${gradeBand.grade}`
                  : 'Unscored'}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500">
                Mark items
              </div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                {scopedCorrections.total + (hasComments ? comments.length : 0)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {scopedCorrections.awarded} ok · {scopedCorrections.deducted} lost
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500">
                Est. length
              </div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                ~{estimatedPages} {estimatedPages === 1 ? 'page' : 'pages'}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {scopedPages.length}{' '}
                {scopedPages.length === 1 ? 'script page' : 'script pages'}
              </div>
            </div>
          </div>

          {/* Optional Candidate Name for Printed Header */}
          <div className="space-y-1.5">
            <label
              htmlFor="export-candidate-name"
              className="block text-xs font-semibold text-slate-900"
            >
              Student / candidate name{' '}
              <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <input
              id="export-candidate-name"
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              disabled={exporting}
              placeholder="e.g. Ali Hassan"
              maxLength={80}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-50"
            />
          </div>

          {/* Scope Selector */}
          <div>
            <div className="text-xs font-semibold text-slate-900">
              Pages to include
            </div>
            <div
              role="radiogroup"
              aria-label="PDF export page scope"
              className="mt-2 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1"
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
                    disabled={opt.disabled || exporting}
                    onClick={() => setScope(opt.id)}
                    className={`rounded-lg px-2 py-2 text-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <div className="font-hand text-[17px] font-bold leading-none whitespace-nowrap">
                      {opt.label}
                    </div>
                    <div className="mt-0.5 text-[10px] font-mono tabular-nums text-slate-500">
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
              Included marks &amp; report sections
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              <label className="flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={includeAnnotationsOverlay}
                  disabled={exporting}
                  onChange={(e) => setIncludeAnnotationsOverlay(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Red-ink marks overlay on paper pages
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Embeds ticks, crosses, mark codes, margin notes, and score stamps right on each page.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 px-3.5 py-2.5 ${
                  hasCheckedPages || hasSchemeData
                    ? 'cursor-pointer hover:bg-slate-50'
                    : 'opacity-50 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  checked={includeCoverSummary && (hasCheckedPages || hasSchemeData)}
                  disabled={exporting || (!hasCheckedPages && !hasSchemeData)}
                  onChange={(e) => setIncludeCoverSummary(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Score summary cover &amp; page table
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Adds overall marks, grade band, visual accuracy bars, and page-by-page breakdown.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 px-3.5 py-2.5 ${
                  hasScopedDetails
                    ? 'cursor-pointer hover:bg-slate-50'
                    : 'opacity-50 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  checked={includeCorrectionsLog && hasScopedDetails}
                  disabled={exporting || !hasScopedDetails}
                  onChange={(e) => setIncludeCorrectionsLog(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Examiner comments &amp; question breakdown
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Lists every awarded, deducted, and guidance note alongside question criteria.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 px-3.5 py-2.5 ${
                  hasSchemeData
                    ? 'cursor-pointer hover:bg-slate-50'
                    : 'opacity-50 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  checked={includeMarkScheme && hasSchemeData}
                  disabled={exporting || !hasSchemeData}
                  onChange={(e) => setIncludeMarkScheme(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Marking scheme summary &amp; sources
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Includes rubric guidance and reference sources at the end of the PDF.
                  </div>
                </div>
              </label>

              {hasComments && (
                <label className="flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={includeComments}
                    disabled={exporting}
                    onChange={(e) => setIncludeComments(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900">
                      Discussion &amp; review comments ({comments.length})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Appends saved reviewer and discussion comments attached to this paper.
                    </div>
                  </div>
                </label>
              )}

              <label className="flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={includeFooter}
                  disabled={exporting}
                  onChange={(e) => setIncludeFooter(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Running page footers &amp; numbers
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Stamps paper code, per-page score, and PDF page numbers along the bottom margin.
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Live Export Progress Bar */}
          {exporting && progress && (
            <div
              role="status"
              aria-live="polite"
              className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-900 truncate pr-2">
                  {progress.stage}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-600 shrink-0">
                  {progressPct}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPct}
                className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
              >
                <div
                  className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-[#dc2626] via-[#d97706] to-[#059669] transition-[width] duration-300"
                  style={{ width: `${progressPct}%` }}
                >
                  <div className="check-ink-bar-stripe absolute inset-0" />
                </div>
              </div>
            </div>
          )}

          {/* Filename Preview */}
          <div className="flex items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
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
              <InkTick size={18} />
              <span className="truncate">{doneMessage}</span>
            </div>
          )}

          <p className="text-[11px] text-slate-500 leading-snug">
            {AI_ACCURACY_DISCLAIMER}
          </p>
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="min-h-[40px] sm:min-h-0 rounded-lg border border-dashed border-slate-300 bg-white px-4 py-2 font-hand text-[17px] font-bold leading-none text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            {doneMessage ? 'Done' : 'Cancel'}
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            data-testid="confirm-export-pdf-btn"
            className="inline-flex min-h-[42px] sm:min-h-0 items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-2 font-hand text-[19px] font-bold leading-none tracking-wide text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {exporting ? (
              <>
                <AiCheckBurstMark
                  className="check-burst-spin h-4 w-4"
                  aria-hidden="true"
                />
                <span>Building PDF...</span>
              </>
            ) : (
              <>
                <FileDown className="h-4 w-4" aria-hidden="true" />
                <span>Download Annotated PDF</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
