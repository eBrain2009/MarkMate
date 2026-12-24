import type { User } from 'firebase/auth';
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileDown,
  Flag,
  Heart,
  Layers,
  Loader2,
  LogIn,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  addPaperComment,
  deletePaperComment,
  saveExaminerCheckToFirestore,
  saveFullPaperExaminerCheckToFirestore,
  subscribePaperComments,
  subscribePaperLikes,
} from '../services/firestoreService';
import type {
  ExaminerAnnotation,
  ExaminerCheckMode,
  MarkingCriterion,
  MarkingSchemeSource,
  PaperComment,
  PaperEngagement,
  PastPaper,
  PublicProfile,
  SubscriptionState,
} from '../types';
import { renderExaminerAnnotatedImage } from '../utils/examinerCanvas';
import {
  ApiGatewayHtmlError,
  parseApiJsonResponse,
} from '../utils/apiResponse';
import {
  computeCorrectionCounts,
  computeGradeBand,
  computePaperTotals,
  isPageEvaluated,
} from '../utils/pdfExport';
import { extractPageOcrLayout } from '../utils/ocrExtractor';
import { countGroundedAnnotations } from '../utils/ocrGrounding';
import {
  createThumbnailFromImageUrl,
  rasterizeImageToAiJpegDataUrl,
} from '../utils/pdfExtractor';
import { isLocalDraftPaperId } from '../utils/papers';
import { formatRelativeDate, getProfileInitials } from '../utils/profiles';
import {
  COST_PER_PAGE_USD,
  canRunPaperCheck,
  formatUsd,
  getPageCostUsd,
  getRemainingChecks,
  isPaidPlan,
} from '../utils/quota';
import { AI_ACCURACY_DISCLAIMER } from '../utils/compliance';
import { ExportPdfModal } from './ExportPdfModal';

interface StudioViewProps {
  user: User | null;
  currentProfile: PublicProfile | null;
  paper: PastPaper | null;
  subscription: SubscriptionState;
  focusCommentsNonce: number;
  embeddedHeader?: boolean;
  onEnsureSavedPaper?: () => Promise<PastPaper | null>;
  onPaperUpdated: (paper: PastPaper) => void;
  onEngagementChanged: (paperId: string, engagement: PaperEngagement) => void;
  onToggleLike: (paper: PastPaper) => Promise<void>;
  onOpenProfile: (ownerId: string) => void;
  onGoToLibrary: () => void;
  onGoToBilling: () => void;
  onRequireAuth: () => void;
  onReportPaper?: (paper: PastPaper) => void;
}

type StudioViewMode = 'annotated' | 'split' | 'original';
type StudioInspectorTab = 'breakdown' | 'scheme' | 'overview';

const FOCUS_QUICK_CHIPS = [
  'Units & s.f.',
  'Method (M1)',
  'Sign errors',
  'Definitions',
] as const;

const AVATAR_TONES = [
  'bg-blue-50 text-blue-900 ring-blue-200/80',
  'bg-emerald-50 text-emerald-900 ring-emerald-200/80',
  'bg-amber-50 text-amber-900 ring-amber-200/80',
  'bg-slate-100 text-slate-800 ring-slate-200/90',
] as const;

function getCommentAvatarTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function getFocusNotePlaceholder(subject: string): string {
  const s = subject.toLowerCase();
  if (s.includes('phys')) return 'e.g. Check units, s.f., and vector signs';
  if (s.includes('chem')) return 'e.g. Check state symbols, moles, and s.f.';
  if (s.includes('bio')) return 'e.g. Check key terminology and mark-scheme points';
  if (s.includes('math') || s.includes('calc') || s.includes('stat')) {
    return 'e.g. Check integration limits, signs, and 3 s.f.';
  }
  if (s.includes('econ') || s.includes('bus')) {
    return 'e.g. Check chains of reasoning, evaluation, and diagrams';
  }
  return 'e.g. Check key steps, units, and final rounding';
}

