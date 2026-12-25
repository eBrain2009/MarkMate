import {
  ArrowUpRight,
  Bookmark,
  Flag,
  FolderPlus,
  Globe,
  Heart,
  Lock,
  MessageSquare,
  Search,
} from './HandIcons';
import { useMemo, useState } from 'react';
import type {
  ExamBoard,
  FolderColor,
  PaperBookmark,
  PastPaper,
  StudyFolder,
} from '../types';
import {
  computeFolderCounts,
  filterPapersByFolder,
  getFolderColorMeta,
  type LibraryFolderFilter,
} from '../utils/bookmarks';
import { EXAM_BOARDS, filterPastPapers } from '../utils/papers';
import { BookmarkFolderModal } from './BookmarkFolderModal';
import { InkTick, InkUnderline, MessyNote } from './HandMarks';

interface LibraryViewProps {
  papers: PastPaper[];
  loading?: boolean;
  currentUserId: string | null;
  folders: StudyFolder[];
  bookmarks: PaperBookmark[];
  onSaveBookmark: (paper: PastPaper, folderId?: string) => Promise<void>;
  onRemoveBookmark: (paperId: string) => Promise<void>;
  onCreateFolder: (name: string, color: FolderColor) => Promise<StudyFolder | null>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onOpenPaper: (paperId: string, focusComments?: boolean) => void;
  onOpenProfile: (ownerId: string) => void;
  onToggleLike: (paper: PastPaper) => Promise<void>;
  onToggleShare: (paperId: string, nextShared: boolean) => Promise<void>;
  onGoToUpload: () => void;
  onReportPaper?: (paper: PastPaper) => void;
  onRequireAuth?: () => void;
}

