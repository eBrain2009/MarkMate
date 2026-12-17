import type { AiModelPreference, MarkingSchemeSource } from '../types.ts';

export const DEFAULT_OPENROUTER_MODEL = 'openrouter/free';
export const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions';

export const FREE_VISION_MODEL_CANDIDATES = [
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'google/gemma-4-26b-a4b-it:free',
  'openrouter/free',
] as const;

export const DEEPSEEK_FREE_MODEL_CANDIDATES = [
  'deepseek/deepseek-r1-0528:free',
  'deepseek/deepseek-chat-v3-0324:free',
  'tngtech/deepseek-r1t2-chimera:free',
] as const;

export const FREE_TEXT_MODEL_FALLBACKS = [
  ...FREE_VISION_MODEL_CANDIDATES,
  'z-ai/glm-5.3:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
] as const;

export function sanitizeSecretValue(raw: string | undefined): string {
  if (!raw) return '';
  let trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function normalizeOpenRouterModel(rawModel: string | undefined): string {
  const cleaned = sanitizeSecretValue(rawModel).replace(/:online$/i, '');
  if (!cleaned) {
    return DEFAULT_OPENROUTER_MODEL;
  }
  if (
    cleaned === 'meta/muse-ember-1.1' ||
    cleaned === 'meta/muse-ember-1.1:free'
  ) {
    return DEFAULT_OPENROUTER_MODEL;
  }
  return cleaned;
}

export function getOpenRouterModelCandidates(params: {
  configuredModel?: string;
  preference?: AiModelPreference;
  requiresVision?: boolean;
}): string[] {
  const ordered: string[] = [];
  const pushUnique = (slug: string | undefined) => {
    const clean = (slug ?? '').trim();
    if (clean && !ordered.includes(clean)) {
      ordered.push(clean);
    }
  };

  const normalized = normalizeOpenRouterModel(params.configuredModel);

  if (params.preference === 'deepseek-free') {
    if (!params.requiresVision) {
      for (const ds of DEEPSEEK_FREE_MODEL_CANDIDATES) {
        pushUnique(ds);
      }
      if (normalized !== DEFAULT_OPENROUTER_MODEL) {
        pushUnique(normalized);
      }
      for (const fb of FREE_TEXT_MODEL_FALLBACKS) {
        pushUnique(fb);
      }
      return ordered;
    }
    // Vision grading step: use verified free vision models, plus configured model if explicitly set
    for (const v of FREE_VISION_MODEL_CANDIDATES) {
      pushUnique(v);
    }
    if (normalized !== DEFAULT_OPENROUTER_MODEL) {
      pushUnique(normalized);
    }
    return ordered;
  }

  if (normalized !== DEFAULT_OPENROUTER_MODEL) {
    pushUnique(normalized);
  }
  if (params.requiresVision) {
    for (const v of FREE_VISION_MODEL_CANDIDATES) {
      pushUnique(v);
    }
  } else {
    for (const fb of FREE_TEXT_MODEL_FALLBACKS) {
      pushUnique(fb);
    }
  }
  pushUnique(DEFAULT_OPENROUTER_MODEL);
  return ordered;
}

export interface BuildOpenRouterChatPayloadParams {
  model: string;
  messages: Array<{
    role: 'system' | 'user';
    content: string | OpenRouterContentPart[];
  }>;
  useWebPlugin?: boolean;
  reasoningEffort?: 'low' | 'medium';
  responseFormat?: Record<string, unknown>;
  maxTokens?: number;
  temperature?: number;
}

export function buildOpenRouterChatPayload(
  params: BuildOpenRouterChatPayloadParams
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: normalizeOpenRouterModel(params.model),
    messages: params.messages,
    temperature: params.temperature ?? 0.2,
    max_tokens: params.maxTokens ?? 4096,
  };

  if (params.useWebPlugin) {
    body.plugins = [{ id: 'web', max_results: 4 }];
  }
  if (params.reasoningEffort) {
    body.reasoning = { effort: params.reasoningEffort, exclude: true };
  }
  if (params.responseFormat) {
    body.response_format = params.responseFormat;
  }

  return body;
}

export function isValidInlineImageDataUrl(dataUrl: string): boolean {
  return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl);
}

