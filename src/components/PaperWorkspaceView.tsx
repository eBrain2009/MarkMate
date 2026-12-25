import type { User } from 'firebase/auth';
import {
  AiCheckBurstMark,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  Check,
  ClipboardCheck,
  FileText,
  Flag,
  FolderOpen,
  Loader2,
  LogIn,
  SlidersHorizontal,
  Upload,
  X,
} from './HandIcons';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { createFirestorePaper } from '../services/firestoreService';
import type {
  ExamBoard,
  PaperEngagement,
  PastPaper,
  PublicProfile,
  SubscriptionState,
} from '../types';
import {
  EXAM_BOARDS,
  inferPaperMetadataFromFilename,
  isLocalDraftPaperId,
  LOCAL_DRAFT_PREFIX,
  normalizePaperCode,
  type InferredPaperMetadata,
} from '../utils/papers';
import { RIGHTS_CONFIRMATION_LABEL } from '../utils/compliance';
import {
  extractPdfToImages,
  MAX_PDF_PAGES,
  rasterizeImageToPngDataUrl,
} from '../utils/pdfExtractor';
import type { PhotoQueueItem } from '../utils/photoUpload';
import type { LegalPageId } from '../utils/routing';
import {
  createBlankWorksheetDataUrl,
  type PageGuidePattern,
  type SolvePageItem,
} from '../utils/solvingEditor';
import { PhotoUploadPanel } from './PhotoUploadPanel';
import { ReadWriteDocView } from './ReadWriteDocView';
import {
  getImageDimensions,
  type EmbeddedSolvePaperInput,
  type SolvingViewHandle,
} from './SolvingView';
import { StudioView } from './StudioView';
import {
  InkHighlight,
  InkTick,
  InkUnderline,
  LiveExaminerSentence,
  MessyNote,
} from './HandMarks';

export type WorkspacePaperMode = 'solve' | 'check';
type StudioScreenMode = 'hub' | WorkspacePaperMode;
type UploadSourceTab = 'pdf' | 'photo';

interface PaperWorkspaceViewProps {
  user: User | null;
  currentProfile: PublicProfile | null;
  papers: PastPaper[];
  loadingPapers?: boolean;
  selectedPaper: PastPaper | null;
  initialMode: WorkspacePaperMode;
  defaultShowPicker?: boolean;
  openPaperNonce: number;
  openPickerNonce: number;
  subscription: SubscriptionState;
  focusCommentsNonce: number;
  onSelectLibraryPaper: (paperId: string) => void;
  onPaperCreated: (paper: PastPaper) => void;
  onPaperUpdated: (paper: PastPaper) => void;
  onEngagementChanged: (paperId: string, engagement: PaperEngagement) => void;
  onToggleLike: (paper: PastPaper) => Promise<void>;
  onOpenProfile: (ownerId: string) => void;
  onGoToLibrary: () => void;
  onGoToBilling: () => void;
  onRequireAuth: () => void;
  onOpenLegalPage?: (page: LegalPageId) => void;
  onReportPaper?: (paper: PastPaper) => void;
}

