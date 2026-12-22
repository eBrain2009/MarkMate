import type { MarkingSchemeSource, PastPaper } from '../types.ts';
import { sanitizeHttpUrl, sanitizeSecretValue } from './openrouter.ts';

export const TAVILY_API_URL = 'https://api.tavily.com/search';

export interface FreeWebSearchHit {
  title: string;
  uri: string;
  snippet: string;
  provider: 'tavily' | 'bing' | 'wikipedia';
}

export interface FreeWebSearchResult {
  hits: FreeWebSearchHit[];
  sources: MarkingSchemeSource[];
  contextText: string;
}

const BLOCKED_HOST_PATTERNS = [
  'youjizz',
  'pornhub',
  'xvideos',
  'xnxx',
  'xhamster',
  'redtube',
  'brazzers',
  'onlyfans',
  'buttercupstraining',
  'betfredb-hive',
  'thebhive.net',
  'learndirect.',
  'atomlms.co.uk',
];

const TRUSTED_EXAM_HOSTS = [
  'cambridgeinternational.org',
  'pearson.com',
  'aqa.org.uk',
  'ocr.org.uk',
  'ibo.org',
  'wjec.co.uk',
  'eduqas.co.uk',
  'physicsandmathstutor.com',
  'savemyexams.com',
  'papacambridge.com',
  'gceguide',
  'pastpapers',
  'dynamicpapers.com',
  'xtremepape',
  'revisionworld.com',
  'wikipedia.org',
  'britishcouncil',
  'ielts.org',
];

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function decodeBingRedirectUrl(rawUrl: string): string | null {
  const unescaped = rawUrl.replace(/&amp;/g, '&').trim();
  const match = /[?&]u=a1([^&]+)/.exec(unescaped);
  if (match && match[1]) {
    try {
      const normalized = match[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded =
        normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const decoded = new TextDecoder().decode(bytes);
      return sanitizeHttpUrl(decoded);
    } catch {
      return sanitizeHttpUrl(unescaped);
    }
  }
  return sanitizeHttpUrl(unescaped);
}

function isBlockedHost(uri: string): boolean {
  const lower = uri.toLowerCase();
  return BLOCKED_HOST_PATTERNS.some((pat) => lower.includes(pat));
}

function scoreSearchHitRelevance(
  hit: FreeWebSearchHit,
  keywords: string[]
): number {
  const haystack = `${hit.title} ${hit.uri} ${hit.snippet}`.toLowerCase();
  let score = 0;

  for (const kw of keywords) {
    if (kw.length >= 2 && haystack.includes(kw.toLowerCase())) {
      score += kw.length >= 4 ? 3 : 1;
    }
  }

  if (TRUSTED_EXAM_HOSTS.some((host) => hit.uri.toLowerCase().includes(host))) {
    score += 4;
  }
  if (
    haystack.includes('mark scheme') ||
    haystack.includes('marking scheme') ||
    haystack.includes('past paper') ||
    haystack.includes('syllabus') ||
    haystack.includes('examiner')
  ) {
    score += 2;
  }
  return score;
}

export function extractQueryKeywords(query: string): string[] {
  const stopWords = new Set([
    'official',
    'mark',
    'scheme',
    'marking',
    'criteria',
    'page',
    'paper',
    'exam',
    'the',
    'and',
    'for',
    'with',
  ]);
  return query
    .split(/[^a-zA-Z0-9/+-]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !stopWords.has(token.toLowerCase()));
}

export function parseBingHtmlSearchResults(
  html: string,
  keywords: string[]
): FreeWebSearchHit[] {
  if (!html) return [];
  const hits: FreeWebSearchHit[] = [];
  const seenUris = new Set<string>();
  const blockMatches = html.matchAll(/<li class="b_algo"[\s\S]*?<\/li>/gi);

  for (const block of blockMatches) {
    const chunk = block[0];
    const anchorMatch =
      /<h2[^>]*>[\s\S]*?<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(
        chunk
      );
    if (!anchorMatch) continue;

    const uri = decodeBingRedirectUrl(anchorMatch[1]);
    if (!uri || seenUris.has(uri) || isBlockedHost(uri)) continue;

    const title = decodeHtmlEntities(anchorMatch[2]).slice(0, 140);
    if (!title) continue;

    const snippetMatch =
      /<div class="b_caption"[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i.exec(chunk) ??
      /<p[^>]*>([\s\S]*?)<\/p>/i.exec(chunk);
    const snippet = snippetMatch
      ? decodeHtmlEntities(snippetMatch[1]).slice(0, 280)
      : '';

    const candidate: FreeWebSearchHit = {
      title,
      uri,
      snippet,
      provider: 'bing',
    };

    if (scoreSearchHitRelevance(candidate, keywords) >= 3) {
      seenUris.add(uri);
      hits.push(candidate);
    }
  }

  return hits.sort(
    (a, b) =>
      scoreSearchHitRelevance(b, keywords) - scoreSearchHitRelevance(a, keywords)
  );
}

export function parseWikipediaSearchResults(
  jsonText: string,
  keywords: string[]
): FreeWebSearchHit[] {
  if (!jsonText) return [];
  try {
    const parsed = JSON.parse(jsonText) as {
      query?: {
        search?: Array<{ title?: string; snippet?: string }>;
      };
    };
    const items = parsed?.query?.search ?? [];
    const hits: FreeWebSearchHit[] = [];

    for (const item of items.slice(0, 4)) {
      const title = String(item.title ?? '').trim();
      if (!title) continue;
      const uri = sanitizeHttpUrl(
        `https://en.wikipedia.org/wiki/${encodeURIComponent(
          title.replace(/\s+/g, '_')
        )}`
      );
      if (!uri) continue;
      const snippet = decodeHtmlEntities(String(item.snippet ?? '')).slice(
        0,
        280
      );
      const hit: FreeWebSearchHit = {
        title: `${title} — Wikipedia`,
        uri,
        snippet,
        provider: 'wikipedia',
      };
      if (scoreSearchHitRelevance(hit, keywords) >= 2) {
        hits.push(hit);
      }
    }
    return hits;
  } catch {
    return [];
  }
}

export function resolveTavilyApiKey(explicitKey?: string): string {
  const fromArg = sanitizeSecretValue(explicitKey);
  if (fromArg && fromArg !== 'MY_TAVILY_API_KEY') return fromArg;
  if (typeof process !== 'undefined' && process.env) {
    const fromEnv = sanitizeSecretValue(process.env.TAVILY_API_KEY);
    if (fromEnv && fromEnv !== 'MY_TAVILY_API_KEY') return fromEnv;
  }
  return '';
}

export function isTavilyConfigured(explicitKey?: string): boolean {
  return resolveTavilyApiKey(explicitKey).length > 0;
}

export function parseTavilySearchResults(
  jsonText: string,
  keywords: string[]
): FreeWebSearchHit[] {
  if (!jsonText) return [];
  try {
    const parsed = JSON.parse(jsonText) as {
      results?: Array<{
        title?: unknown;
        url?: unknown;
        content?: unknown;
        score?: unknown;
      }>;
    };
    const items = Array.isArray(parsed?.results) ? parsed.results : [];
    const hits: FreeWebSearchHit[] = [];
    const seenUris = new Set<string>();

    for (const item of items) {
      const uri = sanitizeHttpUrl(String(item?.url ?? '').trim());
      if (!uri || seenUris.has(uri) || isBlockedHost(uri)) continue;

      const title = decodeHtmlEntities(String(item?.title ?? '')).slice(0, 140);
      if (!title) continue;

      const snippet = decodeHtmlEntities(String(item?.content ?? '')).slice(
        0,
        320
      );
      const hit: FreeWebSearchHit = {
        title,
        uri,
        snippet,
        provider: 'tavily',
      };
      if (keywords.length === 0 || scoreSearchHitRelevance(hit, keywords) >= 2) {
        seenUris.add(uri);
        hits.push(hit);
      }
    }

    return hits.sort(
      (a, b) =>
        scoreSearchHitRelevance(b, keywords) - scoreSearchHitRelevance(a, keywords)
    );
  } catch {
    return [];
  }
}

export async function searchTavilyWeb(params: {
  query: string;
  keywords?: string[];
  maxResults?: number;
  apiKey?: string;
  timeoutMs?: number;
}): Promise<FreeWebSearchHit[]> {
  const apiKey = resolveTavilyApiKey(params.apiKey);
  if (!apiKey) return [];

  const query = params.query.trim().slice(0, 300);
  if (!query) return [];

  const maxResults = Math.min(10, Math.max(1, params.maxResults ?? 5));
  const keywords =
    params.keywords && params.keywords.length > 0
      ? params.keywords
      : extractQueryKeywords(query);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 6000);
  try {
    const res = await fetch(TAVILY_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query,
        search_depth: 'basic',
        max_results: maxResults,
        include_answer: false,
        include_images: false,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const text = await res.text();
    return parseTavilySearchResults(text, keywords).slice(0, maxResults);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export function buildExamSearchQueries(
  paper: Pick<PastPaper, 'board' | 'subject' | 'paperCode' | 'session' | 'level'>
): { webQuery: string; wikiQuery: string; keywords: string[] } {
  const webQuery = `${paper.board} ${paper.paperCode} ${paper.subject} mark scheme ${paper.session}`.trim();
  const wikiQuery = `${paper.board} ${paper.level} ${paper.subject}`.trim();
  const keywords = extractQueryKeywords(
    `${paper.board} ${paper.subject} ${paper.paperCode} ${paper.level} ${paper.session}`
  );
  return { webQuery, wikiQuery, keywords };
}

async function fetchTextWithTimeout(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 4500
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchFreeWeb(params: {
  query: string;
  wikiQuery?: string;
  keywords?: string[];
  maxResults?: number;
  tavilyApiKey?: string;
}): Promise<FreeWebSearchResult> {
  const keywords =
    params.keywords && params.keywords.length > 0
      ? params.keywords
      : extractQueryKeywords(params.query);
  const maxResults = Math.min(8, Math.max(1, params.maxResults ?? 5));

  const formatResult = (hits: FreeWebSearchHit[]): FreeWebSearchResult => ({
    hits,
    sources: hits.map((hit) => ({ title: hit.title, uri: hit.uri })),
    contextText:
      hits.length > 0
        ? hits
            .map(
              (h, idx) =>
                `[${idx + 1}] ${h.title} (${h.uri})${h.snippet ? `\n    ${h.snippet}` : ''}`
            )
            .join('\n')
        : '',
  });

  // Prefer Tavily Search API when TAVILY_API_KEY is configured
  if (isTavilyConfigured(params.tavilyApiKey)) {
    const tavilyHits = await searchTavilyWeb({
      query: params.query,
      keywords,
      maxResults,
      apiKey: params.tavilyApiKey,
    });
    if (tavilyHits.length > 0) {
      return formatResult(tavilyHits);
    }
  }

  const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(params.query)}`;
  const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    params.wikiQuery || params.query
  )}&srlimit=3&format=json`;

  const [bingHtml, wikiJson] = await Promise.all([
    fetchTextWithTimeout(bingUrl, {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    }),
    fetchTextWithTimeout(wikiUrl, {
      'User-Agent': 'MarkMateExamChecker/1.0 (+https://markmate.app)',
      Accept: 'application/json',
    }),
  ]);

  const combined: FreeWebSearchHit[] = [];
  const seenUris = new Set<string>();

  for (const hit of [
    ...(bingHtml ? parseBingHtmlSearchResults(bingHtml, keywords) : []),
    ...(wikiJson ? parseWikipediaSearchResults(wikiJson, keywords) : []),
  ]) {
    if (seenUris.has(hit.uri)) continue;
    seenUris.add(hit.uri);
    combined.push(hit);
    if (combined.length >= maxResults) break;
  }

  return formatResult(combined);
}
