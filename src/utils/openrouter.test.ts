import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMultimodalUserContent,
  buildOpenRouterChatPayload,
  classifySafeApiError,
  DEFAULT_OPENROUTER_MODEL,
  extractOpenRouterMessageText,
  extractSourcesFromOpenRouterAnnotations,
  getOpenRouterModelCandidates,
  normalizeOpenRouterModel,
  parseOpenRouterJson,
  sanitizeSecretValue,
} from './openrouter.ts';

test('sanitizeSecretValue strips surrounding whitespace and quotes', () => {
  assert.equal(sanitizeSecretValue('  "sk-or-v1-abc" \n'), 'sk-or-v1-abc');
  assert.equal(sanitizeSecretValue("  'dp_live_123'  "), 'dp_live_123');
  assert.equal(sanitizeSecretValue(undefined), '');
});

test('normalizeOpenRouterModel resolves free router default and strips :online', () => {
  assert.equal(normalizeOpenRouterModel(undefined), DEFAULT_OPENROUTER_MODEL);
  assert.equal(normalizeOpenRouterModel(''), 'openrouter/free');
  assert.equal(
    normalizeOpenRouterModel('meta/muse-ember-1.1'),
    'openrouter/free'
  );
  assert.equal(
    normalizeOpenRouterModel('meta/muse-ember-1.1:online'),
    'openrouter/free'
  );
  assert.equal(
    normalizeOpenRouterModel('openai/gpt-4o:online'),
    'openai/gpt-4o'
  );
  assert.equal(
    normalizeOpenRouterModel('  "google/gemma-4-31b-it:free"  '),
    'google/gemma-4-31b-it:free'
  );
});

test('getOpenRouterModelCandidates orders DeepSeek free candidates with verified free fallbacks', () => {
  const dsText = getOpenRouterModelCandidates({
    preference: 'deepseek-free',
    requiresVision: false,
  });
  assert.equal(dsText[0], 'deepseek/deepseek-r1-0528:free');
  assert.ok(dsText.includes('openrouter/free'));

  const autoVision = getOpenRouterModelCandidates({
    preference: 'auto-free',
    requiresVision: true,
  });
  assert.equal(autoVision[0], 'google/gemma-4-31b-it:free');
  assert.ok(autoVision.includes('nvidia/nemotron-3.5-super-vl:free'));
  assert.ok(autoVision.includes('openrouter/free'));
});

test('buildOpenRouterChatPayload omits web plugins by default and attaches web plugin when requested', () => {
  const modelOnly = buildOpenRouterChatPayload({
    model: 'google/gemma-4-31b-it:free:online',
    messages: [{ role: 'user', content: 'Grade this past paper page.' }],
    reasoningEffort: 'low',
    maxTokens: 2048,
  });

  assert.equal(modelOnly.model, 'google/gemma-4-31b-it:free');
  assert.equal('plugins' in modelOnly, false);
  assert.deepEqual(modelOnly.reasoning, { effort: 'low', exclude: true });
  assert.equal(modelOnly.max_tokens, 2048);

  const webEnabled = buildOpenRouterChatPayload({
    model: 'openrouter/free',
    messages: [{ role: 'user', content: 'Find Edexcel WPH11/01 mark scheme.' }],
    useWebPlugin: true,
  });
  assert.deepEqual(webEnabled.plugins, [{ id: 'web', max_results: 4 }]);
});

test('extractSourcesFromOpenRouterAnnotations filters valid HTTP(S) citations and deduplicates', () => {
  const sources = extractSourcesFromOpenRouterAnnotations([
    {
      type: 'url_citation',
      url_citation: {
        url: 'https://pastpapers.co/cambridge-9709-ms',
        title: 'Cambridge 9709 Mark Scheme',
      },
    },
    {
      type: 'url_citation',
      url_citation: {
        url: 'https://pastpapers.co/cambridge-9709-ms',
        title: 'Duplicate',
      },
    },
    {
      type: 'url_citation',
      url_citation: {
        url: 'javascript:alert(1)',
        title: 'Bad scheme',
      },
    },
  ]);

  assert.equal(sources.length, 1);
  assert.equal(sources[0].uri, 'https://pastpapers.co/cambridge-9709-ms');
  assert.equal(sources[0].title, 'Cambridge 9709 Mark Scheme');
});

test('buildMultimodalUserContent attaches valid data URL images alongside prompt text', () => {
  const png = 'data:image/png;base64,AAAA';
  const content = buildMultimodalUserContent({
    text: 'Check this page',
    imageDataUrls: [png, 'https://unsafe.example.com/x.png'],
  });
  assert.ok(Array.isArray(content));
  assert.equal(content.length, 2);
  assert.deepEqual(content[0], { type: 'image_url', image_url: { url: png } });
  assert.deepEqual(content[1], { type: 'text', text: 'Check this page' });
});

test('parseOpenRouterJson handles markdown fences, think blocks, and trailing text', () => {
  const raw =
    '<think>internal reasoning</think>\n```json\n{"annotations": [], "criteria": []}\n```\nDone.';
  const parsed = parseOpenRouterJson<{ annotations: unknown[]; criteria: unknown[] }>(
    raw,
    'testing parser'
  );
  assert.deepEqual(parsed, { annotations: [], criteria: [] });
});

test('extractOpenRouterMessageText handles string and array parts', () => {
  assert.equal(extractOpenRouterMessageText('hello'), 'hello');
  assert.equal(
    extractOpenRouterMessageText([{ type: 'text', text: 'line1' }, { type: 'text', text: 'line2' }]),
    'line1\nline2'
  );
});

test('classifySafeApiError converts 401 AuthenticationError into clean HTTP 400 guidance', () => {
  const dodoErr = Object.assign(new Error('401 {"error":"Unauthorized"}'), {
    name: 'AuthenticationError',
    status: 401,
  });
  const resDodo = classifySafeApiError(dodoErr, 'Could not create Dodo checkout.');
  assert.equal(resDodo.status, 400);
  assert.match(resDodo.message, /Dodo Payments authentication failed/i);
  assert.match(resDodo.message, /DODO_PAYMENTS_ENV/);

  const orErr = Object.assign(new Error('401 Unauthorized'), { status: 401 });
  const resOr = classifySafeApiError(orErr, 'Examiner check failed.');
  assert.equal(resOr.status, 400);
  assert.match(resOr.message, /OPENROUTER_API_KEY/i);
});
