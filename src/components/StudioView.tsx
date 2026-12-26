import type { User } from 'firebase/auth';
import {
  AiCheckBurstMark,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileDown,
  Flag,
  Heart,
  Layers,
  LogIn,
  Mail,
  MailCheck,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Plus,
  Send,
  Trash2,
  XCircle,
} from './HandIcons';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  addPaperComment,
  deletePaperComment,
  saveExaminerCheckToFirestore,
  subscribePaperComments,
  subscribePaperLikes,
} from '../services/firestoreService';
import type {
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
  isFatalAuthOrConfigClientError,
  parseApiJsonResponse,
} from '../utils/apiResponse';
import {
  computeCorrectionCounts,
  computeGradeBand,
  computePaperTotals,
  isPageEvaluated,
} from '../utils/pdfExport';
import {
  CHECK_CONCURRENCY,
  isAbortError,
  isOutOfCreditsError,
  runSequentialFetchParallelCheckQueue,
  summarizePageQueue,
  type PageQueueEntry,
} from '../utils/checkQueue';
import { extractPageOcrLayout } from '../utils/ocrExtractor';
import { cleanNoteLabel, countGroundedAnnotations } from '../utils/ocrGrounding';
import {
  getScoreTone,
  parseStructuredFeedback,
} from '../utils/feedbackFormat';
import {
  createThumbnailFromImageUrl,
  rasterizeImageToAiJpegDataUrl,
} from '../utils/pdfExtractor';
import {
  buildModelKnowledgeFallbackScheme,
  isLocalDraftPaperId,
} from '../utils/papers';
import { formatRelativeDate, getProfileInitials } from '../utils/profiles';
import {
  canRunPaperCheck,
  formatCycleExpiryDate,
  getRemainingChecks,
} from '../utils/quota';
import { AI_ACCURACY_DISCLAIMER } from '../utils/compliance';
import {
  buildMailtoFallbackUrl,
  isValidRecipientEmail,
} from '../utils/resultEmail';
import { sendCheckedPaperResultEmail } from '../utils/sendPaperEmailClient';
import { EmailResultModal } from './EmailResultModal';
import { ExportPdfModal } from './ExportPdfModal';
import { ExaminerCheckingOverlay } from './ExaminerCheckingOverlay';
import {
  InkCircle,
  InkHighlight,
  InkStrike,
  InkTick,
  InkUnderline,
  MessyNote,
} from './HandMarks';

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
  const [correctionFilter, setCorrectionFilter] = useState<'all' | 'deducted' | 'awarded'>('all');
  const [focusNote, setFocusNote] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkProgress, setCheckProgress] = useState<{
    stage: string;
    current: number;
    total: number;
  } | null>(null);
  const [pageQueueMap, setPageQueueMap] = useState<Record<number, PageQueueEntry>>({});
  const [queueRunSummary, setQueueRunSummary] = useState<{
    cancelled?: boolean;
    outOfCredits?: boolean;
    completedCount: number;
    failedPageNumbers: number[];
    totalPages: number;
  } | null>(null);
  const checkAbortRef = useRef<AbortController | null>(null);
  const livePaperRef = useRef<PastPaper | null>(paper);
  const cachedSchemeRef = useRef<{
    paperId: string;
    summary: string;
    sources: MarkingSchemeSource[];
  } | null>(null);
  livePaperRef.current = paper;
  const [showExportModal, setShowExportModal] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailOnCheck, setEmailOnCheck] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('markmate_email_on_check_enabled') === '1';
    } catch {
      return false;
    }
  });
  const [emailRecipient, setEmailRecipient] = useState<string>(() => {
    try {
      return window.localStorage.getItem('markmate_email_on_check_to') || '';
    } catch {
      return '';
    }
  });
  const [emailNotice, setEmailNotice] = useState<{
    tone: 'success' | 'warning';
    text: string;
    showMailto?: boolean;
  } | null>(null);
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
    setEmailNotice(null);
    setCommentError(null);
    setFocusExpanded(false);
    setInspectorTab('breakdown');
    setCorrectionFilter('all');
    setPageQueueMap({});
    setQueueRunSummary(null);
  }, [paper?.id]);

  // Abort any in-flight checking pool if the Studio view unmounts
  useEffect(() => {
    return () => {
      checkAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!emailRecipient && user?.email) {
      setEmailRecipient(user.email);
    }
  }, [user?.email, emailRecipient]);

  // Keyboard page navigation (ArrowLeft / ArrowRight) and Escape to exit Focus Mode
  useEffect(() => {
    if (!paper || showExportModal || showEmailModal) return;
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
  }, [paper, selectedPageNum, focusExpanded, showExportModal, showEmailModal]);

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
  const cycleExpiryLabel = formatCycleExpiryDate(subscription.billingCycleEnd);
  const fullPdfQuota = canRunPaperCheck(subscription, {
    pageCount: sortedPages.length,
  });
  const singlePageQuota = canRunPaperCheck(subscription, {
    pageCount: 1,
  });
  const quotaStatus = fullPdfQuota;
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

  function updateEmailOnCheck(enabled: boolean) {
    setEmailOnCheck(enabled);
    if (enabled && !emailRecipient && user?.email) {
      setEmailRecipient(user.email);
    }
    try {
      window.localStorage.setItem('markmate_email_on_check_enabled', enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }

  function updateEmailRecipient(nextEmail: string) {
    setEmailRecipient(nextEmail);
    try {
      window.localStorage.setItem('markmate_email_on_check_to', nextEmail.trim());
    } catch {
      // ignore storage errors
    }
  }

  async function maybeSendAutoEmail(
    savedPaper: PastPaper,
    scope: 'all' | 'current',
    pageNumber: number
  ) {
    if (!emailOnCheck || !user || !user.emailVerified) return;
    const targetEmail = (emailRecipient || user.email || '').trim();
    if (!isValidRecipientEmail(targetEmail)) {
      setEmailNotice({
        tone: 'warning',
        text: 'Paper checked and saved. Enter a valid student email address to send results.',
      });
      return;
    }

    setCheckProgress({
      stage: `Emailing checked paper to ${targetEmail}...`,
      current: scope === 'all' ? savedPaper.pages.length : 1,
      total: scope === 'all' ? savedPaper.pages.length : 1,
    });

    const outcome = await sendCheckedPaperResultEmail({
      user,
      paper: savedPaper,
      recipientEmail: targetEmail,
      studentName: currentProfile?.displayName || user.displayName || undefined,
      comments,
      includePdfAttachment: true,
      scope,
      currentPageNumber: pageNumber,
    });

    if (outcome.ok) {
      setEmailNotice({
        tone: 'success',
        text: outcome.attachedPdf
          ? `Emailed annotated PDF & score report to ${outcome.to}.`
          : outcome.pdfSkippedTooLarge
            ? `Emailed score report to ${outcome.to} (PDF exceeded 8 MB attachment limit).`
            : `Emailed score report to ${outcome.to}.`,
      });
    } else {
      setEmailNotice({
        tone: 'warning',
        text:
          outcome.error ||
          'Paper checked and saved, but email delivery failed. You can open it in your mail app.',
        showMailto: true,
      });
    }
  }

  function handleCancelCheck() {
    if (!checkAbortRef.current) return;
    checkAbortRef.current.abort();
    setCheckProgress((prev) =>
      prev ? { ...prev, stage: 'Cancelling queued and in-progress checks...' } : prev
    );
  }

  async function handleRunFullPaperCheck(onlyPageNumbers?: number[]) {
    if (!paper || sortedPages.length === 0) return;
    setErrorMsg(null);
    setEmailNotice(null);

    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    const isRetryRun = Array.isArray(onlyPageNumbers) && onlyPageNumbers.length > 0;
    const requestedCount = isRetryRun ? onlyPageNumbers.length : sortedPages.length;
    const runQuota = canRunPaperCheck(subscription, {
      pageCount: Math.max(1, requestedCount),
    });
    if (!runQuota.allowed) {
      setErrorMsg(runQuota.reason ?? 'Insufficient credits for this check.');
      return;
    }

    const abortController = new AbortController();
    checkAbortRef.current = abortController;
    const signal = abortController.signal;

    setChecking(true);
    setQueueRunSummary(null);
    setCheckProgress({
      stage: isRetryRun
        ? `Retrying ${requestedCount} failed ${requestedCount === 1 ? 'page' : 'pages'}...`
        : 'Preparing marking scheme & checking sources...',
      current: 0,
      total: requestedCount,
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
          total: requestedCount,
        });
        const persisted = await onEnsureSavedPaper();
        if (!persisted) {
          throw new Error('Could not save this draft before AI checking.');
        }
        targetPaper = persisted;
      }

      livePaperRef.current = targetPaper;
      const targetSortedPages = [...targetPaper.pages].sort(
        (a, b) => a.pageNumber - b.pageNumber
      );
      const selectedPages = isRetryRun
        ? targetSortedPages.filter((p) => onlyPageNumbers.includes(p.pageNumber))
        : targetSortedPages;

      if (selectedPages.length === 0) {
        return;
      }

      const initialMap: Record<number, PageQueueEntry> = {};
      if (isRetryRun) {
        for (const p of targetSortedPages) {
          if (onlyPageNumbers.includes(p.pageNumber)) {
            initialMap[p.pageNumber] = { pageNumber: p.pageNumber, status: 'queued' };
          } else if (pageQueueMap[p.pageNumber]) {
            initialMap[p.pageNumber] = pageQueueMap[p.pageNumber];
          }
        }
      } else {
        for (const p of selectedPages) {
          initialMap[p.pageNumber] = { pageNumber: p.pageNumber, status: 'queued' };
        }
      }
      setPageQueueMap(initialMap);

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

      // Step 1: Reuse cached mark scheme on retries, otherwise fetch/generate once
      let markSchemeSummary = '';
      let markSchemeSources: MarkingSchemeSource[] = [];
      let usedModelKnowledgeFallback = false;

      if (
        isRetryRun &&
        cachedSchemeRef.current &&
        cachedSchemeRef.current.paperId === targetPaper.id &&
        cachedSchemeRef.current.summary
      ) {
        markSchemeSummary = cachedSchemeRef.current.summary;
        markSchemeSources = cachedSchemeRef.current.sources;
      } else if (isRetryRun && targetPaper.markSchemeSummary) {
        markSchemeSummary = targetPaper.markSchemeSummary;
        markSchemeSources = targetPaper.markSchemeSources ?? [];
      } else {
        const sampleImages: string[] = [];
        for (const samplePage of selectedPages.slice(0, 2)) {
          if (signal.aborted) break;
          sampleImages.push(
            await rasterizeImageToAiJpegDataUrl(samplePage.originalImageUrl, 860)
          );
        }

        if (signal.aborted) {
          setQueueRunSummary({
            cancelled: true,
            completedCount: 0,
            failedPageNumbers: [],
            totalPages: selectedPages.length,
          });
          return;
        }

        try {
          const schemeRes = await fetch('/api/examiner/mark-scheme', {
            method: 'POST',
            credentials: 'same-origin',
            signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              paper: paperMeta,
              sampleImages,
              focusNote: focusNote.trim() || undefined,
            }),
          });

          const schemePayload = await parseApiJsonResponse<{
            markSchemeSummary?: string;
            markSchemeSources?: MarkingSchemeSource[];
            groundingMode?: 'web' | 'model-knowledge';
            error?: string;
          }>(schemeRes, 'Failed to generate AI marking scheme');

          if (!schemePayload.markSchemeSummary) {
            throw new Error(
              schemePayload.error ?? 'Failed to generate AI marking scheme.'
            );
          }

          markSchemeSummary = schemePayload.markSchemeSummary;
          markSchemeSources = schemePayload.markSchemeSources ?? [];
          usedModelKnowledgeFallback =
            schemePayload.groundingMode === 'model-knowledge' &&
            markSchemeSources.length === 0;
        } catch (schemeErr) {
          if (isAbortError(schemeErr) || signal.aborted) {
            setQueueRunSummary({
              cancelled: true,
              completedCount: 0,
              failedPageNumbers: [],
              totalPages: selectedPages.length,
            });
            return;
          }
          if (isFatalAuthOrConfigClientError(schemeErr)) {
            throw schemeErr;
          }
          markSchemeSummary = buildModelKnowledgeFallbackScheme(
            targetPaper,
            focusNote
          );
          markSchemeSources = [];
          usedModelKnowledgeFallback = true;
        }

        cachedSchemeRef.current = {
          paperId: targetPaper.id,
          summary: markSchemeSummary,
          sources: markSchemeSources,
        };
        // Release sample image base64 strings immediately
        sampleImages.length = 0;
      }

      if (usedModelKnowledgeFallback) {
        setCheckProgress({
          stage:
            'Web mark-scheme unavailable — continuing with built-in syllabus knowledge...',
          current: 0,
          total: selectedPages.length,
        });
      }

      type PreparedPagePayload = {
        pageNumber: number;
        rasterImageDataUrl: string | null;
        ocrLayout?: Awaited<ReturnType<typeof extractPageOcrLayout>>;
      };

      type CheckedPagePayload = {
        pageNumber: number;
        annotations: ExaminerAnnotation[];
        criteria: MarkingCriterion[];
        pageScoreAwarded: number;
        pageScoreTotal: number;
        reservationId?: string;
      };

      let savedPaperRef: PastPaper = targetPaper;
      let saveChain: Promise<void> = Promise.resolve();
      let persistedCount = 0;
      let localChecksUsed = subscription.checksUsed;
      let firstCompletedSwitched = false;
      const runStartErrors: string[] = [];

      const updateOverallProgress = (nextMap: Record<number, PageQueueEntry>) => {
        const summary = summarizePageQueue(Object.values(nextMap));
        setCheckProgress({
          stage: `Checking pages: ${summary.done} / ${summary.total} done · ${summary.inProgress} in progress`,
          current: summary.done,
          total: summary.total,
        });
      };

      const outcome = await runSequentialFetchParallelCheckQueue<
        (typeof selectedPages)[number],
        PreparedPagePayload,
        CheckedPagePayload
      >({
        items: selectedPages,
        getPageNumber: (p) => p.pageNumber,
        concurrency: CHECK_CONCURRENCY,
        signal,
        maxRetries: 2,
        baseDelayMs: 800,
        preparePage: async (pageObj, prepSignal) => {
          const rasterImageDataUrl = await rasterizeImageToAiJpegDataUrl(
            pageObj.originalImageUrl,
            900
          );
          if (prepSignal.aborted) {
            return { pageNumber: pageObj.pageNumber, rasterImageDataUrl: null };
          }
          const ocrLayout = await extractPageOcrLayout(pageObj.originalImageUrl, {
            signal: prepSignal,
          });
          return {
            pageNumber: pageObj.pageNumber,
            rasterImageDataUrl,
            ocrLayout,
          };
        },
        checkPage: async (pageObj, prepared, reqSignal) => {
          if (!prepared.rasterImageDataUrl) {
            throw new Error('Prepared page image was released.');
          }
          const batchRes = await fetch('/api/examiner/check-batch', {
            method: 'POST',
            credentials: 'same-origin',
            signal: reqSignal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              paper: paperMeta,
              markSchemeSummary,
              pages: [
                {
                  pageNumber: pageObj.pageNumber,
                  rasterImageDataUrl: prepared.rasterImageDataUrl,
                  ocrLayout: prepared.ocrLayout,
                },
              ],
              focusNote: focusNote.trim() || undefined,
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
            reservationIds?: Record<number, string>;
            error?: string;
          }>(batchRes, `Failed while checking page ${pageObj.pageNumber}`);

          const matched = Array.isArray(batchJson.pageResults)
            ? batchJson.pageResults.find((r) => r.pageNumber === pageObj.pageNumber) ??
              batchJson.pageResults[0]
            : undefined;

          if (!matched) {
            throw new Error(
              batchJson.error ?? `Missing examiner result for page ${pageObj.pageNumber}.`
            );
          }

          return {
            pageNumber: pageObj.pageNumber,
            annotations: matched.annotations,
            criteria: matched.criteria,
            pageScoreAwarded: matched.pageScoreAwarded,
            pageScoreTotal: matched.pageScoreTotal,
            reservationId: batchJson.reservationIds?.[matched.pageNumber],
          };
        },
        releasePrepared: (prepared) => {
          prepared.rasterImageDataUrl = null;
          prepared.ocrLayout = undefined;
        },
        onPageStateChange: (pageNumber, status, info) => {
          setPageQueueMap((prev) => {
            const next = {
              ...prev,
              [pageNumber]: {
                pageNumber,
                status,
                error: info?.error,
                attempt: info?.attempt,
              },
            };
            updateOverallProgress(next);
            return next;
          });
        },
        onOutOfCredits: (err) => {
          const msg =
            err instanceof Error
              ? err.message
              : 'Monthly check credit limit reached. Remaining pages paused.';
          runStartErrors.push(msg);
          setErrorMsg(msg);
        },
        onPageDone: async (pageObj, result) => {
          // Immediately render red-pen annotations for this page without waiting for the PDF
          const annotatedImageUrl = await renderExaminerAnnotatedImage({
            originalImageUrl: pageObj.originalImageUrl,
            annotations: result.annotations,
            scoreAwarded: result.pageScoreAwarded,
            scoreTotal: result.pageScoreTotal,
            board: targetPaper.board,
            paperCode: targetPaper.paperCode,
          });

          const checkedAt = new Date().toISOString();
          const currentLive = livePaperRef.current ?? savedPaperRef;
          const mergedPaper: PastPaper = {
            ...currentLive,
            markSchemeSummary,
            markSchemeSources,
            pages: currentLive.pages.map((p) =>
              p.pageNumber === pageObj.pageNumber
                ? {
                    ...p,
                    annotatedImageUrl,
                    annotations: result.annotations,
                    criteria: result.criteria,
                    pageScoreAwarded: result.pageScoreAwarded,
                    pageScoreTotal: result.pageScoreTotal,
                    lastCheckedAt: checkedAt,
                  }
                : p
            ),
          };
          livePaperRef.current = mergedPaper;
          onPaperUpdated(mergedPaper);

          if (!firstCompletedSwitched) {
            firstCompletedSwitched = true;
            setViewMode('annotated');
          }

          // Persist each finished page sequentially in the background so D1/R2 stays consistent
          // and cancelled runs keep every completed page safely stored.
          saveChain = saveChain
            .then(async () => {
              const updated = await saveExaminerCheckToFirestore({
                uid: user.uid,
                displayName: user.displayName || user.email || 'MarkMate Member',
                subscription: {
                  ...subscription,
                  checksUsed: localChecksUsed,
                },
                paper: savedPaperRef,
                pageNumber: pageObj.pageNumber,
                annotatedImageUrl,
                annotations: result.annotations,
                criteria: result.criteria,
                pageScoreAwarded: result.pageScoreAwarded,
                pageScoreTotal: result.pageScoreTotal,
                markSchemeSummary,
                markSchemeSources,
                chargePages: 1,
                reservationId: result.reservationId,
              });
              localChecksUsed += 1;
              persistedCount += 1;

              const savedPage = updated.pages.find(
                (p) => p.pageNumber === pageObj.pageNumber
              );
              savedPaperRef = updated;

              // Merge server-assigned URL/id back without clobbering newer pages completed concurrently
              const latest = livePaperRef.current ?? updated;
              const syncedPaper: PastPaper = {
                ...latest,
                id: updated.id,
                ownerId: updated.ownerId,
                sharedBy: updated.sharedBy,
                checkCount: updated.checkCount,
                markSchemeSummary: updated.markSchemeSummary ?? markSchemeSummary,
                markSchemeSources: updated.markSchemeSources ?? markSchemeSources,
                pages: latest.pages.map((p) =>
                  p.pageNumber === pageObj.pageNumber && savedPage
                    ? {
                        ...p,
                        annotatedImageUrl:
                          savedPage.annotatedImageUrl || p.annotatedImageUrl,
                        lastCheckedAt: savedPage.lastCheckedAt || p.lastCheckedAt,
                      }
                    : p
                ),
              };
              livePaperRef.current = syncedPaper;
              onPaperUpdated(syncedPaper);
            })
            .catch((saveErr) => {
              if (isOutOfCreditsError(saveErr)) {
                setErrorMsg(
                  saveErr instanceof Error
                    ? saveErr.message
                    : 'Monthly check credit limit reached.'
                );
              }
            });
        },
      });

      // Wait for all already-completed pages to finish persisting cleanly
      await saveChain;

      const failedPageNumbers = outcome.failed.map((f) => f.pageNumber);
      setQueueRunSummary({
        cancelled: outcome.cancelled,
        outOfCredits: outcome.outOfCredits,
        completedCount: persistedCount || outcome.completed.length,
        failedPageNumbers,
        totalPages: selectedPages.length,
      });

      if (outcome.outOfCredits && runStartErrors.length > 0) {
        setErrorMsg(runStartErrors[0]);
      } else if (failedPageNumbers.length > 0 && !outcome.cancelled && !outcome.outOfCredits) {
        setErrorMsg(
          `Finished ${outcome.completed.length} of ${selectedPages.length} pages. ${failedPageNumbers.length} ${failedPageNumbers.length === 1 ? 'page' : 'pages'} failed — click "Retry failed pages" to re-run only those.`
        );
      }

      if (
        !outcome.cancelled &&
        !outcome.outOfCredits &&
        failedPageNumbers.length === 0 &&
        (persistedCount > 0 || outcome.completed.length > 0)
      ) {
        await maybeSendAutoEmail(
          livePaperRef.current ?? savedPaperRef,
          'all',
          currentPage.pageNumber
        );
      }
    } catch (err) {
      if (!isAbortError(err)) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Full-PDF examiner check encountered an unexpected error.'
        );
      }
    } finally {
      checkAbortRef.current = null;
      setChecking(false);
      setCheckProgress(null);
    }
  }

  async function handleRunExaminerCheck() {
    if (!paper || !currentPage) return;
    setErrorMsg(null);
    setEmailNotice(null);

    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    if (!singlePageQuota.allowed) {
      setErrorMsg(singlePageQuota.reason ?? 'Insufficient credits for this check.');
      return;
    }

    setChecking(true);
    setCheckProgress({
      stage: `Scanning OCR on page ${currentPage.pageNumber}...`,
      current: 0,
      total: 1,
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
          total: 1,
        });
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

      setCheckProgress({
        stage: `Checking page ${targetPage.pageNumber} against mark scheme...`,
        current: 0,
        total: 1,
      });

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
        }),
      });

      const payload = await parseApiJsonResponse<{
        annotations?: ExaminerAnnotation[];
        criteria?: MarkingCriterion[];
        pageScoreAwarded?: number;
        pageScoreTotal?: number;
        markSchemeSummary?: string;
        markSchemeSources?: MarkingSchemeSource[];
        reservationId?: string;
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

      setCheckProgress({
        stage: `Drawing examiner annotations on page ${targetPage.pageNumber}...`,
        current: 1,
        total: 1,
      });

      const annotatedDataUrl = await renderExaminerAnnotatedImage({
        originalImageUrl: targetPage.originalImageUrl,
        annotations: payload.annotations,
        scoreAwarded: payload.pageScoreAwarded,
        scoreTotal: payload.pageScoreTotal,
        board: targetPaper.board,
        paperCode: targetPaper.paperCode,
      });

      setCheckProgress({
        stage: 'Saving result to your library...',
        current: 1,
        total: 1,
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
        chargePages: 1,
        reservationId: payload.reservationId,
      });

      onPaperUpdated(savedPaper);
      setViewMode('annotated');
      await maybeSendAutoEmail(savedPaper, 'current', targetPage.pageNumber);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Examiner check encountered an unexpected error.'
      );
    } finally {
      setChecking(false);
      setCheckProgress(null);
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
      <div className="paper-card flex flex-col gap-2 rounded-2xl border-l-[4px] border-l-[#d97706]/85 dark:border-l-[#facc15]/85 px-3 py-2.5 sm:px-3.5 lg:flex-row lg:flex-wrap xl:flex-nowrap lg:items-center lg:justify-between">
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
            className="studio-toolbar-track grid grid-cols-3 sm:inline-flex items-center gap-0.5 rounded-xl border border-dashed border-slate-300/80 bg-slate-100/90 p-0.5 w-full sm:w-auto"
          >
            {(
              [
                {
                  id: 'annotated',
                  mobileLabel: 'Annotated',
                  label: 'Annotated',
                  tone: 'red',
                },
                {
                  id: 'split',
                  mobileLabel: 'Split',
                  label: 'Side-by-Side',
                  tone: 'amber',
                },
                {
                  id: 'original',
                  mobileLabel: 'Original',
                  label: 'Original',
                  tone: 'ink',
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
                  className={`min-h-[34px] sm:min-h-[30px] px-2.5 sm:px-3 py-1 font-hand text-[16px] font-bold leading-none tracking-wide rounded-lg transition-all whitespace-nowrap text-center ${
                    active
                      ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className="2xl:hidden">
                    {active ? (
                      <InkUnderline tone={mode.tone}>
                        {mode.mobileLabel}
                      </InkUnderline>
                    ) : (
                      mode.mobileLabel
                    )}
                  </span>
                  <span className="hidden 2xl:inline">
                    {active ? (
                      <InkUnderline tone={mode.tone}>{mode.label}</InkUnderline>
                    ) : (
                      mode.label
                    )}
                  </span>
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
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 font-hand text-[15px] font-bold leading-none transition-colors whitespace-nowrap shrink-0 ${
                showThumbnails
                  ? 'border-blue-800 bg-blue-50 text-blue-900'
                  : 'border-dashed border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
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
            className={`hidden xl:inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 font-hand text-[15px] font-bold leading-none transition-colors whitespace-nowrap shrink-0 ${
              focusExpanded
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-dashed border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {focusExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{focusExpanded ? 'Exit Focus' : 'Focus'}</span>
          </button>

          {paperTotals.checkedPages > 0 && (
            <button
              type="button"
              disabled={checking}
              onClick={() => setShowEmailModal(true)}
              data-testid="email-result-toolbar-btn"
              title="Email checked paper to student"
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-dashed border-blue-300 bg-blue-50/70 px-2.5 font-hand text-[15px] font-bold leading-none text-blue-900 hover:bg-blue-100/80 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Email</span>
            </button>
          )}

          <button
            type="button"
            disabled={checking}
            onClick={() => setShowExportModal(true)}
            data-testid="download-annotated-pdf-btn"
            className="inline-flex flex-1 sm:flex-none h-8 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 font-hand text-[16px] font-bold leading-none tracking-wide text-white hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export .PDF</span>
          </button>

          {hasAnnotations && (
            <a
              href={annotatedSrc}
              download={`${paper.paperCode.replace(/\//g, '-')}-page-${currentPage.pageNumber}-annotated.png`}
              title="Download current page as PNG"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 font-hand text-[15px] font-bold leading-none text-blue-800 hover:bg-blue-50 whitespace-nowrap shrink-0"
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
            {(checking &&
              pageQueueMap[currentPage.pageNumber]?.status !== 'done') ||
            renderingComposite ? (
              <ExaminerCheckingOverlay
                checking={checking}
                renderingComposite={renderingComposite}
                stage={checkProgress?.stage}
                current={checkProgress?.current ?? 0}
                total={checkProgress?.total ?? sortedPages.length}
                pageNumbers={sortedPages.map((p) => p.pageNumber)}
                activePageNumber={currentPage.pageNumber}
                pageImageUrl={
                  sortedPages.find(
                    (p) =>
                      pageQueueMap[p.pageNumber]?.status === 'checking' ||
                      pageQueueMap[p.pageNumber]?.status === 'preparing'
                  )?.originalImageUrl ?? currentPage.originalImageUrl
                }
                paperTitle={paper.title}
                board={paper.board}
                paperCode={paper.paperCode}
                session={paper.session}
              />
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
              className="paper-card rounded-2xl p-3"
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
                  const queueEntry = pageQueueMap[p.pageNumber];
                  const queueStatus = queueEntry?.status;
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
                      title={
                        queueStatus === 'failed'
                          ? `Page ${p.pageNumber} failed: ${queueEntry?.error || 'Error'}`
                          : queueStatus
                            ? `Page ${p.pageNumber}: ${queueStatus}`
                            : `Page ${p.pageNumber}`
                      }
                      className={`group relative flex w-[62px] shrink-0 flex-col items-center rounded-lg border p-1 transition-all ${
                        active
                          ? 'border-blue-800 bg-blue-50/70 ring-1 ring-blue-800'
                          : queueStatus === 'failed'
                            ? 'border-red-300 bg-red-50/50 hover:border-red-500'
                            : queueStatus === 'checking' || queueStatus === 'preparing'
                              ? 'border-amber-300 bg-amber-50/40'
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
                        {queueStatus === 'failed' ? (
                          <span
                            aria-label="Failed"
                            className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white"
                          />
                        ) : queueStatus === 'checking' ? (
                          <span
                            aria-label="Checking"
                            className="absolute right-1 top-1 h-2.5 w-2.5 animate-pulse rounded-full bg-[#dc2626] ring-2 ring-white"
                          />
                        ) : queueStatus === 'preparing' ? (
                          <span
                            aria-label="Preparing"
                            className="absolute right-1 top-1 h-2.5 w-2.5 animate-pulse rounded-full bg-amber-500 ring-2 ring-white"
                          />
                        ) : queueStatus === 'queued' && checking ? (
                          <span
                            aria-label="Queued"
                            className="absolute right-1 top-1 h-2 w-2 rounded-full bg-slate-300 ring-2 ring-white"
                          />
                        ) : evaluated ? (
                          <span
                            aria-label="Checked"
                            className="absolute right-1 top-1 h-2 w-2 rounded-full bg-emerald-600 ring-2 ring-white"
                          />
                        ) : null}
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
                        {hasScore ? (
                          <span className="text-[9px] font-semibold text-red-700">
                            {p.pageScoreAwarded}/{p.pageScoreTotal}
                          </span>
                        ) : queueStatus === 'failed' ? (
                          <span className="text-[9px] font-bold text-red-600">
                            err
                          </span>
                        ) : queueStatus === 'checking' ? (
                          <span className="text-[9px] font-semibold text-amber-700">
                            ...
                          </span>
                        ) : null}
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
          } space-y-4 min-w-0 xl:sticky xl:top-[5rem]`}
        >
          {/* Primary Action & Score Card — Ruled Examiner Sheet */}
          <div className="exam-lined-sheet paper-card relative rounded-2xl pl-11 pr-4 py-4 sm:pl-12 sm:pr-5 sm:py-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <AiCheckBurstMark
                    className="h-6 w-6 shrink-0 text-[#dc2626] dark:text-[#ff5a5f]"
                    aria-hidden="true"
                  />
                  <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
                    AI Examiner{' '}
                    <InkUnderline tone="red" double>
                      Check
                    </InkUnderline>
                  </h2>
                  {paperTotals.checkedPages > 0 ? (
                    <span className="inline-flex items-center gap-1">
                      <InkTick size={15} />
                      <MessyNote tone="green" rotate={-3} className="text-xl">
                        marked!
                      </MessyNote>
                    </span>
                  ) : (
                    <MessyNote
                      tone="red"
                      rotate={-3}
                      className="text-xl hidden sm:inline-block"
                    >
                      red ink!
                    </MessyNote>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Marks all {sortedPages.length}{' '}
                  {sortedPages.length === 1 ? 'page' : 'pages'} against{' '}
                  {paper.board} standards with red-ink annotations.
                </p>
              </div>

              {(paperTotals.checkedPages > 0 ||
                typeof currentPage.pageScoreTotal === 'number') && (
                <div className="text-right shrink-0 pt-0.5">
                  {paperTotals.checkedPages > 0 && paperTotals.total > 0 ? (
                    <div className="flex flex-col items-end gap-1">
                      <InkCircle tone="red" className="px-3 py-1">
                        <span className="font-messy text-3xl font-bold leading-none tabular-nums text-[#dc2626] dark:text-[#ff5a5f]">
                          {paperTotals.awarded}/{paperTotals.total}
                        </span>
                      </InkCircle>
                      <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-500">
                        <span>
                          {paperTotals.checkedPages}/{paperTotals.totalPages}p
                        </span>
                        {paperGradeBand && (
                          <InkHighlight
                            tone="amber"
                            className="font-bold text-slate-900"
                          >
                            {paperGradeBand.grade}
                          </InkHighlight>
                        )}
                      </div>
                    </div>
                  ) : (
                    <InkCircle tone="red" className="px-2.5 py-0.5">
                      <span className="font-messy text-2xl font-bold leading-none tabular-nums text-[#dc2626] dark:text-[#ff5a5f]">
                        {currentPage.pageScoreAwarded ?? 0}/
                        {currentPage.pageScoreTotal ?? 0}
                      </span>
                    </InkCircle>
                  )}
                </div>
              )}
            </div>

            {paperAccuracyPct !== null && (
              <div className="space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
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
                className="block font-hand text-[17px] font-bold leading-tight text-slate-900"
              >
                Examiner Focus Note{' '}
                <span className="font-sans text-[11px] font-normal text-slate-500">
                  (optional)
                </span>
              </label>
              <input
                id="focus-note-input"
                type="text"
                value={focusNote}
                onChange={(e) => setFocusNote(e.target.value)}
                placeholder={getFocusNotePlaceholder(paper.subject)}
                className="w-full rounded-lg border border-slate-300/90 bg-white/95 px-3 py-2 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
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
                      className={`rounded-md border px-2 py-1 font-hand text-[14px] font-bold leading-none transition-colors whitespace-nowrap ${
                        selected
                          ? 'border-[#dc2626] bg-red-50 text-[#dc2626] dark:border-[#ff5a5f] dark:text-[#ff5a5f]'
                          : 'border-dashed border-slate-300 bg-white/80 text-slate-700 hover:border-slate-500 hover:text-slate-900'
                      }`}
                    >
                      + {chip}
                    </button>
                  );
                })}
              </div>
            </div>

            {user && user.emailVerified && (
              <div className="rounded-lg border border-dashed border-slate-300/90 bg-white/75 px-3 py-2.5 space-y-2">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={emailOnCheck}
                    disabled={checking}
                    onChange={(e) => updateEmailOnCheck(e.target.checked)}
                    data-testid="email-on-check-toggle"
                    className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                  />
                  <span className="inline-flex items-center gap-1.5 font-hand text-[16px] font-bold leading-none text-slate-900">
                    <Mail className="h-3.5 w-3.5 text-blue-800" aria-hidden="true" />
                    <span>Email checked paper to student</span>
                  </span>
                </label>

                {emailOnCheck && (
                  <div className="space-y-1">
                    <label htmlFor="auto-email-recipient-input" className="sr-only">
                      Student email address for checked paper
                    </label>
                    <input
                      id="auto-email-recipient-input"
                      type="email"
                      value={emailRecipient}
                      disabled={checking}
                      onChange={(e) => updateEmailRecipient(e.target.value)}
                      placeholder={user.email || 'student@school.edu'}
                      autoComplete="email"
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none disabled:opacity-50"
                    />
                    <p className="text-[10px] text-slate-500 leading-snug">
                      Sends the score summary and annotated PDF automatically when checking finishes.
                    </p>
                  </div>
                )}
              </div>
            )}

            {emailNotice && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-lg border px-3.5 py-2.5 text-xs space-y-1.5 ${
                  emailNotice.tone === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                    : 'border-amber-200 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="flex items-start gap-2">
                  <MailCheck
                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                      emailNotice.tone === 'success'
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="leading-snug">{emailNotice.text}</span>
                </div>
                {emailNotice.showMailto && (
                  <a
                    href={buildMailtoFallbackUrl({
                      recipientEmail: emailRecipient || user?.email || '',
                      paper,
                      studentName:
                        currentProfile?.displayName || user?.displayName || undefined,
                    })}
                    className="inline-flex items-center gap-1 font-semibold text-amber-900 underline"
                  >
                    <Mail className="h-3 w-3" aria-hidden="true" />
                    <span>Open in Mail App instead</span>
                  </a>
                )}
              </div>
            )}

            {/* Live Multi-Page Queue Progress, Cancel & Retry Banner */}
            {(Object.keys(pageQueueMap).length > 1 || queueRunSummary) && (() => {
              const liveSummary = summarizePageQueue(Object.values(pageQueueMap));
              const failedEntries = Object.values(pageQueueMap)
                .filter((e) => e.status === 'failed')
                .sort((a, b) => a.pageNumber - b.pageNumber);
              const pct =
                liveSummary.total > 0
                  ? Math.round((liveSummary.done / liveSummary.total) * 100)
                  : 0;
              return (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="queue-progress-banner"
                  className="rounded-xl border border-slate-200/90 bg-white/95 px-3.5 py-3 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-semibold text-slate-900 tabular-nums">
                      {checking ? (
                        <span>
                          Checking pages: {liveSummary.done} / {liveSummary.total} done
                          {liveSummary.inProgress > 0
                            ? ` · ${liveSummary.inProgress} in progress`
                            : ''}
                          {liveSummary.queued > 0
                            ? ` · ${liveSummary.queued} queued`
                            : ''}
                        </span>
                      ) : queueRunSummary?.cancelled ? (
                        <span className="text-amber-800">
                          Cancelled — {queueRunSummary.completedCount} saved,{' '}
                          {liveSummary.queued} paused
                        </span>
                      ) : queueRunSummary?.outOfCredits ? (
                        <span className="text-red-800">
                          Paused (out of credits) — {queueRunSummary.completedCount} saved
                        </span>
                      ) : failedEntries.length > 0 ? (
                        <span className="text-amber-900">
                          {liveSummary.done} / {liveSummary.total} done ·{' '}
                          {failedEntries.length} failed
                        </span>
                      ) : (
                        <span className="text-emerald-800">
                          All {liveSummary.done} pages checked &amp; saved
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {checking && (
                        <button
                          type="button"
                          onClick={handleCancelCheck}
                          data-testid="cancel-check-btn"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      )}
                      {!checking && failedEntries.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleRunFullPaperCheck(
                              failedEntries.map((e) => e.pageNumber)
                            )
                          }
                          data-testid="retry-failed-pages-btn"
                          className="inline-flex items-center gap-1 rounded-md bg-[#dc2626] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 transition-colors"
                        >
                          <span>
                            Retry failed pages ({failedEntries.length})
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {liveSummary.total > 0 && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          failedEntries.length > 0 && !checking
                            ? 'bg-amber-500'
                            : queueRunSummary?.cancelled
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                        }`}
                        style={{ width: `${Math.max(checking ? 4 : 0, pct)}%` }}
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    {Object.values(pageQueueMap)
                      .sort((a, b) => a.pageNumber - b.pageNumber)
                      .slice(0, 28)
                      .map((entry) => (
                        <button
                          key={entry.pageNumber}
                          type="button"
                          onClick={() => setSelectedPageNum(entry.pageNumber)}
                          title={
                            entry.status === 'failed'
                              ? `Page ${entry.pageNumber} failed: ${entry.error || 'Error'}`
                              : `Page ${entry.pageNumber}: ${entry.status}`
                          }
                          className={`inline-flex h-6 min-w-[26px] items-center justify-center rounded-md border px-1.5 font-mono text-[10px] font-semibold tabular-nums transition-colors ${
                            entry.status === 'done'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : entry.status === 'failed'
                                ? 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100'
                                : entry.status === 'checking'
                                  ? 'border-red-400 bg-red-50 text-red-700 animate-pulse'
                                  : entry.status === 'preparing'
                                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                                    : 'border-slate-200 bg-slate-50 text-slate-500'
                          }`}
                        >
                          {entry.status === 'done'
                            ? `✓${entry.pageNumber}`
                            : entry.status === 'failed'
                              ? `!${entry.pageNumber}`
                              : entry.pageNumber}
                        </button>
                      ))}
                  </div>
                </div>
              );
            })()}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 space-y-2"
              >
                <p>{errorMsg}</p>
                {(!quotaStatus.allowed || queueRunSummary?.outOfCredits) && (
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

            <div className="space-y-2.5 border-t border-dashed border-slate-300/80 pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span
                  className={
                    user
                      ? 'font-mono tabular-nums text-slate-700 whitespace-nowrap shrink-0'
                      : 'text-slate-500 whitespace-nowrap shrink-0'
                  }
                >
                  {!user ? (
                    'Sign in required to save AI checks'
                  ) : (
                    <InkHighlight tone="amber" className="font-semibold text-slate-900">
                      {remainingChecks.toLocaleString()} credits left
                    </InkHighlight>
                  )}
                </span>
                {user && user.emailVerified && (
                  <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                    1 credit = 1 page · resets {cycleExpiryLabel}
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
                    className="inline-flex w-full min-h-[42px] items-center justify-center gap-2 px-4 py-2 font-hand text-[19px] font-bold leading-none tracking-wide text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {checking ? (
                      <>
                        <AiCheckBurstMark
                          className="check-burst-spin h-5 w-5"
                          aria-hidden="true"
                        />
                        <span>Marking in progress...</span>
                      </>
                    ) : (
                      <>
                        <AiCheckBurstMark className="h-5 w-5" aria-hidden="true" />
                        <span>
                          {`Check Entire PDF (${sortedPages.length} ${sortedPages.length === 1 ? 'credit' : 'credits'})`}
                        </span>
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onGoToBilling}
                    className="inline-flex w-full min-h-[42px] items-center justify-center gap-2 px-4 py-2 font-hand text-[17px] font-bold leading-none tracking-wide text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <span>Upgrade to Pro ($20/mo · 1,000 credits)</span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="inline-flex w-full min-h-[42px] items-center justify-center gap-2 px-4 py-2 font-hand text-[19px] font-bold leading-none tracking-wide text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign in to Run AI Check</span>
                </button>
              )}

              {((user && user.emailVerified && sortedPages.length > 1) ||
                paperTotals.checkedPages > 0) && (
                <div className="space-y-1.5 border-t border-dashed border-slate-300/70 pt-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {user && user.emailVerified && sortedPages.length > 1 ? (
                      <button
                        type="button"
                        disabled={checking || !singlePageQuota.allowed}
                        onClick={() => void handleRunExaminerCheck()}
                        className="font-medium text-slate-600 hover:text-blue-800 hover:underline disabled:opacity-50 whitespace-nowrap"
                      >
                        {`Re-check Page ${currentPage.pageNumber} only (1 credit)`}
                      </button>
                    ) : (
                      <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                        {paperTotals.checkedPages}{' '}
                        {paperTotals.checkedPages === 1 ? 'page' : 'pages'} marked
                      </span>
                    )}

                    {paperTotals.checkedPages > 0 && (
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          disabled={checking}
                          onClick={() => setShowEmailModal(true)}
                          data-testid="card-email-result-btn"
                          className="inline-flex items-center gap-1 font-hand text-[16px] font-bold leading-none text-blue-800 hover:text-blue-950 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Email Result</span>
                        </button>
                        <button
                          type="button"
                          disabled={checking}
                          onClick={() => setShowExportModal(true)}
                          data-testid="card-export-pdf-btn"
                          className="inline-flex items-center gap-1.5 font-hand text-[17px] font-bold leading-none text-slate-900 hover:text-blue-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Export Annotated PDF</span>
                        </button>
                      </div>
                    )}
                  </div>
                  {user && user.emailVerified && sortedPages.length > 1 && (
                    <p className="text-[11px] text-slate-500 leading-snug">
                      Each checked page uses 1 credit. Monthly credits expire 1 month after your cycle start.
                    </p>
                  )}
                </div>
              )}

              <p className="text-[11px] text-slate-500 leading-snug pt-0.5">
                {AI_ACCURACY_DISCLAIMER}
              </p>
            </div>
          </div>

          {/* 3-Tab Examiner Inspector */}
          <div className="paper-card rounded-2xl overflow-hidden">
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
                    className={`rounded-lg px-2 py-2 font-hand text-[16px] font-bold leading-none transition-all whitespace-nowrap ${
                      active
                        ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>
                      {active ? (
                        <InkUnderline
                          tone={
                            tab.id === 'breakdown'
                              ? 'red'
                              : tab.id === 'scheme'
                                ? 'amber'
                                : 'green'
                          }
                        >
                          {tab.label}
                        </InkUnderline>
                      ) : (
                        tab.label
                      )}
                    </span>
                    {tab.count > 0 && (
                      <span
                        className={`ml-1.5 font-mono text-[10px] tabular-nums ${
                          active ? 'text-[#dc2626] dark:text-[#ff5a5f]' : 'text-slate-400'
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
                    <div className="rounded-xl border border-dashed border-slate-300/80 bg-slate-50/70 px-4 py-7 text-center space-y-1.5">
                      <MessyNote tone="ink" rotate={-2} className="text-2xl">
                        ready to mark!
                      </MessyNote>
                      <p className="text-xs font-semibold text-slate-800">
                        No examiner marks on Page {currentPage.pageNumber} yet
                      </p>
                      <p className="mx-auto max-w-[34ch] text-xs leading-relaxed text-slate-500">
                        Run an AI Check above to place ticks, corrections, mark codes, and score breakdowns on this page.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Marked Corrections Summary */}
                      {currentPage.annotations.length > 0 && (() => {
                        const visibleAnnotations = currentPage.annotations.filter((ann) =>
                          correctionFilter === 'all' ? true : ann.tone === correctionFilter
                        );
                        return (
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-xs font-semibold text-slate-800">
                                Feedback ({currentCorrectionCounts.total})
                              </h3>
                              <div
                                role="group"
                                aria-label="Filter marks by result"
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px]"
                              >
                                <button
                                  type="button"
                                  onClick={() => setCorrectionFilter('all')}
                                  className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                                    correctionFilter === 'all'
                                      ? 'bg-white text-slate-900 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  All
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCorrectionFilter('deducted')}
                                  className={`rounded-md px-2 py-0.5 font-semibold tabular-nums transition-colors ${
                                    correctionFilter === 'deducted'
                                      ? 'bg-red-600 text-white shadow-xs'
                                      : 'text-red-700 hover:bg-red-50'
                                  }`}
                                >
                                  Wrong ({currentCorrectionCounts.deducted})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCorrectionFilter('awarded')}
                                  className={`rounded-md px-2 py-0.5 font-semibold tabular-nums transition-colors ${
                                    correctionFilter === 'awarded'
                                      ? 'bg-emerald-600 text-white shadow-xs'
                                      : 'text-emerald-700 hover:bg-emerald-50'
                                  }`}
                                >
                                  Right ({currentCorrectionCounts.awarded})
                                </button>
                              </div>
                            </div>

                            {currentOcrCounts.grounded > 0 && (
                              <p className="text-[11px] text-slate-500">
                                <span className="font-mono font-semibold text-blue-700">
                                  {currentOcrCounts.grounded}
                                </span>{' '}
                                marks anchored directly to page text
                              </p>
                            )}

                            {visibleAnnotations.length === 0 ? (
                              <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                                No {correctionFilter === 'deducted' ? 'wrong' : 'correct'} marks on this page.
                              </p>
                            ) : (
                              <ul className="space-y-2.5">
                                {visibleAnnotations.map((ann) => {
                                  const isWrong = ann.tone === 'deducted';
                                  const isRight = ann.tone === 'awarded';
                                  const toneStyle = isRight
                                    ? 'border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/70'
                                    : isWrong
                                      ? 'border-red-200 border-l-4 border-l-red-600 bg-red-50/80'
                                      : 'border-blue-200 border-l-4 border-l-blue-600 bg-blue-50/70';
                                  const badgeStyle = isRight
                                    ? 'bg-emerald-600 text-white'
                                    : isWrong
                                      ? 'bg-red-600 text-white'
                                      : 'bg-blue-700 text-white';
                                  const toneLabel = isRight
                                    ? 'Correct'
                                    : isWrong
                                      ? 'Wrong'
                                      : 'Tip';
                                  const displayLabel = cleanNoteLabel(
                                    ann.label,
                                    ann.markCode
                                  );
                                  return (
                                    <li
                                      key={ann.id}
                                      className={`rounded-xl border px-3 py-2.5 text-xs ${toneStyle}`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="inline-flex items-center gap-1.5 min-w-0">
                                          {isRight ? (
                                            <CheckCircle2
                                              className="h-3.5 w-3.5 text-emerald-700 shrink-0"
                                              aria-hidden="true"
                                            />
                                          ) : isWrong ? (
                                            <XCircle
                                              className="h-3.5 w-3.5 text-red-600 shrink-0"
                                              aria-hidden="true"
                                            />
                                          ) : null}
                                          <span
                                            className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none ${badgeStyle}`}
                                          >
                                            {toneLabel}
                                          </span>
                                          {ann.markCode && (
                                            <span
                                              className={`font-mono text-[11px] font-bold ${
                                                isRight
                                                  ? 'text-emerald-800'
                                                  : isWrong
                                                    ? 'text-red-800'
                                                    : 'text-blue-900'
                                              }`}
                                            >
                                              {ann.markCode}
                                            </span>
                                          )}
                                        </span>
                                        <div className="flex items-center gap-1 shrink-0">
                                          {ann.kind === 'graph' && ann.graphSpec && (
                                            <span
                                              className="font-mono text-[10px] font-semibold text-rose-700 bg-white border border-rose-200 rounded px-1.5 py-0.5"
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
                                              className="font-mono text-[10px] font-semibold text-blue-700 bg-white/90 border border-blue-200 rounded px-1.5 py-0.5"
                                              title={
                                                ann.anchorText
                                                  ? `Snapped to page text: "${ann.anchorText}"`
                                                  : 'Snapped to OCR word bounding box'
                                              }
                                            >
                                              Pinned
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      {ann.kind === 'strike' && ann.anchorText && (
                                        <div className="mt-2 pl-0.5">
                                          <InkStrike
                                            correction={ann.correction}
                                            correctionTone="green"
                                            className="font-hand text-[17px] font-semibold text-slate-900"
                                          >
                                            {ann.anchorText}
                                          </InkStrike>
                                        </div>
                                      )}

                                      {displayLabel && (
                                        <p className="mt-1.5 text-[12px] text-slate-800 leading-relaxed">
                                          {isWrong && (
                                            <span className="font-semibold text-red-800 mr-1">
                                              Why:
                                            </span>
                                          )}
                                          {displayLabel}
                                        </p>
                                      )}

                                      {ann.kind !== 'strike' && ann.correction && (
                                        <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-white/90 px-2.5 py-1.5 text-[11px]">
                                          <span className="font-bold text-emerald-800 shrink-0">
                                            Fix:
                                          </span>
                                          <span className="font-semibold text-emerald-900 leading-snug">
                                            {ann.correction}
                                          </span>
                                        </div>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </div>
                        );
                      })()}

                      {/* Question Criteria Breakdown */}
                      {currentPage.criteria.length > 0 && (
                        <div className="space-y-2.5 pt-1">
                          <h3 className="text-xs font-semibold text-slate-800">
                            Question Breakdown ({currentPage.criteria.length})
                          </h3>
                          <div className="space-y-2.5">
                            {currentPage.criteria.map((item, idx) => {
                              const tone = getScoreTone(
                                item.awardedMarks,
                                item.maxMarks
                              );
                              const isFull = tone === 'full';
                              const isWrong = tone === 'wrong';
                              const pct =
                                item.maxMarks > 0
                                  ? Math.round(
                                      (item.awardedMarks / item.maxMarks) * 100
                                    )
                                  : 0;
                              const cardBorder = isFull
                                ? 'border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/40'
                                : isWrong
                                  ? 'border-red-200 border-l-4 border-l-red-600 bg-red-50/50'
                                  : 'border-amber-200 border-l-4 border-l-amber-500 bg-amber-50/45';
                              const scoreBadge = isFull
                                ? 'bg-emerald-600 text-white'
                                : isWrong
                                  ? 'bg-red-600 text-white'
                                  : 'bg-amber-500 text-white';
                              const feedback = parseStructuredFeedback(
                                item.examinerNote
                              );
                              return (
                                <div
                                  key={`${item.question}-${idx}`}
                                  className={`rounded-xl border p-3 space-y-2 ${cardBorder}`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                                      {isFull ? (
                                        <CheckCircle2
                                          className="h-4 w-4 text-emerald-700 shrink-0"
                                          aria-hidden="true"
                                        />
                                      ) : isWrong ? (
                                        <XCircle
                                          className="h-4 w-4 text-red-600 shrink-0"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <span
                                          className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white shrink-0"
                                          aria-hidden="true"
                                        >
                                          ~
                                        </span>
                                      )}
                                      <span>{item.question}</span>
                                    </span>
                                    <span
                                      className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${scoreBadge}`}
                                    >
                                      {item.awardedMarks}/{item.maxMarks}
                                    </span>
                                  </div>

                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/80">
                                    <div
                                      className={`h-full rounded-full ${
                                        isFull
                                          ? 'bg-emerald-600'
                                          : isWrong
                                            ? 'bg-red-600'
                                            : 'bg-amber-500'
                                      }`}
                                      style={{
                                        width: `${Math.max(isWrong ? 8 : 0, Math.min(100, pct))}%`,
                                      }}
                                    />
                                  </div>

                                  {(feedback.why || feedback.fix || feedback.raw) && (
                                    <div
                                      className={`rounded-lg border px-2.5 py-2 text-xs space-y-1.5 ${
                                        isFull
                                          ? 'border-emerald-200/90 bg-white/90 text-emerald-950'
                                          : isWrong
                                            ? 'border-red-200/90 bg-white/95 text-slate-800'
                                            : 'border-amber-200/90 bg-white/95 text-slate-800'
                                      }`}
                                    >
                                      {feedback.why ? (
                                        <p className="leading-relaxed">
                                          <span
                                            className={`font-bold mr-1 ${
                                              isFull
                                                ? 'text-emerald-800'
                                                : isWrong
                                                  ? 'text-red-700'
                                                  : 'text-amber-800'
                                            }`}
                                          >
                                            Why:
                                          </span>
                                          {feedback.why}
                                        </p>
                                      ) : (
                                        <p className="leading-relaxed">{feedback.raw}</p>
                                      )}
                                      {feedback.fix && (
                                        <p className="leading-relaxed border-t border-slate-100 pt-1 text-emerald-900">
                                          <span className="font-bold text-emerald-800 mr-1">
                                            Fix:
                                          </span>
                                          <span className="font-medium">{feedback.fix}</span>
                                        </p>
                                      )}
                                    </div>
                                  )}

                                  {item.schemePoints.length > 0 && (
                                    <ul className="space-y-1 text-[11px] text-slate-600 list-disc pl-4">
                                      {item.schemePoints.map((pt, pIdx) => (
                                        <li key={pIdx} className="leading-snug">
                                          {pt}
                                        </li>
                                      ))}
                                    </ul>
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
                      Syllabus <InkUnderline tone="amber">Marking Scheme</InkUnderline>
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
                  <ul className="space-y-1.5">
                    {sortedPages.map((p) => {
                      const active = p.pageNumber === currentPage.pageNumber;
                      const evaluated = isPageEvaluated(p);
                      const hasScore =
                        typeof p.pageScoreAwarded === 'number' &&
                        typeof p.pageScoreTotal === 'number' &&
                        p.pageScoreTotal > 0;
                      const tone = getScoreTone(p.pageScoreAwarded, p.pageScoreTotal);
                      const counts = computeCorrectionCounts([p]);
                      const rowTone = active
                        ? 'border-blue-300 bg-blue-50 text-blue-950 font-semibold'
                        : tone === 'wrong'
                          ? 'border-red-200 border-l-4 border-l-red-600 bg-red-50/55 hover:bg-red-50 text-slate-800'
                          : tone === 'partial'
                            ? 'border-amber-200 border-l-4 border-l-amber-500 bg-amber-50/45 hover:bg-amber-50 text-slate-800'
                            : tone === 'full'
                              ? 'border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/45 hover:bg-emerald-50 text-slate-800'
                              : 'border-slate-200/80 bg-white hover:bg-slate-50 text-slate-700';
                      const dotColor =
                        tone === 'wrong'
                          ? 'bg-red-600'
                          : tone === 'partial'
                            ? 'bg-amber-500'
                            : tone === 'full' || evaluated
                              ? 'bg-emerald-600'
                              : 'bg-slate-300';
                      const scoreColor =
                        tone === 'wrong'
                          ? 'text-red-700'
                          : tone === 'partial'
                            ? 'text-amber-700'
                            : 'text-emerald-700';
                      return (
                        <li key={p.pageNumber}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPageNum(p.pageNumber);
                              setInspectorTab('breakdown');
                            }}
                            className={`flex w-full items-center justify-between gap-3 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${rowTone}`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`h-2 w-2 rounded-full shrink-0 ${dotColor}`}
                                aria-hidden="true"
                              />
                              <span className="font-mono font-semibold">
                                Page {p.pageNumber}
                              </span>
                              {(counts.awarded > 0 || counts.deducted > 0) && (
                                <span className="text-[11px] font-normal truncate">
                                  {counts.awarded > 0 && (
                                    <span className="text-emerald-700 font-medium">
                                      {counts.awarded} ok
                                    </span>
                                  )}
                                  {counts.awarded > 0 && counts.deducted > 0 && (
                                    <span className="text-slate-400"> · </span>
                                  )}
                                  {counts.deducted > 0 && (
                                    <span className="text-red-700 font-medium">
                                      {counts.deducted} wrong
                                    </span>
                                  )}
                                </span>
                              )}
                            </div>
                            <span className="font-mono tabular-nums shrink-0 font-bold">
                              {hasScore ? (
                                <span className={scoreColor}>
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
        className="paper-card rounded-2xl border-l-[4px] border-l-[#059669]/80 dark:border-l-[#4ade80]/80 p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-slate-300/90 pb-4">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <MessageSquare
              className="h-4 w-4 self-center text-[#059669] dark:text-[#4ade80]"
              aria-hidden="true"
            />
            <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
              <InkUnderline tone="green">Discussion</InkUnderline> &amp; Comments
            </h2>
            <MessyNote
              tone="green"
              rotate={-2}
              className="text-xl hidden sm:inline-block"
            >
              ask Qs &amp; tips!
            </MessyNote>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {comments.length} {comments.length === 1 ? 'comment' : 'comments'}
            </span>
          </div>

          <button
            type="button"
            disabled={liking}
            onClick={() => void handleLikeClick()}
            aria-pressed={Boolean(paper.likedByMe)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 font-hand text-[16px] font-bold leading-none transition-colors ${
              paper.likedByMe
                ? 'border-red-300 bg-red-50 text-red-700'
                : 'border-dashed border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
            }`}
          >
            <Heart
              className={`h-3.5 w-3.5 ${
                paper.likedByMe ? 'fill-red-600 text-red-600' : ''
              }`}
              aria-hidden="true"
            />
            <span>{paper.likedByMe ? 'Liked' : 'Like'}</span>
            <span className="font-mono text-xs tabular-nums text-slate-500">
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
              className="w-full rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:border-solid focus:bg-white focus:outline-none transition-colors"
            />
            {commentError && (
              <p role="alert" className="text-xs text-red-700">
                {commentError}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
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
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 font-hand text-[16px] font-bold leading-none tracking-wide text-white shadow-xs hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{postingComment ? 'Posting...' : 'Post Comment'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-dashed border-slate-200 pb-4">
            <span className="text-xs text-slate-600">
              Sign in with your MarkMate account to like past papers and join the discussion.
            </span>
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex h-8 items-center gap-1.5 self-start sm:self-auto rounded-lg bg-slate-900 px-3.5 font-hand text-[16px] font-bold leading-none tracking-wide text-white shadow-xs hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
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
        comments={comments}
        defaultStudentName={currentProfile?.displayName || user?.displayName || ''}
        currentPageNumber={currentPage.pageNumber}
        onClose={() => setShowExportModal(false)}
      />
      <EmailResultModal
        open={showEmailModal}
        user={user}
        paper={paper}
        comments={comments}
        defaultRecipientEmail={emailRecipient || user?.email || ''}
        defaultStudentName={currentProfile?.displayName || user?.displayName || ''}
        currentPageNumber={currentPage.pageNumber}
        onClose={() => setShowEmailModal(false)}
        onRequireAuth={onRequireAuth}
        onEmailSent={(to, attachedPdf) => {
          updateEmailRecipient(to);
          setEmailNotice({
            tone: 'success',
            text: attachedPdf
              ? `Emailed annotated PDF & score report to ${to}.`
              : `Emailed score report to ${to}.`,
          });
        }}
      />
    </section>
  );
}
