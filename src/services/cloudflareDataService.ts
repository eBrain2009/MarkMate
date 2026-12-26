import type { User } from 'firebase/auth';
import { auth } from '../firebase';
import { getStoredReferral } from '../utils/referral';
import type {
  ExamBoard,
  ExaminerAnnotation,
  FolderColor,
  MarkingCriterion,
  MarkingSchemeSource,
  PaperBookmark,
  PaperComment,
  PaperPage,
  PastPaper,
  ProfileAccentTheme,
  PublicProfile,
  StudyFolder,
  SubscriptionState,
} from '../types';
import { normalizeSubscriptionState } from '../utils/quota';

type Listener = () => void;
const topicListeners = new Map<string, Set<Listener>>();

function onTopic(topic: string, fn: Listener): () => void {
  let set = topicListeners.get(topic);
  if (!set) {
    set = new Set();
    topicListeners.set(topic, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
    if (set && set.size === 0) topicListeners.delete(topic);
  };
}

function emitTopic(topic: string): void {
  const set = topicListeners.get(topic);
  if (!set) return;
  for (const fn of set) {
    try {
      fn();
    } catch {
      // keep sibling listeners running
    }
  }
}

let backendDetectionPromise: Promise<boolean> | null = null;
let cachedIsCloudflare: boolean | null = null;

export function isCloudflareBackendKnownActive(): boolean {
  return cachedIsCloudflare === true;
}

export async function detectCloudflareBackend(): Promise<boolean> {
  if (import.meta.env.VITE_BACKEND_MODE === 'cloudflare') {
    cachedIsCloudflare = true;
    return true;
  }
  if (cachedIsCloudflare !== null) return cachedIsCloudflare;
  if (!backendDetectionPromise) {
    backendDetectionPromise = fetch('/api/storage/status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) return false;
        const data = (await res.json()) as { d1Configured?: boolean };
        return Boolean(data.d1Configured);
      })
      .catch(() => false)
      .then((active) => {
        cachedIsCloudflare = active;
        return active;
      });
  }
  return backendDetectionPromise;
}

async function getAuthHeaders(includeJson = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      const token = await currentUser.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {
      // guest/unauthenticated fallback
    }
  }
  return headers;
}

async function apiJson<T>(
  url: string,
  init: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers = await getAuthHeaders(init.body !== undefined);
  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) msg = data.error;
    } catch {
      // ignore parse failure
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

function mapApiPaperToPastPaper(
  raw: Record<string, unknown>,
  pages: PaperPage[] = []
): PastPaper {
  const pageCount = Math.max(1, Number(raw.pageCount) || pages.length || 1);
  const paperId = String(raw.id ?? '');
  const resolvedPages: PaperPage[] =
    pages.length > 0
      ? pages
      : Array.from({ length: pageCount }, (_, i) => ({
          pageNumber: i + 1,
          originalImageUrl:
            i === 0 && typeof raw.coverUrl === 'string' && raw.coverUrl
              ? raw.coverUrl
              : `/api/storage/pages/${encodeURIComponent(paperId)}/${i + 1}?variant=original`,
          annotations: [],
          criteria: [],
        }));

  return {
    id: paperId,
    ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : undefined,
    title: String(raw.title ?? 'Past Paper'),
    board: (String(raw.board ?? 'Cambridge CAIE') as ExamBoard),
    subject: String(raw.subject ?? 'General'),
    paperCode: String(raw.paperCode ?? 'PAPER'),
    session: String(raw.session ?? '2025'),
    level: String(raw.level ?? 'A-Level'),
    sharedBy: String(raw.sharedBy ?? 'MarkMate Member'),
    isCommunityShared: Boolean(raw.isCommunityShared),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    totalMarks: Number(raw.totalMarks) || 75,
    checkCount: Number(raw.checkCount) || 0,
    likeCount: Number(raw.likeCount) || 0,
    commentCount: Number(raw.commentCount) || 0,
    markSchemeSummary:
      typeof raw.markSchemeSummary === 'string' ? raw.markSchemeSummary : undefined,
    markSchemeSources: Array.isArray(raw.markSchemeSources)
      ? (raw.markSchemeSources as MarkingSchemeSource[])
      : undefined,
    pages: resolvedPages,
  };
}

export async function cfEnsureUserProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const referredBy = getStoredReferral();
  await apiJson('/api/data/profile/ensure', {
    method: 'POST',
    body: referredBy ? { referredBy } : {},
  });
  emitTopic(`profile:${user.uid}`);
  emitTopic('subscription');
}

