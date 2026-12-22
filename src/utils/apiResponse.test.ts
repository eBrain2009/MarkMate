import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiGatewayHtmlError, parseApiJsonResponse } from './apiResponse.ts';

test('parseApiJsonResponse parses valid 200 JSON responses', async () => {
  const res = new Response(JSON.stringify({ ok: true, count: 3 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await parseApiJsonResponse<{ ok: boolean; count: number }>(
    res,
    'Request failed'
  );
  assert.equal(data.ok, true);
  assert.equal(data.count, 3);
});

test('parseApiJsonResponse surfaces JSON API error field on 4xx/5xx', async () => {
  const res = new Response(
    JSON.stringify({ error: 'GEMINI_API_KEY is missing.' }),
    {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }
  );
  await assert.rejects(
    () => parseApiJsonResponse(res, 'Fallback error'),
    /GEMINI_API_KEY is missing\./
  );
});

test('parseApiJsonResponse converts <!doctype html> response into ApiGatewayHtmlError', async () => {
  const res = new Response('<!doctype html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => parseApiJsonResponse(res, 'Examiner check failed'),
    (err: unknown) => {
      assert.ok(err instanceof ApiGatewayHtmlError);
      assert.doesNotMatch(err.message, /Unexpected token/i);
      return true;
    }
  );
});

test('parseApiJsonResponse explains HTTP 413 and 504 HTML proxy responses clearly', async () => {
  const res413 = new Response('<!DOCTYPE html><html>413 Too Large</html>', {
    status: 413,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => parseApiJsonResponse(res413, 'Examiner check failed'),
    /HTTP 413/
  );

  const res504 = new Response('<!doctype html><html>504 Timeout</html>', {
    status: 504,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => parseApiJsonResponse(res504, 'Examiner check failed'),
    /HTTP 504/
  );
});

test('parseApiJsonResponse explains HTTP 405 static-host routing errors clearly', async () => {
  const empty405 = new Response('', { status: 405 });
  await assert.rejects(
    () => parseApiJsonResponse(empty405, 'Failed to generate AI marking scheme'),
    /HTTP 405.*functions\/api/i
  );

  const html405 = new Response('<!doctype html><html>405 Not Allowed</html>', {
    status: 405,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => parseApiJsonResponse(html405, 'Failed to generate AI marking scheme'),
    /HTTP 405.*Cloudflare Pages Functions/i
  );
});
