import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import type {
  CheckLedgerEntry,
  ExamBoard,
  ExaminerAnnotation,
  FolderColor,
  MarkingCriterion,
  MarkingSchemeSource,
  PaperBookmark,
  PaperComment,
  PaperEngagement,
  PaperPage,
  PastPaper,
  ProfileAccentTheme,
  PublicProfile,
  StudyFolder,
  SubscriptionState,
} from '../types';
import {
  makeSafeFolderId,
  sanitizeFolderName,
  validateFolderColor,
} from '../utils/bookmarks';
import { normalizeHandle } from '../utils/profiles';
import {
  FREE_PLAN_MONTHLY_LIMIT,
  FREE_PLAN_PRICE_USD,
  PRO_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_PRICE_USD,
  computeOneMonthBillingCycle,
  isBillingCycleExpired,
  normalizeSubscriptionState,
} from '../utils/quota';
import {
  cfAddPaperComment,
  cfCreatePaper,
  cfCreateStudyFolder,
  cfDeletePaperComment,
  cfDeleteStudyFolder,
  cfEnsureUserProfile,
  cfRemovePaperBookmark,
  cfSaveChecks,
  cfSavePaperBookmark,
  cfSubscribePaperComments,
  cfSubscribePaperLikes,
  cfSubscribePapers,
  cfSubscribePublicProfile,
  cfSubscribeUserBookmarks,
  cfSubscribeUserFolders,
  cfSubscribeUserSubscription,
  cfSwitchToStarter,
  cfTogglePaperLike,
  cfTogglePaperShare,
  cfUpdatePublicProfile,
  detectCloudflareBackend,
  isCloudflareBackendKnownActive,
} from './cloudflareDataService';

function subscribeAuto(
  startCloudflare: () => Unsubscribe,
  startFirestore: () => Unsubscribe
): Unsubscribe {
  if (
    import.meta.env.VITE_BACKEND_MODE === 'cloudflare' ||
    isCloudflareBackendKnownActive()
  ) {
    return startCloudflare();
  }
  let cancelled = false;
  let innerUnsub: Unsubscribe | null = null;
  void detectCloudflareBackend().then((useCf) => {
    if (cancelled) return;
    innerUnsub = useCf ? startCloudflare() : startFirestore();
  });
  return () => {
    cancelled = true;
    innerUnsub?.();
  };
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
}

const PAPER_PAGES_CACHE = new Map<
  string,
  { expiresAt: number; versionKey: string; pages: PaperPage[] }
>();
const PAPER_ENGAGEMENT_CACHE = new Map<
  string,
  { expiresAt: number; engagement: PaperEngagement }
>();
const PAGES_CACHE_TTL_MS = 1000 * 60 * 15;
const ENGAGEMENT_CACHE_TTL_MS = 1000 * 60 * 5;

function isFirestoreQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('Quota limit exceeded') ||
    msg.includes('Free daily read units') ||
    msg.includes('resource-exhausted')
  );
}

function getBillingWindow(startDate: Date = new Date()): {
  start: string;
  end: string;
} {
  return computeOneMonthBillingCycle(startDate);
}