export function cfSubscribeUserSubscription(
  uid: string,
  onChange: (sub: SubscriptionState) => void
): () => void {
  let active = true;
  const load = () => {
    void apiJson<{ subscription?: SubscriptionState }>('/api/data/subscription')
      .then((data) => {
        if (!active || !data.subscription) return;
        onChange(normalizeSubscriptionState(data.subscription));
      })
      .catch((err) => {
        console.warn('Cloudflare subscription load failed:', uid, err);
      });
  };
  load();
  const unsub = onTopic('subscription', load);
  return () => {
    active = false;
    unsub();
  };
}

export function cfSubscribePapers(
  _currentUid: string | null,
  onChange: (papers: PastPaper[]) => void
): () => void {
  let active = true;
  const load = () => {
    void apiJson<{ papers?: Array<Record<string, unknown>> }>('/api/storage/papers')
      .then(async (data) => {
        if (!active) return;
        const rawList = data.papers ?? [];
        const hydrated = await Promise.all(
          rawList.map(async (item) => {
            const id = String(item.id ?? '');
            try {
              const detail = await apiJson<{ paper?: { pages?: PaperPage[] } }>(
                `/api/storage/papers/${encodeURIComponent(id)}`
              );
              return mapApiPaperToPastPaper(item, detail.paper?.pages ?? []);
            } catch {
              return mapApiPaperToPastPaper(item);
            }
          })
        );
        if (!active) return;
        onChange(hydrated);
      })
      .catch((err) => {
        console.warn('Cloudflare papers load failed:', err);
      });
  };
  load();
  const unsub = onTopic('papers', load);
  return () => {
    active = false;
    unsub();
  };
}

