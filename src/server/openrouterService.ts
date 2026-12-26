import type {
  AiModelPreference,
  ExaminerAnnotation,
  MarkingCriterion,
  MarkingSchemeSource,
  PageOcrLayout,
  PastPaper,
} from '../types.ts';
import {
  buildExamSearchQueries,
  isDeepSeekSearchConfigured,
  searchFreeWeb,
} from '../utils/freeWebSearch.ts';
import {
  buildMultimodalUserContent,
  buildOpenRouterChatPayload,
  extractOpenRouterMessageText,
  extractSourcesFromOpenRouterAnnotations,
  getOpenRouterModelCandidates,
  isValidInlineImageDataUrl,
  normalizeOpenRouterModel,
  OPENROUTER_API_URL,
  type OpenRouterContentPart,
  parseOpenRouterJson,
  sanitizeSecretValue,
} from '../utils/openrouter.ts';
import {
  dedupeAnnotations,
  formatOcrPromptMap,
  groundAnnotationsWithOcr,
} from '../utils/ocrGrounding.ts';
import {
  buildMarkSchemeQuery,
  buildModelKnowledgeFallbackScheme,
  sanitizeAnnotations,
  summarizePageScore,
} from '../utils/papers.ts';

export interface ExaminerCheckResult {
  markSchemeSummary: string;
  markSchemeSources: MarkingSchemeSource[];
  groundingMode: 'web' | 'model-knowledge';
  annotations: ExaminerAnnotation[];
  criteria: MarkingCriterion[];
  pageScoreAwarded: number;
  pageScoreTotal: number;
}

export interface BatchPageAnnotationResult {
  pageNumber: number;
  annotations: ExaminerAnnotation[];
  criteria: MarkingCriterion[];
  pageScoreAwarded: number;
  pageScoreTotal: number;
}

export interface OpenRouterRuntimeEnv {
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
  DEEPSEEK_API_KEY?: string;
  APP_URL?: string;
}

class OpenRouterApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'OpenRouterApiError';
    this.status = status;
  }
}

function getRuntimeEnv(env?: OpenRouterRuntimeEnv): OpenRouterRuntimeEnv {
  if (env) return env;
  if (typeof process !== 'undefined' && process.env) {
    return process.env;
  }
  return {};
}

function getOpenRouterConfig(env?: OpenRouterRuntimeEnv): {
  apiKey: string;
  model: string;
  referer: string;
} {
  const resolved = getRuntimeEnv(env);
  const apiKey = sanitizeSecretValue(resolved.OPENROUTER_API_KEY);
  if (!apiKey || apiKey === 'MY_OPENROUTER_API_KEY') {
    throw new OpenRouterApiError(
      400,
      'OPENROUTER_API_KEY is missing. Add your OpenRouter API key in Settings > Secrets to run free OpenRouter AI examiner checks.'
    );
  }
  const model = normalizeOpenRouterModel(resolved.OPENROUTER_MODEL);
  const referer =
    sanitizeSecretValue(resolved.APP_URL) || 'https://markmate.app';
  return { apiKey, model, referer };
}

interface OpenRouterCompletionChoice {
  message?: {
    content?: unknown;
    annotations?: unknown;
  };
}

interface OpenRouterCompletionResponse {
  choices?: OpenRouterCompletionChoice[];
  error?: {
    message?: string;
    code?: number | string;
  };
}

function isNonRetryableOpenRouterError(err: unknown): boolean {
  if (err instanceof OpenRouterApiError) {
    return (
      err.status === 400 ||
      err.status === 401 ||
      err.status === 402 ||
      err.status === 403 ||
      err.status === 404
    );
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('OPENROUTER_API_KEY') ||
    msg.includes('401') ||
    msg.includes('402') ||
    msg.includes('403')
  );
}

async function withOpenRouterRetry<T>(
  fn: () => Promise<T>,
  options?: { maxAttempts?: number }
): Promise<T> {
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 3);
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (isNonRetryableOpenRouterError(err) || attempt === maxAttempts - 1) {
        throw err;
      }
      const status = err instanceof OpenRouterApiError ? err.status : 0;
      const msg = err instanceof Error ? err.message : String(err ?? '');
      const isTransient =
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('502') ||
        msg.includes('fetch failed') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT');
      if (!isTransient) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

function shouldTryNextModelCandidate(err: unknown): boolean {
  if (err instanceof OpenRouterApiError) {
    return (
      err.status === 402 ||
      err.status === 404 ||
      err.status === 429 ||
      err.status === 503
    );
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('402') ||
    msg.includes('404') ||
    msg.includes('429') ||
    msg.includes('Insufficient credits') ||
    msg.includes('No endpoints found')
  );
}

function isAuthError(err: unknown): boolean {
  if (err instanceof OpenRouterApiError && err.status === 401) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    msg.includes('401') ||
    msg.includes('unauthorized') ||
    msg.includes('invalid_api_key') ||
    msg.includes('invalid api key') ||
    msg.includes('user not found')
  );
}

function isFatalAuthOrConfigError(err: unknown): boolean {
  if (isAuthError(err)) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('OPENROUTER_API_KEY');
}

