import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CANONICAL_PAPERS,
  buildCanonicalPaperDescription,
  buildCanonicalPaperOwnershipNotice,
  buildCanonicalPaperRegistry,
  buildCanonicalPaperStructuredData,
  buildCanonicalPaperTitle,
  buildRobotsTxt,
  buildSitemapXml,
  findCanonicalPaper,
  getCanonicalPaperPath,
  hasWorkedGuidance,
} from './canonicalPapers.ts';
import {
  renderCanonicalPaperHtml,
  renderNotFoundPaperHtml,
  renderPapersIndexHtml,
} from './paperSeoHtml.ts';

test('starter canonical paper registry includes Edexcel IAL Unit 1/2 codes with no duplicates', () => {
  const codes = CANONICAL_PAPERS.map((p) => p.paperCode);
  for (const required of ['WBI11/01', 'WPH11/01', 'WCH11/01', 'WMA11/01', 'WMA12/01']) {
    assert.ok(codes.includes(required), `Missing starter paper ${required}`);
  }
  const seen = new Set<string>();
  for (const p of CANONICAL_PAPERS) {
    const key = `${p.boardSlug}::${p.paperCode}::${p.session}`;
    assert.equal(seen.has(key), false, `Duplicate canonical tuple: ${key}`);
    seen.add(key);
  }
});

test('buildCanonicalPaperRegistry enforces 1 canonical page per (board, paperCode, session)', () => {
  const sample = CANONICAL_PAPERS[0];
  const deduped = buildCanonicalPaperRegistry([
    sample,
    { ...sample, slug: 'duplicate-alias-slug' },
  ]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].slug, sample.slug);
});

test('title uses Solved Breakdown only when real worked guidance exists, else Check & Mark Breakdown', () => {
  const withGuidance = findCanonicalPaper('edexcel-ial', 'wbi11-01-jan-2026');
  assert.ok(withGuidance);
  assert.equal(hasWorkedGuidance(withGuidance), true);
  assert.equal(
    buildCanonicalPaperTitle(withGuidance),
    'WBI11/01 Jan 2026 — Solved Breakdown & Mark Tips | MarkMate'
  );

  const withoutGuidance = findCanonicalPaper('edexcel-ial', 'wbi12-01-jan-2026');
  assert.ok(withoutGuidance);
  assert.equal(hasWorkedGuidance(withoutGuidance), false);
  assert.equal(
    buildCanonicalPaperTitle(withoutGuidance),
    'WBI12/01 Jan 2026 — Check & Mark Breakdown | MarkMate'
  );
});

test('description, ownership notice, and structured data follow exact SEO contract', () => {
  const entry = findCanonicalPaper('edexcel-ial', 'wbi11-01-jan-2026');
  assert.ok(entry);
  assert.equal(
    buildCanonicalPaperDescription(entry),
    'Checked breakdown and common mark-loss traps for Edexcel Biology WBI11/01 (Jan 2026). Upload your finished PDF for free red-pen AI marking.'
  );
  assert.match(buildCanonicalPaperOwnershipNotice(entry), /Pearson Edexcel/i);
  assert.match(buildCanonicalPaperOwnershipNotice(entry), /not reproduced or hosted/i);

  const ld = buildCanonicalPaperStructuredData(entry) as {
    '@graph': Array<{ dateModified?: string; '@type'?: string }>;
  };
  const resource = ld['@graph'].find((g) => g['@type'] === 'LearningResource');
  assert.ok(resource);
  assert.equal(resource.dateModified, '2026-12-26');
});

test('sitemap.xml and robots.txt include all canonical /papers/:board/:slug routes', () => {
  const sitemap = buildSitemapXml();
  for (const entry of CANONICAL_PAPERS) {
    assert.ok(
      sitemap.includes(`https://markmate.dev${getCanonicalPaperPath(entry)}`),
      `Sitemap missing ${entry.slug}`
    );
  }
  const robots = buildRobotsTxt();
  assert.match(robots, /Allow: \/papers\//);
  assert.match(robots, /Disallow: \/history/);
  assert.match(robots, /Sitemap: https:\/\/markmate\.dev\/sitemap\.xml/);
});

test('SSR paper HTML renderer escapes content, injects readable headings, JSON-LD, and canonical link', () => {
  const baseHtml = `<!doctype html><html><head><title>Old</title><meta name="description" content="Old" /></head><body><div id="root"></div></body></html>`;
  const entry = findCanonicalPaper('edexcel-ial', 'wph11-01-jan-2026');
  assert.ok(entry);

  const html = renderCanonicalPaperHtml(baseHtml, {
    ...entry,
    overview: 'Test <script>alert(1)</script> overview',
  });
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.match(html, /<h1>WPH11\/01 Jan 2026/);
  assert.match(html, /Updated: Dec 2026/);
  assert.match(html, /rel="canonical" href="https:\/\/markmate\.dev\/papers\/edexcel-ial\/wph11-01-jan-2026"/);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /dateModified":"2026-12-26"/);

  const idxHtml = renderPapersIndexHtml(baseHtml);
  assert.match(idxHtml, /\/papers\/edexcel-ial\/wma11-01-jan-2026/);

  const notFoundHtml = renderNotFoundPaperHtml(baseHtml);
  assert.match(notFoundHtml, /content="noindex, follow"/);
});
