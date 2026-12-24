import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExamSearchQueries,
  decodeBingRedirectUrl,
  isTavilyConfigured,
  parseBingHtmlSearchResults,
  parseTavilySearchResults,
  parseWikipediaSearchResults,
  searchFreeWeb,
  TAVILY_API_URL,
} from './freeWebSearch.ts';

test('decodeBingRedirectUrl extracts and sanitizes base64 destination URLs', () => {
  const encoded = Buffer.from('https://www.ocr.org.uk/qualifications/past-paper-finder/').toString(
    'base64'
  );
  const bingHref = `https://www.bing.com/ck/a?!&amp;&amp;u=a1${encoded}&amp;ntb=1`;
  assert.equal(
    decodeBingRedirectUrl(bingHref),
    'https://www.ocr.org.uk/qualifications/past-paper-finder/'
  );
});

test('parseBingHtmlSearchResults filters spam and keeps relevant exam board hits', () => {
  const html = `
    <ul>
      <li class="b_algo">
        <h2><a href="https://www.youjizz.com/spam">Unrelated Spam</a></h2>
        <div class="b_caption"><p>Spam snippet</p></div>
      </li>
      <li class="b_algo">
        <h2><a href="https://qualifications.pearson.com/en/home.html">Edexcel and BTEC - Pearson qualifications</a></h2>
        <div class="b_caption"><p>Official Edexcel Physics WPH11 past papers and mark scheme resources.</p></div>
      </li>
    </ul>
  `;

  const hits = parseBingHtmlSearchResults(html, ['Edexcel', 'Physics', 'WPH11']);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].uri, 'https://qualifications.pearson.com/en/home.html');
  assert.match(hits[0].snippet, /Edexcel Physics WPH11/);
});

test('parseWikipediaSearchResults extracts clean Wikipedia hits', () => {
  const payload = JSON.stringify({
    query: {
      search: [
        {
          title: 'Cambridge International AS and A Level',
          snippet: 'Academic qualification including <span>Mathematics</span> 9709.',
        },
      ],
    },
  });

  const hits = parseWikipediaSearchResults(payload, ['Cambridge', 'Mathematics']);
  assert.equal(hits.length, 1);
  assert.equal(
    hits[0].uri,
    'https://en.wikipedia.org/wiki/Cambridge_International_AS_and_A_Level'
  );
  assert.match(hits[0].snippet, /Mathematics 9709/);
});

test('searchFreeWeb combines Bing and Wikipedia results without API keys and ignores failures', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('bing.com/search')) {
      return new Response(
        `<li class="b_algo"><h2><a href="https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-mathematics-9709/">Cambridge 9709 Syllabus &amp; Past Papers</a></h2><div class="b_caption"><p>Official Cambridge CAIE 9709 mark scheme and specimen papers.</p></div></li>`,
        { status: 200 }
      );
    }
    if (url.includes('wikipedia.org/w/api.php')) {
      return new Response('', { status: 429 });
    }
    throw new Error(`Unexpected URL ${url}`);
  }) as typeof fetch;

  try {
    const q = buildExamSearchQueries({
      board: 'Cambridge CAIE',
      subject: 'Mathematics',
      paperCode: '9709/12',
      session: 'May/June 2024',
      level: 'A-Level',
    });
    const res = await searchFreeWeb({
      query: q.webQuery,
      wikiQuery: q.wikiQuery,
      keywords: q.keywords,
    });
    assert.equal(res.sources.length, 1);
    assert.match(res.sources[0].uri, /cambridgeinternational\.org/);
    assert.match(res.contextText, /Cambridge 9709/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('isTavilyConfigured ignores empty and placeholder keys', () => {
  assert.equal(isTavilyConfigured(''), false);
  assert.equal(isTavilyConfigured('   '), false);
  assert.equal(isTavilyConfigured('MY_TAVILY_API_KEY'), false);
  assert.equal(isTavilyConfigured('"tvly-test-key"'), true);
});

test('parseTavilySearchResults rejects unsafe/blocked URLs and ranks official boards first', () => {
  const payload = JSON.stringify({
    results: [
      {
        title: 'Blocked spam',
        url: 'https://www.onlyfans.com/spam',
        content: 'Cambridge 9709 mark scheme',
      },
      {
        title: 'Bad scheme',
        url: 'javascript:alert(1)',
        content: 'Cambridge 9709 mark scheme',
      },
      {
        title: 'Random forum notes',
        url: 'https://example.com/notes',
        content: 'Notes for Cambridge 9709 Mathematics.',
      },
      {
        title: 'Cambridge 9709 Mark Scheme 2024',
        url: 'https://www.cambridgeinternational.org/9709-ms-2024.pdf',
        content: 'Official Cambridge CAIE 9709 Mathematics May/June 2024 mark scheme.',
      },
    ],
  });

  const hits = parseTavilySearchResults(payload, ['Cambridge', '9709', 'Mathematics']);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].provider, 'tavily');
  assert.equal(hits[0].uri, 'https://www.cambridgeinternational.org/9709-ms-2024.pdf');
});

test('searchFreeWeb prioritizes Tavily when key is configured and sends Bearer header with basic depth', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> = {};
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    const headers = new Headers(init?.headers);
    capturedAuth = headers.get('Authorization') ?? '';
    capturedBody = init?.body ? JSON.parse(String(init.body)) : {};
    return new Response(
      JSON.stringify({
        results: [
          {
            title: 'Edexcel 9MA0 01 Mark Scheme',
            url: 'https://qualifications.pearson.com/9ma0-01-ms.pdf',
            content: 'Official Edexcel Mathematics 9MA0 mark scheme.',
          },
        ],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  try {
    const res = await searchFreeWeb({
      query: 'Edexcel 9MA0 Mathematics mark scheme 2024',
      keywords: ['Edexcel', '9MA0', 'Mathematics'],
      tavilyApiKey: 'tvly-test-key-123',
    });
    assert.equal(capturedUrl, TAVILY_API_URL);
    assert.equal(capturedAuth, 'Bearer tvly-test-key-123');
    assert.equal(capturedBody.search_depth, 'basic');
    assert.equal(capturedBody.include_answer, false);
    assert.equal(res.hits.length, 1);
    assert.equal(res.hits[0].provider, 'tavily');
    assert.match(res.sources[0].uri, /qualifications\.pearson\.com/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFreeWeb falls back to Bing/Wikipedia when Tavily returns non-OK', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === TAVILY_API_URL) {
      return new Response('rate limited', { status: 429 });
    }
    if (url.includes('bing.com/search')) {
      return new Response(
        `<li class="b_algo"><h2><a href="https://www.ocr.org.uk/qualifications/as-and-a-level/mathematics-a-h240/">OCR Mathematics Past Papers</a></h2><div class="b_caption"><p>Official OCR Mathematics mark scheme resources.</p></div></li>`,
        { status: 200 }
      );
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  try {
    const res = await searchFreeWeb({
      query: 'OCR Mathematics mark scheme',
      keywords: ['OCR', 'Mathematics'],
      tavilyApiKey: 'tvly-test-key-123',
    });
    assert.equal(res.hits.length, 1);
    assert.equal(res.hits[0].provider, 'bing');
    assert.match(res.sources[0].uri, /ocr\.org\.uk/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