function StudioThumbnailImage({
  sourceUrl,
  precomputedThumbUrl,
  alt,
}: {
  sourceUrl: string;
  precomputedThumbUrl?: string;
  alt: string;
}) {
  const [thumbSrc, setThumbSrc] = useState<string>(precomputedThumbUrl || '');

  useEffect(() => {
    if (precomputedThumbUrl) {
      setThumbSrc(precomputedThumbUrl);
      return;
    }
    let cancelled = false;
    void createThumbnailFromImageUrl(sourceUrl, 160, 0.62).then((nextUrl) => {
      if (!cancelled) {
        setThumbSrc(nextUrl || sourceUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [sourceUrl, precomputedThumbUrl]);

  if (!thumbSrc) {
    return <div className="h-full w-full animate-pulse bg-slate-200/70" aria-hidden="true" />;
  }

  return (
    <img
      src={thumbSrc}
      alt={alt}
      decoding="async"
      referrerPolicy="no-referrer"
      className="h-full w-full object-cover object-top"
    />
  );
}

export function StudioView({
  user,
  currentProfile,
  paper,
  subscription,
  focusCommentsNonce,
  embeddedHeader = false,
  onEnsureSavedPaper,
  onPaperUpdated,
  onEngagementChanged,
  onToggleLike,
  onOpenProfile,
  onGoToLibrary,
  onGoToBilling,
  onRequireAuth,
  onReportPaper,
}: StudioViewProps) {
  const [selectedPageNum, setSelectedPageNum] = useState<number>(1);
  const [viewMode, setViewMode] = useState<StudioViewMode>('annotated');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [showThumbnails, setShowThumbnails] = useState(true);
  const [inspectorTab, setInspectorTab] =
    useState<StudioInspectorTab>('breakdown');
  const [focusNote, setFocusNote] = useState('');
  const [checkMode, setCheckMode] = useState<ExaminerCheckMode>(
    isPaidPlan(subscription) ? 'full' : 'preview'
  );
  const [checking, setChecking] = useState(false);
  const [checkProgress, setCheckProgress] = useState<{
    stage: string;
    current: number;
    total: number;
  } | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [renderingComposite, setRenderingComposite] = useState(false);

  const [comments, setComments] = useState<PaperComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null
  );
  const [liking, setLiking] = useState(false);

  const discussionRef = useRef<HTMLDivElement | null>(null);
  const commentInputRef = useRef<HTMLTextAreaElement | null>(null);
  const thumbStripRef = useRef<HTMLDivElement | null>(null);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);
  const engagementCallbackRef = useRef(onEngagementChanged);
  engagementCallbackRef.current = onEngagementChanged;
  const latestLikeSummaryRef = useRef<{ likeCount: number; likedByMe: boolean }>({
    likeCount: paper?.likeCount ?? 0,
    likedByMe: Boolean(paper?.likedByMe),
  });
  const latestCommentCountRef = useRef<number>(paper?.commentCount ?? 0);

  const sortedPages = paper
    ? [...paper.pages].sort((a, b) => a.pageNumber - b.pageNumber)
    : [];
  const currentPage =
    sortedPages.find((p) => p.pageNumber === selectedPageNum) ??
    sortedPages[0];

  useEffect(() => {
    setSelectedPageNum(1);
    setErrorMsg(null);
    setCommentError(null);
    setFocusExpanded(false);
    setInspectorTab('breakdown');
  }, [paper?.id]);

  // Keyboard page navigation (ArrowLeft / ArrowRight) and Escape to exit Focus Mode
  useEffect(() => {
    if (!paper || showExportModal) return;
    const pages = [...paper.pages].sort((a, b) => a.pageNumber - b.pageNumber);
    if (pages.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === 'Escape' && focusExpanded) {
        setFocusExpanded(false);
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const idx = pages.findIndex((p) => p.pageNumber === selectedPageNum);
        const currentIdx = idx >= 0 ? idx : 0;
        const nextIdx =
          e.key === 'ArrowRight'
            ? Math.min(pages.length - 1, currentIdx + 1)
            : Math.max(0, currentIdx - 1);
        if (nextIdx !== currentIdx) {
          e.preventDefault();
          setSelectedPageNum(pages[nextIdx].pageNumber);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paper, selectedPageNum, focusExpanded, showExportModal]);

  // Scroll only the horizontal thumbnail strip (never jump the main window)
  useEffect(() => {
    if (!showThumbnails) return;
    const container = thumbStripRef.current;
    const thumb = activeThumbRef.current;
    if (!container || !thumb) return;
    const targetLeft =
      thumb.offsetLeft - container.clientWidth / 2 + thumb.offsetWidth / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth',
    });
  }, [selectedPageNum, showThumbnails]);

  // Realtime likes and comments subscription for the active paper
  useEffect(() => {
    if (!paper || isLocalDraftPaperId(paper.id)) {
      setComments([]);
      return;
    }

    latestLikeSummaryRef.current = {
      likeCount: paper.likeCount ?? 0,
      likedByMe: Boolean(paper.likedByMe),
    };
    latestCommentCountRef.current = paper.commentCount ?? 0;

    const uid = user?.uid ?? null;

    const unsubLikes = subscribePaperLikes(paper, uid, (summary) => {
      latestLikeSummaryRef.current = summary;
      engagementCallbackRef.current(paper.id, {
        likeCount: summary.likeCount,
        likedByMe: summary.likedByMe,
        commentCount: latestCommentCountRef.current,
      });
    });

    const unsubComments = subscribePaperComments(paper, uid, (nextComments) => {
      setComments(nextComments);
      latestCommentCountRef.current = nextComments.length;
      engagementCallbackRef.current(paper.id, {
        likeCount: latestLikeSummaryRef.current.likeCount,
        likedByMe: latestLikeSummaryRef.current.likedByMe,
        commentCount: nextComments.length,
      });
    });

    return () => {
      unsubLikes();
      unsubComments();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paper?.id, paper?.isCommunityShared, paper?.ownerId, user?.uid]);

  useEffect(() => {
    if (focusCommentsNonce === 0) return;
    discussionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    commentInputRef.current?.focus();
  }, [focusCommentsNonce]);

  // Ensure any page with annotations has a composited PNG/JPEG examiner image
  useEffect(() => {
    if (!paper || !currentPage) return;
    if (
      currentPage.annotations.length === 0 ||
      currentPage.annotatedImageUrl
    ) {
      setRenderingComposite(false);
      return;
    }

    let cancelled = false;
    setRenderingComposite(true);

    renderExaminerAnnotatedImage({
      originalImageUrl: currentPage.originalImageUrl,
      annotations: currentPage.annotations,
      scoreAwarded: currentPage.pageScoreAwarded,
      scoreTotal: currentPage.pageScoreTotal,
      board: paper.board,
      paperCode: paper.paperCode,
    })
      .then((annotatedDataUrl) => {
        if (cancelled) return;
        setRenderingComposite(false);

        const updatedPages = paper.pages.map((p) =>
          p.pageNumber === currentPage.pageNumber
            ? { ...p, annotatedImageUrl: annotatedDataUrl }
            : p
        );
        onPaperUpdated({ ...paper, pages: updatedPages });
      })
      .catch(() => {
        if (!cancelled) setRenderingComposite(false);
      });

    return () => {
      cancelled = true;
    };
  }, [paper, currentPage, onPaperUpdated]);

  if (!paper || !currentPage) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
        <h1 className="font-display text-lg font-semibold text-slate-900">
          No past paper selected
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Select a shared past paper from the library or upload a PDF to open it
          in the Examiner Studio.
        </p>
        <button
          type="button"
          onClick={onGoToLibrary}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
        >
          Browse Shared Library
        </button>
      </section>
    );
  }

  const remainingChecks = getRemainingChecks(subscription);
  const fullPdfQuota = canRunPaperCheck(subscription, {
    mode: checkMode,
    pageCount: sortedPages.length,
  });
  const singlePageQuota = canRunPaperCheck(subscription, {
    mode: checkMode,
    pageCount: 1,
  });
  const quotaStatus = fullPdfQuota;
  const paidUser = isPaidPlan(subscription);
  const hasAnnotations = currentPage.annotations.length > 0;
  const paperTotals = computePaperTotals(paper);
  const paperAccuracyPct =
    paperTotals.total > 0
      ? Math.round((paperTotals.awarded / paperTotals.total) * 100)
      : null;
  const paperGradeBand =
    paperAccuracyPct !== null ? computeGradeBand(paperAccuracyPct) : null;
  const currentCorrectionCounts = computeCorrectionCounts([currentPage]);
  const currentOcrCounts = countGroundedAnnotations(currentPage.annotations);
  const currentPageIndex = Math.max(
    0,
    sortedPages.findIndex((p) => p.pageNumber === currentPage.pageNumber)
  );
  const canPrevPage = currentPageIndex > 0;
  const canNextPage = currentPageIndex < sortedPages.length - 1;

  function appendFocusChip(chip: string) {
    setFocusNote((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return chip;
      if (trimmed.toLowerCase().includes(chip.toLowerCase())) return trimmed;
      return `${trimmed}; ${chip}`;
    });
  }

  async function handleRunFullPaperCheck() {
    if (!paper || sortedPages.length === 0) return;
    setErrorMsg(null);

    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    if (!fullPdfQuota.allowed) {
      setErrorMsg(fullPdfQuota.reason ?? 'Stable credits required.');
      return;
    }

    setChecking(true);
    setCheckProgress({
      stage:
        checkMode === 'preview'
          ? 'Preview: preparing marking criteria...'
          : 'Stable: fetching marking scheme & checking sources...',
      current: 0,
      total: sortedPages.length,
    });

    try {
      let targetPaper = paper;
      if (isLocalDraftPaperId(targetPaper.id)) {
        if (!onEnsureSavedPaper) {
          throw new Error('Save this worksheet to your library before running AI Examiner.');
        }
        setCheckProgress({
          stage: 'Saving worksheet pages to your library...',
          current: 0,
          total: sortedPages.length,
        });
        const persisted = await onEnsureSavedPaper();
        if (!persisted) {
          throw new Error('Could not save this draft before AI checking.');
        }
        targetPaper = persisted;
      }

      const targetSortedPages = [...targetPaper.pages].sort(
        (a, b) => a.pageNumber - b.pageNumber
      );
      const idToken = await user.getIdToken();
      const paperMeta = {
        id: targetPaper.id,
        title: targetPaper.title,
        board: targetPaper.board,
        subject: targetPaper.subject,
        paperCode: targetPaper.paperCode,
        session: targetPaper.session,
        level: targetPaper.level,
        totalMarks: targetPaper.totalMarks,
        isCommunityShared: targetPaper.isCommunityShared,
      };

      const sampleImages = await Promise.all(
        targetSortedPages
          .slice(0, 2)
          .map((p) => rasterizeImageToAiJpegDataUrl(p.originalImageUrl, 860))
      );

      const schemeRes = await fetch('/api/examiner/mark-scheme', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          paper: paperMeta,
          sampleImages,
          focusNote: focusNote.trim() || undefined,
          checkMode,
        }),
      });

      const schemePayload = await parseApiJsonResponse<{
        markSchemeSummary?: string;
        markSchemeSources?: MarkingSchemeSource[];
        error?: string;
      }>(schemeRes, 'Failed to generate AI marking scheme');

      if (!schemePayload.markSchemeSummary) {
        throw new Error(
          schemePayload.error ?? 'Failed to generate AI marking scheme.'
        );
      }

      const markSchemeSummary = schemePayload.markSchemeSummary;
      const markSchemeSources = schemePayload.markSchemeSources ?? [];

      const checkedPages: Array<{
        pageNumber: number;
        annotatedImageUrl: string;
        annotations: ExaminerAnnotation[];
        criteria: MarkingCriterion[];
        pageScoreAwarded: number;
        pageScoreTotal: number;
      }> = [];

      const runBatchApiCall = async (
        pagesSubset: typeof sortedPages
      ): Promise<
        Array<{
          pageNumber: number;
          annotations: ExaminerAnnotation[];
          criteria: MarkingCriterion[];
          pageScoreAwarded: number;
          pageScoreTotal: number;
        }>
      > => {
        const batchPagesPayload: Array<{
          pageNumber: number;
          rasterImageDataUrl: string;
          ocrLayout?: Awaited<ReturnType<typeof extractPageOcrLayout>>;
        }> = [];
        for (const p of pagesSubset) {
          setCheckProgress({
            stage: `Scanning OCR word boxes (Page ${p.pageNumber} of ${targetSortedPages.length})...`,
            current: Math.max(0, targetSortedPages.findIndex((sp) => sp.pageNumber === p.pageNumber)),
            total: targetSortedPages.length,
          });
          const [rasterImageDataUrl, ocrLayout] = await Promise.all([
            rasterizeImageToAiJpegDataUrl(p.originalImageUrl, 900),
            extractPageOcrLayout(p.originalImageUrl),
          ]);
          batchPagesPayload.push({
            pageNumber: p.pageNumber,
            rasterImageDataUrl,
            ocrLayout,
          });
        }

        const batchRes = await fetch('/api/examiner/check-batch', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            paper: paperMeta,
            markSchemeSummary,
            pages: batchPagesPayload,
            focusNote: focusNote.trim() || undefined,
            checkMode,
          }),
        });

        const batchJson = await parseApiJsonResponse<{
          pageResults?: Array<{
            pageNumber: number;
            annotations: ExaminerAnnotation[];
            criteria: MarkingCriterion[];
            pageScoreAwarded: number;
            pageScoreTotal: number;
          }>;
          error?: string;
        }>(batchRes, 'Failed while checking pages');

        if (!Array.isArray(batchJson.pageResults)) {
          throw new Error(
            batchJson.error ?? 'Missing examiner results for page batch.'
          );
        }
        return batchJson.pageResults;
      };

      const BATCH_SIZE = 2;
      for (let start = 0; start < targetSortedPages.length; start += BATCH_SIZE) {
        const slice = targetSortedPages.slice(start, start + BATCH_SIZE);
        const rangeLabel =
          slice.length === 1
            ? `page ${slice[0].pageNumber}`
            : `pages ${slice[0].pageNumber}–${slice[slice.length - 1].pageNumber}`;

        setCheckProgress({
          stage:
            checkMode === 'preview'
              ? `Preview checking ${rangeLabel} of ${targetSortedPages.length}...`
              : `Stable checking ${rangeLabel} of ${targetSortedPages.length}...`,
          current: start,
          total: targetSortedPages.length,
        });

        let pageResults: Array<{
          pageNumber: number;
          annotations: ExaminerAnnotation[];
          criteria: MarkingCriterion[];
          pageScoreAwarded: number;
          pageScoreTotal: number;
        }>;

        try {
          pageResults = await runBatchApiCall(slice);
        } catch (batchErr) {
          if (
            slice.length > 1 &&
            batchErr instanceof ApiGatewayHtmlError &&
            (batchErr.status === 413 || batchErr.status >= 500)
          ) {
            // Fall back to 1 page per request so proxy size/timeout limits cannot block multi-page PDFs
            pageResults = [];
            for (const singlePage of slice) {
              setCheckProgress({
                stage: `Retrying page ${singlePage.pageNumber} of ${targetSortedPages.length} individually...`,
                current: start,
                total: targetSortedPages.length,
              });
              const singleRes = await runBatchApiCall([singlePage]);
              pageResults.push(...singleRes);
            }
          } else {
            throw batchErr;
          }
        }

        setCheckProgress({
          stage: `Drawing examiner annotations on ${rangeLabel}...`,
          current: Math.min(targetSortedPages.length, start + slice.length),
          total: targetSortedPages.length,
        });

        for (const pageObj of slice) {
          const result = pageResults.find(
            (r) => r.pageNumber === pageObj.pageNumber
          );
          if (!result) continue;

          const annotatedImageUrl = await renderExaminerAnnotatedImage({
            originalImageUrl: pageObj.originalImageUrl,
            annotations: result.annotations,
            scoreAwarded: result.pageScoreAwarded,
            scoreTotal: result.pageScoreTotal,
            board: targetPaper.board,
            paperCode: targetPaper.paperCode,
          });

          checkedPages.push({
            pageNumber: pageObj.pageNumber,
            annotatedImageUrl,
            annotations: result.annotations,
            criteria: result.criteria,
            pageScoreAwarded: result.pageScoreAwarded,
            pageScoreTotal: result.pageScoreTotal,
          });
        }
      }

      if (checkedPages.length === 0) {
        throw new Error('No pages returned examiner annotations.');
      }

      setCheckProgress({
        stage: `Saving all ${checkedPages.length} annotated pages to library...`,
        current: targetSortedPages.length,
        total: targetSortedPages.length,
      });

      const savedPaper = await saveFullPaperExaminerCheckToFirestore({
        uid: user.uid,
        displayName: user.displayName || user.email || 'MarkMate Member',
        subscription,
        paper: targetPaper,
        checkedPages,
        markSchemeSummary,
        markSchemeSources,
        chargePages: checkMode === 'full' ? checkedPages.length : 0,
      });

      onPaperUpdated(savedPaper);
      setViewMode('annotated');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Full-PDF examiner check encountered an unexpected error.'
      );
    } finally {
      setChecking(false);
      setCheckProgress(null);
    }
  }

  async function handleRunExaminerCheck() {
    if (!paper || !currentPage) return;
    setErrorMsg(null);

    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    if (!singlePageQuota.allowed) {
      setErrorMsg(singlePageQuota.reason ?? 'Stable credits required.');
      return;
    }

    setChecking(true);
    try {
      let targetPaper = paper;
      if (isLocalDraftPaperId(targetPaper.id)) {
        if (!onEnsureSavedPaper) {
          throw new Error('Save this worksheet to your library before running AI Examiner.');
        }
        const persisted = await onEnsureSavedPaper();
        if (!persisted) {
          throw new Error('Could not save this draft before AI checking.');
        }
        targetPaper = persisted;
      }

      const targetPage =
        targetPaper.pages.find((p) => p.pageNumber === currentPage.pageNumber) ??
        targetPaper.pages[0] ??
        currentPage;

      const [idToken, rasterJpeg, ocrLayout] = await Promise.all([
        user.getIdToken(),
        rasterizeImageToAiJpegDataUrl(targetPage.originalImageUrl, 960),
        extractPageOcrLayout(targetPage.originalImageUrl),
      ]);

      const res = await fetch('/api/examiner/check', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          paper: {
            id: targetPaper.id,
            title: targetPaper.title,
            board: targetPaper.board,
            subject: targetPaper.subject,
            paperCode: targetPaper.paperCode,
            session: targetPaper.session,
            level: targetPaper.level,
            totalMarks: targetPaper.totalMarks,
            isCommunityShared: targetPaper.isCommunityShared,
          },
          pageNumber: targetPage.pageNumber,
          rasterImageDataUrl: rasterJpeg,
          ocrLayout,
          focusNote: focusNote.trim() || undefined,
          checkMode,
        }),
      });

      const payload = await parseApiJsonResponse<{
        annotations?: ExaminerAnnotation[];
        criteria?: MarkingCriterion[];
        pageScoreAwarded?: number;
        pageScoreTotal?: number;
        markSchemeSummary?: string;
        markSchemeSources?: MarkingSchemeSource[];
        error?: string;
      }>(res, 'Failed to run AI examiner check');

      if (
        !payload.annotations ||
        !payload.criteria ||
        typeof payload.pageScoreAwarded !== 'number' ||
        typeof payload.pageScoreTotal !== 'number'
      ) {
        throw new Error(
          payload.error ?? 'Failed to run AI examiner check.'
        );
      }

      const annotatedDataUrl = await renderExaminerAnnotatedImage({
        originalImageUrl: targetPage.originalImageUrl,
        annotations: payload.annotations,
        scoreAwarded: payload.pageScoreAwarded,
        scoreTotal: payload.pageScoreTotal,
        board: targetPaper.board,
        paperCode: targetPaper.paperCode,
      });

      const savedPaper = await saveExaminerCheckToFirestore({
        uid: user.uid,
        displayName: user.displayName || user.email || 'MarkMate Member',
        subscription,
        paper: targetPaper,
        pageNumber: targetPage.pageNumber,
        annotatedImageUrl: annotatedDataUrl,
        annotations: payload.annotations,
        criteria: payload.criteria,
        pageScoreAwarded: payload.pageScoreAwarded,
        pageScoreTotal: payload.pageScoreTotal,
        markSchemeSummary: payload.markSchemeSummary ?? '',
        markSchemeSources: payload.markSchemeSources ?? [],
        chargePages: checkMode === 'full' ? 1 : 0,
      });

      onPaperUpdated(savedPaper);
      setViewMode('annotated');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Examiner check encountered an unexpected error.'
      );
    } finally {
      setChecking(false);
    }
  }

  async function handleLikeClick() {
    if (!paper) return;
    setLiking(true);
    try {
      let target = paper;
      if (isLocalDraftPaperId(target.id)) {
        if (!user || !user.emailVerified) {
          onRequireAuth();
          return;
        }
        if (!onEnsureSavedPaper) return;
        const saved = await onEnsureSavedPaper();
        if (!saved) return;
        target = saved;
      }
      await onToggleLike(target);
    } finally {
      setLiking(false);
    }
  }

  async function handlePostComment(e: FormEvent) {
    e.preventDefault();
    if (!paper) return;
    setCommentError(null);

    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    const trimmed = commentText.trim();
    if (!trimmed) {
      setCommentError('Write a comment before posting.');
      return;
    }

    setPostingComment(true);
    try {
      let target = paper;
      if (isLocalDraftPaperId(target.id)) {
        if (!onEnsureSavedPaper) {
          setCommentError('Save this worksheet to library before commenting.');
          return;
        }
        const saved = await onEnsureSavedPaper();
        if (!saved) return;
        target = saved;
      }
      await addPaperComment(user, currentProfile, target, trimmed);
      setCommentText('');
    } catch (err) {
      setCommentError(
        err instanceof Error ? err.message : 'Unable to post comment.'
      );
    } finally {
      setPostingComment(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (!paper) return;
    setDeletingCommentId(commentId);
    try {
      await deletePaperComment(paper.id, commentId);
    } finally {
      setDeletingCommentId(null);
    }
  }

  const annotatedSrc =
    currentPage.annotatedImageUrl || currentPage.originalImageUrl;

  return (
    <section
      aria-labelledby={embeddedHeader ? undefined : 'studio-heading'}
      aria-label={embeddedHeader ? 'AI Examiner & Mark Scheme' : undefined}
      className="space-y-5"
    >
      {/* Unified Studio Header (non-embedded fallback) + Single Compact Toolbar */}
      {!embeddedHeader && (
        <div className="border-b border-slate-200 pb-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span className="font-medium text-slate-700">{paper.board}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-700">{paper.paperCode}</span>
            <span aria-hidden="true">·</span>
            <span>{paper.level}</span>
            <span aria-hidden="true">·</span>
            <span>{paper.session}</span>
            <span aria-hidden="true">·</span>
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
          </div>
          <h1
            id="studio-heading"
            className="mt-1 font-display text-xl font-bold tracking-tight text-slate-900"
          >
            {paper.title}
          </h1>
        </div>
      )}

      {/* Single Unified Studio Toolbar */}
      <div className="flex flex-col gap-2 rounded-2xl border border-slate-200/90 bg-white px-3 py-2.5 sm:px-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:flex-row lg:flex-wrap xl:flex-nowrap lg:items-center lg:justify-between">
        {/* Left: Page Nav + View Mode Switch */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center w-full lg:w-auto min-w-0">
          <div
            role="group"
            aria-label="Paper page navigation"
            className="studio-toolbar-track flex items-center justify-between sm:justify-start gap-1 rounded-xl bg-slate-100 p-0.5 ring-1 ring-inset ring-slate-200/70 w-full sm:w-auto shrink-0"
          >
            <button
              type="button"
              disabled={!canPrevPage}
              onClick={() =>
                canPrevPage &&
                setSelectedPageNum(sortedPages[currentPageIndex - 1].pageNumber)
              }
              aria-label="Previous page"
              title="Previous page (Left arrow)"
              className="inline-flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-40 disabled:hover:bg-transparent transition-colors shrink-0"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="relative flex-1 sm:flex-none">
              <select
                aria-label="Select paper page"
                value={currentPage.pageNumber}
                onChange={(e) => setSelectedPageNum(Number(e.target.value))}
                className="h-8 sm:h-7 w-full appearance-none rounded-lg bg-white pl-2.5 pr-7 text-xs font-mono tabular-nums font-semibold text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)] focus:outline-none"
              >
                {sortedPages.map((p) => {
                  const isChecked = isPageEvaluated(p);
                  return (
                    <option key={p.pageNumber} value={p.pageNumber}>
                      Page {p.pageNumber} of {sortedPages.length}
                      {isChecked ? ' · Checked' : ''}
                    </option>
                  );
                })}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
            </div>

            <button
              type="button"
              disabled={!canNextPage}
              onClick={() =>
                canNextPage &&
                setSelectedPageNum(sortedPages[currentPageIndex + 1].pageNumber)
              }
              aria-label="Next page"
              title="Next page (Right arrow)"
              className="inline-flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-40 disabled:hover:bg-transparent transition-colors shrink-0"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Page display mode"
            className="studio-toolbar-track grid grid-cols-3 sm:inline-flex items-center gap-0.5 rounded-xl bg-slate-100 p-0.5 ring-1 ring-inset ring-slate-200/70 w-full sm:w-auto"
          >
            {(
              [
                {
                  id: 'annotated',
                  mobileLabel: 'Annotated',
                  label: 'Annotated',
                },
                { id: 'split', mobileLabel: 'Split', label: 'Side-by-Side' },
                {
                  id: 'original',
                  mobileLabel: 'Original',
                  label: 'Original',
                },
              ] as const
            ).map((mode) => {
              const active = viewMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setViewMode(mode.id)}
                  className={`min-h-[34px] sm:min-h-[28px] px-2.5 sm:px-3 py-1 text-xs font-medium rounded-lg transition-all whitespace-nowrap text-center ${
                    active
                      ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className="2xl:hidden">{mode.mobileLabel}</span>
                  <span className="hidden 2xl:inline">{mode.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Zoom Stepper + Filmstrip + Focus + Export */}
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between sm:justify-end gap-1.5 w-full lg:w-auto shrink-0">
          {/* Zoom Stepper */}
          <div
            role="group"
            aria-label="Canvas zoom controls"
            className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-0.5"
          >
            <button
              type="button"
              disabled={zoomPct <= 60}
              onClick={() => setZoomPct((z) => Math.max(60, z - 15))}
              aria-label="Zoom out"
              className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setZoomPct(100)}
              title="Reset zoom to 100%"
              className="min-w-[42px] h-6.5 rounded-md px-1 font-mono text-xs font-semibold tabular-nums text-slate-800 hover:bg-slate-100"
            >
              {zoomPct}%
            </button>
            <button
              type="button"
              disabled={zoomPct >= 190}
              onClick={() => setZoomPct((z) => Math.min(190, z + 15))}
              aria-label="Zoom in"
              className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {sortedPages.length > 1 && (
            <button
              type="button"
              onClick={() => setShowThumbnails((s) => !s)}
              aria-pressed={showThumbnails}
              title="Toggle page thumbnail strip"
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showThumbnails
                  ? 'border-blue-800 bg-blue-50 text-blue-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Pages</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setFocusExpanded((f) => !f)}
            aria-pressed={focusExpanded}
            data-testid="studio-focus-toggle-btn"
            title={
              focusExpanded
                ? 'Exit focus view (Esc)'
                : 'Expand page view across full width'
            }
            className={`hidden xl:inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              focusExpanded
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {focusExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{focusExpanded ? 'Exit Focus' : 'Focus'}</span>
          </button>

          <button
            type="button"
            disabled={checking}
            onClick={() => setShowExportModal(true)}
            data-testid="download-annotated-pdf-btn"
            className="inline-flex flex-1 sm:flex-none h-8 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export .PDF</span>
          </button>

          {hasAnnotations && (
            <a
              href={annotatedSrc}
              download={`${paper.paperCode.replace(/\//g, '-')}-page-${currentPage.pageNumber}-annotated.png`}
              title="Download current page as PNG"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-blue-800 hover:bg-blue-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">PNG</span>
            </a>
          )}
        </div>
      </div>

      {/* Main Two-Column Studio Workspace */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 xl:gap-6 items-start">
        {/* Left/Center Canvas Stage */}
        <div
          className={`${
            focusExpanded ? 'xl:col-span-12' : 'xl:col-span-7'
          } space-y-3 min-w-0`}
        >
          <div
            data-testid="studio-canvas-stage"
            className={`studio-mat subtle-scrollbar rounded-2xl border border-slate-200/90 p-3.5 sm:p-6 ${
              zoomPct > 100 || viewMode === 'split'
                ? 'overflow-auto max-h-[82vh]'
                : 'overflow-x-auto'
            }`}
          >
            {checking || renderingComposite ? (
              <div className="flex min-h-[480px] flex-col items-center justify-center rounded-xl border border-slate-200/90 bg-white paper-sheet-shadow p-8 text-center">
                <Loader2
                  className="h-8 w-8 animate-spin text-blue-800"
                  aria-hidden="true"
                />
                <p className="mt-4 font-display text-base font-semibold text-slate-900">
                  {checking
                    ? checkProgress?.stage ??
                      'Analyzing paper & generating examiner annotations...'
                    : 'Compositing examiner ink markings...'}
                </p>
                {checking && checkProgress && checkProgress.total > 0 && (
                  <div className="mt-3 w-full max-w-xs space-y-1.5">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-blue-800 transition-all duration-300"
                        style={{
                          width: `${Math.max(
                            8,
                            Math.round(
                              (checkProgress.current / checkProgress.total) * 100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500">
                      {checkProgress.current} / {checkProgress.total} pages
                      processed
                    </p>
                  </div>
                )}
                <p className="mt-2 max-w-md text-xs text-slate-500">
                  Checking {paper.board} {paper.paperCode} ({paper.session})
                  via the AI Examiner model and marking every page.
                </p>
              </div>
            ) : viewMode === 'split' ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <figure className="rounded-xl border border-slate-200/80 bg-white p-2.5 paper-sheet-shadow">
                  <figcaption className="mb-2 px-1 text-xs font-medium text-slate-600">
                    Original PDF · Page {currentPage.pageNumber}
                  </figcaption>
                  <img
                    src={currentPage.originalImageUrl}
                    alt={`${paper.title} page ${currentPage.pageNumber} original`}
                    referrerPolicy="no-referrer"
                    className="w-full rounded-md border border-slate-100 bg-white"
                  />
                </figure>
                <figure className="rounded-xl border border-slate-200/80 bg-white p-2.5 paper-sheet-shadow">
                  <figcaption className="mb-2 flex items-center justify-between px-1 text-xs font-medium text-slate-600">
                    <span>AI Examiner Annotated</span>
                    {typeof currentPage.pageScoreAwarded === 'number' &&
                      typeof currentPage.pageScoreTotal === 'number' &&
                      currentPage.pageScoreTotal > 0 && (
                        <span className="font-mono font-semibold text-red-700">
                          {currentPage.pageScoreAwarded}/
                          {currentPage.pageScoreTotal}
                        </span>
                      )}
                  </figcaption>
                  <img
                    src={annotatedSrc}
                    alt={`${paper.title} page ${currentPage.pageNumber} examiner annotated`}
                    referrerPolicy="no-referrer"
                    className="w-full rounded-md border border-slate-100 bg-white"
                  />
                </figure>
              </div>
            ) : (
              <div
                className="mx-auto transition-[width] duration-150"
                style={{
                  width: `${zoomPct}%`,
                  maxWidth: zoomPct <= 100 ? '100%' : 'none',
                }}
              >
                <img
                  src={
                    viewMode === 'original'
                      ? currentPage.originalImageUrl
                      : annotatedSrc
                  }
                  alt={`${paper.title} page ${currentPage.pageNumber} ${
                    viewMode === 'original' ? 'original' : 'examiner annotated'
                  }`}
                  referrerPolicy="no-referrer"
                  className="w-full rounded-lg border border-slate-200/80 bg-white paper-sheet-shadow"
                />
              </div>
            )}
          </div>

          {/* Collapsible Page Thumbnail Filmstrip */}
          {showThumbnails && sortedPages.length > 1 && (
            <div
              aria-label="Page thumbnails"
              data-testid="studio-thumbnail-strip"
              className="rounded-2xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="mb-2.5 flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-700">
                  Pages ({sortedPages.length})
                  {paperTotals.checkedPages > 0 && (
                    <span className="ml-2 font-mono text-[11px] font-medium text-emerald-700">
                      · {paperTotals.checkedPages} checked
                    </span>
                  )}
                </span>
                <span className="hidden sm:inline text-[11px] text-slate-400">
                  ← / → to flip pages
                </span>
              </div>
              <div
                ref={thumbStripRef}
                className="relative flex items-stretch gap-2 overflow-x-auto subtle-scrollbar pb-1.5"
              >
                {sortedPages.map((p) => {
                  const active = p.pageNumber === currentPage.pageNumber;
                  const evaluated = isPageEvaluated(p);
                  const hasScore =
                    typeof p.pageScoreAwarded === 'number' &&
                    typeof p.pageScoreTotal === 'number' &&
                    p.pageScoreTotal > 0;
                  return (
                    <button
                      key={p.pageNumber}
                      ref={active ? activeThumbRef : undefined}
                      type="button"
                      onClick={() => setSelectedPageNum(p.pageNumber)}
                      aria-current={active ? 'page' : undefined}
                      className={`group relative flex w-[62px] shrink-0 flex-col items-center rounded-lg border p-1 transition-all ${
                        active
                          ? 'border-blue-800 bg-blue-50/70 ring-1 ring-blue-800'
                          : 'border-slate-200 bg-white hover:border-slate-400'
                      }`}
                    >
                      <div className="relative h-[74px] w-full overflow-hidden rounded bg-slate-100">
                        <StudioThumbnailImage
                          sourceUrl={p.annotatedImageUrl || p.originalImageUrl}
                          precomputedThumbUrl={
                            !p.annotatedImageUrl ? p.thumbnailDataUrl : undefined
                          }
                          alt={`Thumbnail page ${p.pageNumber}`}
                        />
                        {evaluated && (
                          <span
                            aria-label="Checked"
                            className="absolute right-1 top-1 h-2 w-2 rounded-full bg-emerald-600 ring-2 ring-white"
                          />
                        )}
                      </div>
                      <div className="mt-1 flex w-full items-center justify-between px-0.5 font-mono text-[10px] tabular-nums">
                        <span
                          className={
                            active
                              ? 'font-bold text-blue-900'
                              : 'font-medium text-slate-600'
                          }
                        >
                          P{p.pageNumber}
                        </span>
                        {hasScore && (
                          <span className="text-[9px] font-semibold text-red-700">
                            {p.pageScoreAwarded}/{p.pageScoreTotal}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quiet Paper Attribution + Engagement Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
            <div className="truncate">
              {isLocalDraftPaperId(paper.id) ? (
                <span>
                  Unsaved draft — running an AI check auto-saves this paper to your library.
                </span>
              ) : paper.ownerId ? (
                <span>
                  Shared by{' '}
                  <button
                    type="button"
                    onClick={() => onOpenProfile(paper.ownerId!)}
                    className="font-medium text-slate-700 hover:text-blue-800 hover:underline"
                  >
                    {paper.sharedBy}
                  </button>
                </span>
              ) : (
                <span>Shared by {paper.sharedBy}</span>
              )}
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                disabled={liking}
                onClick={() => void handleLikeClick()}
                aria-pressed={Boolean(paper.likedByMe)}
                aria-label={`Like ${paper.title}`}
                className={`inline-flex items-center gap-1 font-medium transition-colors ${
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
                onClick={() => {
                  discussionRef.current?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start',
                  });
                  commentInputRef.current?.focus();
                }}
                className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-mono tabular-nums">{comments.length}</span>
              </button>

              {!isLocalDraftPaperId(paper.id) && onReportPaper && (
                <button
                  type="button"
                  onClick={() => onReportPaper(paper)}
                  aria-label={`Report or request takedown for ${paper.title}`}
                  title="Report / Takedown"
                  className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-red-700 transition-colors"
                >
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Report / Takedown</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Examiner & Tabbed Inspector Deck (Sticky on xl desktop) */}
        <div
          className={`${
            focusExpanded ? 'hidden' : 'xl:col-span-5'
          } space-y-4 min-w-0 xl:sticky xl:top-[7.25rem]`}
        >
          {/* Primary Action & Score Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold tracking-tight text-slate-900">
                  AI Examiner Check
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                  Marks all {sortedPages.length}{' '}
                  {sortedPages.length === 1 ? 'page' : 'pages'} against{' '}
                  {paper.board} standards with red-ink annotations.
                </p>
              </div>

              {(paperTotals.checkedPages > 0 ||
                typeof currentPage.pageScoreTotal === 'number') && (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-1.5 text-right shrink-0">
                  {paperTotals.checkedPages > 0 && paperTotals.total > 0 ? (
                    <>
                      <div className="text-[11px] font-medium text-slate-500">
                        Total ({paperTotals.checkedPages}/
                        {paperTotals.totalPages}p)
                      </div>
                      <div className="flex items-baseline justify-end gap-1.5">
                        <span className="font-mono text-base font-bold tabular-nums text-red-700">
                          {paperTotals.awarded}/{paperTotals.total}
                        </span>
                        {paperGradeBand && (
                          <span className="font-mono text-[11px] font-bold text-slate-700">
                            {paperGradeBand.grade}
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="font-mono text-xs font-semibold tabular-nums text-slate-700">
                      P{currentPage.pageNumber}:{' '}
                      {currentPage.pageScoreAwarded ?? 0}/
                      {currentPage.pageScoreTotal ?? 0}
                    </div>
                  )}
                </div>
              )}
            </div>

            {paperAccuracyPct !== null && (
              <div className="space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      paperAccuracyPct >= 75
                        ? 'bg-emerald-600'
                        : paperAccuracyPct >= 50
                          ? 'bg-amber-500'
                          : 'bg-red-600'
                    }`}
                    style={{ width: `${Math.min(100, paperAccuracyPct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                  <span>{paperAccuracyPct}% overall accuracy</span>
                  {typeof currentPage.pageScoreAwarded === 'number' &&
                    typeof currentPage.pageScoreTotal === 'number' && (
                      <span>
                        Page {currentPage.pageNumber}:{' '}
                        <strong className="text-slate-800">
                          {currentPage.pageScoreAwarded}/
                          {currentPage.pageScoreTotal}
                        </strong>
                      </span>
                    )}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="focus-note-input"
                className="block text-xs font-medium text-slate-700"
              >
                Examiner Focus Note{' '}
                <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                id="focus-note-input"
                type="text"
                value={focusNote}
                onChange={(e) => setFocusNote(e.target.value)}
                placeholder={getFocusNotePlaceholder(paper.subject)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {FOCUS_QUICK_CHIPS.map((chip) => {
                  const selected = focusNote
                    .toLowerCase()
                    .includes(chip.toLowerCase());
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => appendFocusChip(chip)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        selected
                          ? 'border-blue-800 bg-blue-50 text-blue-900'
                          : 'border-slate-200/90 bg-slate-50/80 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      + {chip}
                    </button>
                  );
                })}
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 space-y-2"
              >
                <p>{errorMsg}</p>
                {!quotaStatus.allowed && (
                  <button
                    type="button"
                    onClick={onGoToBilling}
                    className="font-semibold text-red-900 underline"
                  >
                    Open Plan &amp; Usage
                  </button>
                )}
              </div>
            )}

            <div
              className="border-t border-slate-100 pt-3.5 space-y-1.5"
              data-testid="check-mode-selector"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700">
                  Check mode
                </span>
                <div
                  role="radiogroup"
                  aria-label="Examiner check mode"
                  className="studio-toolbar-track inline-flex rounded-lg bg-slate-100 p-0.5 ring-1 ring-inset ring-slate-200/70"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={checkMode === 'preview'}
                    data-testid="check-mode-preview"
                    disabled={checking}
                    onClick={() => setCheckMode('preview')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all disabled:opacity-50 ${
                      checkMode === 'preview'
                        ? 'bg-slate-900 text-white shadow-[0_1px_2px_rgba(15,23,42,0.12)]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={checkMode === 'full'}
                    data-testid="check-mode-full"
                    disabled={checking}
                    onClick={() => setCheckMode('full')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all disabled:opacity-50 ${
                      checkMode === 'full'
                        ? 'bg-blue-800 text-white shadow-[0_1px_2px_rgba(29,78,216,0.2)]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Stable
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">
                {checkMode === 'preview'
                  ? 'Free for all users · No credits consumed'
                  : `Only paid users can use · Consumes credit (${formatUsd(COST_PER_PAGE_USD)} / page)`}
              </p>
            </div>

            <div className="space-y-2.5 pt-0.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span
                  className={
                    user
                      ? 'font-mono tabular-nums text-slate-600 whitespace-nowrap shrink-0'
                      : 'text-slate-500 whitespace-nowrap shrink-0'
                  }
                >
                  {!user
                    ? 'Sign in required to save AI checks'
                    : checkMode === 'preview'
                      ? 'Free for all users'
                      : paidUser
                        ? `${remainingChecks} pages left (${formatUsd(getPageCostUsd(remainingChecks))})`
                        : 'Paid plan required for Stable'}
                </span>
                {user && user.emailVerified && (
                  <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                    {checkMode === 'preview'
                      ? 'Free'
                      : `${formatUsd(COST_PER_PAGE_USD)} / page`}
                  </span>
                )}
              </div>

              {user && user.emailVerified ? (
                fullPdfQuota.allowed ? (
                  <button
                    type="button"
                    disabled={checking}
                    onClick={() => void handleRunFullPaperCheck()}
                    data-testid="check-entire-pdf-btn"
                    className="inline-flex w-full min-h-[40px] items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {checking ? (
                      <>
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                        <span>Checking PDF...</span>
                      </>
                    ) : (
                      <>
                        <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {checkMode === 'preview'
                            ? `Check Entire PDF (${sortedPages.length}p · Free)`
                            : `Check Entire PDF (${sortedPages.length}p · ${formatUsd(fullPdfQuota.costUsd)})`}
                        </span>
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onGoToBilling}
                    className="inline-flex w-full min-h-[40px] items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <span>Upgrade to Pro ($20/mo)</span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="inline-flex w-full min-h-[40px] items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign in to Run AI Check</span>
                </button>
              )}

              {user && user.emailVerified && sortedPages.length > 1 && (
                <div className="space-y-1.5 border-t border-slate-100 pt-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={checking || !singlePageQuota.allowed}
                      onClick={() => void handleRunExaminerCheck()}
                      className="font-medium text-slate-600 hover:text-blue-800 hover:underline disabled:opacity-50 whitespace-nowrap"
                    >
                      {checkMode === 'preview'
                        ? `Re-check Page ${currentPage.pageNumber} only (Free)`
                        : `Re-check Page ${currentPage.pageNumber} only (${formatUsd(COST_PER_PAGE_USD)})`}
                    </button>

                    {paperTotals.checkedPages > 0 && (
                      <button
                        type="button"
                        disabled={checking}
                        onClick={() => setShowExportModal(true)}
                        className="inline-flex items-center gap-1 font-semibold text-slate-900 hover:text-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Export Report</span>
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    {checkMode === 'preview'
                      ? 'Preview is free for all users and never uses credits.'
                      : `Stable mode costs ${formatUsd(COST_PER_PAGE_USD)} per page checked. Switch to Preview anytime for free checks.`}
                  </p>
                </div>
              )}

              <p className="text-[11px] text-slate-500 leading-snug pt-0.5">
                {AI_ACCURACY_DISCLAIMER}
              </p>
            </div>
          </div>

          {/* 3-Tab Examiner Inspector */}
          <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div
              role="tablist"
              aria-label="Examiner inspector tabs"
              data-testid="studio-inspector-tabs"
              className="studio-toolbar-track grid grid-cols-3 border-b border-slate-200/80 bg-slate-100/70 p-1 gap-1"
            >
              {(
                [
                  {
                    id: 'breakdown',
                    label: `Page ${currentPage.pageNumber}`,
                    count:
                      currentPage.criteria.length +
                      currentPage.annotations.length,
                  },
                  {
                    id: 'scheme',
                    label: 'Mark Scheme',
                    count: paper.markSchemeSources?.length ?? 0,
                  },
                  {
                    id: 'overview',
                    label: 'All Pages',
                    count: paperTotals.checkedPages,
                  },
                ] as const
              ).map((tab) => {
                const active = inspectorTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setInspectorTab(tab.id)}
                    className={`rounded-lg px-2 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                      active
                        ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span
                        className={`ml-1 font-mono text-[10px] tabular-nums ${
                          active ? 'text-blue-800' : 'text-slate-400'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="subtle-scrollbar p-4 sm:p-5 max-h-[520px] overflow-y-auto space-y-4">
              {inspectorTab === 'breakdown' && (
                <>
                  {currentPage.annotations.length === 0 &&
                  currentPage.criteria.length === 0 ? (
                    <div className="rounded-xl bg-slate-50/80 px-4 py-7 text-center space-y-1.5">
                      <p className="text-xs font-semibold text-slate-700">
                        No examiner marks on Page {currentPage.pageNumber} yet
                      </p>
                      <p className="mx-auto max-w-[34ch] text-xs leading-relaxed text-slate-500">
                        Run an AI Check above to place ticks, corrections, mark codes, and score breakdowns on this page.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Marked Corrections Summary */}
                      {currentPage.annotations.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-xs font-semibold text-slate-700">
                              Marked Corrections ({currentCorrectionCounts.total})
                            </h3>
                            <span className="font-mono text-[11px] tabular-nums text-slate-500">
                              <span className="text-emerald-700 font-semibold">
                                {currentCorrectionCounts.awarded} ok
                              </span>{' '}
                              ·{' '}
                              <span className="text-red-700 font-semibold">
                                {currentCorrectionCounts.deducted} lost
                              </span>
                              {currentOcrCounts.grounded > 0 && (
                                <>
                                  {' '}
                                  ·{' '}
                                  <span className="text-blue-700 font-semibold">
                                    {currentOcrCounts.grounded} OCR-anchored
                                  </span>
                                </>
                              )}
                            </span>
                          </div>
                          <ul className="space-y-2">
                            {currentPage.annotations.map((ann) => {
                              const toneStyle =
                                ann.tone === 'awarded'
                                  ? 'border-emerald-200/80 bg-emerald-50/55'
                                  : ann.tone === 'deducted'
                                    ? 'border-red-200/80 bg-red-50/60'
                                    : 'border-blue-200/80 bg-blue-50/55';
                              const tagColor =
                                ann.tone === 'awarded'
                                  ? 'text-emerald-800'
                                  : ann.tone === 'deducted'
                                    ? 'text-red-800'
                                    : 'text-blue-900';
                              const toneLabel =
                                ann.tone === 'awarded'
                                  ? 'Awarded'
                                  : ann.tone === 'deducted'
                                    ? 'Deducted'
                                    : 'Note';
                              return (
                                <li
                                  key={ann.id}
                                  className={`rounded-xl border px-3 py-2.5 text-xs ${toneStyle}`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      className={`font-mono text-[11px] font-semibold ${tagColor}`}
                                    >
                                      {toneLabel}
                                      {ann.markCode ? ` · ${ann.markCode}` : ''}
                                    </span>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {ann.kind === 'graph' && ann.graphSpec && (
                                        <span
                                          className="font-mono text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5"
                                          title={
                                            ann.graphSpec.title
                                              ? `Plotted graph: ${ann.graphSpec.title}`
                                              : 'Plotted examiner graph'
                                          }
                                        >
                                          Graph
                                        </span>
                                      )}
                                      {ann.ocrGrounded && (
                                        <span
                                          className="font-mono text-[10px] font-semibold text-blue-700 bg-blue-100/80 border border-blue-200 rounded px-1.5 py-0.5"
                                          title={
                                            ann.anchorText
                                              ? `Snapped to OCR text: "${ann.anchorText}"`
                                              : 'Snapped to OCR word bounding box'
                                          }
                                        >
                                          OCR
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <p className="mt-1 text-slate-800 leading-snug">
                                    {ann.label}
                                  </p>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      {/* Question Criteria Breakdown */}
                      {currentPage.criteria.length > 0 && (
                        <div className="space-y-2.5">
                          <h3 className="text-xs font-semibold text-slate-700">
                            Question Criteria ({currentPage.criteria.length})
                          </h3>
                          <div className="divide-y divide-slate-100">
                            {currentPage.criteria.map((item, idx) => {
                              const fullMarks =
                                item.awardedMarks >= item.maxMarks;
                              const pct =
                                item.maxMarks > 0
                                  ? Math.round(
                                      (item.awardedMarks / item.maxMarks) * 100
                                    )
                                  : 0;
                              return (
                                <div
                                  key={`${item.question}-${idx}`}
                                  className="py-3 first:pt-0 last:pb-0 space-y-2"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                                      {fullMarks ? (
                                        <CheckCircle2
                                          className="h-4 w-4 text-emerald-700 shrink-0"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <XCircle
                                          className="h-4 w-4 text-red-600 shrink-0"
                                          aria-hidden="true"
                                        />
                                      )}
                                      <span>{item.question}</span>
                                    </span>
                                    <span
                                      className={`font-mono text-xs font-bold tabular-nums ${
                                        fullMarks
                                          ? 'text-emerald-700'
                                          : 'text-red-700'
                                      }`}
                                    >
                                      {item.awardedMarks}/{item.maxMarks}
                                    </span>
                                  </div>

                                  <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100">
                                    <div
                                      className={`h-full rounded-full ${
                                        fullMarks
                                          ? 'bg-emerald-600'
                                          : pct >= 50
                                            ? 'bg-amber-500'
                                            : 'bg-red-600'
                                      }`}
                                      style={{
                                        width: `${Math.min(100, pct)}%`,
                                      }}
                                    />
                                  </div>

                                  {item.schemePoints.length > 0 && (
                                    <ul className="space-y-1 text-xs text-slate-600 list-disc pl-5">
                                      {item.schemePoints.map((pt, pIdx) => (
                                        <li key={pIdx}>{pt}</li>
                                      ))}
                                    </ul>
                                  )}

                                  {item.examinerNote && (
                                    <p className="text-xs text-slate-700 bg-slate-50 rounded-md px-3 py-2 border border-slate-200">
                                      {item.examinerNote}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              {inspectorTab === 'scheme' && (
                <div className="space-y-3.5">
                  <div className="flex items-center gap-2">
                    <BookOpenCheck
                      className="h-4 w-4 text-blue-800 shrink-0"
                      aria-hidden="true"
                    />
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Syllabus Marking Scheme
                    </h3>
                  </div>

                  {paper.markSchemeSummary ? (
                    <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                      {paper.markSchemeSummary}
                    </p>
                  ) : (
                    <p className="rounded-xl bg-slate-50/80 px-4 py-6 text-center text-xs leading-relaxed text-slate-500">
                      Run Check Entire PDF above to generate marking scheme guidance and reference citations.
                    </p>
                  )}

                  {paper.markSchemeSources &&
                    paper.markSchemeSources.length > 0 && (
                      <div className="border-t border-slate-100 pt-3 space-y-2">
                        <div className="text-xs font-semibold text-slate-700">
                          Reference Sources ({paper.markSchemeSources.length})
                        </div>
                        <ul className="space-y-1.5">
                          {paper.markSchemeSources.map((src) => (
                            <li key={src.uri}>
                              <a
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-blue-800 hover:border-blue-300 hover:bg-blue-50/50 transition-colors"
                              >
                                <ExternalLink
                                  className="mt-0.5 h-3 w-3 shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="break-words font-medium">
                                  {src.title}
                                </span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                </div>
              )}

              {inspectorTab === 'overview' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500 pb-1">
                    <span>Click any page to jump</span>
                    <span className="font-mono tabular-nums">
                      {paperTotals.checkedPages}/{paperTotals.totalPages} checked
                    </span>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {sortedPages.map((p) => {
                      const active = p.pageNumber === currentPage.pageNumber;
                      const evaluated = isPageEvaluated(p);
                      const hasScore =
                        typeof p.pageScoreAwarded === 'number' &&
                        typeof p.pageScoreTotal === 'number' &&
                        p.pageScoreTotal > 0;
                      const counts = computeCorrectionCounts([p]);
                      return (
                        <li key={p.pageNumber}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPageNum(p.pageNumber);
                              setInspectorTab('breakdown');
                            }}
                            className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                              active
                                ? 'bg-blue-50 text-blue-950 font-semibold'
                                : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`h-2 w-2 rounded-full shrink-0 ${
                                  evaluated ? 'bg-emerald-600' : 'bg-slate-300'
                                }`}
                                aria-hidden="true"
                              />
                              <span className="font-mono">
                                Page {p.pageNumber}
                              </span>
                              {counts.total > 0 && (
                                <span className="text-[11px] text-slate-500 font-normal truncate">
                                  {counts.total} marks/notes
                                </span>
                              )}
                            </div>
                            <span className="font-mono tabular-nums shrink-0 font-semibold">
                              {hasScore ? (
                                <span className="text-red-700">
                                  {p.pageScoreAwarded}/{p.pageScoreTotal}
                                </span>
                              ) : evaluated ? (
                                <span className="text-emerald-700">Checked</span>
                              ) : (
                                <span className="text-slate-400 font-normal">
                                  —
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Community Discussion & Comments */}
      <div
        id="paper-discussion"
        ref={discussionRef}
        className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-baseline gap-2.5">
            <MessageSquare
              className="h-4 w-4 self-center text-slate-600"
              aria-hidden="true"
            />
            <h2 className="font-display text-base font-semibold tracking-tight text-slate-900">
              Discussion &amp; Comments
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {comments.length} {comments.length === 1 ? 'comment' : 'comments'}
            </span>
          </div>

          <button
            type="button"
            disabled={liking}
            onClick={() => void handleLikeClick()}
            aria-pressed={Boolean(paper.likedByMe)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              paper.likedByMe
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Heart
              className={`h-3.5 w-3.5 ${
                paper.likedByMe ? 'fill-red-600 text-red-600' : ''
              }`}
              aria-hidden="true"
            />
            <span>{paper.likedByMe ? 'Liked' : 'Like'}</span>
            <span className="font-mono tabular-nums text-slate-500">
              {paper.likeCount ?? 0}
            </span>
          </button>
        </div>

        {/* Comment Composer */}
        {user && user.emailVerified ? (
          <form onSubmit={handlePostComment} className="space-y-2.5">
            <label htmlFor="paper-comment-input" className="sr-only">
              Add a comment on this past paper
            </label>
            <textarea
              id="paper-comment-input"
              ref={commentInputRef}
              rows={2}
              maxLength={1000}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Ask about a step in the marking scheme, share an alternative method, or leave feedback..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:bg-white focus:outline-none transition-colors"
            />
            {commentError && (
              <p role="alert" className="text-xs text-red-700">
                {commentError}
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Commenting as{' '}
                <button
                  type="button"
                  onClick={() => onOpenProfile(user.uid)}
                  className="font-medium text-slate-700 hover:text-blue-800 hover:underline"
                >
                  {currentProfile?.displayName ||
                    user.displayName ||
                    user.email?.split('@')[0] ||
                    'MarkMate Member'}
                </button>
              </span>
              <button
                type="submit"
                disabled={postingComment || !commentText.trim()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{postingComment ? 'Posting...' : 'Post Comment'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
            <span className="text-xs text-slate-600">
              Sign in with your MarkMate account to like past papers and join the discussion.
            </span>
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex h-8 items-center gap-1.5 self-start sm:self-auto rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign in to Comment</span>
            </button>
          </div>
        )}

        {/* Comments List */}
        {comments.length === 0 ? (
          <p className="py-5 text-center text-xs text-slate-500">
            No comments yet. Be the first to discuss this paper or marking
            scheme.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {comments.map((comment) => {
              const canDelete = Boolean(
                user?.emailVerified &&
                  (user.uid === comment.authorId || user.uid === paper.ownerId)
              );
              const avatarTone = getCommentAvatarTone(comment.authorName);
              return (
                <li key={comment.id} className="py-4 first:pt-1 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(comment.authorId)}
                        aria-label={`Open channel for ${comment.authorName}`}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-xs font-bold ring-1 transition-transform hover:scale-105 ${avatarTone}`}
                      >
                        {getProfileInitials(comment.authorName)}
                      </button>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => onOpenProfile(comment.authorId)}
                            className="font-semibold text-slate-900 hover:text-blue-800 hover:underline"
                          >
                            {comment.authorName}
                          </button>
                          <span className="font-mono text-[11px] text-slate-500">
                            @{comment.authorHandle}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {formatRelativeDate(comment.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1.5 max-w-[70ch] text-sm text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                          {comment.text}
                        </p>
                      </div>
                    </div>

                    {canDelete && (
                      <button
                        type="button"
                        disabled={deletingCommentId === comment.id}
                        onClick={() => void handleDeleteComment(comment.id)}
                        aria-label={`Delete comment by ${comment.authorName}`}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <ExportPdfModal
        open={showExportModal}
        paper={paper}
        currentPageNumber={currentPage.pageNumber}
        onClose={() => setShowExportModal(false)}
      />
    </section>
  );
}
