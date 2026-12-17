import type { User } from 'firebase/auth';
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileDown,
  Heart,
  Loader2,
  LogIn,
  MessageSquare,
  Send,
  Sparkles,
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
  AiModelPreference,
  ExaminerAnnotation,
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
  buildAnnotatedPdfBytes,
  computePaperTotals,
  triggerPdfDownload,
} from '../utils/pdfExport';
import {
  rasterizeImageToAiJpegDataUrl,
  rasterizeImageToPngDataUrl,
} from '../utils/pdfExtractor';
import { isLocalDraftPaperId } from '../utils/papers';
import { formatRelativeDate, getProfileInitials } from '../utils/profiles';
import { canRunPaperCheck, getRemainingChecks } from '../utils/quota';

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
}

type StudioViewMode = 'annotated' | 'split' | 'original';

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
}: StudioViewProps) {
  const [selectedPageNum, setSelectedPageNum] = useState<number>(1);
  const [viewMode, setViewMode] = useState<StudioViewMode>('annotated');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [focusNote, setFocusNote] = useState('');
  const [aiModelPreference, setAiModelPreference] =
    useState<AiModelPreference>('auto-free');
  const [checking, setChecking] = useState(false);
  const [checkProgress, setCheckProgress] = useState<{
    stage: string;
    current: number;
    total: number;
  } | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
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
  }, [paper?.id]);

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
  const quotaStatus = canRunPaperCheck(subscription);
  const hasAnnotations = currentPage.annotations.length > 0;
  const paperTotals = computePaperTotals(paper);
  const currentPageIndex = Math.max(
    0,
    sortedPages.findIndex((p) => p.pageNumber === currentPage.pageNumber)
  );
  const canPrevPage = currentPageIndex > 0;
  const canNextPage = currentPageIndex < sortedPages.length - 1;

  async function handleRunFullPaperCheck() {
    if (!paper || sortedPages.length === 0) return;
    setErrorMsg(null);

    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    if (!quotaStatus.allowed) {
      setErrorMsg(quotaStatus.reason ?? 'Monthly check quota reached.');
      return;
    }

    setChecking(true);
    setCheckProgress({
      stage: 'Fetching marking scheme & running live web search...',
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
          aiModelPreference,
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
        const batchPagesPayload = await Promise.all(
          pagesSubset.map(async (p) => ({
            pageNumber: p.pageNumber,
            rasterImageDataUrl: await rasterizeImageToAiJpegDataUrl(
              p.originalImageUrl,
              900
            ),
          }))
        );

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
            aiModelPreference,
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
          stage: `AI Examiner checking ${rangeLabel} of ${targetSortedPages.length}...`,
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

  async function handleDownloadAnnotatedPdf() {
    if (!paper || sortedPages.length === 0) return;
    setErrorMsg(null);
    setExportingPdf(true);

    try {
      const preparedPages = await Promise.all(
        sortedPages.map(async (p) => {
          if (p.annotatedImageUrl || p.annotations.length === 0) {
            return p;
          }
          const annotatedImageUrl = await renderExaminerAnnotatedImage({
            originalImageUrl: p.originalImageUrl,
            annotations: p.annotations,
            scoreAwarded: p.pageScoreAwarded,
            scoreTotal: p.pageScoreTotal,
            board: paper.board,
            paperCode: paper.paperCode,
          });
          return { ...p, annotatedImageUrl };
        })
      );

      const preparedPaper: PastPaper = { ...paper, pages: preparedPages };
      const pdfBytes = await buildAnnotatedPdfBytes({
        paper: preparedPaper,
        rasterizeFallback: (url) => rasterizeImageToPngDataUrl(url, 1080),
      });

      const cleanCode =
        paper.paperCode.replace(/[^a-zA-Z0-9_-]+/g, '-') || 'paper';
      triggerPdfDownload(pdfBytes, `${cleanCode}-markmate-annotated.pdf`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to export annotated PDF file.'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleRunExaminerCheck() {
    if (!paper || !currentPage) return;
    setErrorMsg(null);

    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    if (!quotaStatus.allowed) {
      setErrorMsg(quotaStatus.reason ?? 'Monthly check quota reached.');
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

      const [idToken, rasterJpeg] = await Promise.all([
        user.getIdToken(),
        rasterizeImageToAiJpegDataUrl(targetPage.originalImageUrl, 960),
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
          focusNote: focusNote.trim() || undefined,
          aiModelPreference,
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
      {/* Studio Header / Compact Embedded Sub-bar */}
      <div
        className={
          embeddedHeader
            ? 'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5'
            : 'flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-end lg:justify-between'
        }
      >
        {!embeddedHeader ? (
          <div>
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
        ) : (
          <div className="text-xs text-slate-600">
            {isLocalDraftPaperId(paper.id)
              ? 'Unsaved draft — click Check Entire PDF to auto-save and mark every page.'
              : paper.ownerId ? (
                <button
                  type="button"
                  onClick={() => onOpenProfile(paper.ownerId!)}
                  className="font-medium text-slate-700 hover:text-blue-800 hover:underline"
                >
                  Shared by {paper.sharedBy}
                </button>
              ) : (
                <span>{paper.sharedBy}</span>
              )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {/* Compact 1-to-60 Page Navigator */}
          <div
            role="group"
            aria-label="Paper page navigation"
            className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
          >
            <button
              type="button"
              disabled={!canPrevPage}
              onClick={() =>
                canPrevPage &&
                setSelectedPageNum(sortedPages[currentPageIndex - 1].pageNumber)
              }
              aria-label="Previous page"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <select
              aria-label="Select paper page"
              value={currentPage.pageNumber}
              onChange={(e) => setSelectedPageNum(Number(e.target.value))}
              className="h-7 rounded-md bg-white px-2.5 text-xs font-mono tabular-nums font-semibold text-slate-900 shadow-xs focus:outline-none"
            >
              {sortedPages.map((p) => {
                const isChecked =
                  p.annotations.length > 0 || p.criteria.length > 0;
                return (
                  <option key={p.pageNumber} value={p.pageNumber}>
                    Page {p.pageNumber} of {sortedPages.length}
                    {isChecked ? ' · Checked' : ''}
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              disabled={!canNextPage}
              onClick={() =>
                canNextPage &&
                setSelectedPageNum(sortedPages[currentPageIndex + 1].pageNumber)
              }
              aria-label="Next page"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* View Mode Segmented Control */}
          <div
            role="tablist"
            aria-label="Page display mode"
            className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
          >
            {(
              [
                { id: 'annotated', label: 'Examiner Annotated' },
                { id: 'split', label: 'Side-by-Side' },
                { id: 'original', label: 'Original PDF' },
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
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Two-Column Studio Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        {/* Left/Center Canvas Stage */}
        <div className="xl:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span>Zoom:</span>
              {[85, 100, 125].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setZoomPct(pct)}
                  className={`px-2 py-0.5 font-mono tabular-nums rounded ${
                    zoomPct === pct
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>

            <div className="flex items-center gap-4">
              <button
                type="button"
                disabled={liking}
                onClick={() => void handleLikeClick()}
                aria-pressed={Boolean(paper.likedByMe)}
                aria-label={`Like ${paper.title}`}
                className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
                <span>{paper.likedByMe ? 'Liked' : 'Like'}</span>
                <span className="font-mono tabular-nums">
                  ({paper.likeCount ?? 0})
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
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-mono tabular-nums">{comments.length}</span>
              </button>

              <button
                type="button"
                disabled={exportingPdf || checking}
                onClick={() => void handleDownloadAnnotatedPdf()}
                data-testid="download-annotated-pdf-btn"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {exportingPdf ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {exportingPdf ? 'Building .PDF...' : 'Download Annotated .PDF'}
                </span>
              </button>

              {hasAnnotations && (
                <a
                  href={annotatedSrc}
                  download={`${paper.paperCode.replace(/\//g, '-')}-page-${currentPage.pageNumber}-annotated.png`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-800 hover:underline whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Page PNG</span>
                </a>
              )}
            </div>
          </div>

          <div
            data-testid="studio-canvas-stage"
            className="overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-4"
          >
            {checking || renderingComposite ? (
              <div className="flex min-h-[540px] flex-col items-center justify-center rounded-lg border border-slate-200 bg-white p-8 text-center">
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
                <figure className="rounded-lg border border-slate-200 bg-white p-2">
                  <figcaption className="mb-2 px-1 text-xs font-medium text-slate-600">
                    Original Extracted PDF Page {currentPage.pageNumber}
                  </figcaption>
                  <img
                    src={currentPage.originalImageUrl}
                    alt={`${paper.title} page ${currentPage.pageNumber} original`}
                    referrerPolicy="no-referrer"
                    className="w-full rounded border border-slate-100 bg-white"
                  />
                </figure>
                <figure className="rounded-lg border border-slate-200 bg-white p-2">
                  <figcaption className="mb-2 px-1 text-xs font-medium text-slate-600">
                    AI Examiner Annotated Image
                  </figcaption>
                  <img
                    src={annotatedSrc}
                    alt={`${paper.title} page ${currentPage.pageNumber} examiner annotated`}
                    referrerPolicy="no-referrer"
                    className="w-full rounded border border-slate-100 bg-white"
                  />
                </figure>
              </div>
            ) : (
              <div
                className="mx-auto transition-transform origin-top"
                style={{ width: `${zoomPct}%`, maxWidth: '100%' }}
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
                  className="w-full rounded-lg border border-slate-200 bg-white"
                />
              </div>
            )}
          </div>
        </div>

        {/* Right Examiner & Mark Scheme Deck */}
        <div className="xl:col-span-5 space-y-5">
          {/* Action Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  AI Examiner Check &amp; Mark Scheme
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Checks all {sortedPages.length}{' '}
                  {sortedPages.length === 1 ? 'page' : 'pages'} using{' '}
                  {paper.board} syllabus marking standards, draws red-ink
                  examiner annotations onto every page, and exports back as{' '}
                  <span className="font-mono">.pdf</span>.
                </p>
              </div>

              {(paperTotals.checkedPages > 0 ||
                typeof currentPage.pageScoreTotal === 'number') && (
                <div className="text-right shrink-0 space-y-1">
                  {paperTotals.checkedPages > 0 && paperTotals.total > 0 && (
                    <div>
                      <div className="text-[11px] font-medium text-slate-500">
                        Total PDF Score ({paperTotals.checkedPages}/
                        {paperTotals.totalPages}p)
                      </div>
                      <div className="font-mono text-lg font-bold tabular-nums text-red-700">
                        {paperTotals.awarded} / {paperTotals.total}
                      </div>
                    </div>
                  )}
                  {typeof currentPage.pageScoreAwarded === 'number' &&
                    typeof currentPage.pageScoreTotal === 'number' && (
                      <div className="text-[11px] font-mono tabular-nums text-slate-600">
                        Page {currentPage.pageNumber}:{' '}
                        <span className="font-semibold text-slate-900">
                          {currentPage.pageScoreAwarded}/
                          {currentPage.pageScoreTotal}
                        </span>
                      </div>
                    )}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="focus-note-input"
                className="block text-xs font-medium text-slate-700"
              >
                Optional Examiner Focus Note
              </label>
              <input
                id="focus-note-input"
                type="text"
                value={focusNote}
                onChange={(e) => setFocusNote(e.target.value)}
                placeholder="e.g. Verify integration limits in Q2 and domain check in Q1"
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[11px] font-medium text-slate-700">
                Free AI Model Mode ($0 Wallet Safe)
              </div>
              <div
                role="tablist"
                aria-label="Free AI model selection"
                className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-slate-200/75 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={aiModelPreference === 'auto-free'}
                  onClick={() => setAiModelPreference('auto-free')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    aiModelPreference === 'auto-free'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Auto Free ($0)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={aiModelPreference === 'deepseek-free'}
                  onClick={() => setAiModelPreference('deepseek-free')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    aiModelPreference === 'deepseek-free'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  DeepSeek Free + Vision
                </button>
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

            <div className="space-y-2.5 pt-1">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs font-mono tabular-nums text-slate-600">
                  {user
                    ? `${remainingChecks} of ${subscription.checksLimit} monthly checks left`
                    : 'Sign in required to save AI checks'}
                </span>

                {user && user.emailVerified ? (
                  quotaStatus.allowed ? (
                    <button
                      type="button"
                      disabled={checking}
                      onClick={() => void handleRunFullPaperCheck()}
                      data-testid="check-entire-pdf-btn"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {checking ? (
                        <>
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                          <span>Checking Entire PDF...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                          <span>
                            Check Entire PDF ({sortedPages.length}{' '}
                            {sortedPages.length === 1 ? 'page' : 'pages'} · 1 credit)
                          </span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onGoToBilling}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Upgrade to Pro ($20/mo)</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={onRequireAuth}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    <span>Sign in to Run AI Check</span>
                  </button>
                )}
              </div>

              {user && user.emailVerified && sortedPages.length > 1 && (
                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                  <button
                    type="button"
                    disabled={checking || !quotaStatus.allowed}
                    onClick={() => void handleRunExaminerCheck()}
                    className="font-medium text-slate-600 hover:text-blue-800 hover:underline disabled:opacity-50"
                  >
                    Or check Page {currentPage.pageNumber} only (1 credit)
                  </button>

                  {paperTotals.checkedPages > 0 && (
                    <button
                      type="button"
                      disabled={exportingPdf || checking}
                      onClick={() => void handleDownloadAnnotatedPdf()}
                      className="inline-flex items-center gap-1 font-semibold text-slate-900 hover:text-blue-800 disabled:opacity-50"
                    >
                      <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Export Annotated .PDF</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* AI Marking Scheme Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2">
              <BookOpenCheck className="h-4 w-4 text-blue-800" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-slate-900">
                AI Marking Scheme Criteria
              </h2>
            </div>

            {paper.markSchemeSummary ? (
              <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                {paper.markSchemeSummary}
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                Click Check Entire PDF above to generate AI marking scheme
                criteria and examiner annotations across every page.
              </p>
            )}

            {paper.markSchemeSources && paper.markSchemeSources.length > 0 && (
              <div className="border-t border-slate-100 pt-3 space-y-1.5">
                <div className="text-xs font-medium text-slate-700">
                  Web Marking Scheme Sources ({paper.markSchemeSources.length})
                </div>
                <ul className="space-y-1">
                  {paper.markSchemeSources.map((src) => (
                    <li key={src.uri}>
                      <a
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-blue-800 hover:underline break-all"
                      >
                        <ExternalLink
                          className="h-3 w-3 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{src.title}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Per-Question Mark Breakdown */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Examiner Mark Breakdown · Page {currentPage.pageNumber}
            </h2>

            {currentPage.criteria.length === 0 ? (
              <p className="text-xs text-slate-500">
                {currentPage.annotations.length > 0
                  ? `Page ${currentPage.pageNumber} has examiner guidance notes (${currentPage.annotations.length}) and no graded questions.`
                  : `No examiner marks recorded for Page ${currentPage.pageNumber} yet. Click Check Entire PDF above to annotate all pages and export as .pdf.`}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {currentPage.criteria.map((item, idx) => {
                  const fullMarks = item.awardedMarks >= item.maxMarks;
                  return (
                    <div
                      key={`${item.question}-${idx}`}
                      className="py-3 first:pt-0 last:pb-0"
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
                            fullMarks ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {item.awardedMarks} / {item.maxMarks} marks
                        </span>
                      </div>

                      {item.schemePoints.length > 0 && (
                        <ul className="mt-2 space-y-1 text-xs text-slate-600 list-disc pl-5">
                          {item.schemePoints.map((pt, pIdx) => (
                            <li key={pIdx}>{pt}</li>
                          ))}
                        </ul>
                      )}

                      {item.examinerNote && (
                        <p className="mt-2 text-xs text-slate-700 bg-slate-50 rounded-md px-3 py-2 border border-slate-200">
                          {item.examinerNote}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Community Discussion & Comments */}
      <div
        id="paper-discussion"
        ref={discussionRef}
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2">
            <MessageSquare
              className="h-4 w-4 text-slate-700"
              aria-hidden="true"
            />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Discussion &amp; Comments
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              ({comments.length})
            </span>
          </div>

          <button
            type="button"
            disabled={liking}
            onClick={() => void handleLikeClick()}
            aria-pressed={Boolean(paper.likedByMe)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              paper.likedByMe
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Heart
              className={`h-3.5 w-3.5 ${
                paper.likedByMe ? 'fill-red-600 text-red-600' : ''
              }`}
              aria-hidden="true"
            />
            <span>{paper.likedByMe ? 'Liked' : 'Like Paper'}</span>
            <span className="font-mono tabular-nums">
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
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:bg-white focus:outline-none"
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{postingComment ? 'Posting...' : 'Post Comment'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <span className="text-xs text-slate-600">
              Sign in with your MarkMate account to like past papers and post
              comments.
            </span>
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign in to Comment</span>
            </button>
          </div>
        )}

        {/* Comments List */}
        {comments.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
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
              return (
                <li key={comment.id} className="py-3.5 first:pt-1 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(comment.authorId)}
                        aria-label={`Open channel for ${comment.authorName}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 font-display text-xs font-bold text-white hover:bg-blue-800 transition-colors"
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
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {formatRelativeDate(comment.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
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
    </section>
  );
}
