import type { User } from 'firebase/auth';
import {
  ArrowUpRight,
  ChevronDown,
  Compass,
  Download,
  FileCheck2,
  FileDown,
  Lightbulb,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ExamBoard, PastPaper, SubscriptionState } from '../types';
import {
  buildUnifiedCheckHistory,
  computeDeductionHotspots,
  computeOverviewMetrics,
  computeSubjectBoardBreakdown,
  exportHistoryCsv,
  filterHistoryRecords,
  generateSmartStudyRecommendations,
  type CheckHistoryRecord,
  type HistoryScope,
  type HistoryTimeframe,
} from '../utils/analytics';
import { ExportPdfModal } from './ExportPdfModal';
import { InkHighlight, InkTick, InkUnderline, MessyNote } from './HandMarks';

interface HistoryAnalyticsViewProps {
  user: User | null;
  papers: PastPaper[];
  subscription: SubscriptionState;
  onOpenPaper: (paperId: string) => void;
  onGoToStudio: () => void;
  onGoToLibrary: () => void;
  onRequireAuth: () => void;
}

const BOARD_FILTERS: ReadonlyArray<ExamBoard | 'All'> = [
  'All',
  'Cambridge CAIE',
  'Edexcel',
  'OCR',
  'IB',
  'WJEC',
];

function formatShortDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatAxisDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function TrajectoryChart({
  records,
  onOpenPaper,
}: {
  records: CheckHistoryRecord[];
  onOpenPaper: (paperId: string) => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const points = useMemo(() => {
    const scored = records
      .filter((r) => r.percentage !== null)
      .sort((a, b) => a.checkedAt.localeCompare(b.checkedAt))
      .slice(-24);

    const width = 620;
    const height = 210;
    const padLeft = 38;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 30;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const coords = scored.map((rec, idx) => {
      const x =
        scored.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (scored.length - 1)) * plotW;
      const pct = Math.max(0, Math.min(100, rec.percentage ?? 0));
      const y = padTop + plotH - (pct / 100) * plotH;
      return { rec, x, y, pct };
    });

    return { width, height, padLeft, padRight, padTop, padBottom, plotW, plotH, coords };
  }, [records]);

  const activePoint =
    points.coords.find((p) => p.rec.id === hoveredId) ??
    points.coords[points.coords.length - 1] ??
    null;

  if (points.coords.length === 0) {
    return (
      <div className="flex h-[220px] flex-col items-center justify-center rounded-lg bg-slate-50/70 px-6 text-center">
        <p className="text-sm font-medium text-slate-700">
          No scored checks match this filter yet
        </p>
        <p className="mt-1 max-w-sm text-xs text-slate-500">
          Run an AI Examiner check on any paper page to plot your accuracy curve over time.
        </p>
      </div>
    );
  }

  const linePath = points.coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.coords.length >= 2
      ? `${linePath} L ${points.coords[points.coords.length - 1].x.toFixed(1)} ${(points.padTop + points.plotH).toFixed(1)} L ${points.coords[0].x.toFixed(1)} ${(points.padTop + points.plotH).toFixed(1)} Z`
      : '';

  const yTarget75 = points.padTop + points.plotH - 0.75 * points.plotH;
  const gridLevels = [0, 50, 75, 100];

  return (
    <div className="space-y-3">
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${points.width} ${points.height}`}
          role="img"
          aria-label="Exam accuracy percentage trajectory across checked scripts"
          className="h-[210px] w-full select-none"
        >
          {gridLevels.map((lvl) => {
            const y = points.padTop + points.plotH - (lvl / 100) * points.plotH;
            const isTarget = lvl === 75;
            return (
              <g key={lvl}>
                <line
                  x1={points.padLeft}
                  y1={y}
                  x2={points.width - points.padRight}
                  y2={y}
                  stroke={isTarget ? '#1e40af' : '#e2e8f0'}
                  strokeWidth={1}
                  strokeDasharray={isTarget ? '4 4' : undefined}
                  opacity={isTarget ? 0.5 : 1}
                />
                <text
                  x={points.padLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-400 font-mono text-[10px]"
                >
                  {lvl}%
                </text>
              </g>
            );
          })}

          <text
            x={points.width - points.padRight}
            y={yTarget75 - 5}
            textAnchor="end"
            className="fill-blue-800 font-mono text-[9.5px] font-medium"
          >
            75% Target
          </text>

          {areaPath && <path d={areaPath} fill="#1e40af" fillOpacity={0.07} />}

          {points.coords.length >= 2 && (
            <path
              d={linePath}
              fill="none"
              stroke="#1e40af"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {points.coords.map((pt, idx) => {
            const isSelected = activePoint?.rec.id === pt.rec.id;
            const showDateLabel =
              points.coords.length <= 5 ||
              idx === 0 ||
              idx === points.coords.length - 1 ||
              idx === Math.floor(points.coords.length / 2);

            return (
              <g key={pt.rec.id}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 5.5 : 4}
                  fill={isSelected ? '#1e40af' : '#ffffff'}
                  stroke="#1e40af"
                  strokeWidth={2}
                  className="cursor-pointer transition-all"
                  onMouseEnter={() => setHoveredId(pt.rec.id)}
                  onClick={() => setHoveredId(pt.rec.id)}
                />
                {showDateLabel && (
                  <text
                    x={pt.x}
                    y={points.height - 8}
                    textAnchor={
                      idx === 0 && points.coords.length > 1
                        ? 'start'
                        : idx === points.coords.length - 1 &&
                            points.coords.length > 1
                          ? 'end'
                          : 'middle'
                    }
                    className="fill-slate-400 font-mono text-[10px]"
                  >
                    {formatAxisDate(pt.rec.checkedAt)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {activePoint && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
          <div className="min-w-0">
            <span className="font-semibold text-slate-900">
              {activePoint.rec.paperCode || activePoint.rec.paperTitle}
            </span>
            <span className="mx-2 text-slate-300">·</span>
            <span className="text-slate-600">{activePoint.rec.board}</span>
            <span className="mx-2 text-slate-300">·</span>
            <span className="font-mono tabular-nums text-slate-500">
              {formatShortDate(activePoint.rec.checkedAt)}
            </span>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {activePoint.rec.awardedMarks}/{activePoint.rec.totalMarks} marks (
              {activePoint.pct}%)
            </span>
            <button
              type="button"
              onClick={() => onOpenPaper(activePoint.rec.paperId)}
              className="inline-flex items-center gap-1 font-medium text-blue-800 hover:underline whitespace-nowrap"
            >
              <span>Open</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function HistoryAnalyticsView({
  user,
  papers,
  subscription,
  onOpenPaper,
  onGoToStudio,
  onGoToLibrary,
  onRequireAuth,
}: HistoryAnalyticsViewProps) {
  const [scope, setScope] = useState<HistoryScope>(user ? 'mine' : 'all');
  const [timeframe, setTimeframe] = useState<HistoryTimeframe>('all');
  const [boardFilter, setBoardFilter] = useState<ExamBoard | 'All'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [exportTarget, setExportTarget] = useState<{
    paper: PastPaper;
    pageNumber: number;
  } | null>(null);

  const allHistoryRecords = useMemo(
    () =>
      buildUnifiedCheckHistory({
        papers,
        ledger: subscription.ledger,
        currentUserId: user?.uid ?? null,
      }),
    [papers, subscription.ledger, user?.uid]
  );

  const filteredRecords = useMemo(
    () =>
      filterHistoryRecords(allHistoryRecords, {
        scope,
        board: boardFilter,
        timeframe,
        query: searchQuery,
      }),
    [allHistoryRecords, scope, boardFilter, timeframe, searchQuery]
  );

  const metrics = useMemo(
    () => computeOverviewMetrics(filteredRecords),
    [filteredRecords]
  );

  const breakdown = useMemo(
    () => computeSubjectBoardBreakdown(filteredRecords),
    [filteredRecords]
  );

  const filteredPapersForHotspots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return papers.filter((paper) => {
      if (boardFilter !== 'All' && paper.board !== boardFilter) return false;
      if (q) {
        const hay = `${paper.title} ${paper.paperCode} ${paper.subject} ${paper.board} ${paper.session}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [papers, boardFilter, searchQuery]);

  const hotspots = useMemo(
    () =>
      computeDeductionHotspots({
        papers: filteredPapersForHotspots,
        currentUserId: user?.uid ?? null,
        scope,
      }),
    [filteredPapersForHotspots, user?.uid, scope]
  );

  const recommendations = useMemo(
    () =>
      generateSmartStudyRecommendations({
        metrics,
        breakdown,
        hotspots,
        records: filteredRecords,
      }),
    [metrics, breakdown, hotspots, filteredRecords]
  );

  function handleExportCsv() {
    if (filteredRecords.length === 0) return;
    const csv = exportHistoryCsv(filteredRecords);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'markmate-exam-history.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const trendLabel =
    metrics.recentTrendDeltaPct === null
      ? 'Need 2+ scored checks'
      : metrics.recentTrendDeltaPct >= 3
        ? 'Improving'
        : metrics.recentTrendDeltaPct <= -3
          ? 'Needs Review'
          : 'Steady';

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Exam History &amp;{' '}
              <InkUnderline tone="red">Smart Analytics</InkUnderline>
            </h1>
            <span className="inline-flex items-center gap-1">
              <InkTick size={16} />
              <MessyNote tone="green" rotate={-3} className="text-2xl">
                spot weak marks!
              </MessyNote>
            </span>
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            Track marking accuracy over time, surface{' '}
            <InkHighlight tone="amber" className="text-slate-900 font-medium">
              deduction hotspots
            </InkHighlight>
            , and target weak exam boards.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredRecords.length === 0}
          className="inline-flex items-center gap-2 self-start sm:self-auto rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Guest / Sign-in Banner */}
      {!user && (
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Sign in to save personal check history across sessions
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              Guest preview displays community-checked papers when available. Sign in to record your own check ledger.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireAuth}
            className="self-start sm:self-auto rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Sign in
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:flex-wrap lg:items-center lg:justify-start lg:gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
          <div
            role="tablist"
            aria-label="History scope"
            className="studio-toolbar-track grid grid-cols-2 sm:inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'mine'}
              onClick={() => setScope('mine')}
              className={`min-h-[36px] sm:min-h-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
                scope === 'mine'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              My Checks
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'all'}
              onClick={() => setScope('all')}
              className={`min-h-[36px] sm:min-h-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
                scope === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Checked Papers
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Timeframe"
            className="studio-toolbar-track grid grid-cols-3 sm:inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            {(
              [
                { id: 'all', label: 'All Time' },
                { id: '30d', label: '30 Days' },
                { id: '7d', label: '7 Days' },
              ] as const
            ).map((tf) => (
              <button
                key={tf.id}
                type="button"
                role="tab"
                aria-selected={timeframe === tf.id}
                onClick={() => setTimeframe(tf.id)}
                className={`min-h-[36px] sm:min-h-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
                  timeframe === tf.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:flex-1 lg:max-w-md">
          <label className="sr-only" htmlFor="history-board-filter">
            Filter by exam board
          </label>
          <div className="relative shrink-0">
            <select
              id="history-board-filter"
              value={boardFilter}
              onChange={(e) => setBoardFilter(e.target.value as ExamBoard | 'All')}
              className="w-full min-h-[40px] sm:min-h-0 appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 py-2 sm:py-1.5 text-sm sm:text-xs font-medium text-slate-700 focus:border-blue-800 focus:outline-none"
            >
              {BOARD_FILTERS.map((board) => (
                <option key={board} value={board}>
                  {board === 'All' ? 'All Exam Boards' : board}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
          </div>

          <div className="relative w-full sm:min-w-[200px] lg:flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label className="sr-only" htmlFor="history-search-input">
              Search paper code, subject, or title
            </label>
            <input
              id="history-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search code or subject..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 sm:py-1.5 pl-8 pr-3 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* 4-Column KPI Strip (2x2 on Phone) */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="text-xs font-medium text-slate-500">
            Average Accuracy
          </div>
          <div className="mt-2 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.overallAccuracyPct !== null
              ? `${metrics.overallAccuracyPct}%`
              : '—'}
          </div>
          <div className="mt-1 font-mono text-[11px] sm:text-xs tabular-nums text-slate-500">
            {metrics.totalMarksPossible > 0
              ? `${metrics.totalMarksAwarded}/${metrics.totalMarksPossible} total marks`
              : 'No scored marks yet'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="text-xs font-medium text-slate-500">
            Checks Recorded
          </div>
          <div className="mt-2 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.totalChecks}
          </div>
          <div className="mt-1 font-mono text-[11px] sm:text-xs tabular-nums text-slate-500">
            {metrics.activeBoardsCount}{' '}
            {metrics.activeBoardsCount === 1 ? 'board' : 'boards'} ·{' '}
            {metrics.totalSourcesGrounded} sources
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="text-xs font-medium text-slate-500">
            Score Trajectory
          </div>
          <div className="mt-2 flex items-baseline gap-1.5 sm:gap-2">
            <span
              className={`font-mono text-xl sm:text-2xl font-semibold tabular-nums ${
                metrics.recentTrendDeltaPct === null
                  ? 'text-slate-900'
                  : metrics.recentTrendDeltaPct >= 3
                    ? 'text-emerald-700'
                    : metrics.recentTrendDeltaPct <= -3
                      ? 'text-red-700'
                      : 'text-slate-900'
              }`}
            >
              {metrics.recentTrendDeltaPct !== null
                ? `${metrics.recentTrendDeltaPct > 0 ? '+' : ''}${metrics.recentTrendDeltaPct}%`
                : '—'}
            </span>
            {metrics.recentTrendDeltaPct !== null &&
              (metrics.recentTrendDeltaPct >= 0 ? (
                <TrendingUp
                  className="h-4 w-4 text-emerald-700"
                  aria-hidden="true"
                />
              ) : (
                <TrendingDown
                  className="h-4 w-4 text-red-700"
                  aria-hidden="true"
                />
              ))}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs font-medium text-slate-600">
            {trendLabel}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="text-xs font-medium text-slate-500">
            Best Performance
          </div>
          <div className="mt-2 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.bestScorePct !== null ? `${metrics.bestScorePct}%` : '—'}
          </div>
          <div className="mt-1 truncate text-[11px] sm:text-xs text-slate-500">
            {metrics.bestPaperCode || 'Run a check to set baseline'}
          </div>
        </div>
      </div>

      {/* Main 12-Column Analytics Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Left 7 Cols: Trajectory + Mastery Breakdown */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="mb-4 flex items-baseline justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Accuracy Trajectory
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Percentage scored across your chronological examiner checks.
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 shrink-0">
                {metrics.scoredChecks} scored
              </span>
            </div>

            <TrajectoryChart
              records={filteredRecords}
              onOpenPaper={onOpenPaper}
            />
          </section>

          <section className="flex-1 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="mb-4 flex items-baseline justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Subject &amp; Board Mastery
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Sorted from lowest accuracy first so priority gaps stay visible.
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 shrink-0">
                {breakdown.length} groups
              </span>
            </div>

            {breakdown.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Subject and board mastery bars appear once papers with total marks are checked.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {breakdown.map((item) => {
                  const statusText =
                    item.status === 'strong'
                      ? 'Strong'
                      : item.status === 'developing'
                        ? 'Developing'
                        : 'Focus';
                  const statusColor =
                    item.status === 'strong'
                      ? 'text-emerald-700'
                      : item.status === 'developing'
                        ? 'text-amber-700'
                        : 'text-red-700';
                  const barColor =
                    item.status === 'strong'
                      ? 'bg-emerald-600'
                      : item.status === 'developing'
                        ? 'bg-amber-500'
                        : 'bg-red-600';

                  return (
                    <li key={item.key} className="py-3.5 first:pt-1 last:pb-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-900">
                          {item.label}
                        </span>
                        <div className="flex items-baseline gap-3 font-mono tabular-nums">
                          <span className={`font-sans font-semibold ${statusColor}`}>
                            {statusText}
                          </span>
                          <span className="text-slate-500">
                            {item.awarded}/{item.possible} ({item.checksCount}{' '}
                            {item.checksCount === 1 ? 'check' : 'checks'})
                          </span>
                          <span className="font-semibold text-slate-900">
                            {item.avgPct}%
                          </span>
                        </div>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ width: `${Math.min(100, item.avgPct)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right 5 Cols: Smart Revision Coach + Deduction Hotspots */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="mb-4 flex items-center gap-2">
              <Compass className="h-4 w-4 text-blue-800" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Smart Revision Coach
              </h2>
            </div>

            <ul className="divide-y divide-slate-100">
              {recommendations.map((rec) => {
                const labelText =
                  rec.tone === 'positive'
                    ? 'Strength'
                    : rec.tone === 'focus'
                      ? 'Priority'
                      : 'Insight';
                const labelClass =
                  rec.tone === 'positive'
                    ? 'text-emerald-700'
                    : rec.tone === 'focus'
                      ? 'text-amber-700'
                      : 'text-blue-800';

                return (
                  <li key={rec.id} className="py-3.5 first:pt-1 last:pb-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className={`text-xs font-semibold ${labelClass}`}>
                          {labelText}
                        </div>
                        <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
                          {rec.title}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">
                          {rec.detail}
                        </p>
                      </div>
                    </div>
                    {rec.actionPaperId && rec.actionLabel && (
                      <button
                        type="button"
                        onClick={() => onOpenPaper(rec.actionPaperId!)}
                        className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-blue-800 hover:underline"
                      >
                        <span>{rec.actionLabel}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="flex-1 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="mb-4 flex items-baseline justify-between gap-4">
              <div className="flex items-center gap-2">
                <Lightbulb className="h-4 w-4 text-amber-700" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Top Mark-Loss Hotspots
                </h2>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 shrink-0">
                {hotspots.length} flagged
              </span>
            </div>

            {hotspots.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No question-level mark deductions recorded for this selection yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {hotspots.map((spot) => (
                  <li key={spot.id} className="py-3.5 first:pt-1 last:pb-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenPaper(spot.paperId)}
                        className="text-left text-xs font-semibold text-slate-900 hover:text-blue-800 hover:underline"
                      >
                        {spot.question} · {spot.paperCode || spot.paperTitle}
                      </button>
                      <span className="font-mono text-xs font-semibold tabular-nums text-red-700 shrink-0">
                        -{spot.lostMarks} ({spot.awardedMarks}/{spot.maxMarks})
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {spot.board} · Page {spot.pageNumber}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 line-clamp-2">
                      {spot.examinerNote}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* High-Density Check History Ledger Table */}
      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Check History Ledger
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Every checked page and annotated past paper matching your current filters.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {filteredRecords.length}{' '}
            {filteredRecords.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <FileCheck2 className="h-8 w-8 text-slate-300" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900">
              No exam checks found for this view
            </h3>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {scope === 'mine' && !user
                ? 'Switch to All Checked Papers or sign in to track your personal exam checks.'
                : 'Upload a past paper in Paper Studio or open a shared paper from the library to generate AI examiner feedback.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onGoToStudio}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                Open Paper Studio
              </button>
              <button
                type="button"
                onClick={onGoToLibrary}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Browse Shared Library
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  <th scope="col" className="px-6 py-3">
                    Paper
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Board &amp; Subject
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Page
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Marks
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Accuracy
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Sources
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Checked
                  </th>
                  <th scope="col" className="px-6 py-3 text-right">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.map((rec) => {
                  const pctColor =
                    rec.percentage === null
                      ? 'text-slate-500'
                      : rec.percentage >= 75
                        ? 'text-emerald-700'
                        : rec.percentage >= 50
                          ? 'text-amber-700'
                          : 'text-red-700';

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3.5 font-medium text-slate-900">
                        <div className="max-w-[240px] truncate">
                          {rec.paperTitle}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {rec.paperCode || '—'}
                          {rec.markCodes.length > 0 && (
                            <span className="ml-2 text-slate-400">
                              · {rec.markCodes.slice(0, 4).join(', ')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        <div>{rec.board}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {rec.subject}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                        P{rec.pageNumber}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium tabular-nums text-slate-900">
                        {rec.totalMarks > 0
                          ? `${rec.awardedMarks}/${rec.totalMarks}`
                          : '—'}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-mono font-semibold tabular-nums ${pctColor}`}
                      >
                        {rec.percentage !== null ? `${rec.percentage}%` : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-600">
                        {rec.sourcesCount}
                      </td>
                      <td className="px-4 py-3.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatShortDate(rec.checkedAt)}
                      </td>
                      <td className="px-6 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {(() => {
                            const matchPaper = papers.find((p) => p.id === rec.paperId);
                            if (!matchPaper) return null;
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  setExportTarget({
                                    paper: matchPaper,
                                    pageNumber: rec.pageNumber,
                                  })
                                }
                                title={`Export ${rec.paperTitle} annotated PDF`}
                                className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                              >
                                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>PDF</span>
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => onOpenPaper(rec.paperId)}
                            className="inline-flex items-center gap-1 font-semibold text-blue-800 hover:underline"
                          >
                            <span>Open in Studio</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {exportTarget && (
        <ExportPdfModal
          open
          paper={exportTarget.paper}
          currentPageNumber={exportTarget.pageNumber}
          onClose={() => setExportTarget(null)}
        />
      )}
    </div>
  );
}
