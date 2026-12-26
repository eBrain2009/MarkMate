import {
  CANONICAL_PAPERS,
  CANONICAL_SITE_URL,
  buildCanonicalPaperDescription,
  buildCanonicalPaperOwnershipNotice,
  buildCanonicalPaperStructuredData,
  buildCanonicalPaperTitle,
  getCanonicalPaperPath,
  getCanonicalPaperUrl,
  hasWorkedGuidance,
  type CanonicalPaperEntry,
} from './canonicalPapers.ts';
import { escapeHtml } from './resultEmail.ts';

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function injectHeadAndBody(
  baseHtml: string,
  params: {
    title: string;
    description: string;
    canonicalUrl: string;
    robots: string;
    jsonLd?: unknown;
    readableBodyHtml: string;
  }
): string {
  const escTitle = escapeHtml(params.title);
  const escDesc = escapeHtml(params.description);
  const escCanonical = escapeHtml(params.canonicalUrl);
  const escRobots = escapeHtml(params.robots);
  const ogImage = `${CANONICAL_SITE_URL}/og-image.jpg`;

  const metaBlock = [
    `<title>${escTitle}</title>`,
    `<meta name="description" content="${escDesc}" />`,
    `<meta name="robots" content="${escRobots}" />`,
    `<link rel="canonical" href="${escCanonical}" />`,
    `<meta property="og:site_name" content="MarkMate" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:url" content="${escCanonical}" />`,
    `<meta property="og:title" content="${escTitle}" />`,
    `<meta property="og:description" content="${escDesc}" />`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escTitle}" />`,
    `<meta name="twitter:description" content="${escDesc}" />`,
    `<meta name="twitter:image" content="${escapeHtml(ogImage)}" />`,
    params.jsonLd
      ? `<script type="application/ld+json">${safeJsonLd(params.jsonLd)}</script>`
      : '',
  ]
    .filter(Boolean)
    .join('\n    ');

  // Replace existing title/meta/canonical/og/twitter/ld+json tags cleanly
  let html = baseHtml
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name="description"[^>]*>/i, '')
    .replace(/<meta\s+name="robots"[^>]*>/i, '')
    .replace(/<link\s+rel="canonical"[^>]*>/i, '')
    .replace(/<meta\s+property="og:(site_name|type|url|title|description|image|image:type|image:width|image:height|image:alt)"[^>]*>/gi, '')
    .replace(/<meta\s+name="twitter:(card|title|description|image|image:alt)"[^>]*>/gi, '')
    .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');

  html = html.replace(/<\/head>/i, `    ${metaBlock}\n  </head>`);

  // Put real readable semantic HTML inside #root so crawlers see full headings & study value before JS mounts
  const fallbackScriptStrip = html.replace(/<noscript>[\s\S]*?<\/noscript>/i, '');
  return fallbackScriptStrip.replace(
    /<div\s+id="root"><\/div>/i,
    `<div id="root">${params.readableBodyHtml}</div>`
  );
}

