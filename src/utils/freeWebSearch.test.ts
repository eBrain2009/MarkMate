import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExamSearchQueries,
  decodeBingRedirectUrl,
  parseBingHtmlSearchResults,
  parseWikipediaSearchResults,
  searchFreeWeb,
} from './freeWebSearch.ts';

test('decodeBingRedirectUrl extracts and sanitizes base64 destination URLs', () => {
  const encoded = Buffer.from('https://www.aqa.org.uk/find-past-papers-and-mark-schemes').toString(
    'base64'
  );
  const bingHref = `https://www.bing.com/ck/a?!&amp;&amp;u=a1${encoded}&amp;ntb=1`;
  assert.equal(
    decodeBingRedirectUrl(bingHref),
    'https://www.aqa.org.uk/find-past-papers-and-mark-schemes'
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
