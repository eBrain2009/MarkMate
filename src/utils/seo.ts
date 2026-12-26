import type { WorkspaceTab } from '../components/Sidebar.ts';
import type { PastPaper } from '../types.ts';
import {
  buildCanonicalPaperDescription,
  buildCanonicalPaperTitle,
  getCanonicalPaperPath,
  type CanonicalPaperEntry,
} from './canonicalPapers.ts';
import type { LegalPageId } from './routing.ts';

export const SEO_SITE_NAME = 'MarkMate';
export const SEO_SITE_URL = 'https://markmate.dev';
export const SEO_CONTACT_EMAIL = 'markmate@markmate.dev';
export const SEO_DEFAULT_OG_IMAGE = `${SEO_SITE_URL}/og-image.jpg`;

export const SEO_DEFAULT_TITLE =
  'MarkMate — Past Paper Sharing & AI Examiner Annotations';
export const SEO_DEFAULT_DESCRIPTION =
  'Share past papers for Cambridge CAIE, Edexcel, OCR, IB, and WJEC, solve PDFs in-browser, and get red-ink AI examiner marks with annotated PDF exports.';

export interface SeoMetaResult {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
}

export interface SeoRouteInput {
  inWorkspace: boolean;
  legalPage: LegalPageId | null;
  papersView?: 'index' | 'detail' | null;
  canonicalPaper?: CanonicalPaperEntry | null;
  unauthView: 'landing' | 'auth';
  authMode: 'signin' | 'signup';
  activeTab: WorkspaceTab;
  selectedPaper: Pick<
    PastPaper,
    'id' | 'title' | 'board' | 'subject' | 'paperCode' | 'session' | 'isCommunityShared'
  > | null;
  selectedProfileName?: string | null;
  selectedProfileUid?: string | null;
  baseUrl?: string;
}

function normalizeBaseUrl(raw?: string): string {
  const cleaned = (raw || SEO_SITE_URL).trim().replace(/\/+$/, '');
  if (cleaned.startsWith('https://') || cleaned.startsWith('http://')) {
    return cleaned;
  }
  return SEO_SITE_URL;
}

function truncateText(raw: string, maxLen: number): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