export function renderCanonicalPaperHtml(
  baseHtml: string,
  entry: CanonicalPaperEntry,
  baseUrl = CANONICAL_SITE_URL
): string {
  const title = buildCanonicalPaperTitle(entry);
  const description = buildCanonicalPaperDescription(entry);
  const canonicalUrl = getCanonicalPaperUrl(entry, baseUrl);
  const notice = buildCanonicalPaperOwnershipNotice(entry);
  const jsonLd = buildCanonicalPaperStructuredData(entry, baseUrl);
  const headingSuffix = hasWorkedGuidance(entry)
    ? 'Solved Breakdown & Mark Tips'
    : 'Check & Mark Breakdown';

  const mistakesHtml = entry.commonMistakes
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('');
  const keywordsHtml = entry.sixMarkerKeywords
    .map((kw) => `<li>${escapeHtml(kw)}</li>`)
    .join('');
  const guidanceHtml = hasWorkedGuidance(entry)
    ? `<section><h2>Worked Guidance &amp; Exam Tips</h2>${entry.workedGuidance
        .map(
          (g) =>
            `<article><h3>${escapeHtml(g.topic)}</h3><p>${escapeHtml(g.tip)}</p></article>`
        )
        .join('')}</section>`
    : '';

  const readableBodyHtml = `<main style="max-width:860px;margin:0 auto;padding:32px 20px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;line-height:1.6;">
    <nav aria-label="Breadcrumb"><a href="/">MarkMate</a> / <a href="/papers">Paper Guides</a> / <span>${escapeHtml(entry.paperCode)} (${escapeHtml(entry.session)})</span></nav>
    <h1>${escapeHtml(entry.paperCode)} ${escapeHtml(entry.session)} — ${escapeHtml(headingSuffix)}</h1>
    <p><strong>${escapeHtml(entry.qualification)}</strong> · ${escapeHtml(entry.subject)} (${escapeHtml(entry.unit)}) · ${entry.totalMarks} marks · ${entry.durationMinutes} min · <span>${escapeHtml(entry.updatedLabel)}</span></p>
    <p>${escapeHtml(entry.overview)}</p>
    <p><a href="/studio?autostart=1">Upload &amp; Check Your Completed PDF Free</a></p>
    <section><h2>Common Mark-Loss Traps</h2><ul>${mistakesHtml}</ul></section>
    <section><h2>Key Terms &amp; 6-Marker Keywords</h2><ul>${keywordsHtml}</ul></section>
    ${guidanceHtml}
    <footer><p>${escapeHtml(notice)}</p></footer>
  </main>`;

  return injectHeadAndBody(baseHtml, {
    title,
    description,
    canonicalUrl,
    robots: 'index, follow, max-image-preview:large',
    jsonLd,
    readableBodyHtml,
  });
}

export function renderPapersIndexHtml(
  baseHtml: string,
  baseUrl = CANONICAL_SITE_URL
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const title = 'Past Paper Breakdown Guides & Mark Tips | MarkMate';
  const description =
    'Browse metadata-only exam paper guides with common mark-loss traps, 6-marker keywords, and free red-pen AI PDF checking for Edexcel IAL and more.';
  const canonicalUrl = `${cleanBase}/papers`;

  const itemsHtml = CANONICAL_PAPERS.map(
    (p) =>
      `<li><a href="${escapeHtml(getCanonicalPaperPath(p))}">${escapeHtml(
        `${p.paperCode} ${p.session} — ${p.boardName} ${p.subject} (${p.unit})`
      )}</a> — ${escapeHtml(p.updatedLabel)}</li>`
  ).join('');

  const readableBodyHtml = `<main style="max-width:860px;margin:0 auto;padding:32px 20px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;line-height:1.6;">
    <h1>Past Paper Breakdown Guides &amp; Mark Tips</h1>
    <p>${escapeHtml(description)}</p>
    <ul>${itemsHtml}</ul>
    <p>Official question papers and mark schemes belong to their respective exam boards and are not hosted on MarkMate.</p>
    <p><a href="/studio?autostart=1">Upload &amp; Check Your Completed PDF Free</a></p>
  </main>`;

  return injectHeadAndBody(baseHtml, {
    title,
    description,
    canonicalUrl,
    robots: 'index, follow, max-image-preview:large',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      url: canonicalUrl,
      dateModified: '2026-12-26',
    },
    readableBodyHtml,
  });
}

export function renderNotFoundPaperHtml(
  baseHtml: string,
  baseUrl = CANONICAL_SITE_URL
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return injectHeadAndBody(baseHtml, {
    title: 'Paper Guide Not Found | MarkMate',
    description: 'This canonical paper guide could not be found. Browse all available MarkMate paper breakdown guides.',
    canonicalUrl: `${cleanBase}/papers`,
    robots: 'noindex, follow',
    readableBodyHtml: `<main style="max-width:720px;margin:0 auto;padding:48px 20px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;">
      <h1>Paper guide not found</h1>
      <p>We could not find a canonical guide for that paper code. You can browse all available guides or upload your own completed PDF for AI marking.</p>
      <p><a href="/papers">Browse Paper Guides</a> · <a href="/studio?autostart=1">Upload a PDF</a></p>
    </main>`,
  });
}