async function callOpenRouterSingleModel(params: {
  model: string;
  apiKey: string;
  referer: string;
  messages: Array<{
    role: 'system' | 'user';
    content: string | OpenRouterContentPart[];
  }>;
  useWebPlugin?: boolean;
  responseFormat?: Record<string, unknown>;
  reasoningEffort?: 'low' | 'medium';
  maxTokens?: number;
}): Promise<{ text: string; sources: MarkingSchemeSource[] }> {
  const body = buildOpenRouterChatPayload({
    model: params.model,
    messages: params.messages,
    useWebPlugin: params.useWebPlugin,
    reasoningEffort: params.reasoningEffort,
    responseFormat: params.responseFormat,
    maxTokens: params.maxTokens,
  });

  const timeoutMs = params.useWebPlugin ? 15_000 : 28_000;

  return withOpenRouterRetry(
    async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let res: Response;
      try {
        res = await fetch(OPENROUTER_API_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': params.referer,
            'X-Title': 'MarkMate',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      const rawBody = await res.text();
    let data: OpenRouterCompletionResponse = {};
    try {
      data = rawBody ? (JSON.parse(rawBody) as OpenRouterCompletionResponse) : {};
    } catch {
      if (!res.ok) {
        throw new OpenRouterApiError(
          res.status,
          `OpenRouter request failed (HTTP ${res.status}).`
        );
      }
    }

    if (!res.ok) {
      const apiMsg =
        data?.error?.message ||
        rawBody.slice(0, 260) ||
        `OpenRouter API returned HTTP ${res.status}`;
      throw new OpenRouterApiError(res.status, apiMsg);
    }

    if (data.error?.message) {
      const codeNum =
        typeof data.error.code === 'number' ? data.error.code : 500;
      throw new OpenRouterApiError(codeNum, data.error.message);
    }

    const choice = data.choices?.[0];
    const text = extractOpenRouterMessageText(choice?.message?.content).trim();
    const sources = extractSourcesFromOpenRouterAnnotations(
      choice?.message?.annotations
    );

      return { text, sources };
    },
    { maxAttempts: params.useWebPlugin ? 1 : 3 }
  );
}

async function callOpenRouterRaw(params: {
  messages: Array<{
    role: 'system' | 'user';
    content: string | OpenRouterContentPart[];
  }>;
  useWebPlugin?: boolean;
  responseFormat?: Record<string, unknown>;
  reasoningEffort?: 'low' | 'medium';
  maxTokens?: number;
  aiModelPreference?: AiModelPreference;
  requiresVision?: boolean;
  env?: OpenRouterRuntimeEnv;
}): Promise<{ text: string; sources: MarkingSchemeSource[] }> {
  const { apiKey, model, referer } = getOpenRouterConfig(params.env);
  const candidates = getOpenRouterModelCandidates({
    configuredModel: model,
    preference: params.aiModelPreference,
    requiresVision: params.requiresVision,
  });

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const candidateModel = candidates[i];
    try {
      return await callOpenRouterSingleModel({
        model: candidateModel,
        apiKey,
        referer,
        messages: params.messages,
        useWebPlugin: params.useWebPlugin,
        responseFormat: params.responseFormat,
        reasoningEffort: params.reasoningEffort,
        maxTokens: params.maxTokens,
      });
    } catch (err) {
      lastError = err;
      if (isAuthError(err)) {
        throw err;
      }
      // Whenever OpenRouter web fetching fails (402 wallet, plugin restriction, 400/404/429/5xx, timeout),
      // exit immediately so caller can drop the web plugin and continue via free search or model knowledge.
      if (params.useWebPlugin) {
        throw err;
      }
      const hasMore = i < candidates.length - 1;
      if (hasMore && shouldTryNextModelCandidate(err)) {
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

async function callOpenRouterWithOptionalImages(params: {
  content: string | OpenRouterContentPart[];
  textOnlyFallbackPrompt: string;
  useWebPlugin?: boolean;
  reasoningEffort?: 'low' | 'medium';
  aiModelPreference?: AiModelPreference;
  requiresVision?: boolean;
  env?: OpenRouterRuntimeEnv;
}): Promise<{ text: string; sources: MarkingSchemeSource[] }> {
  try {
    return await callOpenRouterRaw({
      messages: [{ role: 'user', content: params.content }],
      useWebPlugin: params.useWebPlugin,
      reasoningEffort: params.reasoningEffort ?? 'low',
      aiModelPreference: params.aiModelPreference,
      requiresVision: params.requiresVision,
      env: params.env,
    });
  } catch (err) {
    if (params.useWebPlugin || isAuthError(err)) {
      throw err;
    }
    if (
      typeof params.content !== 'string' &&
      (!isNonRetryableOpenRouterError(err) ||
        (err instanceof OpenRouterApiError &&
          (err.status === 400 || err.status === 422)))
    ) {
      return callOpenRouterRaw({
        messages: [{ role: 'user', content: params.textOnlyFallbackPrompt }],
        useWebPlugin: params.useWebPlugin,
        reasoningEffort: params.reasoningEffort ?? 'low',
        aiModelPreference: params.aiModelPreference,
        requiresVision: false,
        env: params.env,
      });
    }
    throw err;
  }
}

async function callOpenRouterWithAlwaysOnWeb(params: {
  buildPrompt: (webContext: string, usingOwnKnowledge?: boolean) => string;
  imageDataUrls?: string[];
  preferTextOnly?: boolean;
  freeWebSearchQuery: {
    query: string;
    wikiQuery?: string;
    keywords?: string[];
    maxResults?: number;
  };
  reasoningEffort?: 'low' | 'medium';
  aiModelPreference?: AiModelPreference;
  env?: OpenRouterRuntimeEnv;
}): Promise<{
  text: string;
  sources: MarkingSchemeSource[];
  groundingMode: 'web' | 'model-knowledge';
}> {
  const validImages = params.preferTextOnly ? [] : params.imageDataUrls ?? [];

  // When DEEPSEEK_API_KEY is configured, fetch structured web search snippets
  // directly via DeepSeek Web Search before calling OpenRouter.
  if (isDeepSeekSearchConfigured(params.env?.DEEPSEEK_API_KEY)) {
    try {
      const searchRes = await searchFreeWeb({
        ...params.freeWebSearchQuery,
        deepseekApiKey: params.env?.DEEPSEEK_API_KEY,
      });
      if (searchRes.contextText) {
        const groundedPrompt = params.buildPrompt(searchRes.contextText, false);
        const groundedContent =
          validImages.length > 0
            ? buildMultimodalUserContent({
                text: groundedPrompt,
                imageDataUrls: validImages,
              })
            : groundedPrompt;
        const res = await callOpenRouterWithOptionalImages({
          content: groundedContent,
          textOnlyFallbackPrompt: groundedPrompt,
          useWebPlugin: false,
          reasoningEffort: params.reasoningEffort,
          aiModelPreference: params.aiModelPreference,
          requiresVision: validImages.length > 0,
          env: params.env,
        });
        const sources = res.sources.length > 0 ? res.sources : searchRes.sources;
        return {
          text: res.text,
          sources,
          groundingMode: sources.length > 0 ? 'web' : 'model-knowledge',
        };
      }
    } catch (err) {
      if (isFatalAuthOrConfigError(err)) {
        throw err;
      }
      // Fall through cleanly if DeepSeek Web Search fails
    }
  }

  const primaryPrompt = params.buildPrompt('', false);
  const primaryContent =
    validImages.length > 0
      ? buildMultimodalUserContent({
          text: primaryPrompt,
          imageDataUrls: validImages,
        })
      : primaryPrompt;

  try {
    const res = await callOpenRouterWithOptionalImages({
      content: primaryContent,
      textOnlyFallbackPrompt: primaryPrompt,
      useWebPlugin: true,
      reasoningEffort: params.reasoningEffort,
      aiModelPreference: params.aiModelPreference,
      requiresVision: validImages.length > 0,
      env: params.env,
    });
    return {
      text: res.text,
      sources: res.sources,
      groundingMode: res.sources.length > 0 ? 'web' : 'model-knowledge',
    };
  } catch (err) {
    if (isFatalAuthOrConfigError(err)) {
      throw err;
    }

    // OpenRouter web fetching failed (e.g. empty wallet 402, unsupported plugin, timeout, or upstream error):
    // continue cleanly without OpenRouter web plugin, enriching with free public web search if reachable,
    // or proceeding directly with the model's own syllabus & marking knowledge.
    let freeSources: MarkingSchemeSource[] = [];
    let webContext = '';
    try {
      const webRes = await searchFreeWeb({
        ...params.freeWebSearchQuery,
        deepseekApiKey: params.env?.DEEPSEEK_API_KEY,
      });
      freeSources = webRes.sources;
      webContext = webRes.contextText;
    } catch {
      // Proceed cleanly with model-only inference if free web lookup is unavailable
    }

    const usingOwnKnowledge = !webContext;
    const fallbackPrompt = params.buildPrompt(webContext, usingOwnKnowledge);
    const fallbackContent =
      validImages.length > 0
        ? buildMultimodalUserContent({
            text: fallbackPrompt,
            imageDataUrls: validImages,
          })
        : fallbackPrompt;

    const res = await callOpenRouterWithOptionalImages({
      content: fallbackContent,
      textOnlyFallbackPrompt: fallbackPrompt,
      useWebPlugin: false,
      reasoningEffort: params.reasoningEffort,
      aiModelPreference: params.aiModelPreference,
      requiresVision: validImages.length > 0,
      env: params.env,
    });

    const finalSources = res.sources.length > 0 ? res.sources : freeSources;
    return {
      text: res.text,
      sources: finalSources,
      groundingMode: finalSources.length > 0 ? 'web' : 'model-knowledge',
    };
  }
}

async function callOpenRouterStructuredJson<T>(params: {
  messages: Array<{
    role: 'system' | 'user';
    content: string | OpenRouterContentPart[];
  }>;
  schemaName: string;
  schema: Record<string, unknown>;
  context: string;
  reasoningEffort?: 'low' | 'medium';
  aiModelPreference?: AiModelPreference;
  requiresVision?: boolean;
  env?: OpenRouterRuntimeEnv;
}): Promise<T> {
  const jsonSystemMessage = {
    role: 'system' as const,
    content:
      'Respond ONLY with a single valid JSON object matching the requested schema. Do not include markdown fences or commentary.',
  };

  try {
    const res = await callOpenRouterRaw({
      messages: params.messages,
      reasoningEffort: params.reasoningEffort ?? 'low',
      aiModelPreference: params.aiModelPreference,
      requiresVision: params.requiresVision,
      env: params.env,
      responseFormat: {
        type: 'json_schema',
        json_schema: {
          name: params.schemaName,
          strict: true,
          schema: params.schema,
        },
      },
    });
    return parseOpenRouterJson<T>(res.text, params.context);
  } catch (err) {
    if (
      err instanceof OpenRouterApiError &&
      (err.status === 400 || err.status === 422)
    ) {
      try {
        const res = await callOpenRouterRaw({
          messages: [...params.messages, jsonSystemMessage],
          reasoningEffort: params.reasoningEffort ?? 'low',
          aiModelPreference: params.aiModelPreference,
          requiresVision: params.requiresVision,
          env: params.env,
          responseFormat: { type: 'json_object' },
        });
        return parseOpenRouterJson<T>(res.text, params.context);
      } catch (secondErr) {
        if (
          secondErr instanceof OpenRouterApiError &&
          (secondErr.status === 400 || secondErr.status === 422)
        ) {
          const res = await callOpenRouterRaw({
            messages: [...params.messages, jsonSystemMessage],
            reasoningEffort: params.reasoningEffort ?? 'low',
            aiModelPreference: params.aiModelPreference,
            requiresVision: params.requiresVision,
            env: params.env,
          });
          return parseOpenRouterJson<T>(res.text, params.context);
        }
        throw secondErr;
      }
    }
    throw err;
  }
}

export const SINGLE_PAGE_ANNOTATION_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  properties: {
    annotations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: {
            type: 'string',
            description:
              'One of: tick, cross, circle, strike, highlight, underline, note, stamp, graph',
          },
          markCode: {
            type: 'string',
            description: 'Examiner code e.g. M1, A1, B1, A0, 0/1, GRAPH',
          },
          label: {
            type: 'string',
            description: 'Concise examiner remark for this step or graph',
          },
          correction: {
            type: 'string',
            description:
              'Optional short replacement word, sign, number, or equation scribbled directly above a strike mark (e.g. "+3", "m/s²", "x = 4")',
          },
          x: { type: 'number', description: 'Horizontal coordinate 0..1000' },
          y: { type: 'number', description: 'Vertical coordinate 0..1000' },
          width: { type: 'number', description: 'Optional width 40..520 (340 recommended for graph)' },
          height: { type: 'number', description: 'Optional height 28..420 (215 recommended for graph)' },
          anchorText: {
            type: 'string',
            description:
              'Exact short word/equation phrase copied from the OCR line map or page that this mark attaches to',
          },
          tone: {
            type: 'string',
            description: 'One of: awarded, deducted, guidance',
          },
          graphSpec: {
            type: 'object',
            description:
              'Required when kind is graph. Defines the corrected curve(s) to plot cleanly on the paper.',
            properties: {
              title: { type: 'string' },
              xLabel: { type: 'string' },
              yLabel: { type: 'string' },
              xMin: { type: 'number' },
              xMax: { type: 'number' },
              yMin: { type: 'number' },
              yMax: { type: 'number' },
              series: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    expression: {
                      type: 'string',
                      description:
                        'Safe math formula in x, e.g. "x^2 - 4x + 3", "sin(x)", "1/x", "2*exp(-x)"',
                    },
                    points: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: { x: { type: 'number' }, y: { type: 'number' } },
                      },
                    },
                    style: { type: 'string', description: 'solid | dashed | dotted' },
                    color: {
                      type: 'string',
                      description: 'red | blue | green | emerald | amber | slate',
                    },
                  },
                },
              },
              keyPoints: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    x: { type: 'number' },
                    y: { type: 'number' },
                    label: { type: 'string' },
                  },
                },
              },
              asymptotes: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    axis: { type: 'string', description: 'x or y' },
                    value: { type: 'number' },
                    label: { type: 'string' },
                  },
                },
              },
            },
          },
        },
        required: ['kind', 'markCode', 'label', 'x', 'y', 'tone'],
      },
    },
    criteria: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          question: { type: 'string' },
          awardedMarks: { type: 'number' },
          maxMarks: { type: 'number' },
          schemePoints: { type: 'array', items: { type: 'string' } },
          examinerNote: { type: 'string' },
        },
        required: [
          'question',
          'awardedMarks',
          'maxMarks',
          'schemePoints',
          'examinerNote',
        ],
      },
    },
  },
  required: ['annotations', 'criteria'],
};