export async function cfCreatePaper(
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
  const paperId = `paper-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const boundedPages = input.pages.slice(0, 60);

  await apiJson('/api/storage/papers', {
    method: 'POST',
    body: {
      id: paperId,
      title: input.title,
      board: input.board,
      subject: input.subject,
      paperCode: input.paperCode,
      session: input.session,
      level: input.level,
      isCommunityShared: input.isCommunityShared,
      totalMarks: input.totalMarks,
      pageCount: boundedPages.length,
      checkCount: 0,
      coverR2Key: `papers/${paperId}/page-1-original.bin`,
    },
  });

  const uploadedPages: PaperPage[] = [];
  for (let i = 0; i < boundedPages.length; i += 1) {
    const pageNumber = i + 1;
    const dataUrl = boundedPages[i].originalImageUrl;
    let url = dataUrl;
    try {
      const upload = await apiJson<{ url?: string }>(
        `/api/storage/pages/${encodeURIComponent(paperId)}/${pageNumber}?variant=original`,
        { method: 'PUT', body: { dataUrl } }
      );
      if (upload.url) url = upload.url;
    } catch {
      // keep inline preview URL fallback if R2 binding isn't enabled
    }
    uploadedPages.push({
      pageNumber,
      originalImageUrl: url,
      annotations: [],
      criteria: [],
    });
  }

  emitTopic('papers');
  return {
    id: paperId,
    ownerId: uid,
    title: input.title.trim().slice(0, 120),
    board: input.board,
    subject: input.subject.trim().slice(0, 60),
    paperCode: input.paperCode.trim().slice(0, 24),
    session: input.session.trim().slice(0, 40),
    level: input.level.trim().slice(0, 30),
    sharedBy: input.sharedBy,
    isCommunityShared: input.isCommunityShared,
    createdAt: new Date().toISOString(),
    totalMarks: input.totalMarks,
    checkCount: 0,
    pages: uploadedPages,
  };
}

export async function cfTogglePaperShare(
  paperId: string,
  nextShared: boolean
): Promise<void> {
  await apiJson(`/api/storage/papers/${encodeURIComponent(paperId)}/share`, {
    method: 'PATCH',
    body: { isCommunityShared: nextShared },
  });
  emitTopic('papers');
}

export async function cfSaveChecks(params: {
  paper: PastPaper;
  markSchemeSummary?: string;
  markSchemeSources?: MarkingSchemeSource[];
  pages: Array<{
    pageNumber: number;
    annotatedImageUrl?: string;
    annotations: ExaminerAnnotation[];
    criteria: MarkingCriterion[];
    pageScoreAwarded: number;
    pageScoreTotal: number;
    reservationId?: string;
  }>;
}): Promise<{ checkedAt: string; updatedPaper: PastPaper }> {
  const res = await apiJson<{
    checkedAt: string;
    savedPages: Array<{ pageNumber: number; annotatedImageUrl?: string }>;
  }>(`/api/storage/papers/${encodeURIComponent(params.paper.id)}/checks`, {
    method: 'POST',
    body: {
      markSchemeSummary: params.markSchemeSummary,
      markSchemeSources: params.markSchemeSources ?? [],
      pages: params.pages.map((p) => ({
        pageNumber: p.pageNumber,
        annotatedImageDataUrl: p.annotatedImageUrl?.startsWith('data:image/')
          ? p.annotatedImageUrl
          : undefined,
        annotations: p.annotations,
        criteria: p.criteria,
        pageScoreAwarded: p.pageScoreAwarded,
        pageScoreTotal: p.pageScoreTotal,
        ...(p.reservationId ? { reservationId: p.reservationId } : {}),
      })),
    },
  });

  const savedByNum = new Map(
    (res.savedPages ?? []).map((p) => [p.pageNumber, p.annotatedImageUrl])
  );
  const inputByNum = new Map(params.pages.map((p) => [p.pageNumber, p]));
  const updatedPaper: PastPaper = {
    ...params.paper,
    checkCount: params.paper.checkCount + 1,
    markSchemeSummary: params.markSchemeSummary ?? params.paper.markSchemeSummary,
    markSchemeSources: params.markSchemeSources ?? params.paper.markSchemeSources,
    pages: params.paper.pages.map((p) => {
      const incoming = inputByNum.get(p.pageNumber);
      if (!incoming) return p;
      return {
        ...p,
        annotatedImageUrl: savedByNum.get(p.pageNumber) ?? incoming.annotatedImageUrl ?? p.annotatedImageUrl,
        annotations: incoming.annotations,
        criteria: incoming.criteria,
        pageScoreAwarded: incoming.pageScoreAwarded,
        pageScoreTotal: incoming.pageScoreTotal,
        lastCheckedAt: res.checkedAt,
      };
    }),
  };

  emitTopic('papers');
  emitTopic('subscription');
  return { checkedAt: res.checkedAt, updatedPaper };
}

export async function cfSwitchToStarter(): Promise<void> {
  await apiJson('/api/data/subscription/plan', {
    method: 'POST',
    body: { planId: 'starter_free', action: 'downgrade' },
  });
  emitTopic('subscription');
}

export function cfSubscribePublicProfile(
  uid: string,
  onChange: (profile: PublicProfile | null) => void
): () => void {
  let active = true;
  const load = () => {
    void apiJson<{ profile: PublicProfile | null }>(
      `/api/data/profile/${encodeURIComponent(uid)}`
    )
      .then((data) => {
        if (!active) return;
        onChange(data.profile ?? null);
      })
      .catch(() => {
        if (active) onChange(null);
      });
  };
  load();
  const unsub = onTopic(`profile:${uid}`, load);
  return () => {
    active = false;
    unsub();
  };
}

export async function cfUpdatePublicProfile(
  uid: string,
  input: {
    displayName: string;
    handle: string;
    bio: string;
    specialtyBoards: ExamBoard[];
    accentTheme: ProfileAccentTheme;
  }
): Promise<void> {
  await apiJson('/api/data/profile', { method: 'PUT', body: input });
  emitTopic(`profile:${uid}`);
}

export function cfSubscribePaperLikes(
  paperId: string,
  onChange: (summary: { likeCount: number; likedByMe: boolean }) => void
): () => void {
  let active = true;
  const load = () => {
    void apiJson<{ likeCount: number; likedByMe: boolean }>(
      `/api/data/papers/${encodeURIComponent(paperId)}/likes`
    )
      .then((data) => {
        if (!active) return;
        onChange(data);
      })
      .catch(() => {
        if (active) onChange({ likeCount: 0, likedByMe: false });
      });
  };
  load();
  const unsub = onTopic(`likes:${paperId}`, load);
  return () => {
    active = false;
    unsub();
  };
}

export async function cfTogglePaperLike(paperId: string): Promise<boolean> {
  const data = await apiJson<{ likedByMe: boolean }>(
    `/api/data/papers/${encodeURIComponent(paperId)}/likes/toggle`,
    { method: 'POST', body: {} }
  );
  emitTopic(`likes:${paperId}`);
  emitTopic('papers');
  return Boolean(data.likedByMe);
}

export function cfSubscribePaperComments(
  paperId: string,
  onChange: (comments: PaperComment[]) => void
): () => void {
  let active = true;
  const load = () => {
    void apiJson<{ comments: PaperComment[] }>(
      `/api/data/papers/${encodeURIComponent(paperId)}/comments`
    )
      .then((data) => {
        if (!active) return;
        onChange(data.comments ?? []);
      })
      .catch(() => {
        if (active) onChange([]);
      });
  };
  load();
  const unsub = onTopic(`comments:${paperId}`, load);
  return () => {
    active = false;
    unsub();
  };
}

export async function cfAddPaperComment(
  paperId: string,
  payload: { text: string; authorName: string; authorHandle: string }
): Promise<void> {
  await apiJson(`/api/data/papers/${encodeURIComponent(paperId)}/comments`, {
    method: 'POST',
    body: payload,
  });
  emitTopic(`comments:${paperId}`);
  emitTopic('papers');
}

export async function cfDeletePaperComment(
  paperId: string,
  commentId: string
): Promise<void> {
  await apiJson(
    `/api/data/papers/${encodeURIComponent(paperId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE' }
  );
  emitTopic(`comments:${paperId}`);
  emitTopic('papers');
}

export function cfSubscribeUserFolders(
  onNext: (folders: StudyFolder[]) => void
): () => void {
  let active = true;
  const load = () => {
    void apiJson<{ folders: StudyFolder[] }>('/api/data/folders')
      .then((data) => {
        if (!active) return;
        onNext(data.folders ?? []);
      })
      .catch(() => {
        if (active) onNext([]);
      });
  };
  load();
  const unsub = onTopic('folders', load);
  return () => {
    active = false;
    unsub();
  };
}

export function cfSubscribeUserBookmarks(
  onNext: (bookmarks: PaperBookmark[]) => void
): () => void {
  let active = true;
  const load = () => {
    void apiJson<{ bookmarks: PaperBookmark[] }>('/api/data/bookmarks')
      .then((data) => {
        if (!active) return;
        onNext(data.bookmarks ?? []);
      })
      .catch(() => {
        if (active) onNext([]);
      });
  };
  load();
  const unsub = onTopic('bookmarks', load);
  return () => {
    active = false;
    unsub();
  };
}

export async function cfCreateStudyFolder(
  name: string,
  color: FolderColor
): Promise<StudyFolder> {
  const data = await apiJson<{ folder: StudyFolder }>('/api/data/folders', {
    method: 'POST',
    body: { name, color },
  });
  emitTopic('folders');
  return data.folder;
}

export async function cfDeleteStudyFolder(folderId: string): Promise<void> {
  await apiJson(`/api/data/folders/${encodeURIComponent(folderId)}`, {
    method: 'DELETE',
  });
  emitTopic('folders');
  emitTopic('bookmarks');
}

export async function cfSavePaperBookmark(
  paper: PastPaper,
  folderId?: string
): Promise<void> {
  await apiJson(`/api/data/bookmarks/${encodeURIComponent(paper.id)}`, {
    method: 'PUT',
    body: {
      folderId: folderId ?? null,
      paperTitle: paper.title,
      board: paper.board,
      paperCode: paper.paperCode,
    },
  });
  emitTopic('bookmarks');
}

export async function cfRemovePaperBookmark(paperId: string): Promise<void> {
  await apiJson(`/api/data/bookmarks/${encodeURIComponent(paperId)}`, {
    method: 'DELETE',
  });
  emitTopic('bookmarks');
}
