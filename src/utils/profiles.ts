import type { PastPaper, ProfileAccentTheme } from '../types';

export interface CreatorChannelStats {
  totalPapers: number;
  sharedPapers: number;
  annotatedPapers: number;
  totalChecks: number;
  totalLikes: number;
  totalComments: number;
}

export type ProfileChannelTab = 'papers' | 'annotated' | 'about';

export const PROFILE_THEMES: ReadonlyArray<{
  id: ProfileAccentTheme;
  label: string;
  bannerClass: string;
  avatarClass: string;
}> = [
  {
    id: 'slate',
    label: 'Editorial Slate',
    bannerClass: 'from-slate-900 via-slate-800 to-slate-700',
    avatarClass: 'bg-slate-900 text-white',
  },
  {
    id: 'blue',
    label: 'Academic Cobalt',
    bannerClass: 'from-blue-950 via-blue-900 to-indigo-800',
    avatarClass: 'bg-blue-800 text-white',
  },
  {
    id: 'emerald',
    label: 'Cambridge Sage',
    bannerClass: 'from-emerald-950 via-emerald-900 to-teal-800',
    avatarClass: 'bg-emerald-800 text-white',
  },
  {
    id: 'amber',
    label: 'Parchment Ochre',
    bannerClass: 'from-stone-900 via-amber-950 to-amber-800',
    avatarClass: 'bg-amber-800 text-white',
  },
];

export function normalizeHandle(raw: string, fallbackUid = 'member'): string {
  const stripped = raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_.]/g, '');

  if (stripped.length >= 2) {
    return stripped.slice(0, 32);
  }

  const fallback = fallbackUid
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 12);
  return `user_${fallback || 'member'}`.slice(0, 32);
}

export function getProfileInitials(displayName: string): string {
  const words = displayName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'MM';
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return `${words[0][0] ?? ''}${words[words.length - 1][0] ?? ''}`.toUpperCase();
}

export function getProfileTheme(theme?: ProfileAccentTheme) {
  return (
    PROFILE_THEMES.find((item) => item.id === theme) ?? PROFILE_THEMES[0]
  );
}

export function isPaperAnnotated(paper: PastPaper): boolean {
  return (
    paper.checkCount > 0 ||
    paper.pages.some((p) => p.annotations && p.annotations.length > 0)
  );
}

export function filterCreatorPapers(
  papers: PastPaper[],
  creatorUid: string,
  viewerUid: string | null,
  tab: ProfileChannelTab
): PastPaper[] {
  const isSelf = Boolean(viewerUid && viewerUid === creatorUid);
  const owned = papers.filter(
    (p) => p.ownerId === creatorUid && (isSelf || p.isCommunityShared)
  );

  if (tab === 'annotated') {
    return owned.filter(isPaperAnnotated);
  }
  return owned;
}

export function computeCreatorStats(
  creatorPapers: PastPaper[]
): CreatorChannelStats {
  let sharedPapers = 0;
  let annotatedPapers = 0;
  let totalChecks = 0;
  let totalLikes = 0;
  let totalComments = 0;

  for (const paper of creatorPapers) {
    if (paper.isCommunityShared) sharedPapers += 1;
    if (isPaperAnnotated(paper)) annotatedPapers += 1;
    totalChecks += Number(paper.checkCount) || 0;
    totalLikes += Number(paper.likeCount) || 0;
    totalComments += Number(paper.commentCount) || 0;
  }

  return {
    totalPapers: creatorPapers.length,
    sharedPapers,
    annotatedPapers,
    totalChecks,
    totalLikes,
    totalComments,
  };
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