const BATCH_ANNOTATION_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  properties: {
    pageResults: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          pageNumber: { type: 'integer' },
          annotations: SINGLE_PAGE_ANNOTATION_SCHEMA.properties
            ? (
                SINGLE_PAGE_ANNOTATION_SCHEMA.properties as Record<
                  string,
                  unknown
                >
              ).annotations
            : { type: 'array' },
          criteria: SINGLE_PAGE_ANNOTATION_SCHEMA.properties
            ? (
                SINGLE_PAGE_ANNOTATION_SCHEMA.properties as Record<
                  string,
                  unknown
                >
              ).criteria
            : { type: 'array' },
        },
        required: ['pageNumber', 'annotations', 'criteria'],
      },
    },
  },
  required: ['pageResults'],
};

export async function runExaminerCheckWithWebSearch(params: {
  paper: PastPaper;
  pageNumber: number;
  pageImageDataUrl: string;
  ocrLayout?: PageOcrLayout;
  focusNote?: string;
  aiModelPreference?: AiModelPreference;
  env?: OpenRouterRuntimeEnv;
}): Promise<ExaminerCheckResult> {
  const query = buildMarkSchemeQuery(params.paper, params.pageNumber);
  const queries = buildExamSearchQueries(params.paper);
  const preferTextForDeepSeek = params.aiModelPreference === 'deepseek-free';

  let schemeRes: {
    text: string;
    sources: MarkingSchemeSource[];
    groundingMode: 'web' | 'model-knowledge';
  };
  try {
    schemeRes = await callOpenRouterWithAlwaysOnWeb({
      buildPrompt: (webContext, usingOwnKnowledge) =>
        [
          `You are a senior ${params.paper.board} examiner preparing the marking scheme criteria from syllabus standards${webContext ? ' and retrieved web search references' : ''}:`,
          `Board: ${params.paper.board}`,
          `Qualification: ${params.paper.level}`,
          `Subject: ${params.paper.subject}`,
          `Paper Code: ${params.paper.paperCode}`,
          `Session: ${params.paper.session}`,
          `Page: ${params.pageNumber}`,
          `Paper Reference: ${query}`,
          params.focusNote ? `Student focus note: ${params.focusNote}` : '',
          webContext
            ? `--- WEB SEARCH REFERENCES ---\n${webContext}\n--- END WEB REFERENCES ---`
            : '',
          usingOwnKnowledge
            ? `Web search is unavailable. Use your own ${params.paper.board} ${params.paper.subject} syllabus knowledge and the page image directly to prepare accurate marking criteria — do not refuse or mention lacking web access.`
            : '',
          `Provide concise, accurate marking scheme criteria covering mark allocation codes (e.g. M1, A1, B1, C1), key required steps, acceptable alternative methods, and common examiner deductions for the questions on this page.`,
        ]
          .filter(Boolean)
          .join('\n'),
      imageDataUrls: [params.pageImageDataUrl],
      preferTextOnly: preferTextForDeepSeek,
      freeWebSearchQuery: {
        query: queries.webQuery,
        wikiQuery: queries.wikiQuery,
        keywords: queries.keywords,
        maxResults: 5,
      },
      aiModelPreference: params.aiModelPreference,
      env: params.env,
    });
  } catch (err) {
    if (isFatalAuthOrConfigError(err)) {
      throw err;
    }
    schemeRes = {
      text: buildModelKnowledgeFallbackScheme(params.paper, params.focusNote),
      sources: [],
      groundingMode: 'model-knowledge',
    };
  }

  const markSchemeSummary =
    schemeRes.text ||
    buildModelKnowledgeFallbackScheme(params.paper, params.focusNote);

  const ocrPromptMap = formatOcrPromptMap(params.ocrLayout, 60);
  const annotationPrompt = [
    `You are a senior ${params.paper.board} examiner marking page ${params.pageNumber} of ${params.paper.subject} (${params.paper.paperCode}, ${params.paper.session}).`,
    `Use the following marking scheme guidance to mark every question and student working visible on this page:`,
    `--- MARKING SCHEME ---`,
    markSchemeSummary,
    `--- END MARKING SCHEME ---`,
    ocrPromptMap
      ? [
          `--- OCR TEXT COORDINATE MAP (0..1000 grid) ---`,
          ocrPromptMap,
          `--- END OCR MAP ---`,
          `Use these exact OCR line coordinates to anchor marks cleanly. Always set 'anchorText' to the exact short word or phrase from the line where the mark belongs so ticks, crosses, circles, and underlines snap precisely onto the paper.`,
        ].join('\n')
      : '',
    params.focusNote ? `Student note: ${params.focusNote}` : '',
    `--- PLAIN, CLEAR FEEDBACK STYLE (IMPORTANT) ---`,
    `- Keep explanations simple and direct — never overcomplicate or sound like a textbook.`,
    `- Use everyday student language: say clearly WHY it is a mistake in 1 short sentence, then show the right fix.`,
    `- Never stack extra jargon or write long paragraphs.`,
    `- For wrong answers/steps (tone 'deducted'): write 'label' as a simple 1-sentence reason (<= 14 words, e.g. "Rebound is shorter, so ball lands lower — not higher.") and put the exact fix in 'correction' (e.g. "Option B" or "m/s²" or "+3").`,
    `- For correct answers/steps (tone 'awarded'): keep 'label' short and encouraging (e.g. "Correct formula and substitution.").`,
    `- For every item in 'criteria', format 'examinerNote' strictly as short labelled lines:`,
    `  * If wrong or partial: "Why: <1 short plain sentence explaining the exact mistake>\\nFix: <concise correct answer or step>"`,
    `  * If full marks: "Why: <short plain confirmation>"`,
    `--- END FEEDBACK STYLE ---`,
    `Return valid JSON matching the schema with authentic, human-like examiner annotations on a 0..1000 coordinate grid (x left 0 to right 1000, y top 0 to bottom 1000):`,
    `- STRICT ANTI-CLUTTER RULE: Emit AT MOST ONE primary mark ('tick', 'cross', 'strike', 'circle', 'underline', or 'highlight') per distinct step or MCQ question. NEVER stack a cross + circle + strike + highlight on the same line or question.`,
    `- MULTIPLE-CHOICE (MCQ) RULE: For MCQ questions (A/B/C/D checkboxes), place ONE single 'tick' (correct) or 'cross' (incorrect) directly beside the student's selected option/checkbox (anchorText set to the exact chosen option text), plus AT MOST ONE concise 'note' (<= 14 words) explaining why. Do NOT circle the next question, do NOT highlight blank margins, and do NOT emit duplicate notes repeating the markCode.`,
    `- NEVER place any annotation on exam headers, footers, barcodes, 'PMT', 'TOTAL FOR SECTION', or 'DO NOT WRITE IN THIS AREA' margins.`,
    `- Place 'tick' annotations with markCode (like 'M1', 'A1', 'B1') neatly beside correct steps.`,
    `- Place 'strike' annotations (width 80-200, height 26-40, tone 'deducted') only across a specific wrong number, sign, unit, or short word, with 'correction' set to the concise fix scribbled above it.`,
    `- Place 'highlight' annotations (width 110-280, height 24-40) only behind actual printed/written formulas or final answers — NEVER on empty space.`,
    `- Place 'circle' annotations (width 100-240, height 28-52) directly around a larger error expression only when 'strike' doesn't fit.`,
    `- Place 'underline' annotations directly under key phrases, formulas, or final answers.`,
    `- Place 'cross' annotations with markCode ('A0', 'M0', '0/1') neatly beside incorrect answers.`,
    `- Margin 'note' annotations must be <= 14 words, plain English, and must NOT repeat the markCode or 'Q9: 0/1 -' prefix inside 'label'.`,
    `- Use 'stamp' annotations sparingly (max 1 per question, e.g. '3/4' or '1/1', placed beside the question's total line).`,
    `- When a question asks to sketch, plot, or interpret a graph (or the student drew an incorrect curve/intercept/asymptote), add a 'graph' annotation (width 340, height 215, placed in clear open space beside or below the question) with 'graphSpec' containing title, xLabel, yLabel, xMin, xMax, yMin, yMax, series (safe expression in x like "x^2 - 4x + 3", "sin(x)", "1/x", or explicit points), keyPoints (vertex/intercepts), and asymptotes.`,
    `Also return a per-question 'criteria' array with awardedMarks, maxMarks, schemePoints (short plain bullet points), and examinerNote (using the Why/Fix format above).`,
  ]
    .filter(Boolean)
    .join('\n');

  const analyzeContent = buildMultimodalUserContent({
    text: annotationPrompt,
    imageDataUrls: [params.pageImageDataUrl],
  });

  const parsed = await callOpenRouterStructuredJson<{
    annotations?: Partial<ExaminerAnnotation>[];
    criteria?: MarkingCriterion[];
  }>({
    messages: [{ role: 'user', content: analyzeContent }],
    schemaName: 'examiner_page_annotations',
    schema: SINGLE_PAGE_ANNOTATION_SCHEMA,
    context: 'generating examiner annotations',
    reasoningEffort: 'medium',
    aiModelPreference: params.aiModelPreference,
    requiresVision: true,
    env: params.env,
  });

  const annotations = dedupeAnnotations(
    groundAnnotationsWithOcr(
      sanitizeAnnotations(parsed.annotations ?? []),
      params.ocrLayout
    )
  );
  const criteria: MarkingCriterion[] = Array.isArray(parsed.criteria)
    ? parsed.criteria.map((c) => ({
        question: String(c.question ?? 'Question'),
        awardedMarks: Number(c.awardedMarks) || 0,
        maxMarks: Math.max(1, Number(c.maxMarks) || 1),
        schemePoints: Array.isArray(c.schemePoints)
          ? c.schemePoints.map((s) => String(s))
          : [],
        examinerNote: String(c.examinerNote ?? ''),
      }))
    : [];

  const score = summarizePageScore(criteria);

  return {
    markSchemeSummary,
    markSchemeSources: schemeRes.sources,
    groundingMode: schemeRes.groundingMode,
    annotations,
    criteria,
    pageScoreAwarded: score.awarded,
    pageScoreTotal: score.total,
  };
}

