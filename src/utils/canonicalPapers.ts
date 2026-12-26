import canonicalPapersRaw from '../data/canonicalPapers.json' with { type: 'json' };

export const CANONICAL_SITE_URL = 'https://markmate.dev';

export interface WorkedGuidanceItem {
  topic: string;
  tip: string;
}

export interface CanonicalPaperEntry {
  boardSlug: string;
  boardName: string;
  qualification: string;
  subject: string;
  unit: string;
  paperCode: string;
  session: string;
  slug: string;
  totalMarks: number;
  durationMinutes: number;
  updatedAt: string;
  updatedLabel: string;
  overview: string;
  commonMistakes: string[];
  sixMarkerKeywords: string[];
  workedGuidance: WorkedGuidanceItem[];
}

function normalizeKeyPart(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * Deduplicates canonical entries so there is strictly 1 indexable canonical page
 * per (exam_board, paper_code, session) tuple.
 */
export function buildCanonicalPaperRegistry(
  rawEntries: ReadonlyArray<CanonicalPaperEntry>
): CanonicalPaperEntry[] {
  const seenTuples = new Set<string>();
  const seenPaths = new Set<string>();
  const result: CanonicalPaperEntry[] = [];

  for (const entry of rawEntries) {
    const tupleKey = `${normalizeKeyPart(entry.boardSlug)}::${normalizeKeyPart(
      entry.paperCode
    )}::${normalizeKeyPart(entry.session)}`;
    const pathKey = `${normalizeKeyPart(entry.boardSlug)}/${normalizeKeyPart(
      entry.slug
    )}`;
    if (seenTuples.has(tupleKey) || seenPaths.has(pathKey)) {
      continue;
    }
    seenTuples.add(tupleKey);
    seenPaths.add(pathKey);
    result.push({
      ...entry,
      boardSlug: normalizeKeyPart(entry.boardSlug),
      slug: normalizeKeyPart(entry.slug),
    });
  }
  return result;
}

export const CANONICAL_PAPERS: ReadonlyArray<CanonicalPaperEntry> =
  buildCanonicalPaperRegistry(canonicalPapersRaw as CanonicalPaperEntry[]);

export function getCanonicalPaperPath(entry: Pick<CanonicalPaperEntry, 'boardSlug' | 'slug'>): string {
  return `/papers/${normalizeKeyPart(entry.boardSlug)}/${normalizeKeyPart(entry.slug)}`;
}

export function getCanonicalPaperUrl(
  entry: Pick<CanonicalPaperEntry, 'boardSlug' | 'slug'>,
  baseUrl = CANONICAL_SITE_URL
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}${getCanonicalPaperPath(entry)}`;
}

export function findCanonicalPaper(
  boardSlug: string,
  slug: string
): CanonicalPaperEntry | null {
  const normBoard = normalizeKeyPart(boardSlug);
  const normSlug = normalizeKeyPart(slug);
  if (!normBoard || !normSlug) return null;
  return (
    CANONICAL_PAPERS.find(
      (entry) => entry.boardSlug === normBoard && entry.slug === normSlug
    ) ?? null
  );
}

export function hasWorkedGuidance(entry: CanonicalPaperEntry): boolean {
  return Array.isArray(entry.workedGuidance) && entry.workedGuidance.length > 0;
}

export function buildCanonicalPaperTitle(entry: CanonicalPaperEntry): string {
  const suffix = hasWorkedGuidance(entry)
    ? 'Solved Breakdown & Mark Tips'
    : 'Check & Mark Breakdown';
  return `${entry.paperCode} ${entry.session} — ${suffix} | MarkMate`;
}

export function buildCanonicalPaperDescription(entry: CanonicalPaperEntry): string {
  return `Checked breakdown and common mark-loss traps for ${entry.boardName} ${entry.subject} ${entry.paperCode} (${entry.session}). Upload your finished PDF for free red-pen AI marking.`;
}

export function buildCanonicalPaperOwnershipNotice(entry: CanonicalPaperEntry): string {
  const boardOwner =
    entry.boardName.toLowerCase() === 'edexcel'
      ? 'Pearson Edexcel'
      : entry.boardName.toLowerCase().includes('cambridge')
        ? 'Cambridge Assessment International Education'
        : entry.boardName;
  return `Official question papers and mark schemes belong to ${boardOwner} and are not reproduced or hosted on MarkMate. This page provides original revision metadata, mark-loss traps, and study tips only.`;
}

export function buildCanonicalPaperStructuredData(
  entry: CanonicalPaperEntry,
  baseUrl = CANONICAL_SITE_URL
): Record<string, unknown> {
  const url = getCanonicalPaperUrl(entry, baseUrl);
  const title = buildCanonicalPaperTitle(entry);
  const description = buildCanonicalPaperDescription(entry);

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'LearningResource',
        name: `${entry.paperCode} ${entry.session} — ${entry.boardName} ${entry.subject}`,
        headline: title,
        description,
        url,
        inLanguage: 'en',
        dateModified: entry.updatedAt,
        datePublished: entry.updatedAt,
        educationalLevel: entry.qualification,
        learningResourceType: hasWorkedGuidance(entry)
          ? 'Study Guide & Marking Breakdown'
          : 'Marking Breakdown & Revision Checklist',
        author: {
          '@type': 'Organization',
          name: 'MarkMate',
          url: `${baseUrl.replace(/\/+$/, '')}/`,
        },
        publisher: {
          '@type': 'Organization',
          name: 'MarkMate',
          url: `${baseUrl.replace(/\/+$/, '')}/`,
          email: 'markmate@markmate.dev',
        },
        keywords: [
          entry.boardName,
          entry.subject,
          entry.paperCode,
          entry.session,
          ...entry.sixMarkerKeywords,
        ].join(', '),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'MarkMate',
            item: `${baseUrl.replace(/\/+$/, '')}/`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Paper Guides',
            item: `${baseUrl.replace(/\/+$/, '')}/papers`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: `${entry.paperCode} (${entry.session})`,
            item: url,
          },
        ],
      },
    ],
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSitemapXml(baseUrl = CANONICAL_SITE_URL): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const staticEntries: Array<{
    loc: string;
    lastmod: string;
    changefreq: string;
    priority: string;
  }> = [
    { loc: `${cleanBase}/`, lastmod: '2026-12-26', changefreq: 'weekly', priority: '1.0' },
    { loc: `${cleanBase}/papers`, lastmod: '2026-12-26', changefreq: 'weekly', priority: '0.9' },
    { loc: `${cleanBase}/library`, lastmod: '2026-12-26', changefreq: 'daily', priority: '0.8' },
    { loc: `${cleanBase}/plan`, lastmod: '2026-12-26', changefreq: 'monthly', priority: '0.7' },
    { loc: `${cleanBase}/terms`, lastmod: '2026-12-26', changefreq: 'yearly', priority: '0.3' },
    { loc: `${cleanBase}/privacy`, lastmod: '2026-12-26', changefreq: 'yearly', priority: '0.3' },
    { loc: `${cleanBase}/dmca`, lastmod: '2026-12-26', changefreq: 'yearly', priority: '0.3' },
    { loc: `${cleanBase}/refunds`, lastmod: '2026-12-26', changefreq: 'yearly', priority: '0.3' },
  ];

  const paperEntries = CANONICAL_PAPERS.map((entry) => ({
    loc: getCanonicalPaperUrl(entry, cleanBase),
    lastmod: entry.updatedAt,
    changefreq: 'monthly',
    priority: '0.85',
  }));

  const urls = [...staticEntries, ...paperEntries]
    .map(
      (item) => `  <url>
    <loc>${escapeXml(item.loc)}</loc>
    <lastmod>${escapeXml(item.lastmod)}</lastmod>
    <changefreq>${escapeXml(item.changefreq)}</changefreq>
    <priority>${escapeXml(item.priority)}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

export function buildRobotsTxt(baseUrl = CANONICAL_SITE_URL): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `User-agent: *
Allow: /
Allow: /papers
Allow: /papers/
Allow: /library
Allow: /plan
Allow: /terms
Allow: /privacy
Allow: /dmca
Allow: /refunds
Disallow: /api/
Disallow: /signin
Disallow: /signup
Disallow: /history
Disallow: /admin

Sitemap: ${cleanBase}/sitemap.xml
`;
}
