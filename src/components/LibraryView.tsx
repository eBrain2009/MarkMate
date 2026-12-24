import {
  ArrowUpRight,
  Flag,
  Globe,
  Heart,
  Lock,
  MessageSquare,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ExamBoard, PastPaper } from '../types';
import { EXAM_BOARDS, filterPastPapers } from '../utils/papers';
import { InkTick, InkUnderline, MessyNote } from './HandMarks';

interface LibraryViewProps {
  papers: PastPaper[];
  loading?: boolean;
  currentUserId: string | null;
  onOpenPaper: (paperId: string, focusComments?: boolean) => void;
  onOpenProfile: (ownerId: string) => void;
  onToggleLike: (paper: PastPaper) => Promise<void>;
  onToggleShare: (paperId: string, nextShared: boolean) => Promise<void>;
  onGoToUpload: () => void;
  onReportPaper?: (paper: PastPaper) => void;
}

export function LibraryView({
  papers,
  loading = false,
  currentUserId,
  onOpenPaper,
  onOpenProfile,
  onToggleLike,
  onToggleShare,
  onGoToUpload,
  onReportPaper,
}: LibraryViewProps) {
  const [selectedBoard, setSelectedBoard] = useState<ExamBoard | 'All'>('All');
  const [query, setQuery] = useState('');
  const [sharedOnly, setSharedOnly] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [likingId, setLikingId] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      filterPastPapers(papers, {
        board: selectedBoard,
        query,
        sharedOnly,
      }),
    [papers, selectedBoard, query, sharedOnly]
  );

  const boardTabs: Array<ExamBoard | 'All'> = ['All', ...EXAM_BOARDS];

  async function handleShareClick(paper: PastPaper) {
    setTogglingId(paper.id);
    try {
      await onToggleShare(paper.id, !paper.isCommunityShared);
    } finally {
      setTogglingId(null);
    }
  }

  async function handleLikeClick(paper: PastPaper) {
    setLikingId(paper.id);
    try {
      await onToggleLike(paper);
    } finally {
      setLikingId(null);
    }
  }

  return (
    <section aria-labelledby="library-heading" className="space-y-6">
      <div>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1
            id="library-heading"
            className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance"
          >
            Shared <InkUnderline tone="red">Past Paper</InkUnderline> Library
          </h1>
          <span className="inline-flex items-center gap-1">
            <InkTick size={16} />
            <MessyNote tone="green" rotate={-3} className="text-2xl">
              all 5 boards!
            </MessyNote>
          </span>
        </div>
        <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
          Browse Cambridge CAIE, Edexcel, OCR, IB, and WJEC papers shared
          by students and tutors, or open any script to generate AI examiner
          annotations.
        </p>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 border-y border-slate-200 py-3.5 sm:py-4 xl:flex-row xl:items-center xl:justify-between">
        <div
          role="tablist"
          aria-label="Filter papers by exam board"
          className="studio-toolbar-track flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 ring-1 ring-inset ring-slate-200/70"
        >
          {boardTabs.map((board) => {
            const active = selectedBoard === board;
            return (
              <button
                key={board}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedBoard(board)}
                className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {board === 'All' ? 'All Boards' : board}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative w-full sm:min-w-[260px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="paper-search" className="sr-only">
              Search past papers by code, subject, or session
            </label>
            <input
              id="paper-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search code or subject..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2.5 sm:py-2 pl-9 pr-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <button
            type="button"
            aria-pressed={sharedOnly}
            onClick={() => setSharedOnly((prev) => !prev)}
            className={`min-h-[42px] sm:min-h-0 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              sharedOnly
                ? 'border-blue-800 bg-blue-50 text-blue-900'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {sharedOnly ? 'Community Shared Only' : 'All Visibility'}
          </button>
        </div>
      </div>

      {/* Results Grid */}
      {loading && papers.length === 0 ? (
        <div
          aria-busy="true"
          aria-label="Loading shared past papers"
          className="grid grid-cols-1 gap-5 md:grid-cols-2"
        >
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 animate-pulse"
            >
              <div className="flex items-start gap-3.5 sm:gap-4">
                <div className="h-24 w-[68px] sm:h-28 sm:w-20 shrink-0 rounded-lg bg-slate-200" />
                <div className="min-w-0 flex-1 space-y-2.5 pt-1">
                  <div className="h-3 w-36 rounded bg-slate-200" />
                  <div className="h-4 w-3/4 rounded bg-slate-200" />
                  <div className="h-3 w-48 rounded bg-slate-100" />
                </div>
              </div>
              <div className="mt-4 h-8 border-t border-slate-100 pt-3.5 flex items-center justify-between">
                <div className="h-3 w-28 rounded bg-slate-100" />
                <div className="h-7 w-28 rounded-lg bg-slate-200" />
              </div>
            </div>
          ))}
        </div>
      ) : papers.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            No shared past papers yet
          </p>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            Upload your first past paper PDF to extract page images, search
            official marking schemes, and share it with the community library.
          </p>
          <div className="mt-5 flex items-center justify-center">
            <button
              type="button"
              onClick={onGoToUpload}
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Upload Past Paper PDF
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            No matching past papers found
          </p>
          <p className="mt-1.5 text-sm text-slate-600">
            Adjust your exam board filter or upload a new PDF past paper to
            share with the library.
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedBoard('All');
                setQuery('');
                setSharedOnly(false);
              }}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              Clear Filters
            </button>
            <button
              type="button"
              onClick={onGoToUpload}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
            >
              Upload PDF
            </button>
          </div>
        </div>
      ) : (
        <div
          data-testid="paper-grid"
          className="grid grid-cols-1 gap-5 md:grid-cols-2"
        >
          {filtered.map((paper) => {
            const firstPage = paper.pages[0];
            const checkedPages = paper.pages.filter(
              (p) => p.annotations.length > 0
            ).length;
            const isOwner = Boolean(
              currentUserId && paper.ownerId && paper.ownerId === currentUserId
            );

            return (
              <article
                key={paper.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-slate-300 hover:shadow-[0_8px_24px_-12px_rgba(15,23,42,0.14)]"
              >
                <div className="flex items-start gap-3.5 sm:gap-4">
                  {/* Extracted Page Preview Thumbnail */}
                  <div className="h-24 w-[68px] sm:h-28 sm:w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200/90 bg-slate-50 shadow-[0_2px_8px_-3px_rgba(15,23,42,0.12)]">
                    {firstPage ? (
                      <img
                        src={
                          firstPage.thumbnailDataUrl ||
                          firstPage.annotatedImageUrl ||
                          firstPage.originalImageUrl
                        }
                        alt={`${paper.title} page 1 preview`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
                        PDF
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    {/* Unboxed typographic metadata (Zero-Pill discipline) */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">
                        {paper.board}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {paper.paperCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{paper.session}</span>
                    </div>

                    <h2 className="mt-1.5 flex items-center gap-1.5 font-display text-base font-semibold text-slate-900">
                      <span className="truncate">{paper.title}</span>
                      {checkedPages > 0 && (
                        <InkTick size={15} className="shrink-0" />
                      )}
                    </h2>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span>{paper.level}</span>
                      <span aria-hidden="true">·</span>
                      <span>{paper.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {paper.pages.length}{' '}
                        {paper.pages.length === 1 ? 'page' : 'pages'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {paper.totalMarks} marks
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      {paper.ownerId ? (
                        <button
                          type="button"
                          onClick={() => onOpenProfile(paper.ownerId!)}
                          aria-label={`View channel profile for ${paper.sharedBy}`}
                          className="font-medium text-slate-700 hover:text-blue-800 hover:underline transition-colors"
                        >
                          Shared by {paper.sharedBy}
                        </button>
                      ) : (
                        <span>Shared by {paper.sharedBy}</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {checkedPages > 0
                          ? `${checkedPages} annotated`
                          : 'Awaiting check'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
                  <div className="flex items-center gap-3.5">
                    {isOwner ? (
                      <button
                        type="button"
                        disabled={togglingId === paper.id}
                        onClick={() => handleShareClick(paper)}
                        aria-label={`Toggle community sharing for ${paper.title}`}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {paper.isCommunityShared ? (
                          <>
                            <Globe className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                            <span>Community Shared</span>
                          </>
                        ) : (
                          <>
                            <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                            <span>Private Draft</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
                        <Globe className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        <span>Community Shared</span>
                      </span>
                    )}

                    <span className="text-slate-200" aria-hidden="true">
                      |
                    </span>

                    <button
                      type="button"
                      disabled={likingId === paper.id}
                      onClick={() => void handleLikeClick(paper)}
                      aria-pressed={Boolean(paper.likedByMe)}
                      aria-label={`Like ${paper.title}`}
                      className={`inline-flex items-center gap-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        paper.likedByMe
                          ? 'text-red-600'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${
                          paper.likedByMe ? 'fill-red-600 text-red-600' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-mono tabular-nums">
                        {paper.likeCount ?? 0}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenPaper(paper.id, true)}
                      aria-label={`Open comments for ${paper.title}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-mono tabular-nums">
                        {paper.commentCount ?? 0}
                      </span>
                    </button>

                    {onReportPaper && (
                      <button
                        type="button"
                        onClick={() => onReportPaper(paper)}
                        aria-label={`Report or request takedown for ${paper.title}`}
                        title="Report / Takedown"
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Report</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenPaper(paper.id)}
                    aria-label={`Open ${paper.title} in Paper Studio`}
                    className="inline-flex w-full sm:w-auto min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Open in Studio</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