export function buildRouteSeoMeta(input: SeoRouteInput): SeoMetaResult {
  const baseUrl = normalizeBaseUrl(input.baseUrl);

  if (input.legalPage) {
    const legalMeta: Record<LegalPageId, { title: string; description: string }> = {
      terms: {
        title: 'Terms of Service | MarkMate',
        description:
          'Read MarkMate terms of service covering past paper uploads, AI examiner estimates, credits, and community sharing rules.',
      },
      privacy: {
        title: 'Privacy Policy | MarkMate',
        description:
          'Learn how MarkMate handles authentication, past papers, AI marking requests, billing, and data deletion requests.',
      },
      dmca: {
        title: 'Copyright & DMCA Policy | MarkMate',
        description:
          'Copyright notice, non-affiliation statement, and takedown instructions for rights holders. Contact markmate@markmate.dev.',
      },
      refunds: {
        title: 'Refund & Credit Policy | MarkMate',
        description:
          'Details on MarkMate Free Tier (150 credits/month) and Pro ($20/month for 1,000 credits) billing, expiry, and refunds.',
      },
    };
    const meta = legalMeta[input.legalPage];
    return {
      title: meta.title,
      description: meta.description,
      canonicalUrl: `${baseUrl}/${input.legalPage}`,
      robots: 'index, follow',
    };
  }

  if (input.papersView === 'detail') {
    if (input.canonicalPaper) {
      return {
        title: buildCanonicalPaperTitle(input.canonicalPaper),
        description: buildCanonicalPaperDescription(input.canonicalPaper),
        canonicalUrl: `${baseUrl}${getCanonicalPaperPath(input.canonicalPaper)}`,
        robots: 'index, follow, max-image-preview:large',
      };
    }
    return {
      title: 'Paper Guide Not Found | MarkMate',
      description:
        'Browse metadata-only MarkMate paper breakdown guides and upload your finished PDF for free red-pen AI marking.',
      canonicalUrl: `${baseUrl}/papers`,
      robots: 'noindex, follow',
    };
  }

  if (input.papersView === 'index') {
    return {
      title: 'Past Paper Breakdown Guides & Mark Tips | MarkMate',
      description:
        'Browse metadata-only exam paper guides with common mark-loss traps, 6-marker keywords, and free red-pen AI PDF checking.',
      canonicalUrl: `${baseUrl}/papers`,
      robots: 'index, follow, max-image-preview:large',
    };
  }

  if (!input.inWorkspace) {
    if (input.unauthView === 'auth') {
      return {
        title:
          input.authMode === 'signup'
            ? 'Create Free Account | MarkMate'
            : 'Sign In | MarkMate',
        description:
          'Sign in to MarkMate or start free with 150 monthly page-checking credits across Cambridge CAIE, Edexcel, OCR, IB, and WJEC.',
        canonicalUrl: `${baseUrl}/${input.authMode === 'signup' ? 'signup' : 'signin'}`,
        robots: 'noindex, follow',
      };
    }
    return {
      title: SEO_DEFAULT_TITLE,
      description: SEO_DEFAULT_DESCRIPTION,
      canonicalUrl: `${baseUrl}/`,
      robots: 'index, follow, max-image-preview:large',
    };
  }

  switch (input.activeTab) {
    case 'library':
      return {
        title: 'Past Paper Library | MarkMate',
        description:
          'Browse community-shared past papers across Cambridge CAIE, Edexcel, OCR, IB, and WJEC and open any paper in the AI examiner studio.',
        canonicalUrl: `${baseUrl}/library`,
        robots: 'index, follow, max-image-preview:large',
      };
    case 'billing':
      return {
        title: 'Plans & Pricing | MarkMate',
        description:
          'Start free with 150 credits per month or upgrade to MarkMate Pro ($20/month) for 1,000 checked past-paper pages.',
        canonicalUrl: `${baseUrl}/plan`,
        robots: 'index, follow',
      };
    case 'history':
      return {
        title: 'History & Weak-Topic Log | MarkMate',
        description:
          'Track past paper accuracy trends, examiner scores, and weak topics from dropped marks inside your private MarkMate workspace.',
        canonicalUrl: `${baseUrl}/history`,
        robots: 'noindex, nofollow',
      };
    case 'admin':
      return {
        title: 'Admin Overview | MarkMate',
        description:
          'Private MarkMate admin dashboard for creator referrals, active Pro revenue, and page-checking usage.',
        canonicalUrl: `${baseUrl}/admin`,
        robots: 'noindex, nofollow',
      };
    case 'profile': {
      const name = input.selectedProfileName?.trim();
      const canonicalPath = input.selectedProfileUid
        ? `/channel/${encodeURIComponent(input.selectedProfileUid)}`
        : '/channel';
      return {
        title: name
          ? `${truncateText(name, 42)} — Channel | MarkMate`
          : 'Study Channel | MarkMate',
        description: name
          ? `View public past papers shared by ${truncateText(name, 60)} on MarkMate across major exam boards.`
          : 'Manage your public MarkMate study channel and shared past papers.',
        canonicalUrl: `${baseUrl}${canonicalPath}`,
        robots: input.selectedProfileUid ? 'index, follow' : 'noindex, follow',
      };
    }
    case 'studio': {
      const p = input.selectedPaper;
      if (p) {
        const isLocal = p.id.startsWith('local-draft-');
        const prefix = p.paperCode ? `${p.paperCode} ` : '';
        const title = truncateText(`${prefix}${p.title} | MarkMate`, 60);
        const sessionBit = p.session ? ` (${p.session})` : '';
        const description = truncateText(
          `${p.board} ${p.subject} ${p.paperCode}${sessionBit} past paper on MarkMate. Solve in-browser and generate red-ink AI examiner annotations.`,
          160
        );
        return {
          title,
          description,
          canonicalUrl: isLocal
            ? `${baseUrl}/studio`
            : `${baseUrl}/studio/${encodeURIComponent(p.id)}`,
          robots:
            p.isCommunityShared && !isLocal
              ? 'index, follow, max-image-preview:large'
              : 'noindex, nofollow',
        };
      }
      return {
        title: 'AI Examiner Studio | MarkMate',
        description:
          'Upload a past paper PDF, solve pages in-browser, and run red-ink AI examiner checks with downloadable PDF reports.',
        canonicalUrl: `${baseUrl}/studio`,
        robots: 'noindex, follow',
      };
    }
  }
}

function setMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonicalLink(href: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function applyDocumentSeo(meta: SeoMetaResult): void {
  if (typeof document === 'undefined') return;
  document.title = meta.title;
  setMetaTag('name', 'description', meta.description);
  setMetaTag('name', 'robots', meta.robots);
  setMetaTag('property', 'og:title', meta.title);
  setMetaTag('property', 'og:description', meta.description);
  setMetaTag('property', 'og:url', meta.canonicalUrl);
  setMetaTag('name', 'twitter:title', meta.title);
  setMetaTag('name', 'twitter:description', meta.description);
  setCanonicalLink(meta.canonicalUrl);
}
