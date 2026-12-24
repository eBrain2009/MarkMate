import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthPage } from './components/AuthPage';
import { HistoryAnalyticsView } from './components/HistoryAnalyticsView';
import { LandingPage } from './components/LandingPage';
import { LegalPagesView } from './components/LegalPagesView';
import { LibraryView } from './components/LibraryView';
import { MarkMateMark } from './components/MarkMateLogo';
import { PaperWorkspaceView } from './components/PaperWorkspaceView';
import { ProfileView } from './components/ProfileView';
import { ReportPaperModal } from './components/ReportPaperModal';
import { Sidebar, type WorkspaceTab } from './components/Sidebar';
import {
  SubscriptionView,
  type DodoStatus,
  type PaymentNotice,
} from './components/SubscriptionView';
import { auth } from './firebase';
import {
  activateProPlanInFirestore,
  ensureUserProfile,
  subscribeFirestorePapers,
  subscribePublicProfile,
  subscribeUserSubscription,
  toggleFirestorePaperShare,
  togglePaperLike,
} from './services/firestoreService';
import type {
  PaperEngagement,
  PastPaper,
  PublicProfile,
  SubscriptionState,
} from './types';
import { parseApiJsonResponse } from './utils/apiResponse';
import { NON_AFFILIATION_DISCLAIMER } from './utils/compliance';
import { parseDodoReturnParams } from './utils/dodoValidation';
import { FREE_PREVIEW_LIMIT } from './utils/quota';
import {
  buildAppPath,
  buildWorkspacePath,
  parseAppRoute,
  type LegalPageId,
} from './utils/routing';
import {
  applyThemeToDocument,
  getInitialBrowserTheme,
  getNextTheme,
  persistTheme,
  type ThemeMode,
} from './utils/theme';

function createDefaultGuestSubscription(): SubscriptionState {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  );
  return {
    planId: 'starter_free',
    planName: 'Starter Free',
    priceUsdMonthly: 0,
    checksLimit: FREE_PREVIEW_LIMIT,
    checksUsed: 0,
    billingCycleStart: start.toISOString(),
    billingCycleEnd: end.toISOString(),
    status: 'active',
    ledger: [],
  };
}

const DEFAULT_DODO_STATUS: DodoStatus = {
  configured: false,
  webhookConfigured: false,
  environment: 'test_mode',
  priceUsd: 20,
  monthlyLimit: 1000,
};