export async function resetExpiredBillingCycleInFirestore(
  uid: string,
  planId: 'pro_20' | 'starter_free',
  previousCycleEnd?: string
): Promise<void> {
  if (await detectCloudflareBackend()) {
    return;
  }
  const path = `users/${uid}`;
  const now = new Date();
  const prevEndMs = previousCycleEnd ? Date.parse(previousCycleEnd) : NaN;
  const startDate =
    Number.isFinite(prevEndMs) && now.getTime() < prevEndMs
      ? new Date(prevEndMs)
      : now;
  const cycle = getBillingWindow(startDate);
  const isPro = planId === 'pro_20';

  try {
    await updateDoc(doc(db, 'users', uid), {
      planName: isPro ? 'MarkMate Pro' : 'Free Tier',
      checksLimit: isPro ? PRO_PLAN_MONTHLY_LIMIT : FREE_PLAN_MONTHLY_LIMIT,
      checksUsed: 0,
      billingCycleStart: cycle.start,
      billingCycleEnd: cycle.end,
      status: 'active',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ensureUserProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  if (await detectCloudflareBackend()) {
    await cfEnsureUserProfile(user);
    return;
  }
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const publicRef = doc(db, 'publicProfiles', user.uid);

  const displayName = (
    user.displayName ||
    user.email?.split('@')[0] ||
    'MarkMate Member'
  ).slice(0, 80);

  try {
    const [snap, publicSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(publicRef),
    ]);

    if (!snap.exists()) {
      const cycle = getBillingWindow();
      const email = (user.email || 'member@markmate.app').slice(0, 160);

      await setDoc(userRef, {
        uid: user.uid,
        email,
        displayName,
        planId: 'starter_free',
        planName: 'Free Tier',
        priceUsdMonthly: FREE_PLAN_PRICE_USD,
        checksLimit: FREE_PLAN_MONTHLY_LIMIT,
        checksUsed: 0,
        billingCycleStart: cycle.start,
        billingCycleEnd: cycle.end,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data();
      const existingPlanId =
        existingData.planId === 'pro_20' ? 'pro_20' : 'starter_free';
      const existingCycleEnd =
        typeof existingData.billingCycleEnd === 'string'
          ? existingData.billingCycleEnd
          : '';
      if (isBillingCycleExpired(existingCycleEnd)) {
        await resetExpiredBillingCycleInFirestore(
          user.uid,
          existingPlanId,
          existingCycleEnd
        );
      }
    }

    if (!publicSnap.exists()) {
      const rawHandleSource =
        user.email?.split('@')[0] || user.displayName || user.uid;
      await setDoc(publicRef, {
        uid: user.uid,
        displayName,
        handle: normalizeHandle(rawHandleSource, user.uid),
        bio: '',
        specialtyBoards: [],
        accentTheme: 'slate',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function subscribeUserSubscription(
  uid: string,
  onChange: (sub: SubscriptionState) => void
): Unsubscribe {
  return subscribeAuto(
    () => cfSubscribeUserSubscription(uid, onChange),
    () => subscribeUserSubscriptionFirestore(uid, onChange)
  );
}

function subscribeUserSubscriptionFirestore(
  uid: string,
  onChange: (sub: SubscriptionState) => void
): Unsubscribe {
  const userRef = doc(db, 'users', uid);
  const ledgerQuery = query(
    collection(db, 'users', uid, 'ledger'),
    orderBy('checkedAt', 'desc')
  );

  let latestProfile: Omit<SubscriptionState, 'ledger'> | null = null;
  let latestLedger: CheckLedgerEntry[] = [];

  const emit = () => {
    if (!latestProfile) return;
    onChange(
      normalizeSubscriptionState({
        ...latestProfile,
        ledger: latestLedger,
      })
    );
  };

  const unsubUser = onSnapshot(
    userRef,
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      const planId = d.planId === 'pro_20' ? 'pro_20' : 'starter_free';
      latestProfile = {
        planId,
        planName: planId === 'pro_20' ? 'MarkMate Pro' : 'Free Tier',
        priceUsdMonthly:
          planId === 'pro_20' ? PRO_PLAN_PRICE_USD : FREE_PLAN_PRICE_USD,
        checksLimit:
          typeof d.checksLimit === 'number' && Number.isFinite(d.checksLimit)
            ? d.checksLimit
            : planId === 'pro_20'
              ? PRO_PLAN_MONTHLY_LIMIT
              : FREE_PLAN_MONTHLY_LIMIT,
        checksUsed: Number(d.checksUsed) || 0,
        billingCycleStart: String(d.billingCycleStart ?? ''),
        billingCycleEnd: String(d.billingCycleEnd ?? ''),
        status: d.status === 'limit_reached' ? 'limit_reached' : 'active',
        dodoSessionId:
          typeof d.dodoSessionId === 'string' ? d.dodoSessionId : undefined,
      };
      emit();
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    }
  );

  const unsubLedger = onSnapshot(
    ledgerQuery,
    (snap) => {
      latestLedger = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: String(d.id ?? docSnap.id),
          paperId: String(d.paperId ?? ''),
          paperTitle: String(d.paperTitle ?? ''),
          board: d.board as ExamBoard,
          paperCode: String(d.paperCode ?? ''),
          pageNumber: Number(d.pageNumber) || 1,
          checkedAt: String(d.checkedAt ?? ''),
          scoreAwarded: Number(d.scoreAwarded) || 0,
          scoreTotal: Number(d.scoreTotal) || 0,
          sourcesCount: Number(d.sourcesCount) || 0,
        };
      });
      emit();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `users/${uid}/ledger`);
    }
  );

  return () => {
    unsubUser();
    unsubLedger();
  };
}

async function fetchPaperPages(
  paperId: string,
  uid: string | null,
  ownerId: string | undefined,
  isCommunityShared: boolean,
  versionKey = 'v0'
): Promise<PaperPage[]> {
  const cached = PAPER_PAGES_CACHE.get(paperId);
  if (cached && cached.versionKey === versionKey && cached.expiresAt > Date.now()) {
    return cached.pages;
  }
  const path = `papers/${paperId}/pages`;
  try {
    const pagesCol = collection(db, 'papers', paperId, 'pages');
    const pagesQuery =
      uid && ownerId === uid
        ? query(pagesCol, where('ownerId', '==', uid), limit(60))
        : isCommunityShared
          ? query(pagesCol, where('isCommunityShared', '==', true), limit(60))
          : query(pagesCol, limit(60));
    const snap = await getDocs(pagesQuery);
    const pages: PaperPage[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        pageNumber: Number(d.pageNumber) || 1,
        originalImageUrl: String(d.originalImageUrl ?? ''),
        annotatedImageUrl:
          typeof d.annotatedImageUrl === 'string'
            ? d.annotatedImageUrl
            : undefined,
        annotations: Array.isArray(d.annotations)
          ? (d.annotations as ExaminerAnnotation[])
          : [],
        criteria: Array.isArray(d.criteria)
          ? (d.criteria as MarkingCriterion[])
          : [],
        pageScoreAwarded:
          typeof d.pageScoreAwarded === 'number'
            ? d.pageScoreAwarded
            : undefined,
        pageScoreTotal:
          typeof d.pageScoreTotal === 'number' ? d.pageScoreTotal : undefined,
        lastCheckedAt:
          typeof d.lastCheckedAt === 'string' ? d.lastCheckedAt : undefined,
      };
    });
    const sorted = pages.sort((a, b) => a.pageNumber - b.pageNumber);
    PAPER_PAGES_CACHE.set(paperId, {
      expiresAt: Date.now() + PAGES_CACHE_TTL_MS,
      versionKey,
      pages: sorted,
    });
    return sorted;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      if (cached) return cached.pages;
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function fetchPaperEngagement(
  paperId: string,
  uid: string | null,
  ownerId: string | undefined,
  isCommunityShared: boolean
): Promise<PaperEngagement> {
  const cached = PAPER_ENGAGEMENT_CACHE.get(paperId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.engagement;
  }
  try {
    const likesCol = collection(db, 'papers', paperId, 'likes');
    const commentsCol = collection(db, 'papers', paperId, 'comments');

    const likesQuery =
      uid && ownerId === uid
        ? query(likesCol, where('paperOwnerId', '==', uid), limit(100))
        : isCommunityShared
          ? query(likesCol, where('isCommunityShared', '==', true), limit(100))
          : null;

    const commentsQuery =
      uid && ownerId === uid
        ? query(commentsCol, where('paperOwnerId', '==', uid), limit(100))
        : isCommunityShared
          ? query(commentsCol, where('isCommunityShared', '==', true), limit(100))
          : null;

    if (!likesQuery || !commentsQuery) {
      return { likeCount: 0, likedByMe: false, commentCount: 0 };
    }

    const [likesSnap, commentsSnap] = await Promise.all([
      getDocs(likesQuery),
      getDocs(commentsQuery),
    ]);

    const likedByMe = Boolean(
      uid && likesSnap.docs.some((docSnap) => docSnap.id === uid)
    );

    const engagement: PaperEngagement = {
      likeCount: likesSnap.size,
      likedByMe,
      commentCount: commentsSnap.size,
    };
    PAPER_ENGAGEMENT_CACHE.set(paperId, {
      expiresAt: Date.now() + ENGAGEMENT_CACHE_TTL_MS,
      engagement,
    });
    return engagement;
  } catch {
    return cached?.engagement ?? { likeCount: 0, likedByMe: false, commentCount: 0 };
  }
}

export function subscribeFirestorePapers(
  uid: string | null,
  onChange: (papers: PastPaper[]) => void
): Unsubscribe {
  return subscribeAuto(
    () => cfSubscribePapers(uid, onChange),
    () => subscribeFirestorePapersInternal(uid, onChange)
  );
}

function subscribeFirestorePapersInternal(
  uid: string | null,
  onChange: (papers: PastPaper[]) => void
): Unsubscribe {
  const sharedQuery = query(
    collection(db, 'papers'),
    where('isCommunityShared', '==', true),
    limit(25)
  );
  const ownedQuery = uid
    ? query(collection(db, 'papers'), where('ownerId', '==', uid), limit(25))
    : null;

  const sharedMap = new Map<string, PastPaper>();
  const ownedMap = new Map<string, PastPaper>();

  const emitMerged = () => {
    const merged = new Map<string, PastPaper>();
    for (const [id, p] of sharedMap) merged.set(id, p);
    for (const [id, p] of ownedMap) merged.set(id, p);
    const list = Array.from(merged.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    onChange(list);
  };

  const hydrateSnap = async (
    docs: Array<{ id: string; data: () => Record<string, unknown> }>,
    targetMap: Map<string, PastPaper>
  ) => {
    targetMap.clear();
    await Promise.all(
      docs.map(async (docSnap) => {
        const d = docSnap.data();
        const docOwnerId =
          typeof d.ownerId === 'string' ? d.ownerId : undefined;
        const docShared = Boolean(d.isCommunityShared);
        const versionKey = `${Number(d.checkCount) || 0}-${String(
          (d.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? ''
        )}`;
        const [pages, engagement] = await Promise.all([
          fetchPaperPages(docSnap.id, uid, docOwnerId, docShared, versionKey),
          fetchPaperEngagement(docSnap.id, uid, docOwnerId, docShared),
        ]);
        const createdAtRaw = d.createdAt as
          | { toDate?: () => Date }
          | string
          | undefined;
        const createdAt =
          createdAtRaw &&
          typeof createdAtRaw === 'object' &&
          typeof createdAtRaw.toDate === 'function'
            ? createdAtRaw.toDate().toISOString()
            : typeof createdAtRaw === 'string'
              ? createdAtRaw
              : new Date().toISOString();

        targetMap.set(docSnap.id, {
          id: docSnap.id,
          ownerId: docOwnerId,
          title: String(d.title ?? 'Untitled Paper'),
          board: d.board as ExamBoard,
          subject: String(d.subject ?? ''),
          paperCode: String(d.paperCode ?? ''),
          session: String(d.session ?? ''),
          level: String(d.level ?? ''),
          sharedBy: String(d.sharedBy ?? 'MarkMate Member'),
          isCommunityShared: docShared,
          createdAt,
          totalMarks: Number(d.totalMarks) || 75,
          pages,
          markSchemeSummary:
            typeof d.markSchemeSummary === 'string'
              ? d.markSchemeSummary
              : undefined,
          markSchemeSources: Array.isArray(d.markSchemeSources)
            ? (d.markSchemeSources as MarkingSchemeSource[])
            : undefined,
          checkCount: Number(d.checkCount) || 0,
          likeCount: engagement.likeCount,
          likedByMe: engagement.likedByMe,
          commentCount: engagement.commentCount,
        });
      })
    );
    emitMerged();
  };

  const unsubShared = onSnapshot(
    sharedQuery,
    (snap) => {
      void hydrateSnap(snap.docs, sharedMap);
    },
    (error) => {
      if (isFirestoreQuotaError(error)) {
        emitMerged();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, 'papers');
    }
  );

  let unsubOwned: Unsubscribe | null = null;
  if (ownedQuery) {
    unsubOwned = onSnapshot(
      ownedQuery,
      (snap) => {
        void hydrateSnap(snap.docs, ownedMap);
      },
      (error) => {
        if (isFirestoreQuotaError(error)) {
          emitMerged();
          return;
        }
        handleFirestoreError(error, OperationType.LIST, 'papers');
      }
    );
  }

  return () => {
    unsubShared();
    if (unsubOwned) unsubOwned();
  };
}

export async function createFirestorePaper(
  uid: string,
  input: {
    title: string;
    board: ExamBoard;
    subject: string;
    paperCode: string;
    session: string;
    level: string;
    sharedBy: string;
    isCommunityShared: boolean;
    totalMarks: number;
    pages: Array<{ originalImageUrl: string }>;
  }
): Promise<PastPaper> {
  if (await detectCloudflareBackend()) {
    return cfCreatePaper(uid, input);
  }
  const paperId = sanitizeId(
    `paper-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  const paperRef = doc(db, 'papers', paperId);

  const boundedPages = input.pages.slice(0, 60);
  const cleanPaper = {
    id: paperId,
    ownerId: uid,
    sharedBy: (input.sharedBy.trim() || 'MarkMate Member').slice(0, 60),
    title: input.title.trim().slice(0, 120),
    board: input.board,
    subject: input.subject.trim().slice(0, 60),
    paperCode: input.paperCode.trim().slice(0, 24),
    session: input.session.trim().slice(0, 40),
    level: input.level.trim().slice(0, 30),
    isCommunityShared: Boolean(input.isCommunityShared),
    totalMarks: Math.max(1, Math.min(300, Math.round(input.totalMarks))),
    pageCount: boundedPages.length,
    checkCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(paperRef, cleanPaper);

    const CHUNK_SIZE = 8;
    for (let start = 0; start < boundedPages.length; start += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = boundedPages.slice(start, start + CHUNK_SIZE);
      slice.forEach((p, offset) => {
        const pageNum = start + offset + 1;
        const pageRef = doc(db, 'papers', paperId, 'pages', String(pageNum));
        batch.set(pageRef, {
          pageNumber: pageNum,
          paperId,
          ownerId: uid,
          isCommunityShared: Boolean(input.isCommunityShared),
          originalImageUrl: p.originalImageUrl.slice(0, 850000),
          annotations: [],
          criteria: [],
        });
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `papers/${paperId}`);
  }

  return {
    id: paperId,
    ownerId: uid,
    title: cleanPaper.title,
    board: cleanPaper.board,
    subject: cleanPaper.subject,
    paperCode: cleanPaper.paperCode,
    session: cleanPaper.session,
    level: cleanPaper.level,
    sharedBy: cleanPaper.sharedBy,
    isCommunityShared: cleanPaper.isCommunityShared,
    createdAt: new Date().toISOString(),
    totalMarks: cleanPaper.totalMarks,
    pages: boundedPages.map((p, idx) => ({
      pageNumber: idx + 1,
      originalImageUrl: p.originalImageUrl,
      annotations: [],
      criteria: [],
    })),
    checkCount: 0,
  };
}

export async function toggleFirestorePaperShare(
  paper: PastPaper,
  nextShared: boolean
): Promise<void> {
  if (await detectCloudflareBackend()) {
    await cfTogglePaperShare(paper.id, nextShared);
    return;
  }
  const path = `papers/${paper.id}`;
  try {
    const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [
      {
        ref: doc(db, 'papers', paper.id),
        data: {
          isCommunityShared: nextShared,
          updatedAt: serverTimestamp(),
        },
      },
    ];

    for (const page of paper.pages) {
      ops.push({
        ref: doc(db, 'papers', paper.id, 'pages', String(page.pageNumber)),
        data: { isCommunityShared: nextShared },
      });
    }

    if (paper.ownerId) {
      const [likesSnap, commentsSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'papers', paper.id, 'likes'),
            where('paperOwnerId', '==', paper.ownerId)
          )
        ),
        getDocs(
          query(
            collection(db, 'papers', paper.id, 'comments'),
            where('paperOwnerId', '==', paper.ownerId)
          )
        ),
      ]);
      likesSnap.forEach((likeDoc) => {
        ops.push({ ref: likeDoc.ref, data: { isCommunityShared: nextShared } });
      });
      commentsSnap.forEach((commentDoc) => {
        ops.push({ ref: commentDoc.ref, data: { isCommunityShared: nextShared } });
      });
    }

    const OP_CHUNK = 250;
    for (let i = 0; i < ops.length; i += OP_CHUNK) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + OP_CHUNK)) {
        batch.update(op.ref, op.data);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function resolveDataUrlForFork(url: string): Promise<string> {
  if (url.startsWith('data:image/')) return url;
  if (!url.startsWith('/api/storage/pages/')) return url;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return url;
    const blob = await resp.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : url);
      reader.onerror = () => resolve(url);
      reader.readAsDataURL(blob);
    });
  } catch {
    return url;
  }
}

async function forkForeignPaperInCloudflare(
  uid: string,
  displayName: string,
  paper: PastPaper
): Promise<PastPaper> {
  const copiedPages = await Promise.all(
    paper.pages.slice(0, 60).map(async (p) => ({
      originalImageUrl: await resolveDataUrlForFork(p.originalImageUrl),
    }))
  );
  const nextTitle = paper.title.endsWith('(Annotated)')
    ? paper.title
    : `${paper.title} (Annotated)`;
  return cfCreatePaper(uid, {
    title: nextTitle.slice(0, 120),
    board: paper.board,
    subject: paper.subject,
    paperCode: paper.paperCode,
    session: paper.session,
    level: paper.level,
    sharedBy: (displayName || 'MarkMate Member').slice(0, 60),
    isCommunityShared: false,
    totalMarks: paper.totalMarks,
    pages: copiedPages,
  });
}

export async function saveExaminerCheckToFirestore(params: {
  uid: string;
  displayName: string;
  subscription: SubscriptionState;
  paper: PastPaper;
  pageNumber: number;
  annotatedImageUrl: string;
  annotations: ExaminerAnnotation[];
  criteria: MarkingCriterion[];
  pageScoreAwarded: number;
  pageScoreTotal: number;
  markSchemeSummary: string;
  markSchemeSources: MarkingSchemeSource[];
  chargePages?: number;
  reservationId?: string;
}): Promise<PastPaper> {
  if (await detectCloudflareBackend()) {
    const targetPaper =
      params.paper.ownerId === params.uid
        ? params.paper
        : await forkForeignPaperInCloudflare(params.uid, params.displayName, params.paper);
    const res = await cfSaveChecks({
      paper: targetPaper,
      markSchemeSummary: params.markSchemeSummary,
      markSchemeSources: params.markSchemeSources,
      pages: [
        {
          pageNumber: params.pageNumber,
          annotatedImageUrl: params.annotatedImageUrl,
          annotations: params.annotations,
          criteria: params.criteria,
          pageScoreAwarded: params.pageScoreAwarded,
          pageScoreTotal: params.pageScoreTotal,
          reservationId: params.reservationId,
        },
      ],
    });
    return res.updatedPaper;
  }
  const { uid, subscription, paper, pageNumber } = params;
  const chargePages = Math.max(0, Math.round(params.chargePages ?? 0));
  const checkedAt = new Date().toISOString();
  const entryId = sanitizeId(
    `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  const nextUsed = subscription.checksUsed + chargePages;
  const nextStatus =
    subscription.checksLimit > 0 && nextUsed >= subscription.checksLimit
      ? 'limit_reached'
      : 'active';
  const safeTotal = Math.max(0, Math.round(params.pageScoreTotal));
  const safeAwarded = Math.min(
    safeTotal,
    Math.max(0, Math.round(params.pageScoreAwarded))
  );

  const isOwnedPaper = paper.ownerId === uid;
  let targetPaperId = paper.id;

  try {
    const metaBatch = writeBatch(db);

    if (isOwnedPaper) {
      metaBatch.update(doc(db, 'papers', paper.id), {
        checkCount: paper.checkCount + 1,
        markSchemeSummary: params.markSchemeSummary.slice(0, 4000),
        markSchemeSources: params.markSchemeSources.slice(0, 10),
        updatedAt: serverTimestamp(),
      });
    } else {
      targetPaperId = sanitizeId(
        `paper-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      );
      metaBatch.set(doc(db, 'papers', targetPaperId), {
        id: targetPaperId,
        ownerId: uid,
        sharedBy: (params.displayName || 'MarkMate Member').slice(0, 60),
        title: `${paper.title} (Annotated)`.slice(0, 120),
        board: paper.board,
        subject: paper.subject.slice(0, 60),
        paperCode: paper.paperCode.slice(0, 24),
        session: paper.session.slice(0, 40),
        level: paper.level.slice(0, 30),
        isCommunityShared: false,
        totalMarks: Math.max(1, Math.min(300, Math.round(paper.totalMarks))),
        pageCount: Math.max(1, Math.min(60, paper.pages.length)),
        checkCount: 0,
        markSchemeSummary: params.markSchemeSummary.slice(0, 4000),
        markSchemeSources: params.markSchemeSources.slice(0, 10),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (chargePages > 0) {
      metaBatch.update(doc(db, 'users', uid), {
        checksUsed: nextUsed,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }

    metaBatch.set(doc(db, 'users', uid, 'ledger', entryId), {
      id: entryId,
      userId: uid,
      paperId: targetPaperId,
      paperTitle: paper.title.slice(0, 140),
      board: paper.board,
      paperCode: paper.paperCode.slice(0, 24),
      pageNumber,
      checkedAt: checkedAt.slice(0, 40),
      scoreAwarded: safeAwarded,
      scoreTotal: safeTotal,
      sourcesCount: Math.min(50, params.markSchemeSources.length),
    });

    await metaBatch.commit();

    if (isOwnedPaper) {
      await updateDoc(
        doc(db, 'papers', paper.id, 'pages', String(pageNumber)),
        {
          annotations: params.annotations.slice(0, 30),
          criteria: params.criteria.slice(0, 20),
          pageScoreAwarded: safeAwarded,
          pageScoreTotal: safeTotal,
          lastCheckedAt: checkedAt.slice(0, 40),
          annotatedImageUrl: params.annotatedImageUrl.slice(0, 850000),
        }
      );
    } else {
      const CHUNK_SIZE = 8;
      const boundedPages = paper.pages.slice(0, 60);
      for (let start = 0; start < boundedPages.length; start += CHUNK_SIZE) {
        const pageBatch = writeBatch(db);
        const slice = boundedPages.slice(start, start + CHUNK_SIZE);
        for (const p of slice) {
          const isChecked = p.pageNumber === pageNumber;
          pageBatch.set(
            doc(db, 'papers', targetPaperId, 'pages', String(p.pageNumber)),
            {
              pageNumber: p.pageNumber,
              paperId: targetPaperId,
              ownerId: uid,
              isCommunityShared: false,
              originalImageUrl: p.originalImageUrl.slice(0, 850000),
              ...(isChecked
                ? {
                    annotatedImageUrl: params.annotatedImageUrl.slice(0, 850000),
                    annotations: params.annotations.slice(0, 30),
                    criteria: params.criteria.slice(0, 20),
                    pageScoreAwarded: safeAwarded,
                    pageScoreTotal: safeTotal,
                    lastCheckedAt: checkedAt.slice(0, 40),
                  }
                : {
                    annotations: p.annotations.slice(0, 30),
                    criteria: p.criteria.slice(0, 20),
                  }),
            }
          );
        }
        await pageBatch.commit();
      }
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `users/${uid}/ledger/${entryId}`
    );
  }

  return {
    ...paper,
    id: targetPaperId,
    ownerId: uid,
    title: isOwnedPaper ? paper.title : `${paper.title} (Annotated)`.slice(0, 120),
    isCommunityShared: isOwnedPaper ? paper.isCommunityShared : false,
    checkCount: isOwnedPaper ? paper.checkCount + 1 : 1,
    markSchemeSummary: params.markSchemeSummary,
    markSchemeSources: params.markSchemeSources,
    pages: paper.pages.map((p) =>
      p.pageNumber === pageNumber
        ? {
            ...p,
            annotatedImageUrl: params.annotatedImageUrl,
            annotations: params.annotations,
            criteria: params.criteria,
            pageScoreAwarded: safeAwarded,
            pageScoreTotal: safeTotal,
            lastCheckedAt: checkedAt,
          }
        : p
    ),
  };
}

export async function saveFullPaperExaminerCheckToFirestore(params: {
  uid: string;
  displayName: string;
  subscription: SubscriptionState;
  paper: PastPaper;
  checkedPages: Array<{
    pageNumber: number;
    annotatedImageUrl: string;
    annotations: ExaminerAnnotation[];
    criteria: MarkingCriterion[];
    pageScoreAwarded: number;
    pageScoreTotal: number;
    reservationId?: string;
  }>;
  markSchemeSummary: string;
  markSchemeSources: MarkingSchemeSource[];
  chargePages?: number;
}): Promise<PastPaper> {
  if (await detectCloudflareBackend()) {
    const targetPaper =
      params.paper.ownerId === params.uid
        ? params.paper
        : await forkForeignPaperInCloudflare(params.uid, params.displayName, params.paper);
    const res = await cfSaveChecks({
      paper: targetPaper,
      markSchemeSummary: params.markSchemeSummary,
      markSchemeSources: params.markSchemeSources,
      pages: params.checkedPages,
    });
    return res.updatedPaper;
  }
  const { uid, subscription, paper } = params;
  const chargePages = Math.max(0, Math.round(params.chargePages ?? 0));
  const checkedAt = new Date().toISOString();
  const entryId = sanitizeId(
    `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  const nextUsed = subscription.checksUsed + chargePages;
  const nextStatus =
    subscription.checksLimit > 0 && nextUsed >= subscription.checksLimit
      ? 'limit_reached'
      : 'active';

  const resultMap = new Map(
    params.checkedPages.map((p) => {
      const safeTotal = Math.max(0, Math.round(p.pageScoreTotal));
      const safeAwarded = Math.min(
        safeTotal,
        Math.max(0, Math.round(p.pageScoreAwarded))
      );
      return [
        p.pageNumber,
        {
          ...p,
          pageScoreAwarded: safeAwarded,
          pageScoreTotal: safeTotal,
        },
      ] as const;
    })
  );

  let paperAwarded = 0;
  let paperTotal = 0;
  for (const res of resultMap.values()) {
    paperAwarded += res.pageScoreAwarded;
    paperTotal += res.pageScoreTotal;
  }

  const isOwnedPaper = paper.ownerId === uid;
  let targetPaperId = paper.id;
  const boundedPages = paper.pages.slice(0, 60);

  try {
    const metaBatch = writeBatch(db);

    if (isOwnedPaper) {
      metaBatch.update(doc(db, 'papers', paper.id), {
        checkCount: paper.checkCount + 1,
        markSchemeSummary: params.markSchemeSummary.slice(0, 4000),
        markSchemeSources: params.markSchemeSources.slice(0, 10),
        updatedAt: serverTimestamp(),
      });
    } else {
      targetPaperId = sanitizeId(
        `paper-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      );
      metaBatch.set(doc(db, 'papers', targetPaperId), {
        id: targetPaperId,
        ownerId: uid,
        sharedBy: (params.displayName || 'MarkMate Member').slice(0, 60),
        title: `${paper.title} (Annotated)`.slice(0, 120),
        board: paper.board,
        subject: paper.subject.slice(0, 60),
        paperCode: paper.paperCode.slice(0, 24),
        session: paper.session.slice(0, 40),
        level: paper.level.slice(0, 30),
        isCommunityShared: false,
        totalMarks: Math.max(1, Math.min(300, Math.round(paper.totalMarks))),
        pageCount: Math.max(1, Math.min(60, boundedPages.length)),
        checkCount: 0,
        markSchemeSummary: params.markSchemeSummary.slice(0, 4000),
        markSchemeSources: params.markSchemeSources.slice(0, 10),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (chargePages > 0) {
      metaBatch.update(doc(db, 'users', uid), {
        checksUsed: nextUsed,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }

    metaBatch.set(doc(db, 'users', uid, 'ledger', entryId), {
      id: entryId,
      userId: uid,
      paperId: targetPaperId,
      paperTitle: paper.title.slice(0, 140),
      board: paper.board,
      paperCode: paper.paperCode.slice(0, 24),
      pageNumber: Math.max(1, Math.min(60, boundedPages.length)),
      checkedAt: checkedAt.slice(0, 40),
      scoreAwarded: paperAwarded,
      scoreTotal: paperTotal,
      sourcesCount: Math.min(50, params.markSchemeSources.length),
    });

    await metaBatch.commit();

    const CHUNK_SIZE = 8;
    for (let start = 0; start < boundedPages.length; start += CHUNK_SIZE) {
      const pageBatch = writeBatch(db);
      const slice = boundedPages.slice(start, start + CHUNK_SIZE);
      for (const p of slice) {
        const checked = resultMap.get(p.pageNumber);
        const pageRef = doc(
          db,
          'papers',
          targetPaperId,
          'pages',
          String(p.pageNumber)
        );

        if (isOwnedPaper) {
          if (!checked) continue;
          pageBatch.update(pageRef, {
            annotations: checked.annotations.slice(0, 30),
            criteria: checked.criteria.slice(0, 20),
            pageScoreAwarded: checked.pageScoreAwarded,
            pageScoreTotal: checked.pageScoreTotal,
            lastCheckedAt: checkedAt.slice(0, 40),
            annotatedImageUrl: checked.annotatedImageUrl.slice(0, 850000),
          });
        } else {
          pageBatch.set(pageRef, {
            pageNumber: p.pageNumber,
            paperId: targetPaperId,
            ownerId: uid,
            isCommunityShared: false,
            originalImageUrl: p.originalImageUrl.slice(0, 850000),
            ...(checked
              ? {
                  annotatedImageUrl: checked.annotatedImageUrl.slice(0, 850000),
                  annotations: checked.annotations.slice(0, 30),
                  criteria: checked.criteria.slice(0, 20),
                  pageScoreAwarded: checked.pageScoreAwarded,
                  pageScoreTotal: checked.pageScoreTotal,
                  lastCheckedAt: checkedAt.slice(0, 40),
                }
              : {
                  annotations: p.annotations.slice(0, 30),
                  criteria: p.criteria.slice(0, 20),
                }),
          });
        }
      }
      await pageBatch.commit();
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `users/${uid}/ledger/${entryId}`
    );
  }

  return {
    ...paper,
    id: targetPaperId,
    ownerId: uid,
    title: isOwnedPaper ? paper.title : `${paper.title} (Annotated)`.slice(0, 120),
    isCommunityShared: isOwnedPaper ? paper.isCommunityShared : false,
    checkCount: isOwnedPaper ? paper.checkCount + 1 : 1,
    markSchemeSummary: params.markSchemeSummary,
    markSchemeSources: params.markSchemeSources,
    pages: boundedPages.map((p) => {
      const checked = resultMap.get(p.pageNumber);
      return checked
        ? {
            ...p,
            annotatedImageUrl: checked.annotatedImageUrl,
            annotations: checked.annotations,
            criteria: checked.criteria,
            pageScoreAwarded: checked.pageScoreAwarded,
            pageScoreTotal: checked.pageScoreTotal,
            lastCheckedAt: checkedAt,
          }
        : p;
    }),
  };
}

export async function activateProPlanInFirestore(
  uid: string,
  _checksUsed: number,
  dodoSessionId: string
): Promise<void> {
  if (await detectCloudflareBackend()) {
    // Pro plan activation is already persisted server-side in D1 during Dodo confirm/reconcile/webhook.
    return;
  }
  const path = `users/${uid}`;
  const cycle = getBillingWindow(new Date());
  try {
    await updateDoc(doc(db, 'users', uid), {
      planId: 'pro_20',
      planName: 'MarkMate Pro',
      priceUsdMonthly: PRO_PLAN_PRICE_USD,
      checksLimit: PRO_PLAN_MONTHLY_LIMIT,
      checksUsed: 0,
      billingCycleStart: cycle.start,
      billingCycleEnd: cycle.end,
      status: 'active',
      dodoSessionId: sanitizeId(dodoSessionId),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function switchToStarterInFirestore(
  uid: string,
  _checksUsed?: number
): Promise<void> {
  if (await detectCloudflareBackend()) {
    await cfSwitchToStarter();
    return;
  }
  const path = `users/${uid}`;
  const cycle = getBillingWindow(new Date());
  try {
    await updateDoc(doc(db, 'users', uid), {
      planId: 'starter_free',
      planName: 'Free Tier',
      priceUsdMonthly: FREE_PLAN_PRICE_USD,
      checksLimit: FREE_PLAN_MONTHLY_LIMIT,
      checksUsed: 0,
      billingCycleStart: cycle.start,
      billingCycleEnd: cycle.end,
      status: 'active',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function toIsoString(raw: unknown): string {
  if (
    raw &&
    typeof raw === 'object' &&
    'toDate' in raw &&
    typeof (raw as { toDate?: () => Date }).toDate === 'function'
  ) {
    return (raw as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof raw === 'string') return raw;
  return new Date().toISOString();
}

export function subscribePublicProfile(
  uid: string,
  onChange: (profile: PublicProfile | null) => void
): Unsubscribe {
  return subscribeAuto(
    () => cfSubscribePublicProfile(uid, onChange),
    () => subscribePublicProfileFirestore(uid, onChange)
  );
}

function subscribePublicProfileFirestore(
  uid: string,
  onChange: (profile: PublicProfile | null) => void
): Unsubscribe {
  const profileRef = doc(db, 'publicProfiles', uid);
  return onSnapshot(
    profileRef,
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      const d = snap.data();
      onChange({
        uid: String(d.uid ?? uid),
        displayName: String(d.displayName ?? 'MarkMate Member'),
        handle: String(d.handle ?? normalizeHandle(uid, uid)),
        bio: String(d.bio ?? ''),
        specialtyBoards: Array.isArray(d.specialtyBoards)
          ? (d.specialtyBoards as ExamBoard[])
          : [],
        accentTheme:
          d.accentTheme === 'blue' ||
          d.accentTheme === 'emerald' ||
          d.accentTheme === 'amber'
            ? d.accentTheme
            : 'slate',
        createdAt: toIsoString(d.createdAt),
        updatedAt: toIsoString(d.updatedAt),
      });
    },
    (error) => {
      if (isFirestoreQuotaError(error)) {
        onChange(null);
        return;
      }
      handleFirestoreError(error, OperationType.GET, `publicProfiles/${uid}`);
    }
  );
}

export async function updatePublicProfile(
  uid: string,
  input: {
    displayName: string;
    handle: string;
    bio: string;
    specialtyBoards: ExamBoard[];
    accentTheme: ProfileAccentTheme;
  }
): Promise<void> {
  if (await detectCloudflareBackend()) {
    await cfUpdatePublicProfile(uid, input);
    return;
  }
  const path = `publicProfiles/${uid}`;
  const ref = doc(db, 'publicProfiles', uid);
  const cleanDisplayName = (input.displayName.trim() || 'MarkMate Member').slice(
    0,
    80
  );
  const cleanHandle = normalizeHandle(input.handle, uid);
  const cleanBio = input.bio.trim().slice(0, 300);
  const cleanBoards = input.specialtyBoards.slice(0, 6);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName: cleanDisplayName,
        handle: cleanHandle,
        bio: cleanBio,
        specialtyBoards: cleanBoards,
        accentTheme: input.accentTheme,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: cleanDisplayName,
        handle: cleanHandle,
        bio: cleanBio,
        specialtyBoards: cleanBoards,
        accentTheme: input.accentTheme,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribePaperLikes(
  paper: PastPaper,
  currentUid: string | null,
  onChange: (summary: { likeCount: number; likedByMe: boolean }) => void
): Unsubscribe {
  return subscribeAuto(
    () => cfSubscribePaperLikes(paper.id, onChange),
    () => subscribePaperLikesFirestore(paper, currentUid, onChange)
  );
}

function subscribePaperLikesFirestore(
  paper: PastPaper,
  currentUid: string | null,
  onChange: (summary: { likeCount: number; likedByMe: boolean }) => void
): Unsubscribe {
  const likesCol = collection(db, 'papers', paper.id, 'likes');
  const q =
    currentUid && paper.ownerId === currentUid
      ? query(likesCol, where('paperOwnerId', '==', currentUid))
      : paper.isCommunityShared
        ? query(likesCol, where('isCommunityShared', '==', true))
        : null;

  if (!q) {
    onChange({ likeCount: 0, likedByMe: false });
    return () => {};
  }

  return onSnapshot(
    q,
    (snap) => {
      onChange({
        likeCount: snap.size,
        likedByMe: Boolean(
          currentUid && snap.docs.some((docSnap) => docSnap.id === currentUid)
        ),
      });
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `papers/${paper.id}/likes`
      );
    }
  );
}

export async function togglePaperLike(
  uid: string,
  paper: PastPaper,
  currentlyLiked: boolean
): Promise<boolean> {
  if (await detectCloudflareBackend()) {
    return cfTogglePaperLike(paper.id);
  }
  const path = `papers/${paper.id}/likes/${uid}`;
  const likeRef = doc(db, 'papers', paper.id, 'likes', uid);

  try {
    if (currentlyLiked) {
      await deleteDoc(likeRef);
      return false;
    }

    await setDoc(likeRef, {
      userId: uid,
      paperId: paper.id,
      paperOwnerId: paper.ownerId ?? uid,
      isCommunityShared: paper.isCommunityShared,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribePaperComments(
  paper: PastPaper,
  currentUid: string | null,
  onChange: (comments: PaperComment[]) => void
): Unsubscribe {
  return subscribeAuto(
    () => cfSubscribePaperComments(paper.id, onChange),
    () => subscribePaperCommentsFirestore(paper, currentUid, onChange)
  );
}

function subscribePaperCommentsFirestore(
  paper: PastPaper,
  currentUid: string | null,
  onChange: (comments: PaperComment[]) => void
): Unsubscribe {
  const commentsCol = collection(db, 'papers', paper.id, 'comments');
  const q =
    currentUid && paper.ownerId === currentUid
      ? query(commentsCol, where('paperOwnerId', '==', currentUid))
      : paper.isCommunityShared
        ? query(commentsCol, where('isCommunityShared', '==', true))
        : null;

  if (!q) {
    onChange([]);
    return () => {};
  }

  return onSnapshot(
    q,
    (snap) => {
      const list: PaperComment[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: String(d.id ?? docSnap.id),
          paperId: String(d.paperId ?? paper.id),
          paperOwnerId: String(d.paperOwnerId ?? ''),
          isCommunityShared: Boolean(d.isCommunityShared),
          authorId: String(d.authorId ?? ''),
          authorName: String(d.authorName ?? 'MarkMate Member'),
          authorHandle: String(d.authorHandle ?? 'member'),
          text: String(d.text ?? ''),
          createdAt: toIsoString(d.createdAt),
        };
      });
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onChange(list);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `papers/${paper.id}/comments`
      );
    }
  );
}

export async function addPaperComment(
  user: User,
  profile: PublicProfile | null,
  paper: PastPaper,
  rawText: string
): Promise<void> {
  const cleanText = rawText.trim().slice(0, 1000);
  if (!cleanText) return;

  if (await detectCloudflareBackend()) {
    const authorName = (
      profile?.displayName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'MarkMate Member'
    ).slice(0, 80);
    const authorHandle = normalizeHandle(
      profile?.handle || user.email?.split('@')[0] || authorName,
      user.uid
    );
    await cfAddPaperComment(paper.id, {
      text: cleanText,
      authorName,
      authorHandle,
    });
    return;
  }

  const commentId = sanitizeId(
    `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  const path = `papers/${paper.id}/comments/${commentId}`;
  const authorName = (
    profile?.displayName ||
    user.displayName ||
    user.email?.split('@')[0] ||
    'MarkMate Member'
  ).slice(0, 80);
  const authorHandle = normalizeHandle(
    profile?.handle || user.email?.split('@')[0] || authorName,
    user.uid
  );

  try {
    await setDoc(doc(db, 'papers', paper.id, 'comments', commentId), {
      id: commentId,
      paperId: paper.id,
      paperOwnerId: paper.ownerId ?? user.uid,
      isCommunityShared: paper.isCommunityShared,
      authorId: user.uid,
      authorName,
      authorHandle,
      text: cleanText,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePaperComment(
  paperId: string,
  commentId: string
): Promise<void> {
  if (await detectCloudflareBackend()) {
    await cfDeletePaperComment(paperId, commentId);
    return;
  }
  const path = `papers/${paperId}/comments/${commentId}`;
  try {
    await deleteDoc(doc(db, 'papers', paperId, 'comments', commentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserFolders(
  uid: string,
  onNext: (folders: StudyFolder[]) => void
): Unsubscribe {
  return subscribeAuto(
    () => cfSubscribeUserFolders(onNext),
    () => subscribeUserFoldersFirestore(uid, onNext)
  );
}

function subscribeUserFoldersFirestore(
  uid: string,
  onNext: (folders: StudyFolder[]) => void
): Unsubscribe {
  const path = `users/${uid}/folders`;
  const q = query(
    collection(db, 'users', uid, 'folders'),
    where('userId', '==', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: StudyFolder[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        rows.push({
          id: String(d.id ?? docSnap.id),
          userId: String(d.userId ?? uid),
          name: sanitizeFolderName(String(d.name ?? 'Folder')),
          color: validateFolderColor(d.color),
          createdAt: toIsoString(d.createdAt),
          updatedAt: toIsoString(d.updatedAt),
        });
      }
      rows.sort((a, b) => a.name.localeCompare(b.name));
      onNext(rows);
    },
    (error) => {
      console.error('Folders subscription failed:', path, error);
    }
  );
}

export function subscribeUserBookmarks(
  uid: string,
  onNext: (bookmarks: PaperBookmark[]) => void
): Unsubscribe {
  return subscribeAuto(
    () => cfSubscribeUserBookmarks(onNext),
    () => subscribeUserBookmarksFirestore(uid, onNext)
  );
}

function subscribeUserBookmarksFirestore(
  uid: string,
  onNext: (bookmarks: PaperBookmark[]) => void
): Unsubscribe {
  const path = `users/${uid}/bookmarks`;
  const q = query(
    collection(db, 'users', uid, 'bookmarks'),
    where('userId', '==', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: PaperBookmark[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        rows.push({
          paperId: String(d.paperId ?? docSnap.id),
          userId: String(d.userId ?? uid),
          folderId: typeof d.folderId === 'string' && d.folderId ? d.folderId : undefined,
          paperTitle: String(d.paperTitle ?? 'Past Paper'),
          board: d.board as ExamBoard,
          paperCode: String(d.paperCode ?? ''),
          createdAt: toIsoString(d.createdAt),
          updatedAt: toIsoString(d.updatedAt),
        });
      }
      rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onNext(rows);
    },
    (error) => {
      console.error('Bookmarks subscription failed:', path, error);
    }
  );
}

export async function createStudyFolder(
  uid: string,
  rawName: string,
  color: FolderColor
): Promise<StudyFolder> {
  const name = sanitizeFolderName(rawName);
  if (!name) {
    throw new Error('Folder name cannot be empty.');
  }
  if (await detectCloudflareBackend()) {
    return cfCreateStudyFolder(name, validateFolderColor(color));
  }
  const folderId = sanitizeId(makeSafeFolderId(name));
  const path = `users/${uid}/folders/${folderId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'folders', folderId), {
      id: folderId,
      userId: uid,
      name,
      color: validateFolderColor(color),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const nowIso = new Date().toISOString();
    return {
      id: folderId,
      userId: uid,
      name,
      color: validateFolderColor(color),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteStudyFolder(
  uid: string,
  folderId: string,
  bookmarksInFolder: PaperBookmark[]
): Promise<void> {
  if (await detectCloudflareBackend()) {
    await cfDeleteStudyFolder(folderId);
    return;
  }
  const path = `users/${uid}/folders/${folderId}`;
  try {
    const batch = writeBatch(db);
    for (const bm of bookmarksInFolder) {
      batch.update(doc(db, 'users', uid, 'bookmarks', bm.paperId), {
        folderId: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.delete(doc(db, 'users', uid, 'folders', folderId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePaperBookmark(
  uid: string,
  paper: PastPaper,
  folderId?: string,
  alreadyBookmarked = false
): Promise<void> {
  if (await detectCloudflareBackend()) {
    await cfSavePaperBookmark(paper, folderId);
    return;
  }
  const path = `users/${uid}/bookmarks/${paper.id}`;
  const cleanTitle = paper.title.trim().slice(0, 140) || 'Past Paper';
  const cleanCode = paper.paperCode.trim().slice(0, 24) || 'PAPER';
  try {
    if (alreadyBookmarked) {
      const payload: Record<string, unknown> = {
        paperTitle: cleanTitle,
        updatedAt: serverTimestamp(),
        folderId: folderId ? sanitizeId(folderId) : deleteField(),
      };
      await updateDoc(doc(db, 'users', uid, 'bookmarks', paper.id), payload);
      return;
    }

    const data: Record<string, unknown> = {
      paperId: paper.id,
      userId: uid,
      paperTitle: cleanTitle,
      board: paper.board,
      paperCode: cleanCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (folderId) {
      data.folderId = sanitizeId(folderId);
    }
    await setDoc(doc(db, 'users', uid, 'bookmarks', paper.id), data);
  } catch (error) {
    handleFirestoreError(
      error,
      alreadyBookmarked ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function removePaperBookmark(
  uid: string,
  paperId: string
): Promise<void> {
  if (await detectCloudflareBackend()) {
    await cfRemovePaperBookmark(paperId);
    return;
  }
  const path = `users/${uid}/bookmarks/${paperId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', paperId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