export function PaperWorkspaceView({
  user,
  currentProfile,
  papers,
  loadingPapers = false,
  selectedPaper,
  initialMode,
  defaultShowPicker = false,
  openPaperNonce,
  openPickerNonce,
  subscription,
  focusCommentsNonce,
  onSelectLibraryPaper,
  onPaperCreated,
  onPaperUpdated,
  onEngagementChanged,
  onToggleLike,
  onOpenProfile,
  onGoToLibrary,
  onGoToBilling,
  onRequireAuth,
  onOpenLegalPage,
  onReportPaper,
}: PaperWorkspaceViewProps) {
  const [showPicker, setShowPicker] = useState<boolean>(
    defaultShowPicker || !selectedPaper
  );
  const [screenMode, setScreenMode] = useState<StudioScreenMode>('hub');
  const [uploadTab, setUploadTab] = useState<UploadSourceTab>('pdf');
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [localDraft, setLocalDraft] = useState<PastPaper | null>(null);
  const [solvePaperData, setSolvePaperData] =
    useState<EmbeddedSolvePaperInput | null>(null);

  const [showDetails, setShowDetails] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadProgress, setLoadProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [preparingMode, setPreparingMode] = useState(false);
  const [savingToLibrary, setSavingToLibrary] = useState(false);
  const [hasUnsavedSolveEdits, setHasUnsavedSolveEdits] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const solvingRef = useRef<SolvingViewHandle | null>(null);
  const prevOpenPaperNonceRef = useRef<number>(openPaperNonce);
  const prevOpenPickerNonceRef = useRef<number>(openPickerNonce);
  const prevFocusCommentsNonceRef = useRef<number>(focusCommentsNonce);

  const activePaper: PastPaper | null = localDraft ?? selectedPaper;

  const defaultAuthor = useMemo(
    () =>
      currentProfile?.displayName ||
      user?.displayName ||
      user?.email?.split('@')[0] ||
      'MarkMate Member',
    [currentProfile?.displayName, user]
  );

  // Sync external Library/Profile paper open requests — land on the 2-card hub
  useEffect(() => {
    if (openPaperNonce === prevOpenPaperNonceRef.current) return;
    prevOpenPaperNonceRef.current = openPaperNonce;
    setLocalDraft(null);
    setSolvePaperData(null);
    setHasUnsavedSolveEdits(false);
    setShowPicker(false);
    setShowDetails(false);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    setScreenMode(
      focusCommentsNonce !== prevFocusCommentsNonceRef.current ? 'check' : 'hub'
    );
    prevFocusCommentsNonceRef.current = focusCommentsNonce;
  }, [openPaperNonce, focusCommentsNonce, initialMode]);

  // Direct comment link from Library opens AI Check directly
  useEffect(() => {
    if (focusCommentsNonce === prevFocusCommentsNonceRef.current) return;
    prevFocusCommentsNonceRef.current = focusCommentsNonce;
    if (activePaper) {
      setShowPicker(false);
      setScreenMode('check');
    }
  }, [focusCommentsNonce, activePaper]);

  // Sync external Upload / Open New Paper requests
  useEffect(() => {
    if (openPickerNonce === prevOpenPickerNonceRef.current) return;
    prevOpenPickerNonceRef.current = openPickerNonce;
    setShowPicker(true);
    setShowDetails(false);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
  }, [openPickerNonce]);

  // Ensure direct /studio/:paperId reloads open the paper once Firestore resolves it
  useEffect(() => {
    if (!defaultShowPicker && selectedPaper && showPicker && !localDraft) {
      setShowPicker(false);
    }
  }, [defaultShowPicker, selectedPaper, showPicker, localDraft]);

  const buildEmbeddedSolveData = useCallback(
    async (paper: PastPaper, revisionSuffix: string): Promise<EmbeddedSolvePaperInput> => {
      const sorted = [...paper.pages].sort(
        (a, b) => a.pageNumber - b.pageNumber
      );
      const solvePages: SolvePageItem[] = [];
      for (const p of sorted) {
        const dims = await getImageDimensions(p.originalImageUrl);
        solvePages.push({
          pageNumber: p.pageNumber,
          imageDataUrl: p.originalImageUrl,
          width: dims.width,
          height: dims.height,
          guide: 'none',
        });
      }
      return {
        paperKey: `${paper.id}::${revisionSuffix}`,
        title: paper.title,
        board: paper.board,
        subject: paper.subject,
        paperCode: paper.paperCode,
        session: paper.session,
        level: paper.level,
        totalMarks: paper.totalMarks,
        pages: solvePages,
      };
    },
    []
  );

  // Keep solvePaperData ready whenever activePaper opens in Read & Write
  useEffect(() => {
    if (showPicker || screenMode !== 'solve' || !activePaper) return;
    if (
      solvePaperData &&
      solvePaperData.paperKey.startsWith(`${activePaper.id}::`)
    ) {
      return;
    }

    let cancelled = false;
    setPreparingMode(true);
    void buildEmbeddedSolveData(activePaper, String(Date.now()))
      .then((built) => {
        if (!cancelled) setSolvePaperData(built);
      })
      .catch(() => {
        if (!cancelled) {
          setWorkspaceError('Unable to prepare worksheet pages for editing.');
        }
      })
      .finally(() => {
        if (!cancelled) setPreparingMode(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showPicker, screenMode, activePaper, solvePaperData, buildEmbeddedSolveData]);

  async function handlePdfFile(file: File) {
    if (!rightsConfirmed) {
      setWorkspaceError(
        'Please confirm you own this file or have permission to upload it before opening a PDF.'
      );
      return;
    }

    if (
      file.type !== 'application/pdf' &&
      !file.name.toLowerCase().endsWith('.pdf')
    ) {
      setWorkspaceError('Please choose a valid .pdf file.');
      return;
    }

    setWorkspaceError(null);
    setWorkspaceNotice(null);
    setLoadingPdf(true);
    setLoadProgress({ current: 0, total: 1 });

    try {
      let capNotice: string | null = null;
      const extracted = await extractPdfToImages(file, {
        maxPages: MAX_PDF_PAGES,
        scale: 1.4,
        onMeta: ({ totalPages }) => {
          if (totalPages > MAX_PDF_PAGES) {
            capNotice = `Loaded first ${MAX_PDF_PAGES} of ${totalPages} pages — maximum ${MAX_PDF_PAGES} pages per paper.`;
          }
        },
        onProgress: (current, total) => setLoadProgress({ current, total }),
      });

      if (extracted.length === 0) {
        throw new Error('This PDF did not contain any renderable pages.');
      }

      const inferred = inferPaperMetadataFromFilename(file.name);
      const draftId = `${LOCAL_DRAFT_PREFIX}${Date.now()}`;

      const draftPaper: PastPaper = {
        id: draftId,
        ownerId: user?.uid,
        title: inferred.title,
        board: inferred.board,
        subject: inferred.subject,
        paperCode: inferred.paperCode,
        session: inferred.session,
        level: inferred.level,
        sharedBy: defaultAuthor,
        isCommunityShared: false,
        createdAt: new Date().toISOString(),
        totalMarks: inferred.totalMarks,
        checkCount: 0,
        pages: extracted.map((p) => ({
          pageNumber: p.pageNumber,
          originalImageUrl: p.imageDataUrl,
          thumbnailDataUrl: p.thumbnailDataUrl,
          annotations: [],
          criteria: [],
        })),
      };

      setLocalDraft(draftPaper);
      setSolvePaperData({
        paperKey: `${draftId}::init`,
        title: draftPaper.title,
        board: draftPaper.board,
        subject: draftPaper.subject,
        paperCode: draftPaper.paperCode,
        session: draftPaper.session,
        level: draftPaper.level,
        totalMarks: draftPaper.totalMarks,
        pages: extracted.map((p) => ({
          pageNumber: p.pageNumber,
          imageDataUrl: p.imageDataUrl,
          width: p.width,
          height: p.height,
          guide: 'none',
        })),
      });
      setHasUnsavedSolveEdits(false);
      setShowPicker(false);
      setShowDetails(false);
      setScreenMode('hub');
      if (capNotice) setWorkspaceNotice(capNotice);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error
          ? err.message
          : 'Could not open this PDF file.'
      );
    } finally {
      setLoadingPdf(false);
      setLoadProgress(null);
    }
  }

  function handleCreatePhotoPaper(params: {
    photos: PhotoQueueItem[];
    metadata: InferredPaperMetadata;
    isCommunityShared: boolean;
  }) {
    if (!rightsConfirmed) {
      setWorkspaceError(
        'Please confirm you own these photos or have permission to upload them.'
      );
      return;
    }
    if (params.photos.length === 0) return;

    setWorkspaceError(null);
    setWorkspaceNotice(null);

    const draftId = `${LOCAL_DRAFT_PREFIX}${Date.now()}`;
    const draftPaper: PastPaper = {
      id: draftId,
      ownerId: user?.uid,
      title: params.metadata.title,
      board: params.metadata.board,
      subject: params.metadata.subject,
      paperCode: params.metadata.paperCode,
      session: params.metadata.session,
      level: params.metadata.level,
      sharedBy: defaultAuthor,
      isCommunityShared: Boolean(params.isCommunityShared),
      createdAt: new Date().toISOString(),
      totalMarks: params.metadata.totalMarks,
      checkCount: 0,
      pages: params.photos.map((photo, idx) => ({
        pageNumber: idx + 1,
        originalImageUrl: photo.imageDataUrl,
        thumbnailDataUrl: photo.thumbnailDataUrl,
        annotations: [],
        criteria: [],
      })),
    };

    setLocalDraft(draftPaper);
    setSolvePaperData({
      paperKey: `${draftId}::init`,
      title: draftPaper.title,
      board: draftPaper.board,
      subject: draftPaper.subject,
      paperCode: draftPaper.paperCode,
      session: draftPaper.session,
      level: draftPaper.level,
      totalMarks: draftPaper.totalMarks,
      pages: params.photos.map((photo, idx) => ({
        pageNumber: idx + 1,
        imageDataUrl: photo.imageDataUrl,
        width: photo.width,
        height: photo.height,
        guide: 'none',
      })),
    });
    setHasUnsavedSolveEdits(false);
    setShowPicker(false);
    setShowDetails(false);
    setScreenMode('hub');
  }

  function handleStartBlankSheet(guide: PageGuidePattern) {
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    const blank = createBlankWorksheetDataUrl(guide);
    const draftId = `${LOCAL_DRAFT_PREFIX}${Date.now()}`;
    const label =
      guide === 'lined'
        ? 'Lined Solution Sheet'
        : guide === 'grid'
          ? 'Math Grid Solution Sheet'
          : 'Plain Solution Sheet';

    const draftPaper: PastPaper = {
      id: draftId,
      ownerId: user?.uid,
      title: label,
      board: 'Cambridge CAIE',
      subject: 'Mathematics',
      paperCode: 'PRACTICE-01',
      session: '2025',
      level: 'A-Level',
      sharedBy: defaultAuthor,
      isCommunityShared: false,
      createdAt: new Date().toISOString(),
      totalMarks: 75,
      checkCount: 0,
      pages: [
        {
          pageNumber: 1,
          originalImageUrl: blank.imageDataUrl,
          annotations: [],
          criteria: [],
        },
      ],
    };

    setLocalDraft(draftPaper);
    setSolvePaperData({
      paperKey: `${draftId}::init`,
      title: draftPaper.title,
      board: draftPaper.board,
      subject: draftPaper.subject,
      paperCode: draftPaper.paperCode,
      session: draftPaper.session,
      level: draftPaper.level,
      totalMarks: draftPaper.totalMarks,
      pages: [
        {
          pageNumber: 1,
          imageDataUrl: blank.imageDataUrl,
          width: blank.width,
          height: blank.height,
          guide: 'none',
        },
      ],
    });
    setHasUnsavedSolveEdits(false);
    setShowPicker(false);
    setShowDetails(false);
    setScreenMode('hub');
  }

  function handleOpenExistingFromPicker(paper: PastPaper) {
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    setLocalDraft(null);
    setSolvePaperData(null);
    setHasUnsavedSolveEdits(false);
    onSelectLibraryPaper(paper.id);
    setShowPicker(false);
    setShowDetails(false);
    setScreenMode('hub');
  }

  async function flattenCurrentSolveWorkIntoDraft(): Promise<PastPaper | null> {
    if (!activePaper) return null;
    if (!solvingRef.current || !solvingRef.current.hasUnsavedEdits()) {
      return activePaper;
    }

    const flattened = await solvingRef.current.exportFlattenedPages(true);
    const isForeignLibraryPaper =
      !isLocalDraftPaperId(activePaper.id) && activePaper.ownerId !== user?.uid;

    const updatedTitle =
      isForeignLibraryPaper && !activePaper.title.endsWith('(Solved)')
        ? `${activePaper.title} (Solved)`
        : activePaper.title;

    const nextDraft: PastPaper = {
      ...activePaper,
      id: isLocalDraftPaperId(activePaper.id)
        ? activePaper.id
        : `${LOCAL_DRAFT_PREFIX}${Date.now()}`,
      ownerId: user?.uid,
      title: updatedTitle,
      sharedBy: defaultAuthor,
      isCommunityShared: isLocalDraftPaperId(activePaper.id)
        ? activePaper.isCommunityShared
        : false,
      markSchemeSummary: undefined,
      markSchemeSources: undefined,
      pages: flattened.map((fp) => ({
        pageNumber: fp.pageNumber,
        originalImageUrl: fp.originalImageUrl,
        annotations: [],
        criteria: [],
      })),
    };

    setLocalDraft(nextDraft);
    setSolvePaperData(null);
    setHasUnsavedSolveEdits(false);
    return nextDraft;
  }

  async function handleBackToHub() {
    if (!activePaper) return;
    setWorkspaceError(null);

    if (screenMode === 'solve') {
      solvingRef.current?.commitTextEditor();
      if (solvingRef.current?.hasUnsavedEdits()) {
        setPreparingMode(true);
        try {
          await flattenCurrentSolveWorkIntoDraft();
        } catch (err) {
          setWorkspaceError(
            err instanceof Error
              ? err.message
              : 'Could not save your page edits before returning.'
          );
          return;
        } finally {
          setPreparingMode(false);
        }
      }
    }
    setScreenMode('hub');
  }

  async function handleSwitchMode(nextMode: WorkspacePaperMode) {
    if (nextMode === screenMode || !activePaper) return;
    setWorkspaceError(null);

    if (nextMode === 'check') {
      if (screenMode === 'solve' && solvingRef.current?.hasUnsavedEdits()) {
        setPreparingMode(true);
        try {
          await flattenCurrentSolveWorkIntoDraft();
        } catch (err) {
          setWorkspaceError(
            err instanceof Error
              ? err.message
              : 'Could not prepare written pages for AI checking.'
          );
          return;
        } finally {
          setPreparingMode(false);
        }
      }
      setScreenMode('check');
      return;
    }

    // Switching to Read & Write
    if (
      solvePaperData &&
      solvePaperData.paperKey.startsWith(`${activePaper.id}::`)
    ) {
      setScreenMode('solve');
      return;
    }

    setPreparingMode(true);
    try {
      const built = await buildEmbeddedSolveData(
        activePaper,
        String(Date.now())
      );
      setSolvePaperData(built);
      setHasUnsavedSolveEdits(false);
      setScreenMode('solve');
    } catch (err) {
      setWorkspaceError(
        err instanceof Error
          ? err.message
          : 'Could not load pages into editor.'
      );
    } finally {
      setPreparingMode(false);
    }
  }

  async function persistPaperToLibrary(): Promise<PastPaper | null> {
    if (!activePaper) return null;
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return null;
    }

    setWorkspaceError(null);
    setSavingToLibrary(true);
    try {
      let sourcePaper = activePaper;
      if (screenMode === 'solve' && solvingRef.current?.hasUnsavedEdits()) {
        const drafted = await flattenCurrentSolveWorkIntoDraft();
        if (drafted) sourcePaper = drafted;
      }

      const pagesForFirestore = await Promise.all(
        sourcePaper.pages.map(async (p) => ({
          originalImageUrl: p.originalImageUrl.startsWith('data:image/')
            ? p.originalImageUrl
            : await rasterizeImageToPngDataUrl(p.originalImageUrl, 980),
        }))
      );

      const created = await createFirestorePaper(user.uid, {
        title: sourcePaper.title.trim() || 'Past Paper Practice',
        board: sourcePaper.board,
        subject: sourcePaper.subject.trim() || 'Past Paper',
        paperCode: normalizePaperCode(sourcePaper.paperCode || 'PAPER-01'),
        session: sourcePaper.session.trim() || '2025',
        level: sourcePaper.level.trim() || 'A-Level',
        sharedBy: defaultAuthor,
        isCommunityShared: sourcePaper.isCommunityShared,
        totalMarks: Number(sourcePaper.totalMarks) || 75,
        pages: pagesForFirestore,
      });

      setLocalDraft(null);
      setSolvePaperData(null);
      setHasUnsavedSolveEdits(false);
      onPaperCreated(created);
      setWorkspaceNotice('Saved to your MarkMate Library.');
      return created;
    } catch (err) {
      setWorkspaceError(
        err instanceof Error
          ? err.message
          : 'Unable to save this paper to your library.'
      );
      return null;
    } finally {
      setSavingToLibrary(false);
    }
  }

  function updateDraftField<K extends keyof PastPaper>(
    field: K,
    value: PastPaper[K]
  ) {
    if (!activePaper) return;
    if (localDraft) {
      setLocalDraft({ ...localDraft, [field]: value });
    } else {
      // Allow editing metadata cleanly on an unpersisted draft copy
      setLocalDraft({
        ...activePaper,
        [field]: value,
      });
    }
  }

  const isUnsavedDraft =
    Boolean(activePaper && isLocalDraftPaperId(activePaper.id)) ||
    hasUnsavedSolveEdits;

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handlePdfFile(file);
        }}
        className="sr-only"
        aria-label="Upload PDF past paper"
      />

      {/* VIEW 1: Clean Start / Open PDF Screen */}
      {showPicker || !activePaper ? (
        <section aria-labelledby="workspace-picker-heading" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1
                  id="workspace-picker-heading"
                  className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance"
                >
                  Paper <InkUnderline tone="red">Studio</InkUnderline>
                </h1>
                <span className="inline-flex items-center gap-1">
                  <InkTick size={16} />
                  <MessyNote tone="green" rotate={-3} className="text-2xl">
                    write or mark!
                  </MessyNote>
                </span>
              </div>
              <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
                Open any PDF past paper or blank sheet, then choose{' '}
                <span className="font-script text-[1.12em] text-slate-900">
                  Read &amp; Write
                </span>{' '}
                or{' '}
                <InkHighlight tone="amber" className="text-slate-900 font-medium">
                  AI Check
                </InkHighlight>
                .
              </p>
            </div>

            {activePaper && (
              <button
                type="button"
                onClick={() => setShowPicker(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <span>Back to {activePaper.title}</span>
              </button>
            )}
          </div>

          {workspaceError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              {workspaceError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            {/* Primary PDF / Photo Upload Card + Instant Blank Sheets */}
            <div className="paper-card lg:col-span-7 rounded-2xl p-4 sm:p-6 space-y-5">
              {/* Upload Source Switcher: PDF | Scan / Upload Photos */}
              <div
                role="tablist"
                aria-label="Choose upload format"
                className="studio-toolbar-track grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 ring-1 ring-inset ring-slate-200/70"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={uploadTab === 'pdf'}
                  data-testid="upload-tab-pdf"
                  onClick={() => {
                    setUploadTab('pdf');
                    setWorkspaceError(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 font-hand text-[16px] font-bold leading-none tracking-wide transition-all whitespace-nowrap ${
                    uploadTab === 'pdf'
                      ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {uploadTab === 'pdf' ? (
                      <InkUnderline tone="red">Upload PDF</InkUnderline>
                    ) : (
                      'Upload PDF'
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={uploadTab === 'photo'}
                  data-testid="upload-tab-photo"
                  onClick={() => {
                    setUploadTab('photo');
                    setWorkspaceError(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 font-hand text-[16px] font-bold leading-none tracking-wide transition-all whitespace-nowrap ${
                    uploadTab === 'photo'
                      ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {uploadTab === 'photo' ? (
                      <InkUnderline tone="amber">Scan / Upload Photos</InkUnderline>
                    ) : (
                      'Scan / Upload Photos'
                    )}
                  </span>
                </button>
              </div>

              {uploadTab === 'pdf' ? (
                <div className="space-y-4">
                  <div
                    onDragOver={(e: DragEvent<HTMLDivElement>) => {
                      e.preventDefault();
                      setIsDragOver(true);
                    }}
                    onDragLeave={() => setIsDragOver(false)}
                    onDrop={(e: DragEvent<HTMLDivElement>) => {
                      e.preventDefault();
                      setIsDragOver(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) void handlePdfFile(file);
                    }}
                    onClick={() => {
                      if (loadingPdf) return;
                      if (!rightsConfirmed) {
                        setWorkspaceError(
                          'Please confirm the rights checkbox below before choosing or dropping a PDF.'
                        );
                        return;
                      }
                      fileInputRef.current?.click();
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (loadingPdf) return;
                        if (!rightsConfirmed) {
                          setWorkspaceError(
                            'Please confirm the rights checkbox below before choosing or dropping a PDF.'
                          );
                          return;
                        }
                        fileInputRef.current?.click();
                      }
                    }}
                    className={`group flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-9 sm:px-6 sm:py-12 text-center transition-all ${
                      isDragOver
                        ? 'border-blue-700 bg-blue-50/70'
                        : 'border-slate-300 bg-slate-50/80 hover:border-blue-700 hover:bg-blue-50/30 hover:shadow-[0_6px_24px_-12px_rgba(29,78,216,0.18)]'
                    }`}
                  >
                    {loadingPdf ? (
                      <>
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-800">
                          <Loader2
                            className="h-6 w-6 animate-spin"
                            aria-hidden="true"
                          />
                        </div>
                        <p className="mt-3.5 font-display text-sm font-semibold text-slate-900">
                          Opening PDF in Paper Studio...
                        </p>
                        {loadProgress && (
                          <p className="mt-1 text-xs font-mono tabular-nums text-slate-600">
                            Page {loadProgress.current} of {loadProgress.total}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-800 ring-1 ring-blue-100 transition-transform duration-150 group-hover:-translate-y-0.5">
                          <Upload className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <p className="mt-4 font-display text-base font-semibold tracking-tight text-slate-900">
                          Drop a PDF past paper here or click to browse
                        </p>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-500 max-w-md">
                          Opens privately by default (up to {MAX_PDF_PAGES} pages) — choose
                          Read &amp; Write for continuous scrolling or AI Check for
                          mark-scheme grading.
                        </p>
                      </>
                    )}
                  </div>

                  {/* Required Unchecked Rights Confirmation Checkbox */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rightsConfirmed}
                        onChange={(e) => {
                          setRightsConfirmed(e.target.checked);
                          if (e.target.checked) setWorkspaceError(null);
                        }}
                        data-testid="pdf-rights-checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800 shrink-0"
                      />
                      <span className="leading-relaxed">
                        {RIGHTS_CONFIRMATION_LABEL}{' '}
                        {onOpenLegalPage && (
                          <span className="inline-flex items-center gap-2 ml-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                onOpenLegalPage('terms');
                              }}
                              className="font-semibold text-blue-800 hover:underline"
                            >
                              Terms
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                onOpenLegalPage('dmca');
                              }}
                              className="font-semibold text-blue-800 hover:underline"
                            >
                              Copyright Policy
                            </button>
                          </span>
                        )}
                      </span>
                    </label>
                  </div>
                </div>
              ) : (
                <PhotoUploadPanel
                  rightsConfirmed={rightsConfirmed}
                  onChangeRightsConfirmed={(next) => {
                    setRightsConfirmed(next);
                    if (next) setWorkspaceError(null);
                  }}
                  onOpenLegalPage={(p) => onOpenLegalPage?.(p)}
                  onCreatePhotoPaper={handleCreatePhotoPaper}
                />
              )}

              <div className="border-t border-slate-100 pt-4">
                <p className="text-xs font-semibold text-slate-900 mb-2.5">
                  Or start solving right away on a blank sheet
                </p>
                <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleStartBlankSheet('lined')}
                    className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center sm:justify-start gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <FileText
                      className="h-3.5 w-3.5 text-blue-800"
                      aria-hidden="true"
                    />
                    <span>Lined Paper</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartBlankSheet('grid')}
                    className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center sm:justify-start gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <FileText
                      className="h-3.5 w-3.5 text-emerald-700"
                      aria-hidden="true"
                    />
                    <span>Math Grid Paper</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartBlankSheet('none')}
                    className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center sm:justify-start gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <FileText
                      className="h-3.5 w-3.5 text-slate-600"
                      aria-hidden="true"
                    />
                    <span>Plain White Sheet</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Open an Existing Paper from Library */}
            <div className="paper-card lg:col-span-5 rounded-2xl p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-dashed border-slate-200 pb-3">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Open from <InkUnderline tone="green">Library</InkUnderline>
                </h2>
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {papers.length} available
                </span>
              </div>

              {papers.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-2">
                  <p>
                    {loadingPapers
                      ? 'Loading library papers...'
                      : 'No library papers loaded yet.'}
                  </p>
                  {!loadingPapers && !user && (
                    <button
                      type="button"
                      onClick={onRequireAuth}
                      className="inline-flex items-center gap-1.5 font-semibold text-blue-800 hover:underline"
                    >
                      <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sign in to access your papers</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto -mx-2 px-2">
                  {papers.slice(0, 15).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleOpenExistingFromPicker(p)}
                      disabled={loadingPdf}
                      className="w-full py-3 text-left flex items-start justify-between gap-3 hover:bg-slate-50 rounded-lg px-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900">
                          {p.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                          {p.board} · {p.paperCode} · {p.pages.length}{' '}
                          {p.pages.length === 1 ? 'page' : 'pages'}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 shrink-0 pt-0.5">
                        <BookOpen className="h-3 w-3" aria-hidden="true" />
                        <span>Open</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      ) : (
        /* VIEW 2: Active Paper — Hub (Two Cards) | Read & Write | AI Check */
        <>
          <div className="paper-card rounded-2xl border-l-[4px] !border-l-[#dc2626] dark:!border-l-[#ff5a5f] px-4 py-3 sm:px-5 sm:py-3.5">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              {/* Left: Optional back to Modes (when inside AI Check) + Title + Quiet Metadata */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5">
                  {screenMode === 'check' && (
                    <button
                      type="button"
                      onClick={() => void handleBackToHub()}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
                      title="Back to Read & Write / AI Check"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Modes</span>
                    </button>
                  )}

                  {isLocalDraftPaperId(activePaper.id) ? (
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <label htmlFor="studio-paper-title" className="sr-only">
                        Paper title
                      </label>
                      <input
                        id="studio-paper-title"
                        type="text"
                        value={activePaper.title}
                        onChange={(e) =>
                          updateDraftField('title', e.target.value)
                        }
                        className="-ml-1.5 w-full max-w-md rounded-lg border-0 bg-transparent px-1.5 py-0.5 font-display text-lg sm:text-[21px] font-bold tracking-[-0.02em] text-slate-900 ring-1 ring-transparent hover:ring-slate-300/70 focus:ring-blue-700 focus:bg-slate-50/70 focus:outline-none"
                      />
                    </div>
                  ) : (
                    <h1 className="font-display text-lg sm:text-[21px] font-bold tracking-[-0.02em] text-slate-900 truncate leading-snug">
                      {activePaper.title}
                    </h1>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  <span className="font-medium text-slate-700">
                    {activePaper.board}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="font-mono text-slate-700">
                    {activePaper.paperCode}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>{activePaper.session}</span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="font-mono tabular-nums">
                    {activePaper.pages.length}{' '}
                    {activePaper.pages.length === 1 ? 'page' : 'pages'}
                  </span>
                  {isLocalDraftPaperId(activePaper.id) && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={() => setShowDetails((s) => !s)}
                        className="inline-flex items-center gap-1 font-medium text-blue-800 hover:underline"
                      >
                        <SlidersHorizontal
                          className="h-3 w-3"
                          aria-hidden="true"
                        />
                        <span>
                          {showDetails ? 'Hide Details' : 'Paper Details'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Center: Mode Switch only shown inside AI Check (Read & Write has its own clean Google Docs bar) */}
              {screenMode === 'check' && (
                <div
                  role="tablist"
                  aria-label="Paper workspace mode"
                  className="studio-toolbar-track grid grid-cols-2 w-full xl:inline-flex xl:w-auto items-center gap-1 rounded-xl border border-dashed border-slate-300/90 bg-slate-100/90 p-1 shrink-0"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    disabled={preparingMode}
                    onClick={() => void handleSwitchMode('solve')}
                    className="inline-flex min-h-[38px] xl:min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 font-hand text-[16px] font-bold leading-none tracking-wide text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-all whitespace-nowrap shrink-0"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-[#d97706] dark:text-[#facc15] shrink-0" aria-hidden="true" />
                    <span>Read &amp; Write</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={true}
                    disabled={preparingMode}
                    onClick={() => void handleSwitchMode('check')}
                    className="inline-flex min-h-[38px] xl:min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-3.5 py-1.5 font-hand text-[16px] font-bold leading-none tracking-wide text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)] transition-all whitespace-nowrap shrink-0"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5 text-[#dc2626] dark:text-[#ff5a5f] shrink-0" aria-hidden="true" />
                    <span>
                      <InkUnderline tone="red">AI Check</InkUnderline>
                    </span>
                    <InkTick size={13} className="shrink-0" />
                  </button>
                </div>
              )}

              {/* Right: Report (if saved) + Open New PDF + Save to Library */}
              <div className="flex flex-wrap items-center justify-between xl:justify-end gap-2.5 shrink-0">
                {!isLocalDraftPaperId(activePaper.id) && onReportPaper && (
                  <button
                    type="button"
                    onClick={() => onReportPaper(activePaper)}
                    aria-label={`Report or request takedown for ${activePaper.title}`}
                    className="inline-flex min-h-[36px] xl:min-h-[34px] items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-1.5 font-hand text-[16px] font-bold leading-none tracking-wide text-slate-700 hover:bg-red-50 hover:border-red-300 hover:text-red-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Flag className="h-3.5 w-3.5 text-[#dc2626] dark:text-[#ff5a5f] shrink-0" aria-hidden="true" />
                    <span>Report</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (screenMode === 'solve') {
                      solvingRef.current?.commitTextEditor();
                    }
                    setShowPicker(true);
                  }}
                  className="inline-flex min-h-[36px] xl:min-h-[34px] items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-1.5 font-hand text-[16px] font-bold leading-none tracking-wide text-slate-800 hover:bg-slate-50 hover:border-slate-400 transition-colors whitespace-nowrap shrink-0"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#d97706] dark:text-[#facc15] shrink-0" aria-hidden="true" />
                  <span>Open / New PDF</span>
                </button>

                {isUnsavedDraft ? (
                  <button
                    type="button"
                    disabled={savingToLibrary}
                    onClick={() => void persistPaperToLibrary()}
                    className="inline-flex min-h-[36px] xl:min-h-[34px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 font-hand text-[16px] font-bold leading-none tracking-wide text-white shadow-xs hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {savingToLibrary ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {savingToLibrary ? 'Saving...' : 'Save to Library'}
                    </span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-1 font-hand text-[16px] font-bold leading-none text-[#059669] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                    <InkTick size={15} className="shrink-0" />
                    <span>In Library</span>
                  </span>
                )}
              </div>
            </div>

            {/* Optional Lightweight Details Strip (only when clicked on draft) */}
            {showDetails && isLocalDraftPaperId(activePaper.id) && (
              <div className="mt-3 border-t border-slate-100 pt-3 space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <div>
                    <label
                      htmlFor="ws-board"
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      Exam Board
                    </label>
                    <select
                      id="ws-board"
                      value={activePaper.board}
                      onChange={(e) =>
                        updateDraftField('board', e.target.value as ExamBoard)
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                    >
                      {EXAM_BOARDS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="ws-subject"
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      Subject
                    </label>
                    <input
                      id="ws-subject"
                      type="text"
                      value={activePaper.subject}
                      onChange={(e) =>
                        updateDraftField('subject', e.target.value)
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="ws-code"
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      Paper Code
                    </label>
                    <input
                      id="ws-code"
                      type="text"
                      value={activePaper.paperCode}
                      onChange={(e) =>
                        updateDraftField('paperCode', e.target.value)
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-blue-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="ws-session"
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      Session
                    </label>
                    <input
                      id="ws-session"
                      type="text"
                      value={activePaper.session}
                      onChange={(e) =>
                        updateDraftField('session', e.target.value)
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="ws-level"
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      Level
                    </label>
                    <input
                      id="ws-level"
                      type="text"
                      value={activePaper.level}
                      onChange={(e) =>
                        updateDraftField('level', e.target.value)
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="ws-marks"
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      Total Marks
                    </label>
                    <input
                      id="ws-marks"
                      type="number"
                      min={1}
                      max={300}
                      value={activePaper.totalMarks}
                      onChange={(e) =>
                        updateDraftField(
                          'totalMarks',
                          Math.max(1, Number(e.target.value) || 75)
                        )
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:border-blue-800 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-2.5">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activePaper.isCommunityShared}
                      onChange={(e) => {
                        const next = e.target.checked;
                        if (next && !rightsConfirmed) {
                          setWorkspaceError(
                            'Please confirm you own this file or have the right to share it before publishing to the Shared Library.'
                          );
                          return;
                        }
                        updateDraftField('isCommunityShared', next);
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                    />
                    <span>
                      Share paper in the public Community Library when saved
                    </span>
                  </label>

                  {!rightsConfirmed && (
                    <label className="flex items-start gap-2 text-[11px] text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rightsConfirmed}
                        onChange={(e) => {
                          setRightsConfirmed(e.target.checked);
                          if (e.target.checked) setWorkspaceError(null);
                        }}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-800 focus:ring-blue-800 shrink-0"
                      />
                      <span>{RIGHTS_CONFIRMATION_LABEL}</span>
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>

          {workspaceError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              {workspaceError}
            </div>
          )}

          {workspaceNotice && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
              <span>{workspaceNotice}</span>
              <button
                type="button"
                onClick={() => setWorkspaceNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-950"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {preparingMode ? (
            <div className="paper-card flex min-h-[420px] flex-col items-center justify-center rounded-2xl p-8 text-center">
              <Loader2
                className="h-7 w-7 animate-spin text-blue-800"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-slate-700">
                Preparing paper workspace...
              </p>
            </div>
          ) : screenMode === 'hub' ? (
            <section
              aria-label="Choose how to open this past paper"
              className="mx-auto max-w-4xl py-6 sm:py-12"
            >
              <div className="text-center mb-9">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  Choose how to work on this{' '}
                  <InkHighlight tone="amber">paper</InkHighlight>
                </h2>
                <p className="mt-2.5 text-sm text-slate-500">
                  Open the full document for reading and writing, or run mark-scheme AI checking.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {/* Card 1: Read & Write */}
                <button
                  type="button"
                  data-testid="studio-mode-readwrite"
                  onClick={() => void handleSwitchMode('solve')}
                  className="paper-card paper-card-hover group relative flex flex-col justify-between rounded-2xl p-7 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
                >
                  <MessyNote
                    tone="ink"
                    rotate={4}
                    className="absolute -top-3.5 right-5 bg-[#fffdf8] dark:bg-[#0c0c0c] px-2 text-2xl"
                  >
                    full scroll!
                  </MessyNote>
                  <div>
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-800 ring-1 ring-blue-100">
                      <BookOpen className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <h3 className="mt-5 font-display text-xl font-bold tracking-tight text-slate-900">
                      <InkUnderline tone="amber">Read &amp; Write</InkUnderline>
                    </h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                      Scroll through the entire past paper smoothly with a clean,
                      Google Docs-style editing bar for pen, highlighter, and
                      typed notes.
                    </p>
                  </div>

                  <div className="mt-7 flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
                    <span className="text-slate-500">
                      Full scroll · Simple toolbar · PDF export
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-blue-800 transition-transform group-hover:translate-x-0.5 whitespace-nowrap">
                      <span>Open</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>

                {/* Card 2: AI Check */}
                <button
                  type="button"
                  data-testid="studio-mode-aicheck"
                  onClick={() => void handleSwitchMode('check')}
                  className="paper-card paper-card-hover group relative flex flex-col justify-between rounded-2xl p-7 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                >
                  <span className="absolute -top-3.5 right-5 inline-flex items-center gap-1 bg-[#fffdf8] dark:bg-[#0c0c0c] px-2">
                    <InkTick size={16} />
                    <MessyNote tone="red" rotate={-3} className="text-2xl">
                      red ink marks!
                    </MessyNote>
                  </span>
                  <div>
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-dashed border-red-300/90 bg-red-50 text-[#dc2626] dark:border-[#ff5a5f]/50 dark:text-[#ff5a5f] transition-transform duration-200 group-hover:rotate-12">
                      <AiCheckBurstMark className="h-7 w-7" aria-hidden="true" />
                    </div>
                    <h3 className="mt-5 font-display text-xl font-bold tracking-tight text-slate-900">
                      <InkUnderline tone="red" double>AI Check</InkUnderline>
                    </h3>
                    <LiveExaminerSentence />
                  </div>

                  <div className="mt-7 flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
                    <span className="text-slate-500">
                      {activePaper.pages.some(
                        (p) => p.annotations.length > 0 || p.criteria.length > 0
                      )
                        ? 'Saved marks available'
                        : 'Mark-scheme check · Question scores'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-800 transition-transform group-hover:translate-x-0.5 whitespace-nowrap">
                      <span>Open</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>
              </div>
            </section>
          ) : screenMode === 'solve' ? (
            solvePaperData ? (
              <ReadWriteDocView
                ref={solvingRef}
                paper={solvePaperData}
                defaultAuthorName={defaultAuthor}
                onBackToModes={() => void handleBackToHub()}
                onSwitchToAiCheck={() => void handleSwitchMode('check')}
                onHasEditsChange={setHasUnsavedSolveEdits}
              />
            ) : null
          ) : (
            <StudioView
              user={user}
              currentProfile={currentProfile}
              paper={activePaper}
              subscription={subscription}
              focusCommentsNonce={focusCommentsNonce}
              embeddedHeader
              onEnsureSavedPaper={persistPaperToLibrary}
              onPaperUpdated={(updated) => {
                setLocalDraft(null);
                onPaperUpdated(updated);
              }}
              onEngagementChanged={onEngagementChanged}
              onToggleLike={onToggleLike}
              onOpenProfile={onOpenProfile}
              onGoToLibrary={onGoToLibrary}
              onGoToBilling={onGoToBilling}
              onRequireAuth={onRequireAuth}
              onReportPaper={onReportPaper}
            />
          )}
        </>
      )}
    </div>
  );
}