export default function App() {
  const initialRoute = useMemo(
    () => parseAppRoute(window.location.pathname),
    []
  );
  const initialBrowse = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('browse') === '1' ||
      params.get('autostart') === '1' ||
      initialRoute.kind === 'workspace'
    );
  }, [initialRoute.kind]);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [explorePublic, setExplorePublic] = useState(initialBrowse);
  const [unauthView, setUnauthView] = useState<'landing' | 'auth'>(
    initialRoute.kind === 'auth' ? 'auth' : 'landing'
  );
  const [authInitialMode, setAuthInitialMode] = useState<'signin' | 'signup'>(
    initialRoute.kind === 'auth' ? initialRoute.mode : 'signin'
  );
  const [legalPage, setLegalPage] = useState<LegalPageId | null>(
    initialRoute.kind === 'legal' ? initialRoute.page : null
  );
  const [reportingPaper, setReportingPaper] = useState<PastPaper | null>(null);
  const [verificationTick, setVerificationTick] = useState(0);
  const [theme, setTheme] = useState<ThemeMode>(getInitialBrowserTheme);

  useEffect(() => {
    applyThemeToDocument(theme);
    persistTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => getNextTheme(prev));
  }, []);

  const [firestorePapers, setFirestorePapers] = useState<PastPaper[]>([]);
  const [papersLoading, setPapersLoading] = useState(true);
  const [localOverlayMap, setLocalOverlayMap] = useState<
    Record<string, PastPaper>
  >({});
  const [engagementMap, setEngagementMap] = useState<
    Record<string, PaperEngagement>
  >({});
  const [ownerProfilesByUid, setOwnerProfilesByUid] = useState<
    Record<string, PublicProfile | null>
  >({});
  const [currentProfile, setCurrentProfile] = useState<PublicProfile | null>(
    null
  );
  const [subscription, setSubscription] = useState<SubscriptionState>(
    createDefaultGuestSubscription
  );
  const [dodoStatus, setDodoStatus] = useState<DodoStatus>(DEFAULT_DODO_STATUS);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState<PaymentNotice | null>(
    null
  );

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    initialRoute.kind === 'workspace' ? initialRoute.tab : 'library'
  );
  const [selectedPaperId, setSelectedPaperId] = useState<string | null>(
    initialRoute.kind === 'workspace' && initialRoute.tab === 'studio'
      ? initialRoute.paperId ?? null
      : null
  );
  const [selectedProfileUid, setSelectedProfileUid] = useState<string | null>(
    initialRoute.kind === 'workspace' && initialRoute.tab === 'profile'
      ? initialRoute.profileUid ?? null
      : null
  );
  const [focusCommentsNonce, setFocusCommentsNonce] = useState(0);
  const [openPaperNonce, setOpenPaperNonce] = useState(0);
  const [openPickerNonce, setOpenPickerNonce] = useState(0);
  const [studioStartInPicker, setStudioStartInPicker] = useState(
    !(
      initialRoute.kind === 'workspace' &&
      initialRoute.tab === 'studio' &&
      Boolean(initialRoute.paperId)
    )
  );

  const confirmedSessionRef = useRef<string | null>(null);
  const checksUsedRef = useRef(subscription.checksUsed);
  checksUsedRef.current = subscription.checksUsed;
  const subscribedOwnerUidsRef = useRef<Set<string>>(new Set());
  const ownerUnsubsRef = useRef<Map<string, () => void>>(new Map());
  const isPoppingHistoryRef = useRef(false);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser?.emailVerified) {
        setExplorePublic(true);
      }
    });
    return () => unsubscribe();
  }, []);

  // Fetch Dodo Payments server configuration status
  useEffect(() => {
    fetch('/api/payments/dodo/status', { credentials: 'same-origin' })
      .then((res) =>
        res.ok
          ? parseApiJsonResponse<DodoStatus>(res, 'Unable to load payment status')
          : null
      )
      .then((data: DodoStatus | null) => {
        if (data) setDodoStatus(data);
      })
      .catch(() => {});
  }, []);

  // Provision & subscribe to Firestore user profile, public channel & ledger when verified
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setSubscription(createDefaultGuestSubscription());
      setCurrentProfile(null);
      return;
    }

    let cancelled = false;
    let unsubSub: (() => void) | undefined;
    let unsubPublic: (() => void) | undefined;

    void ensureUserProfile(user).then(() => {
      if (cancelled) return;
      unsubSub = subscribeUserSubscription(user.uid, (nextSub) => {
        setSubscription(nextSub);
      });
      unsubPublic = subscribePublicProfile(user.uid, (nextPublic) => {
        setCurrentProfile(nextPublic);
      });
    });

    return () => {
      cancelled = true;
      if (unsubSub) unsubSub();
      if (unsubPublic) unsubPublic();
    };
  }, [authReady, user, verificationTick]);

  // Subscribe to Firestore shared + owned papers whenever user enters workspace
  const inWorkspace = Boolean(
    (user && user.emailVerified) || explorePublic
  );

  // Subscribe to owner public profiles so displayed author always matches ownerId
  useEffect(() => {
    if (!inWorkspace) return;
    const ownerIds = new Set<string>();
    for (const p of firestorePapers) {
      if (p.ownerId) ownerIds.add(p.ownerId);
    }
    for (const oid of ownerIds) {
      if (subscribedOwnerUidsRef.current.has(oid)) continue;
      subscribedOwnerUidsRef.current.add(oid);
      const unsub = subscribePublicProfile(oid, (prof) => {
        setOwnerProfilesByUid((prev) => ({ ...prev, [oid]: prof }));
      });
      ownerUnsubsRef.current.set(oid, unsub);
    }
  }, [inWorkspace, firestorePapers]);

  useEffect(() => {
    const unsubs = ownerUnsubsRef.current;
    const subscribed = subscribedOwnerUidsRef.current;
    return () => {
      for (const unsub of unsubs.values()) unsub();
      unsubs.clear();
      subscribed.clear();
    };
  }, []);

  // Sync browser back/forward history with app route state
  useEffect(() => {
    const onPopState = () => {
      const route = parseAppRoute(window.location.pathname);
      isPoppingHistoryRef.current = true;
      if (route.kind === 'legal') {
        setLegalPage(route.page);
      } else {
        setLegalPage(null);
        if (route.kind === 'home') {
          if (user?.emailVerified) {
            setExplorePublic(true);
            setActiveTab('library');
          } else {
            setExplorePublic(false);
            setUnauthView('landing');
          }
        } else if (route.kind === 'auth') {
          setExplorePublic(false);
          setAuthInitialMode(route.mode);
          setUnauthView('auth');
        } else {
          setExplorePublic(true);
          setActiveTab(route.tab);
          if (route.tab === 'studio') {
            setSelectedPaperId(route.paperId ?? null);
            setStudioStartInPicker(!route.paperId);
            if (route.paperId) {
              setOpenPaperNonce((n) => n + 1);
            }
          } else if (route.tab === 'profile') {
            setSelectedProfileUid(route.profileUid ?? null);
          }
        }
      }
      window.setTimeout(() => {
        isPoppingHistoryRef.current = false;
      }, 0);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user]);

  // Keep browser URL in sync with active screen/paper/channel while preserving payment query params
  useEffect(() => {
    if (!authReady || isPoppingHistoryRef.current) return;
    const search = window.location.search;
    const hasDodoParams =
      search.includes('dodo_status=') ||
      search.includes('payment_id=') ||
      search.includes('subscription_id=') ||
      search.includes('session_id=');
    if (hasDodoParams) return;

    const targetPath = legalPage
      ? buildAppPath({ kind: 'legal', page: legalPage })
      : inWorkspace
        ? buildWorkspacePath(activeTab, {
            paperId: selectedPaperId,
            profileUid: selectedProfileUid,
            currentUserUid: user?.emailVerified ? user.uid : null,
          })
        : buildAppPath(
            unauthView === 'auth'
              ? { kind: 'auth', mode: authInitialMode }
              : { kind: 'home' }
          );

    if (window.location.pathname !== targetPath) {
      const nextUrl =
        targetPath === '/library' && search.includes('browse=1')
          ? targetPath
          : `${targetPath}${window.location.pathname === '/' && !inWorkspace && !legalPage ? search : ''}`;
      window.history.pushState({}, '', nextUrl);
    }
  }, [
    authReady,
    legalPage,
    inWorkspace,
    activeTab,
    selectedPaperId,
    selectedProfileUid,
    unauthView,
    authInitialMode,
    user,
  ]);

  useEffect(() => {
    if (!authReady || !inWorkspace) return;
    const uid = user?.emailVerified ? user.uid : null;
    setPapersLoading((prev) => prev || firestorePapers.length === 0);
    const unsub = subscribeFirestorePapers(uid, (docs) => {
      setFirestorePapers(docs);
      setPapersLoading(false);
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, inWorkspace, user]);

  // Handle Dodo Payments checkout redirect confirmation (?dodo_status=success|cancelled|failed&...)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;

    let storedSession: string | null = null;
    try {
      storedSession = window.localStorage.getItem(
        'markmate_pending_dodo_session'
      );
    } catch {
      storedSession = null;
    }

    const parsed = parseDodoReturnParams(
      window.location.search,
      storedSession
    );
    if (parsed.outcome === 'none') return;

    const cleanUrl = () => {
      window.history.replaceState({}, '', window.location.pathname);
    };
    const clearPendingStorage = () => {
      try {
        window.localStorage.removeItem('markmate_pending_dodo_session');
      } catch {
        // ignore
      }
    };

    if (parsed.outcome === 'cancelled') {
      setActiveTab('billing');
      setPaymentNotice({
        tone: 'info',
        message:
          'Checkout was cancelled before payment. Your current plan has not changed.',
      });
      clearPendingStorage();
      cleanUrl();
      return;
    }

    if (parsed.outcome === 'failed') {
      setActiveTab('billing');
      setPaymentNotice({
        tone: 'error',
        message:
          'Your Dodo Payments transaction did not complete. No charge was applied — you can try again below.',
      });
      clearPendingStorage();
      cleanUrl();
      return;
    }

    const refKey =
      parsed.sessionId || parsed.paymentId || parsed.subscriptionId;
    if (!refKey || confirmedSessionRef.current === refKey) return;

    confirmedSessionRef.current = refKey;
    setActiveTab('billing');
    setConfirmingPayment(true);

    void (async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/payments/dodo/confirm', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            sessionId: parsed.sessionId,
            paymentId: parsed.paymentId,
            subscriptionId: parsed.subscriptionId,
          }),
        });
        const payload = await parseApiJsonResponse<{
          verified?: boolean;
          sessionId?: string;
          paymentId?: string;
          subscriptionId?: string;
          error?: string;
        }>(res, 'Payment confirmation pending webhook verification');

        if (payload.verified) {
          const confirmedRef =
            payload.sessionId ||
            payload.subscriptionId ||
            payload.paymentId ||
            refKey;
          await activateProPlanInFirestore(
            user.uid,
            checksUsedRef.current,
            confirmedRef
          );
          clearPendingStorage();
          setPaymentNotice({
            tone: 'success',
            message:
              'MarkMate Pro ($20/month · 1,000 Stable pages at $0.02/page) is now active via Dodo Payments.',
          });
        } else {
          setPaymentNotice({
            tone: 'info',
            message:
              payload.error ??
              'Payment confirmation is pending verification. Click Verify / Restore Pro Purchase once payment settles.',
          });
        }
      } catch {
        setPaymentNotice({
          tone: 'info',
          message:
            'Unable to verify Dodo checkout session automatically; click Verify / Restore Pro Purchase once payment settles.',
        });
      } finally {
        setConfirmingPayment(false);
        cleanUrl();
      }
    })();
  }, [authReady, user]);

  // Merge live Firestore documents with active-session overlays and engagement counts
  const papers = useMemo(() => {
    const map = new Map<string, PastPaper>();
    for (const p of firestorePapers) {
      map.set(p.id, localOverlayMap[p.id] ?? p);
    }
    for (const [id, p] of Object.entries(localOverlayMap)) {
      if (!map.has(id)) {
        map.set(id, p);
      }
    }
    return Array.from(map.values())
      .map((p) => {
        const eng = engagementMap[p.id];
        const isCurrentOwner = Boolean(
          user?.emailVerified && p.ownerId && p.ownerId === user.uid
        );
        const resolvedOwnerProfile = p.ownerId
          ? isCurrentOwner
            ? currentProfile ?? ownerProfilesByUid[p.ownerId]
            : ownerProfilesByUid[p.ownerId]
          : null;
        const resolvedSharedBy =
          resolvedOwnerProfile?.displayName ||
          (isCurrentOwner
            ? user?.displayName || user?.email?.split('@')[0]
            : undefined) ||
          p.sharedBy;

        return {
          ...p,
          sharedBy: resolvedSharedBy,
          ...(eng
            ? {
                likeCount: eng.likeCount,
                likedByMe: eng.likedByMe,
                commentCount: eng.commentCount,
              }
            : {}),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [
    firestorePapers,
    localOverlayMap,
    engagementMap,
    ownerProfilesByUid,
    currentProfile,
    user,
  ]);

  const selectedPaper = useMemo(
    () =>
      selectedPaperId
        ? papers.find((p) => p.id === selectedPaperId) ?? null
        : null,
    [papers, selectedPaperId]
  );

  function handleOpenPaper(paperId: string, focusComments = false) {
    setSelectedPaperId(paperId);
    setStudioStartInPicker(false);
    setOpenPaperNonce((n) => n + 1);
    setActiveTab('studio');
    if (focusComments) {
      setFocusCommentsNonce((n) => n + 1);
    }
  }

  function handleOpenUploadPicker() {
    setStudioStartInPicker(true);
    setOpenPickerNonce((n) => n + 1);
    setActiveTab('studio');
  }

  function handleOpenProfile(ownerId: string) {
    setSelectedProfileUid(ownerId);
    setActiveTab('profile');
  }

  function handleOpenMyChannel() {
    if (!user?.emailVerified) {
      setExplorePublic(false);
      return;
    }
    setSelectedProfileUid(user.uid);
    setActiveTab('profile');
  }

  const handleEngagementChanged = useCallback(
    (paperId: string, engagement: PaperEngagement) => {
      setEngagementMap((prev) => {
        const existing = prev[paperId];
        if (
          existing &&
          existing.likeCount === engagement.likeCount &&
          existing.likedByMe === engagement.likedByMe &&
          existing.commentCount === engagement.commentCount
        ) {
          return prev;
        }
        return { ...prev, [paperId]: engagement };
      });
    },
    []
  );

  async function handleToggleLike(paper: PastPaper) {
    if (!user?.emailVerified) {
      setExplorePublic(false);
      return;
    }

    const currentlyLiked = Boolean(paper.likedByMe);
    const prevCount = paper.likeCount ?? 0;
    const optimistic: PaperEngagement = {
      likeCount: Math.max(0, prevCount + (currentlyLiked ? -1 : 1)),
      likedByMe: !currentlyLiked,
      commentCount: paper.commentCount ?? 0,
    };
    setEngagementMap((prev) => ({ ...prev, [paper.id]: optimistic }));

    try {
      await togglePaperLike(user.uid, paper, currentlyLiked);
    } catch {
      setEngagementMap((prev) => ({
        ...prev,
        [paper.id]: {
          likeCount: prevCount,
          likedByMe: currentlyLiked,
          commentCount: paper.commentCount ?? 0,
        },
      }));
    }
  }

  async function handleToggleShare(paperId: string, nextShared: boolean) {
    const target = papers.find((p) => p.id === paperId);
    if (!target || !user?.emailVerified || target.ownerId !== user.uid) return;
    await toggleFirestorePaperShare(target, nextShared);
  }

  function handlePaperCreated(newPaper: PastPaper) {
    setLocalOverlayMap((prev) => ({ ...prev, [newPaper.id]: newPaper }));
    setSelectedPaperId(newPaper.id);
    setStudioStartInPicker(false);
    setActiveTab('studio');
  }

  const handlePaperUpdated = useCallback((updated: PastPaper) => {
    setLocalOverlayMap((prev) => ({ ...prev, [updated.id]: updated }));
    setSelectedPaperId(updated.id);
  }, []);

  async function handleSignOut() {
    await signOut(auth);
    setExplorePublic(false);
    setUnauthView('landing');
    setLocalOverlayMap({});
    setEngagementMap({});
    setFirestorePapers([]);
    setPapersLoading(true);
    setSelectedProfileUid(null);
    setActiveTab('library');
  }

  function openAuth(mode: 'signin' | 'signup') {
    setAuthInitialMode(mode);
    setUnauthView('auth');
    setExplorePublic(false);
  }

  async function handleVerificationRefreshed() {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    if (auth.currentUser.emailVerified) {
      setUser(auth.currentUser);
      setVerificationTick((n) => n + 1);
      setExplorePublic(true);
    }
  }

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-600">
          <MarkMateMark size={26} />
          <Loader2
            className="h-4 w-4 animate-spin text-blue-800"
            aria-hidden="true"
          />
          <span>Connecting to MarkMate...</span>
        </div>
      </div>
    );
  }

  const previewBanner = (
    <div
      role="status"
      aria-live="polite"
      className="app-preview-banner sticky top-0 z-40 flex h-9 w-full items-center justify-center border-b border-slate-800 bg-slate-900 px-4 text-center text-xs font-medium tracking-tight text-slate-100"
    >
      Preview of MarkMate. Stable will be available soon.
    </div>
  );

  if (legalPage) {
    return (
      <>
        {previewBanner}
        <LegalPagesView
          activePage={legalPage}
          onSelectPage={setLegalPage}
          onBack={() => setLegalPage(null)}
          backLabel={inWorkspace ? 'Back to Workspace' : 'Back to Home'}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      </>
    );
  }

  // Show LandingPage by default when signed out; open AuthPage for Sign In / Sign Up or email verification
  if (!inWorkspace) {
    if (unauthView === 'landing' && !(user && !user.emailVerified)) {
      return (
        <>
          {previewBanner}
          <LandingPage
            onSignIn={() => openAuth('signin')}
            onStartFree={() => openAuth('signup')}
            onBrowseLibrary={() => setExplorePublic(true)}
            onOpenLegalPage={setLegalPage}
            theme={theme}
            onToggleTheme={handleToggleTheme}
          />
        </>
      );
    }

    return (
      <div className="flex min-h-dvh lg:h-dvh flex-col lg:overflow-hidden">
        {previewBanner}
        <AuthPage
          currentUser={user}
          initialMode={authInitialMode}
          onBackToHome={() => setUnauthView('landing')}
          onExplorePublic={() => setExplorePublic(true)}
          onOpenLegalPage={setLegalPage}
          onVerificationRefreshed={handleVerificationRefreshed}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      </div>
    );
  }

  const activeProfileUid =
    selectedProfileUid ?? (user?.emailVerified ? user.uid : null);

  const isViewingOwnChannel = Boolean(
    user?.emailVerified && activeProfileUid === user.uid
  );

  const breadcrumbLabel =
    activeTab === 'library'
      ? 'Shared Library'
      : activeTab === 'studio'
        ? `Paper Studio${selectedPaper ? ` / ${selectedPaper.paperCode}` : ''}`
        : activeTab === 'history'
          ? 'History & Analytics'
          : activeTab === 'profile'
            ? isViewingOwnChannel
              ? 'My Channel'
              : 'Channel'
            : 'Plan & Usage';

  const showHeaderUploadButton =
    activeTab !== 'studio' && activeTab !== 'profile';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {previewBanner}
      <div className="flex min-w-0 flex-1 flex-col lg:flex-row">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          subscription={subscription}
          user={user?.emailVerified ? user : null}
          onSignOut={() => void handleSignOut()}
          onRequireAuth={() => openAuth('signin')}
          onOpenMyChannel={handleOpenMyChannel}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />

        <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Workspace Header Bar */}
        <header className="hidden lg:flex lg:sticky lg:top-9 lg:z-20 h-16 items-center justify-between gap-8 border-b border-slate-200/90 bg-white/90 backdrop-blur-md px-8">
          <div className="flex items-center gap-2 text-sm text-slate-500 truncate">
            <span className="font-semibold text-slate-900">Workspace</span>
            <span aria-hidden="true" className="text-slate-300">/</span>
            <span className="truncate font-medium text-slate-600">{breadcrumbLabel}</span>
          </div>

          {showHeaderUploadButton && (
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleOpenUploadPicker}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg shadow-xs hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Open / Upload PDF
              </button>
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-[1200px] flex-1 px-3.5 pt-4 pb-24 sm:px-6 sm:pt-6 lg:px-8 lg:py-8">
          {activeTab === 'library' && (
            <LibraryView
              papers={papers}
              loading={papersLoading}
              currentUserId={user?.emailVerified ? user.uid : null}
              onOpenPaper={handleOpenPaper}
              onOpenProfile={handleOpenProfile}
              onToggleLike={handleToggleLike}
              onToggleShare={handleToggleShare}
              onGoToUpload={handleOpenUploadPicker}
              onReportPaper={setReportingPaper}
            />
          )}

          {activeTab === 'studio' && (
            <PaperWorkspaceView
              user={user?.emailVerified ? user : null}
              currentProfile={currentProfile}
              papers={papers}
              loadingPapers={papersLoading}
              selectedPaper={selectedPaper}
              initialMode="check"
              defaultShowPicker={studioStartInPicker}
              openPaperNonce={openPaperNonce}
              openPickerNonce={openPickerNonce}
              subscription={subscription}
              focusCommentsNonce={focusCommentsNonce}
              onSelectLibraryPaper={(paperId) => {
                setSelectedPaperId(paperId);
                setStudioStartInPicker(false);
              }}
              onPaperCreated={handlePaperCreated}
              onPaperUpdated={handlePaperUpdated}
              onEngagementChanged={handleEngagementChanged}
              onToggleLike={handleToggleLike}
              onOpenProfile={handleOpenProfile}
              onGoToLibrary={() => setActiveTab('library')}
              onGoToBilling={() => setActiveTab('billing')}
              onRequireAuth={() => openAuth('signin')}
              onOpenLegalPage={setLegalPage}
              onReportPaper={setReportingPaper}
            />
          )}

          {activeTab === 'history' && (
            <HistoryAnalyticsView
              user={user?.emailVerified ? user : null}
              papers={papers}
              subscription={subscription}
              onOpenPaper={(paperId) => handleOpenPaper(paperId)}
              onGoToStudio={() => setActiveTab('studio')}
              onGoToLibrary={() => setActiveTab('library')}
              onRequireAuth={() => openAuth('signin')}
            />
          )}

          {activeTab === 'profile' && activeProfileUid && (
            <ProfileView
              profileUserId={activeProfileUid}
              currentUser={user?.emailVerified ? user : null}
              papers={papers}
              onOpenPaper={(paperId) => handleOpenPaper(paperId)}
              onToggleLike={handleToggleLike}
              onToggleShare={handleToggleShare}
              onBackToLibrary={() => setActiveTab('library')}
              onGoToUpload={handleOpenUploadPicker}
              onReportPaper={setReportingPaper}
            />
          )}

          {activeTab === 'billing' && (
            <SubscriptionView
              user={user?.emailVerified ? user : null}
              subscription={subscription}
              dodoStatus={dodoStatus}
              confirmingPayment={confirmingPayment}
              paymentNotice={paymentNotice}
              onPaymentNotice={setPaymentNotice}
              onRequireAuth={() => openAuth('signin')}
            />
          )}

          <footer className="mt-12 border-t border-slate-200 pt-5 text-[11px] text-slate-500 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('library')}
                  className="hover:text-slate-900 hover:underline"
                >
                  Boards
                </button>
                <button
                  type="button"
                  onClick={() => setLegalPage('terms')}
                  className="hover:text-slate-900 hover:underline"
                >
                  Terms
                </button>
                <button
                  type="button"
                  onClick={() => setLegalPage('privacy')}
                  className="hover:text-slate-900 hover:underline"
                >
                  Privacy
                </button>
                <button
                  type="button"
                  onClick={() => setLegalPage('dmca')}
                  className="hover:text-slate-900 hover:underline"
                >
                  Copyright / DMCA
                </button>
                <button
                  type="button"
                  onClick={() => setLegalPage('refunds')}
                  className="hover:text-slate-900 hover:underline"
                >
                  Refunds
                </button>
              </div>
              <span>© 2026 MarkMate</span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">
              {NON_AFFILIATION_DISCLAIMER}
            </p>
          </footer>
        </main>
        </div>
      </div>

      {reportingPaper && (
        <ReportPaperModal
          paper={reportingPaper}
          onClose={() => setReportingPaper(null)}
          onOpenDmcaPage={() => setLegalPage('dmca')}
        />
      )}
    </div>
  );
}