export function LibraryView({
  papers,
  loading = false,
  currentUserId,
  folders,
  bookmarks,
  onSaveBookmark,
  onRemoveBookmark,
  onCreateFolder,
  onDeleteFolder,
  onOpenPaper,
  onOpenProfile,
  onToggleLike,
  onToggleShare,
  onGoToUpload,
  onReportPaper,
  onRequireAuth,
}: LibraryViewProps) {
  const [selectedBoard, setSelectedBoard] = useState<ExamBoard | 'All'>('All');
  const [selectedFolder, setSelectedFolder] = useState<LibraryFolderFilter>('all');
  const [query, setQuery] = useState('');
  const [sharedOnly, setSharedOnly] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [likingId, setLikingId] = useState<string | null>(null);
  const [modalState, setModalState] = useState<
    { mode: 'assign'; paper: PastPaper } | { mode: 'manage'; paper: null } | null
  >(null);

  const bookmarkByPaperId = useMemo(() => {
    const map = new Map<string, PaperBookmark>();
    for (const bm of bookmarks) map.set(bm.paperId, bm);
    return map;
  }, [bookmarks]);

  const folderCounts = useMemo(
    () => computeFolderCounts(folders, bookmarks),
    [folders, bookmarks]
  );

  const filtered = useMemo(() => {
    const boardFiltered = filterPastPapers(papers, {
      board: selectedBoard,
      query,
      sharedOnly,
    });
    return filterPapersByFolder(boardFiltered, bookmarks, selectedFolder);
  }, [papers, selectedBoard, query, sharedOnly, bookmarks, selectedFolder]);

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
      <div className="paper-card flex flex-col gap-3 rounded-2xl p-3.5 sm:p-4 xl:flex-row xl:items-center xl:justify-between">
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
              className="paper-control w-full rounded-lg py-2.5 sm:py-2 pl-9 pr-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <button
            type="button"
            aria-pressed={sharedOnly}
            onClick={() => setSharedOnly((prev) => !prev)}
            className={`min-h-[42px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
              sharedOnly
                ? 'paper-btn-ink'
                : 'paper-control text-slate-700 hover:text-slate-900'
            }`}
          >
            {sharedOnly ? 'Community Shared Only' : 'All Visibility'}
          </button>
        </div>
      </div>

      {/* Private Folders & Bookmarks Strip (swipeable on mobile/tablet) */}
      <div
        role="tablist"
        aria-label="Private study folders"
        className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedFolder === 'all'}
          onClick={() => setSelectedFolder('all')}
          className={`inline-flex min-h-[38px] sm:min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 touch-manipulation ${
            selectedFolder === 'all'
              ? 'paper-btn-ink'
              : 'paper-control text-slate-700 hover:text-slate-900'
          }`}
        >
          <span>All Papers</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={selectedFolder === 'saved'}
          onClick={() => setSelectedFolder('saved')}
          className={`inline-flex min-h-[38px] sm:min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 touch-manipulation ${
            selectedFolder === 'saved'
              ? 'paper-btn-ink'
              : 'paper-control text-slate-700 hover:text-slate-900'
          }`}
        >
          <Bookmark className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Saved</span>
          <span className="font-mono text-[11px] tabular-nums opacity-75">
            {folderCounts.totalSaved}
          </span>
        </button>

        {folders.map((folder) => {
          const active = selectedFolder === folder.id;
          const colorMeta = getFolderColorMeta(folder.color);
          return (
            <button
              key={folder.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedFolder(folder.id)}
              className={`inline-flex min-h-[38px] sm:min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 touch-manipulation ${
                active
                  ? 'paper-btn-ink'
                  : 'paper-control text-slate-700 hover:text-slate-900'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full shrink-0 ${colorMeta.dotClass}`}
              />
              <span className="max-w-[140px] truncate">{folder.name}</span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">
                {folderCounts.byFolderId[folder.id] ?? 0}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          data-testid="manage-folders-btn"
          onClick={() => setModalState({ mode: 'manage', paper: null })}
          className="inline-flex min-h-[38px] sm:min-h-[34px] items-center gap-1.5 rounded-lg border border-dashed border-slate-400/90 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-900 hover:text-slate-900 dark:border-white/30 dark:text-slate-200 dark:hover:border-white whitespace-nowrap shrink-0 touch-manipulation"
        >
          <FolderPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Folders</span>
        </button>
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
              className="paper-card rounded-2xl p-4 sm:p-5 animate-pulse"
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
        <div className="paper-card rounded-2xl px-6 py-12 text-center">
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
              className="paper-btn-ink px-4 py-2 font-hand text-[17px] font-bold leading-none rounded-lg whitespace-nowrap shrink-0"
            >
              Upload Past Paper PDF
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="paper-card rounded-2xl px-6 py-12 text-center">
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
                setSelectedFolder('all');
                setQuery('');
                setSharedOnly(false);
              }}
              className="paper-control px-4 py-2 text-xs font-semibold text-slate-800 rounded-lg whitespace-nowrap shrink-0"
            >
              Clear Filters
            </button>
            <button
              type="button"
              onClick={onGoToUpload}
              className="paper-btn-ink px-4 py-2 font-hand text-[17px] font-bold leading-none rounded-lg whitespace-nowrap shrink-0"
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
            const bookmark = bookmarkByPaperId.get(paper.id) ?? null;

            return (
              <article
                key={paper.id}
                className="paper-card paper-card-hover flex flex-col justify-between rounded-2xl border-l-[4px] border-l-slate-900/20 hover:border-l-[#dc2626] dark:border-l-white/25 dark:hover:border-l-[#ff5a5f] p-4 sm:p-5"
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

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-dashed border-slate-200 pt-3.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {isOwner ? (
                      <button
                        type="button"
                        disabled={togglingId === paper.id}
                        onClick={() => handleShareClick(paper)}
                        title={paper.isCommunityShared ? 'Community Shared' : 'Private Draft'}
                        aria-label={`Toggle community sharing for ${paper.title}`}
                        className="inline-flex min-h-[36px] min-w-[28px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 touch-manipulation"
                      >
                        {paper.isCommunityShared ? (
                          <>
                            <Globe className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                            <span className="hidden lg:inline">Shared</span>
                          </>
                        ) : (
                          <>
                            <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                            <span className="hidden lg:inline">Private</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span
                        title="Community Shared"
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 whitespace-nowrap shrink-0"
                      >
                        <Globe className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        <span className="hidden lg:inline">Shared</span>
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
                      className={`inline-flex min-h-[36px] sm:min-h-0 items-center gap-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 touch-manipulation ${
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
                      className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 touch-manipulation"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-mono tabular-nums">
                        {paper.commentCount ?? 0}
                      </span>
                    </button>

                    <button
                      type="button"
                      data-testid={`bookmark-paper-${paper.id}`}
                      onClick={() => setModalState({ mode: 'assign', paper })}
                      aria-pressed={Boolean(bookmark)}
                      aria-label={
                        bookmark
                          ? `Manage bookmark folder for ${paper.title}`
                          : `Save ${paper.title} to a folder`
                      }
                      title={bookmark ? 'Saved — tap to change folder' : 'Save to folder'}
                      className={`inline-flex min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1 rounded-lg px-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 touch-manipulation ${
                        bookmark
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Bookmark
                        className={`h-3.5 w-3.5 ${
                          bookmark ? 'fill-amber-500/80 text-amber-700 dark:fill-amber-400/70 dark:text-amber-400' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span className="hidden 2xl:inline">
                        {bookmark ? 'Saved' : 'Save'}
                      </span>
                    </button>

                    {onReportPaper && (
                      <button
                        type="button"
                        onClick={() => onReportPaper(paper)}
                        aria-label={`Report or request takedown for ${paper.title}`}
                        title="Report / Takedown"
                        className="inline-flex min-h-[36px] min-w-[32px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 transition-colors whitespace-nowrap shrink-0 touch-manipulation"
                      >
                        <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden 2xl:inline">Report</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenPaper(paper.id)}
                    aria-label={`Open ${paper.title} in Paper Studio`}
                    className="paper-btn-ink inline-flex w-full sm:w-auto min-h-[40px] sm:min-h-[34px] items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 font-hand text-[16px] font-bold leading-none tracking-wide rounded-lg whitespace-nowrap shrink-0 touch-manipulation"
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

      {modalState && (
        <BookmarkFolderModal
          paper={modalState.paper}
          mode={modalState.mode}
          isSignedIn={Boolean(currentUserId)}
          folders={folders}
          folderCounts={folderCounts.byFolderId}
          existingBookmark={
            modalState.paper ? bookmarkByPaperId.get(modalState.paper.id) ?? null : null
          }
          onClose={() => setModalState(null)}
          onSaveToFolder={onSaveBookmark}
          onRemoveBookmark={onRemoveBookmark}
          onCreateFolder={onCreateFolder}
          onDeleteFolder={async (folderId) => {
            await onDeleteFolder(folderId);
            if (selectedFolder === folderId) setSelectedFolder('saved');
          }}
          onRequireAuth={onRequireAuth}
        />
      )}
    </section>
  );
}
