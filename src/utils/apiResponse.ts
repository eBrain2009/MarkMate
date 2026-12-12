export class ApiGatewayHtmlError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiGatewayHtmlError';
    this.status = status;
  }
}

export async function parseApiJsonResponse<T>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  const looksLikeHtml =
    trimmed.startsWith('<!') ||
    trimmed.toLowerCase().startsWith('<html') ||
    trimmed.startsWith('<') ||
    contentType.includes('text/html');

  if (looksLikeHtml) {
    if (res.status === 413) {
      throw new ApiGatewayHtmlError(
        413,
        'The page image payload exceeded the server request limit (HTTP 413). Retrying with fewer pages per batch.'
      );
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new ApiGatewayHtmlError(
        res.status,
        `The AI Examiner request timed out or the gateway was temporarily unavailable (HTTP ${res.status}).`
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new ApiGatewayHtmlError(
        res.status,
        'Your preview or Firebase session expired. Refresh the page, sign in again, and retry.'
      );
    }
    if (res.status === 404) {
      throw new ApiGatewayHtmlError(
        404,
        'Examiner API route returned 404 HTML. Please refresh the app so the latest server routes are active.'
      );
    }
    throw new ApiGatewayHtmlError(
      res.status || 502,
      res.redirected
        ? 'The request was redirected to an HTML page (preview session may have expired). Please refresh the page and sign in again.'
        : `Server returned an HTML page (HTTP ${res.status || 'unknown'}) instead of JSON. Refresh the page and try again.`
    );
  }

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`${fallbackError} (HTTP ${res.status})`);
    }
    return {} as T;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error(
      !res.ok
        ? `${fallbackError} (HTTP ${res.status})`
        : `${fallbackError}: invalid JSON response from server.`
    );
  }

  if (!res.ok) {
    const errMsg =
      parsed &&
      typeof parsed === 'object' &&
      'error' in parsed &&
      typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `${fallbackError} (HTTP ${res.status})`;
    throw new ApiGatewayHtmlError(res.status, errMsg);
  }

  return parsed as T;
}
