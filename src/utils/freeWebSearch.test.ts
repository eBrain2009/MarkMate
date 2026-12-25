import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExamSearchQueries,
  decodeBingRedirectUrl,
  DEEPSEEK_SEARCH_API_URL,
  isDeepSeekSearchConfigured,
  parseBingHtmlSearchResults,
  parseDeepSeekSearchResults,
  parseWikipediaSearchResults,
  searchFreeWeb,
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

test('isDeepSeekSearchConfigured ignores empty and placeholder keys', () => {
  assert.equal(isDeepSeekSearchConfigured(''), false);
  assert.equal(isDeepSeekSearchConfigured('   '), false);
  assert.equal(isDeepSeekSearchConfigured('MY_DEEPSEEK_API_KEY'), false);
  assert.equal(isDeepSeekSearchConfigured('"sk-test-key"'), true);
});

test('parseDeepSeekSearchResults rejects unsafe/blocked URLs, prefers summary over snippet, and ranks official boards first', () => {
  const payload = JSON.stringify({
    results: [
      {
        title: 'Blocked spam',
        url: 'https://www.onlyfans.com/spam',
        snippet: 'Cambridge 9709 mark scheme',
        rerank_score: 2.9,
      },
      {
        title: 'Bad scheme',
        url: 'javascript:alert(1)',
        snippet: 'Cambridge 9709 mark scheme',
        rerank_score: 2.9,
      },
      {
        title: 'Random forum notes',
        url: 'https://example.com/notes',
        snippet: 'Notes for Cambridge 9709 Mathematics.',
        rerank_score: 1.2,
      },
      {
        title: 'Cambridge 9709 Mark Scheme 2024',
        url: 'https://www.cambridgeinternational.org/9709-ms-2024.pdf',
        snippet: 'Short snippet.',
        summary: 'Official Cambridge CAIE 9709 Mathematics May/June 2024 mark scheme.',
        rerank_score: 2.6,
      },
    ],
  });

  const hits = parseDeepSeekSearchResults(payload, ['Cambridge', '9709', 'Mathematics']);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].provider, 'deepseek');
  assert.equal(hits[0].uri, 'https://www.cambridgeinternational.org/9709-ms-2024.pdf');
  assert.match(hits[0].snippet, /Official Cambridge CAIE 9709/);
});

test('searchFreeWeb prioritizes DeepSeek Web Search when key is configured and sends expected JSON payload', async () => {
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
            summary: 'Official Edexcel Mathematics 9MA0 mark scheme.',
            rerank_score: 2.75,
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
      deepseekApiKey: 'sk-ds-test-key-123',
      maxResults: 4,
    });
    assert.equal(capturedUrl, DEEPSEEK_SEARCH_API_URL);
    assert.equal(capturedAuth, 'Bearer sk-ds-test-key-123');
    assert.equal(capturedBody.query, 'Edexcel 9MA0 Mathematics mark scheme 2024');
    assert.equal(capturedBody.count, 4);
    assert.equal(capturedBody.need_content, false);
    assert.equal(res.hits.length, 1);
    assert.equal(res.hits[0].provider, 'deepseek');
    assert.match(res.sources[0].uri, /qualifications\.pearson\.com/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFreeWeb falls back to Bing/Wikipedia when DeepSeek Web Search returns non-OK', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === DEEPSEEK_SEARCH_API_URL) {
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
      deepseekApiKey: 'sk-ds-test-key-123',
    });
    assert.equal(res.hits.length, 1);
    assert.equal(res.hits[0].provider, 'bing');
    assert.match(res.sources[0].uri, /ocr\.org\.uk/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
