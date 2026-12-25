import { useEffect, useMemo, useState } from 'react';
import {
  deriveCheckingUiState,
  EXAMINER_LIVE_TIPS,
  formatElapsedSeconds,
} from '../utils/checkingStage';
import { AiCheckBurstMark } from './HandIcons';
import { InkHighlight, InkTick, MessyNote } from './HandMarks';

interface ExaminerCheckingOverlayProps {
  checking: boolean;
  renderingComposite: boolean;
  stage?: string;
  current?: number;
  total?: number;
  pageNumbers: number[];
  activePageNumber: number;
  pageImageUrl?: string;
  paperTitle: string;
  board: string;
  paperCode: string;
  session: string;
}

const MAX_VISIBLE_PAGE_CELLS = 14;

/**
 * Tactile, handwritten examiner overlay rendered over the Paper Studio canvas
 * while pages are being analyzed, graded, and annotated in red ink.
 */
export function ExaminerCheckingOverlay({
  checking,
  renderingComposite,
  stage,
  current = 0,
  total = 0,
  pageNumbers,
  activePageNumber,
  pageImageUrl,
  paperTitle,
  board,
  paperCode,
  session,
}: ExaminerCheckingOverlayProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [tipIndex, setTipIndex] = useState(0);

  useEffect(() => {
    setElapsedSeconds(0);
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [checking, renderingComposite]);

  useEffect(() => {
    const rot = window.setInterval(() => {
      setTipIndex((prev) => (prev + 1) % EXAMINER_LIVE_TIPS.length);
    }, 4200);
    return () => window.clearInterval(rot);
  }, []);

  const ui = useMemo(
    () =>
      deriveCheckingUiState({
        checking,
        renderingComposite,
        stage,
        current,
        total,
        pageNumbers,
        fallbackPageNumber: activePageNumber,
      }),
    [
      checking,
      renderingComposite,
      stage,
      current,
      total,
      pageNumbers,
      activePageNumber,
    ]
  );

  const visiblePageStates = ui.pageStates.slice(0, MAX_VISIBLE_PAGE_CELLS);
  const overflowPages = Math.max(
    0,
    ui.pageStates.length - MAX_VISIBLE_PAGE_CELLS
  );

  const displayPageNum =
    ui.pageStates.find((p) => p.status === 'active')?.pageNumber ??
    activePageNumber;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="examiner-checking-overlay"
      className="exam-lined-sheet relative overflow-hidden rounded-2xl border border-slate-200/90 py-6 pr-4 pl-11 sm:py-8 sm:pr-8 sm:pl-14"
    >
      <div className="relative z-10 grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-center lg:gap-8">
        {/* Left: Live Script Preview with Sweeping Scanner & Self-Drawing Ink */}
        <div className="lg:col-span-5 flex flex-col items-center">
          <div className="relative w-full max-w-[280px] sm:max-w-[310px] -rotate-[0.8deg] rounded-xl border border-slate-300/80 bg-white p-2 paper-sheet-shadow dark:border-slate-700/80">
            {/* Translucent masking tape holding the student script on the desk */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-2.5 left-1/2 z-20 h-5 w-20 -translate-x-1/2 rotate-[1.8deg] rounded-[2px] border border-amber-300/50 bg-amber-100/85 shadow-xs dark:border-amber-200/20 dark:bg-amber-300/20"
            />

            <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-slate-100">
              {pageImageUrl ? (
                <img
                  src={pageImageUrl}
                  alt={`Preview of page ${displayPageNum} being checked`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-top opacity-80 transition-opacity duration-300 dark:opacity-70"
                />
              ) : (
                <div className="flex h-full w-full flex-col gap-3 p-5 opacity-60">
                  <div className="h-3 w-2/3 rounded bg-slate-300" />
                  <div className="h-2.5 w-full rounded bg-slate-200" />
                  <div className="h-2.5 w-5/6 rounded bg-slate-200" />
                  <div className="mt-4 h-2.5 w-full rounded bg-slate-200" />
                  <div className="h-2.5 w-4/5 rounded bg-slate-200" />
                </div>
              )}

              {/* Subtle readability scrim over page */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/20 via-transparent to-slate-900/28 dark:from-black/30 dark:via-black/10 dark:to-black/55"
              />

              {/* Sweeping crimson examiner scan beam */}
              <div
                aria-hidden="true"
                className="check-scan-beam pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-transparent via-[#dc2626]/16 to-[#dc2626]/42 dark:via-[#ff5a5f]/20 dark:to-[#ff5a5f]/50 border-b-2 border-[#dc2626] dark:border-[#ff5a5f]"
              />

              {/* Live self-drawing examiner marks directly on top of the script */}
              <svg
                aria-hidden="true"
                viewBox="0 0 300 400"
                className="pointer-events-none absolute inset-0 h-full w-full"
                fill="none"
              >
                {/* 1. Green M1 tick upper right */}
                <path
                  pathLength={1}
                  d="M214 94C220 102 225 109 231 116C242 98 256 79 274 63"
                  stroke="#059669"
                  strokeWidth="4.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="check-ink-stroke check-ink-1 dark:stroke-[#4ade80]"
                />
                {/* 2. Amber oval circling mid-page working */}
                <path
                  pathLength={1}
                  d="M36 146C88 130 162 132 192 150C208 160 188 182 118 184C54 186 20 174 26 156C30 146 42 142 64 142"
                  stroke="#d97706"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="check-ink-stroke check-ink-2 dark:stroke-[#facc15]"
                />
                {/* 3. Wavy red underline under lower working */}
                <path
                  pathLength={1}
                  d="M42 238C74 230 106 246 138 236C170 227 202 243 232 232"
                  stroke="#dc2626"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  className="check-ink-stroke check-ink-3 dark:stroke-[#ff5a5f]"
                />
                {/* 4. Quick red cross for slipped step */}
                <path
                  pathLength={1}
                  d="M230 278C242 290 254 302 266 314"
                  stroke="#dc2626"
                  strokeWidth="4"
                  strokeLinecap="round"
                  className="check-ink-stroke check-ink-4 dark:stroke-[#ff5a5f]"
                />
                <path
                  pathLength={1}
                  d="M266 276C254 289 242 302 230 316"
                  stroke="#dc2626"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  className="check-ink-stroke check-ink-4 dark:stroke-[#ff5a5f]"
                />
                {/* 5. Top-right red score circle stamp */}
                <path
                  pathLength={1}
                  d="M226 18C248 11 278 14 284 34C289 52 268 64 242 62C216 60 206 46 212 30C216 20 226 16 238 17"
                  stroke="#dc2626"
                  strokeWidth="3.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="check-ink-stroke check-ink-5 dark:stroke-[#ff5a5f]"
                />
                {/* 6. Final green double tick near bottom */}
                <path
                  pathLength={1}
                  d="M52 332C59 341 64 348 70 356C82 337 97 318 114 302"
                  stroke="#059669"
                  strokeWidth="4.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="check-ink-stroke check-ink-6 dark:stroke-[#4ade80]"
                />
              </svg>

              {/* Handwritten messy labels paired with the live strokes */}
              <span
                aria-hidden="true"
                className="check-ink-label check-lbl-1 font-messy pointer-events-none absolute right-[8%] top-[29%] text-2xl font-bold leading-none text-[#059669] dark:text-[#4ade80] drop-shadow-[0_1px_1px_rgba(255,255,255,0.8)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
              >
                M1
              </span>
              <span
                aria-hidden="true"
                className="check-ink-label check-lbl-4 font-messy pointer-events-none absolute right-[6%] top-[61%] text-2xl font-bold leading-none text-[#dc2626] dark:text-[#ff5a5f] drop-shadow-[0_1px_1px_rgba(255,255,255,0.8)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
              >
                unit?
              </span>
              <span
                aria-hidden="true"
                className="check-ink-label check-lbl-5 font-messy pointer-events-none absolute right-[10.5%] top-[6.2%] text-[22px] font-bold leading-none text-[#dc2626] dark:text-[#ff5a5f] drop-shadow-[0_1px_1px_rgba(255,255,255,0.8)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
              >
                A1!
              </span>
              <span
                aria-hidden="true"
                className="check-ink-label check-lbl-6 font-messy pointer-events-none absolute left-[38%] bottom-[11%] text-2xl font-bold leading-none text-[#059669] dark:text-[#4ade80] drop-shadow-[0_1px_1px_rgba(255,255,255,0.8)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
              >
                clear!
              </span>

              {/* Quiet bottom scrim metadata */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-slate-950/75 via-slate-950/40 to-transparent px-3 py-2 text-[11px] font-medium text-white">
                <span className="truncate">{`Page ${displayPageNum} of ${Math.max(ui.pageStates.length, displayPageNum)}`}</span>
                <span className="font-mono tabular-nums opacity-90">
                  {formatElapsedSeconds(elapsedSeconds)}
                </span>
              </div>
            </div>
          </div>

          <p className="mt-2.5 text-center text-[11px] text-slate-500 max-w-[300px] truncate">
            {paperTitle}
          </p>
        </div>

        {/* Right: Handwritten Examiner Checklist, Ink Progress & Live Stage */}
        <div className="lg:col-span-7 space-y-5 min-w-0">
          {/* Emblem + Headline */}
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-xl bg-red-50 text-[#dc2626] ring-1 ring-red-200/80 dark:text-[#ff5a5f]">
              <AiCheckBurstMark
                className="check-burst-spin h-6 w-6 sm:h-7 sm:w-7"
                aria-hidden="true"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <MessyNote tone="red" rotate={-3} className="text-[22px] leading-none shrink-0">
                  {ui.isCompositingOnly ? 'inking page!' : 'marking live!'}
                </MessyNote>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="leading-snug">
                  {board} · {paperCode} · {session}
                </span>
              </div>
              <h2 className="mt-1 font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                {ui.headline}
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-600">
                {ui.subline}
              </p>
            </div>
          </div>

          {/* 4-Step Handwritten Examiner Checklist */}
          <ol
            aria-label="Marking progress steps"
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
          >
            {ui.steps.map((step) => {
              const isDone = step.status === 'done';
              const isActive = step.status === 'active';
              return (
                <li
                  key={step.id}
                  className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
                    isActive
                      ? 'border-amber-200 bg-amber-50'
                      : isDone
                        ? 'border-emerald-200 bg-emerald-50'
                        : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
                    {isDone ? (
                      <InkTick size={18} />
                    ) : isActive ? (
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        className="check-ring-spin h-4.5 w-4.5 text-[#d97706] dark:text-[#facc15]"
                      >
                        <circle
                          cx="12"
                          cy="12"
                          r="9"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeDasharray="34 22"
                          strokeLinecap="round"
                        />
                      </svg>
                    ) : (
                      <span className="font-mono text-[11px] font-medium tabular-nums text-slate-400">
                        {step.indexLabel}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold leading-snug ${
                        isActive
                          ? 'text-slate-900'
                          : isDone
                            ? 'text-emerald-800 dark:text-[#4ade80]'
                            : 'text-slate-600'
                      }`}
                    >
                      {isActive ? (
                        <InkHighlight tone="amber">{step.label}</InkHighlight>
                      ) : (
                        step.label
                      )}
                    </p>
                    <p
                      className={`mt-0.5 text-[11px] leading-snug ${
                        isActive || isDone ? 'text-slate-600' : 'text-slate-500'
                      }`}
                    >
                      {step.detail}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>

          {/* Felt-tip Progress Bar + Tabular Stats */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-hand text-lg font-bold leading-none text-slate-900">
                Red-pen progress
              </span>
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-slate-600">
                <span>{ui.percent}%</span>
                <span aria-hidden="true">·</span>
                <span>{formatElapsedSeconds(elapsedSeconds)} elapsed</span>
              </div>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={ui.percent}
              aria-label="Paper checking progress"
              className="h-3 w-full overflow-hidden rounded-full border border-slate-300/70 bg-slate-100 p-[1px]"
            >
              <div
                className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-[#dc2626] via-[#d97706] to-[#059669] transition-[width] duration-500 ease-out"
                style={{ width: `${ui.percent}%` }}
              >
                <div className="check-ink-bar-stripe absolute inset-0" />
              </div>
            </div>
          </div>

          {/* Multi-page live tracker strip */}
          {ui.pageStates.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-slate-500">
                Pages in this script
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {visiblePageStates.map((p) => (
                  <span
                    key={p.pageNumber}
                    className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-md border px-1.5 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                      p.status === 'done'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:text-[#4ade80]'
                        : p.status === 'active'
                          ? 'border-[#dc2626] bg-red-50 text-[#dc2626] dark:border-[#ff5a5f] dark:text-[#ff5a5f]'
                          : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    {p.status === 'done' ? `✓${p.pageNumber}` : p.pageNumber}
                  </span>
                ))}
                {overflowPages > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    +{overflowPages} more
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Subtle rotating examiner study tip */}
          <div className="border-t border-dashed border-slate-300/80 pt-3">
            <p
              key={tipIndex}
              className="check-tip-fade text-xs text-slate-600 leading-relaxed"
            >
              <span className="font-hand mr-1.5 text-base font-bold text-[#dc2626] dark:text-[#ff5a5f]">
                Note:
              </span>
              {EXAMINER_LIVE_TIPS[tipIndex]}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