export async function searchPaperMarkScheme(params: {
  paper: PastPaper;
  sampleImages?: string[];
  focusNote?: string;
  aiModelPreference?: AiModelPreference;
  env?: OpenRouterRuntimeEnv;
}): Promise<{
  markSchemeSummary: string;
  markSchemeSources: MarkingSchemeSource[];
  groundingMode: 'web' | 'model-knowledge';
}> {
  const query = buildMarkSchemeQuery(params.paper, 1);
  const queries = buildExamSearchQueries(params.paper);
  const sampleImages = (params.sampleImages ?? []).slice(0, 2);
  const preferTextForDeepSeek =
    params.aiModelPreference === 'deepseek-free' || sampleImages.length === 0;

  let schemeRes: {
    text: string;
    sources: MarkingSchemeSource[];
    groundingMode: 'web' | 'model-knowledge';
  };
  try {
    schemeRes = await callOpenRouterWithAlwaysOnWeb({
      buildPrompt: (webContext, usingOwnKnowledge) =>
        [
          `You are a senior ${params.paper.board} examiner preparing the marking scheme criteria from syllabus standards${webContext ? ' and retrieved web search references' : ''}:`,
          `Board: ${params.paper.board}`,
          `Qualification: ${params.paper.level}`,
          `Subject: ${params.paper.subject}`,
          `Paper Code: ${params.paper.paperCode}`,
          `Session: ${params.paper.session}`,
          `Total Marks: ${params.paper.totalMarks}`,
          `Paper Reference: ${query}`,
          params.focusNote ? `Candidate focus note: ${params.focusNote}` : '',
          webContext
            ? `--- WEB SEARCH REFERENCES ---\n${webContext}\n--- END WEB REFERENCES ---`
            : '',
          usingOwnKnowledge
            ? `Web search is unavailable. Continue directly using your own ${params.paper.board} ${params.paper.subject} syllabus knowledge and sample pages — do not refuse or mention lacking web access.`
            : '',
          `Provide a structured marking scheme summary covering mark allocation codes (M1, A1, B1, C1, AO1/AO2/AO3), key required method steps for the questions, acceptable alternatives, and common examiner deductions.`,
        ]
          .filter(Boolean)
          .join('\n'),
      imageDataUrls: sampleImages,
      preferTextOnly: preferTextForDeepSeek,
      freeWebSearchQuery: {
        query: queries.webQuery,
        wikiQuery: queries.wikiQuery,
        keywords: queries.keywords,
        maxResults: 5,
      },
      aiModelPreference: params.aiModelPreference,
      env: params.env,
    });
  } catch (err) {
    if (isFatalAuthOrConfigError(err)) {
      throw err;
    }
    schemeRes = {
      text: buildModelKnowledgeFallbackScheme(params.paper, params.focusNote),
      sources: [],
      groundingMode: 'model-knowledge',
    };
  }

  const markSchemeSummary =
    schemeRes.text ||
    buildModelKnowledgeFallbackScheme(params.paper, params.focusNote);

  return {
    markSchemeSummary,
    markSchemeSources: schemeRes.sources,
    groundingMode: schemeRes.groundingMode,
  };
}