export function sanitizeHttpUrl(rawUri: string | undefined): string | null {
  if (!rawUri) return null;
  try {
    const parsed = new URL(rawUri);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export interface OpenRouterUrlAnnotation {
  type?: string;
  url_citation?: {
    url?: string;
    title?: string;
    content?: string;
  };
  url?: string;
  title?: string;
}

export function extractSourcesFromOpenRouterAnnotations(
  annotations: unknown
): MarkingSchemeSource[] {
  if (!Array.isArray(annotations)) return [];
  const seenUris = new Set<string>();
  const sources: MarkingSchemeSource[] = [];

  for (const item of annotations as OpenRouterUrlAnnotation[]) {
    if (!item || typeof item !== 'object') continue;
    const rawUrl = item.url_citation?.url ?? item.url;
    const rawTitle = item.url_citation?.title ?? item.title;
    const uri = sanitizeHttpUrl(rawUrl);
    if (!uri || seenUris.has(uri)) continue;
    seenUris.add(uri);
    sources.push({
      title: String(rawTitle || uri).trim().slice(0, 140),
      uri,
    });
  }

  return sources;
}

export type OpenRouterContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export function buildMultimodalUserContent(params: {
  text?: string;
  imageDataUrls?: string[];
  segments?: Array<
    | { kind: 'text'; text: string }
    | { kind: 'image'; dataUrl: string }
  >;
}): string | OpenRouterContentPart[] {
  if (params.segments && params.segments.length > 0) {
    const parts: OpenRouterContentPart[] = [];
    for (const seg of params.segments) {
      if (seg.kind === 'text' && seg.text.trim()) {
        parts.push({ type: 'text', text: seg.text });
      } else if (seg.kind === 'image' && isValidInlineImageDataUrl(seg.dataUrl)) {
        parts.push({ type: 'image_url', image_url: { url: seg.dataUrl } });
      }
    }
    if (parts.length === 1 && parts[0].type === 'text') {
      return parts[0].text;
    }
    return parts;
  }

  const validImages = (params.imageDataUrls ?? []).filter(
    isValidInlineImageDataUrl
  );
  const text = (params.text ?? '').trim();

  if (validImages.length === 0) {
    return text;
  }

  const parts: OpenRouterContentPart[] = [];
  for (const img of validImages) {
    parts.push({ type: 'image_url', image_url: { url: img } });
  }
  if (text) {
    parts.push({ type: 'text', text });
  }
  return parts;
}

export function extractOpenRouterMessageText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (
          part &&
          typeof part === 'object' &&
          'text' in part &&
          typeof (part as { text?: unknown }).text === 'string'
        ) {
          return (part as { text: string }).text;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

export function parseOpenRouterJson<T>(
  rawText: string | undefined,
  context: string
): T {
  let cleaned = (rawText ?? '').trim();

  // Strip reasoning tags if a model emits <think>...</think>
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  if (cleaned.startsWith('```')) {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }

  if (cleaned) {
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        const sliced = cleaned.slice(firstBrace, lastBrace + 1);
        try {
          return JSON.parse(sliced) as T;
        } catch {
          // Fall through to error
        }
      }
      throw new Error(
        `OpenRouter model returned malformed JSON while ${context}. Please retry.`
      );
    }
  }

  return {} as T;
}

export function classifySafeApiError(
  err: unknown,
  fallback: string
): { status: number; message: string } {
  const errObj =
    err && typeof err === 'object'
      ? (err as {
          status?: unknown;
          statusCode?: unknown;
          name?: unknown;
          message?: unknown;
        })
      : {};

  const statusCode =
    typeof errObj.status === 'number'
      ? errObj.status
      : typeof errObj.statusCode === 'number'
        ? errObj.statusCode
        : undefined;

  const rawMessage = err instanceof Error ? err.message : fallback;
  let message = rawMessage || fallback;
  const lower = message.toLowerCase();

  const isUnauthorized =
    statusCode === 401 ||
    errObj.name === 'AuthenticationError' ||
    /\b401\b/.test(message) ||
    lower.includes('unauthorized') ||
    lower.includes('invalid_api_key') ||
    lower.includes('invalid api key') ||
    lower.includes('user not found');

  if (isUnauthorized) {
    if (
      lower.includes('dodo') ||
      fallback.toLowerCase().includes('dodo') ||
      fallback.toLowerCase().includes('billing') ||
      fallback.toLowerCase().includes('payment')
    ) {
      return {
        status: 400,
        message:
          'Dodo Payments authentication failed (401 Unauthorized). Check that DODO_PAYMENTS_API_KEY in Settings > Secrets is valid, has no extra spaces, and matches DODO_PAYMENTS_ENV (test_mode vs live_mode).',
      };
    }
    if (
      lower.includes('openrouter') ||
      fallback.toLowerCase().includes('openrouter') ||
      fallback.toLowerCase().includes('examiner') ||
      fallback.toLowerCase().includes('mark scheme') ||
      fallback.toLowerCase().includes('speaking')
    ) {
      return {
        status: 400,
        message:
          'OpenRouter authentication failed (401 Unauthorized). Verify OPENROUTER_API_KEY in Settings > Secrets is valid and active.',
      };
    }
    return {
      status: 400,
      message:
        'External service authentication failed (401 Unauthorized). Verify your API key in Settings > Secrets.',
    };
  }

  if (
    message.includes('OPENROUTER_API_KEY') ||
    message.includes('GEMINI_API_KEY') ||
    message.includes('DODO_PAYMENTS_API_KEY') ||
    message.includes('DODO_PRO_PRODUCT_ID') ||
    message.includes('API_KEY_INVALID') ||
    message.includes('API key not valid') ||
    message.includes('PERMISSION_DENIED') ||
    message.includes('not configured')
  ) {
    return { status: 400, message };
  }

  if (
    statusCode === 402 ||
    lower.includes('insufficient credits') ||
    message.includes('402')
  ) {
    return {
      status: 400,
      message:
        'OpenRouter account credits are insufficient for the selected model. Remove custom paid OPENROUTER_MODEL overrides (or set openrouter/free) to run checks via the free tier.',
    };
  }

  if (
    statusCode === 429 ||
    message.includes('RESOURCE_EXHAUSTED') ||
    message.includes('429')
  ) {
    return {
      status: 429,
      message:
        'AI API rate limit reached. Please wait a moment and try again.',
    };
  }

  if (
    statusCode === 404 ||
    message.includes('NOT_FOUND') ||
    message.includes('404')
  ) {
    return {
      status: 400,
      message: `Model or resource request failed (${message.slice(0, 180)}).`,
    };
  }

  if (message.length > 400) {
    message = message.slice(0, 400);
  }

  return { status: 500, message };
}
