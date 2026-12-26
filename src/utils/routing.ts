import type { WorkspaceTab } from '../components/Sidebar';

export type LegalPageId = 'terms' | 'privacy' | 'dmca' | 'refunds';

export type AppRoute =
  | { kind: 'home' }
  | { kind: 'auth'; mode: 'signin' | 'signup' }
  | { kind: 'legal'; page: LegalPageId }
  | { kind: 'papersIndex' }
  | { kind: 'paperSeo'; board: string; slug: string }
  | {
      kind: 'workspace';
      tab: WorkspaceTab;
      paperId?: string | null;
      profileUid?: string | null;
    };

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export function normalizePathname(pathname: string): string {
  const clean = pathname.split('?')[0]?.split('#')[0] || '/';
  if (clean.length > 1 && clean.endsWith('/')) {
    return clean.replace(/\/+$/, '') || '/';
  }
  return clean || '/';
}

/**
 * Parses a browser pathname into a typed MarkMate route.
 * Unknown paths safely fall back to home.
 */
export function parseAppRoute(pathname: string): AppRoute {
  const path = normalizePathname(pathname);

  if (path === '/') {
    return { kind: 'home' };
  }
  if (path === '/signin') {
    return { kind: 'auth', mode: 'signin' };
  }
  if (path === '/signup') {
    return { kind: 'auth', mode: 'signup' };
  }
  if (path === '/terms') {
    return { kind: 'legal', page: 'terms' };
  }
  if (path === '/privacy') {
    return { kind: 'legal', page: 'privacy' };
  }
  if (path === '/dmca' || path === '/copyright') {
    return { kind: 'legal', page: 'dmca' };
  }
  if (path === '/refunds') {
    return { kind: 'legal', page: 'refunds' };
  }
  if (path === '/papers') {
    return { kind: 'papersIndex' };
  }
  if (path.startsWith('/papers/')) {
    const segments = path.slice('/papers/'.length).split('/').filter(Boolean);
    if (segments.length >= 2) {
      return {
        kind: 'paperSeo',
        board: safeDecodeSegment(segments[0]),
        slug: safeDecodeSegment(segments[1]),
      };
    }
    return { kind: 'papersIndex' };
  }
  if (path === '/library') {
    return { kind: 'workspace', tab: 'library' };
  }
  if (path === '/studio') {
    return { kind: 'workspace', tab: 'studio', paperId: null };
  }
  if (path.startsWith('/studio/')) {
    const rest = safeDecodeSegment(path.slice('/studio/'.length));
    return {
      kind: 'workspace',
      tab: 'studio',
      paperId: rest ? rest : null,
    };
  }
  if (path === '/history') {
    return { kind: 'workspace', tab: 'history' };
  }
  if (path === '/channel') {
    return { kind: 'workspace', tab: 'profile', profileUid: null };
  }
  if (path.startsWith('/channel/')) {
    const rest = safeDecodeSegment(path.slice('/channel/'.length));
    return {
      kind: 'workspace',
      tab: 'profile',
      profileUid: rest ? rest : null,
    };
  }
  if (path === '/plan') {
    return { kind: 'workspace', tab: 'billing' };
  }
  if (path === '/admin') {
    return { kind: 'workspace', tab: 'admin' };
  }

  return { kind: 'home' };
}

export function buildWorkspacePath(
  tab: WorkspaceTab,
  options?: {
    paperId?: string | null;
    profileUid?: string | null;
    currentUserUid?: string | null;
  }
): string {
  switch (tab) {
    case 'library':
      return '/library';
    case 'studio': {
      const paperId = options?.paperId?.trim();
      if (paperId && !paperId.startsWith('local-draft-')) {
        return `/studio/${encodeURIComponent(paperId)}`;
      }
      return '/studio';
    }
    case 'history':
      return '/history';
    case 'profile': {
      const profileUid = options?.profileUid?.trim();
      if (profileUid && profileUid !== options?.currentUserUid) {
        return `/channel/${encodeURIComponent(profileUid)}`;
      }
      return '/channel';
    }
    case 'billing':
      return '/plan';
    case 'admin':
      return '/admin';
  }
}

export function buildAppPath(
  route: AppRoute,
  currentUserUid?: string | null
): string {
  if (route.kind === 'home') return '/';
  if (route.kind === 'auth') {
    return route.mode === 'signup' ? '/signup' : '/signin';
  }
  if (route.kind === 'legal') {
    return `/${route.page}`;
  }
  if (route.kind === 'papersIndex') {
    return '/papers';
  }
  if (route.kind === 'paperSeo') {
    return `/papers/${encodeURIComponent(route.board)}/${encodeURIComponent(route.slug)}`;
  }
  return buildWorkspacePath(route.tab, {
    paperId: route.paperId,
    profileUid: route.profileUid,
    currentUserUid,
  });
}