export async function annotatePaperPageBatch(params: {
  paper: PastPaper;
  markSchemeSummary: string;
  pages: Array<{
    pageNumber: number;
    pageImageDataUrl: string;
    ocrLayout?: PageOcrLayout;
  }>;
  focusNote?: string;
  aiModelPreference?: AiModelPreference;
  env?: OpenRouterRuntimeEnv;
}): Promise<BatchPageAnnotationResult[]> {
  if (params.pages.length === 0) return [];

  const pageNumbersList = params.pages.map((p) => p.pageNumber).join(', ');
  const hasAnyOcr = params.pages.some(
    (p) => Boolean(formatOcrPromptMap(p.ocrLayout, 1))
  );
  const instructionText = [
    `You are a senior ${params.paper.board} examiner marking pages [${pageNumbersList}] of ${params.paper.subject} (${params.paper.paperCode}, ${params.paper.session}).`,
    `Use this AI-prepared marking scheme guidance to mark every question and student working visible on EACH page image provided below:`,
    `--- MARKING SCHEME ---`,
    params.markSchemeSummary.slice(0, 3600),
    `--- END MARKING SCHEME ---`,
    params.focusNote ? `Candidate focus note: ${params.focusNote}` : '',
    `Instructions per page:`,
    `- Output one item inside 'pageResults' for EVERY page number in [${pageNumbersList}].`,
    `- Coordinates are on a 0..1000 grid (x left->right, y top->bottom).`,
    hasAnyOcr
      ? `- Each page below may include an OCR TEXT COORDINATE MAP. Always set 'anchorText' to the exact short word or phrase from that page's OCR map so ticks, crosses, circles, and underlines snap onto exact text positions.`
      : `- When helpful, set 'anchorText' to the exact short word or phrase on the page where the mark attaches.`,
    `- PLAIN, CLEAR FEEDBACK STYLE: Do NOT overcomplicate reasons or write textbook essays. Use simple everyday words explaining WHY it is a mistake (1 short sentence), then put the concise fix in 'correction' (e.g. label: "Rebound area is smaller, so it drops lower.", correction: "Option B").`,
    `- Format each 'criteria[].examinerNote' as short lines: if wrong/partial, use "Why: <1 short plain sentence>\\nFix: <exact right answer or step>"; if full marks, use "Why: <short plain confirmation>".`,
    `- STRICT ANTI-CLUTTER RULE: Emit AT MOST ONE primary mark ('tick', 'cross', 'strike', 'circle', 'underline', or 'highlight') per distinct step or MCQ question. NEVER stack a cross + circle + strike + highlight on the same line or question.`,
    `- MULTIPLE-CHOICE (MCQ) RULE: For MCQ questions (A/B/C/D checkboxes), place ONE single 'tick' or 'cross' directly beside the student's chosen option/checkbox, plus AT MOST ONE concise 'note' (<= 14 words) explaining why. Do NOT circle the next question or highlight blank margins.`,
    `- NEVER place annotations on headers, footers, barcodes, 'PMT', 'TOTAL FOR SECTION', or 'DO NOT WRITE IN THIS AREA' margins.`,
    `- Margin 'note' labels must be <= 14 words, plain English, and must NOT repeat the markCode or 'Q9: 0/1 -' prefix.`,
    `- Place 'strike' annotations (width 80-200, height 26-40, tone 'deducted') only across a wrong number, sign, unit, or short word, with 'correction' set to the concise fix.`,
    `- Place 'highlight' annotations (width 110-280, height 24-40) only behind actual formulas or final answers — never empty margins.`,
    `- Use 'stamp' annotations sparingly (max 1 per question, e.g. '3/4' or '1/1', beside the question's total line).`,
    `- When a question involves sketching/plotting a graph or fixing a student's graph error, add a 'graph' annotation (width 340, height 215, in open space) with 'graphSpec' containing title, xLabel, yLabel, xMin, xMax, yMin, yMax, series (safe math expression in x or points), keyPoints, and asymptotes.`,
    `- If a page is strictly a cover sheet, blank lined sheet, or formula reference page with zero candidate solutions or questions, return an informative 'note' ('INFO', tone: 'guidance') and empty criteria [].`,
  ]
    .filter(Boolean)
    .join('\n');

  const segments: Array<
    { kind: 'text'; text: string } | { kind: 'image'; dataUrl: string }
  > = [{ kind: 'text', text: instructionText }];

  let imageCount = 0;
  for (const p of params.pages) {
    if (!isValidInlineImageDataUrl(p.pageImageDataUrl)) continue;
    imageCount += 1;
    const pageOcrMap = formatOcrPromptMap(p.ocrLayout, 50);
    segments.push({
      kind: 'text',
      text: pageOcrMap
        ? `--- PAGE ${p.pageNumber} ---\nOCR TEXT COORDINATE MAP (0..1000 grid):\n${pageOcrMap}`
        : `--- PAGE ${p.pageNumber} ---`,
    });
    segments.push({ kind: 'image', dataUrl: p.pageImageDataUrl });
  }

  if (imageCount === 0) {
    throw new OpenRouterApiError(
      400,
      'No valid page images were provided for AI checking.'
    );
  }

  const content = buildMultimodalUserContent({ segments });

  const parsed = await callOpenRouterStructuredJson<{
    pageResults?: Array<{
      pageNumber?: number;
      annotations?: Partial<ExaminerAnnotation>[];
      criteria?: MarkingCriterion[];
    }>;
  }>({
    messages: [{ role: 'user', content }],
    schemaName: 'batch_examiner_annotations',
    schema: BATCH_ANNOTATION_SCHEMA,
    context: 'annotating page batch',
    reasoningEffort: 'medium',
    aiModelPreference: params.aiModelPreference,
    requiresVision: true,
    env: params.env,
  });

  const resultMap = new Map<
    number,
    {
      annotations?: Partial<ExaminerAnnotation>[];
      criteria?: MarkingCriterion[];
    }
  >();

  for (const item of parsed.pageResults ?? []) {
    if (typeof item.pageNumber === 'number') {
      resultMap.set(item.pageNumber, item);
    }
  }

  return params.pages.map((p, idx) => {
    const raw =
      resultMap.get(p.pageNumber) ?? parsed.pageResults?.[idx] ?? {};
    const annotations = dedupeAnnotations(
      groundAnnotationsWithOcr(
        sanitizeAnnotations(raw.annotations ?? []),
        p.ocrLayout
      )
    );
    const criteria: MarkingCriterion[] = Array.isArray(raw.criteria)
      ? raw.criteria.map((c) => ({
          question: String(c.question ?? 'Question'),
          awardedMarks: Number(c.awardedMarks) || 0,
          maxMarks: Math.max(1, Number(c.maxMarks) || 1),
          schemePoints: Array.isArray(c.schemePoints)
            ? c.schemePoints.map((s) => String(s))
            : [],
          examinerNote: String(c.examinerNote ?? ''),
        }))
      : [];
    const score = summarizePageScore(criteria);
    return {
      pageNumber: p.pageNumber,
      annotations,
      criteria,
      pageScoreAwarded: score.awarded,
      pageScoreTotal: score.total,
    };
  });
}
