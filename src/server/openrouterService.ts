import type {
  ExaminerAnnotation,
  MarkingCriterion,
  MarkingSchemeSource,
  PastPaper,
  SpeakingEvaluationResult,
  SpeakingExamBoardId,
  SpeakingExamScript,
  SpeakingTranscriptTurn,
} from '../types.ts';
import {
  buildMultimodalUserContent,
  extractOpenRouterMessageText,
  extractSourcesFromOpenRouterAnnotations,
  isValidInlineImageDataUrl,
  normalizeOpenRouterModel,
  OPENROUTER_API_URL,
  type OpenRouterContentPart,
  parseOpenRouterJson,
  sanitizeSecretValue,
} from '../utils/openrouter.ts';
import {
  buildMarkSchemeQuery,
  sanitizeAnnotations,
  summarizePageScore,
} from '../utils/papers.ts';
import {
  getSpeakingPreset,
  sanitizeSpeakingEvaluation,
} from '../utils/speaking.ts';

export interface ExaminerCheckResult {
  markSchemeSummary: string;
  markSchemeSources: MarkingSchemeSource[];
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
      'OPENROUTER_API_KEY is missing. Add your OpenRouter API key in Settings > Secrets to run Meta Muse Ember 1.1 examiner checks.'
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

async function withOpenRouterRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (isNonRetryableOpenRouterError(err) || attempt === 2) {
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

async function callOpenRouterRaw(params: {
  messages: Array<{
    role: 'system' | 'user';
    content: string | OpenRouterContentPart[];
  }>;
  useWebSearch?: boolean;
  responseFormat?: Record<string, unknown>;
  reasoningEffort?: 'low' | 'medium';
  maxTokens?: number;
  env?: OpenRouterRuntimeEnv;
}): Promise<{ text: string; sources: MarkingSchemeSource[] }> {
  const { apiKey, model, referer } = getOpenRouterConfig(params.env);

  const body: Record<string, unknown> = {
    model,
    messages: params.messages,
    temperature: 0.2,
    max_tokens: params.maxTokens ?? 4096,
  };

  if (params.reasoningEffort) {
    body.reasoning = { effort: params.reasoningEffort, exclude: true };
  }
  if (params.useWebSearch) {
    body.plugins = [{ id: 'web', max_results: 5 }];
  }
  if (params.responseFormat) {
    body.response_format = params.responseFormat;
  }

  return withOpenRouterRetry(async () => {
    const res = await fetch(OPENROUTER_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': referer,
        'X-Title': 'MarkMate',
      },
      body: JSON.stringify(body),
    });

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
  });
}

async function callOpenRouterWebSearch(params: {
  content: string | OpenRouterContentPart[];
  textOnlyFallbackPrompt: string;
  env?: OpenRouterRuntimeEnv;
}): Promise<{ text: string; sources: MarkingSchemeSource[] }> {
  try {
    return await callOpenRouterRaw({
      messages: [{ role: 'user', content: params.content }],
      useWebSearch: true,
      reasoningEffort: 'low',
      env: params.env,
    });
  } catch (err) {
    if (err instanceof OpenRouterApiError && err.status === 401) {
      throw err;
    }
    if (err instanceof OpenRouterApiError && err.status === 402) {
      throw err;
    }
    // Retry without web plugin or image if provider endpoint rejects plugin/multimodal combination
    try {
      return await callOpenRouterRaw({
        messages: [{ role: 'user', content: params.content }],
        useWebSearch: false,
        reasoningEffort: 'low',
        env: params.env,
      });
    } catch (secondErr) {
      if (
        typeof params.content !== 'string' &&
        !isNonRetryableOpenRouterError(secondErr)
      ) {
        return callOpenRouterRaw({
          messages: [{ role: 'user', content: params.textOnlyFallbackPrompt }],
          useWebSearch: true,
          reasoningEffort: 'low',
          env: params.env,
        });
      }
      throw secondErr;
    }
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
  env?: OpenRouterRuntimeEnv;
}): Promise<T> {
  try {
    const res = await callOpenRouterRaw({
      messages: params.messages,
      reasoningEffort: params.reasoningEffort ?? 'low',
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
      const res = await callOpenRouterRaw({
        messages: [
          ...params.messages,
          {
            role: 'system',
            content:
              'Respond ONLY with a single valid JSON object matching the requested schema. Do not include markdown fences or commentary.',
          },
        ],
        reasoningEffort: params.reasoningEffort ?? 'low',
        env: params.env,
        responseFormat: { type: 'json_object' },
      });
      return parseOpenRouterJson<T>(res.text, params.context);
    }
    throw err;
  }
}

const SINGLE_PAGE_ANNOTATION_SCHEMA: Record<string, unknown> = {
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
            description: 'One of: tick, cross, circle, underline, note, stamp',
          },
          markCode: {
            type: 'string',
            description: 'Examiner code e.g. M1, A1, B1, A0, 0/1',
          },
          label: {
            type: 'string',
            description: 'Concise examiner remark for this step',
          },
          x: { type: 'number', description: 'Horizontal coordinate 0..1000' },
          y: { type: 'number', description: 'Vertical coordinate 0..1000' },
          width: { type: 'number', description: 'Optional width 40..400' },
          height: { type: 'number', description: 'Optional height 28..180' },
          tone: {
            type: 'string',
            description: 'One of: awarded, deducted, guidance',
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

const SPEAKING_SCRIPT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  properties: {
    topicTitle: { type: 'string' },
    part1Warmup: { type: 'array', items: { type: 'string' } },
    part2CueCard: { type: 'string' },
    part2Bullets: { type: 'array', items: { type: 'string' } },
    part3Discussion: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'topicTitle',
    'part1Warmup',
    'part2CueCard',
    'part2Bullets',
    'part3Discussion',
  ],
};

const SPEAKING_EVALUATION_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  properties: {
    cefrBand: { type: 'string' },
    overallVerdict: { type: 'string' },
    criteria: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          criterion: { type: 'string' },
          awarded: { type: 'number' },
          max: { type: 'number' },
          evidenceQuote: { type: 'string' },
          examinerFeedback: { type: 'string' },
        },
        required: [
          'criterion',
          'awarded',
          'max',
          'evidenceQuote',
          'examinerFeedback',
        ],
      },
    },
    strengths: { type: 'array', items: { type: 'string' } },
    improvements: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'cefrBand',
    'overallVerdict',
    'criteria',
    'strengths',
    'improvements',
  ],
};

export async function runExaminerCheckWithWebSearch(params: {
  paper: PastPaper;
  pageNumber: number;
  pageImageDataUrl: string;
  focusNote?: string;
  env?: OpenRouterRuntimeEnv;
}): Promise<ExaminerCheckResult> {
  const query = buildMarkSchemeQuery(params.paper, params.pageNumber);

  const searchPrompt = [
    `Search for the official marking scheme and examiner report for this past exam paper:`,
    `Board: ${params.paper.board}`,
    `Qualification: ${params.paper.level}`,
    `Subject: ${params.paper.subject}`,
    `Paper Code: ${params.paper.paperCode}`,
    `Session: ${params.paper.session}`,
    `Page: ${params.pageNumber}`,
    `Search query hint: ${query}`,
    params.focusNote ? `Student focus note: ${params.focusNote}` : '',
    `Provide the official mark allocation codes (e.g. M1, A1, B1, C1), key required steps, acceptable alternative methods, and common examiner deductions for the questions shown.`,
  ]
    .filter(Boolean)
    .join('\n');

  const searchContent = buildMultimodalUserContent({
    text: searchPrompt,
    imageDataUrls: [params.pageImageDataUrl],
  });

  const searchRes = await callOpenRouterWebSearch({
    content: searchContent,
    textOnlyFallbackPrompt: searchPrompt,
    env: params.env,
  });

  const markSchemeSummary =
    searchRes.text ||
    `Marking guidance retrieved for ${params.paper.board} ${params.paper.paperCode}.`;

  const annotationPrompt = [
    `You are a senior ${params.paper.board} examiner marking page ${params.pageNumber} of ${params.paper.subject} (${params.paper.paperCode}, ${params.paper.session}).`,
    `Use the following retrieved marking scheme guidance to mark every question and student working visible on this page:`,
    `--- MARKING SCHEME ---`,
    markSchemeSummary,
    `--- END MARKING SCHEME ---`,
    params.focusNote ? `Student note: ${params.focusNote}` : '',
    `Return valid JSON matching the schema with precise spatial annotations on a 0..1000 coordinate grid (x from left 0 to right 1000, y from top 0 to bottom 1000):`,
    `- Place 'tick' annotations with markCode (like 'M1', 'A1', 'B1') near the right margin (x ~ 660-760) aligned vertically with correct steps.`,
    `- Place 'circle' annotations with width (120-260) and height (32-60) directly over an arithmetic/sign/method error.`,
    `- Place 'cross' annotations with markCode ('A0', 'M0', '0/1') near incorrect conclusions.`,
    `- Place concise 'note' annotations in the margin explaining exact mark scheme deductions or full-mark confirmations.`,
    `Also return a per-question 'criteria' array with awardedMarks, maxMarks, schemePoints, and examinerNote.`,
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
    env: params.env,
  });

  const annotations = sanitizeAnnotations(parsed.annotations ?? []);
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
    markSchemeSources: searchRes.sources,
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
  env?: OpenRouterRuntimeEnv;
}): Promise<{
  markSchemeSummary: string;
  markSchemeSources: MarkingSchemeSource[];
}> {
  const query = buildMarkSchemeQuery(params.paper, 1);

  const searchPrompt = [
    `Search the web for the official marking scheme and examiner report for this entire past exam paper:`,
    `Board: ${params.paper.board}`,
    `Qualification: ${params.paper.level}`,
    `Subject: ${params.paper.subject}`,
    `Paper Code: ${params.paper.paperCode}`,
    `Session: ${params.paper.session}`,
    `Total Marks: ${params.paper.totalMarks}`,
    `Search query hint: ${query}`,
    params.focusNote ? `Candidate focus note: ${params.focusNote}` : '',
    `Provide a comprehensive official marking scheme summary covering mark allocation codes (M1, A1, B1, C1, AO1/AO2/AO3), key required method steps across questions, acceptable alternatives, and common examiner deductions.`,
  ]
    .filter(Boolean)
    .join('\n');

  const searchContent = buildMultimodalUserContent({
    text: searchPrompt,
    imageDataUrls: (params.sampleImages ?? []).slice(0, 2),
  });

  const searchRes = await callOpenRouterWebSearch({
    content: searchContent,
    textOnlyFallbackPrompt: searchPrompt,
    env: params.env,
  });

  const markSchemeSummary =
    searchRes.text ||
    `Marking guidance retrieved for ${params.paper.board} ${params.paper.paperCode}.`;

  return {
    markSchemeSummary,
    markSchemeSources: searchRes.sources,
  };
}

export async function annotatePaperPageBatch(params: {
  paper: PastPaper;
  markSchemeSummary: string;
  pages: Array<{ pageNumber: number; pageImageDataUrl: string }>;
  focusNote?: string;
  env?: OpenRouterRuntimeEnv;
}): Promise<BatchPageAnnotationResult[]> {
  if (params.pages.length === 0) return [];

  const pageNumbersList = params.pages.map((p) => p.pageNumber).join(', ');
  const instructionText = [
    `You are a senior ${params.paper.board} examiner marking pages [${pageNumbersList}] of ${params.paper.subject} (${params.paper.paperCode}, ${params.paper.session}).`,
    `Use this official retrieved marking scheme guidance to mark every question and student working visible on EACH page image provided below:`,
    `--- MARKING SCHEME ---`,
    params.markSchemeSummary.slice(0, 3600),
    `--- END MARKING SCHEME ---`,
    params.focusNote ? `Candidate focus note: ${params.focusNote}` : '',
    `Instructions per page:`,
    `- Output one item inside 'pageResults' for EVERY page number in [${pageNumbersList}].`,
    `- Coordinates are on a 0..1000 grid (x left->right, y top->bottom).`,
    `- Place 'tick' annotations with markCode ('M1', 'A1', 'B1', etc.) near x ~ 660-760 aligned vertically with correct steps.`,
    `- Place 'circle' annotations (width 120-260, height 32-60) directly over an error.`,
    `- Place 'cross' annotations with markCode ('A0', 'M0', '0/1') near wrong conclusions.`,
    `- Place concise 'note' annotations in the margin explaining exact deductions or full-mark confirmations.`,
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
    segments.push({ kind: 'text', text: `--- PAGE ${p.pageNumber} ---` });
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
    reasoningEffort: 'low',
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
    const annotations = sanitizeAnnotations(raw.annotations ?? []);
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

export async function prepareEnglishSpeakingScript(params: {
  examBoardId: SpeakingExamBoardId;
  topicHint?: string;
  customScriptText?: string;
  env?: OpenRouterRuntimeEnv;
}): Promise<SpeakingExamScript> {
  const preset = getSpeakingPreset(params.examBoardId);
  const cleanTopic = (params.topicHint ?? '').trim().slice(0, 140);
  const cleanCustom = (params.customScriptText ?? '').trim().slice(0, 4000);

  const searchPrompt = cleanCustom
    ? [
        `Search the official ${preset.label} (${preset.examCode}) English speaking assessment specification and public marking descriptors.`,
        `Query hint: ${preset.searchQueryHint}`,
        `Also review this candidate/teacher-supplied speaking script verbatim to map it cleanly into authentic Part 1 / Part 2 / Part 3 exam stages:`,
        cleanCustom,
      ].join('\n\n')
    : [
        `Search for an authentic, real past-paper English speaking examination prompt / assessment card / cue card and examiner follow-up questions for:`,
        `Exam Board: ${preset.label} (${preset.examCode})`,
        `Topic Focus: ${cleanTopic || preset.defaultTopicHint}`,
        `Search hint: ${preset.searchQueryHint}`,
        `CRITICAL: Strictly English speaking exam materials only. Provide real examiner warm-up questions (Part 1), the candidate cue card / assessment card prompt with bullet points (Part 2), and analytical follow-up discussion prompts (Part 3), plus official rubric notes.`,
      ].join('\n');

  const grounded = await callOpenRouterWebSearch({
    content: searchPrompt,
    textOnlyFallbackPrompt: searchPrompt,
    env: params.env,
  });

  const structurePrompt = [
    `Convert the retrieved English speaking exam material into a clean, ready-to-conduct ${preset.label} (${preset.examCode}) oral script.`,
    `STRICT LANGUAGE RULE: Every single question, cue card prompt, bullet point, and title MUST be in natural Standard English.`,
    cleanCustom
      ? `Preserve the user's supplied speaking script wording faithfully:\n${cleanCustom}\n`
      : `Requested topic focus: ${cleanTopic || preset.defaultTopicHint}`,
    `Retrieved exam reference:\n${grounded.text || preset.searchQueryHint}`,
  ].join('\n\n');

  const parsed = await callOpenRouterStructuredJson<{
    topicTitle?: string;
    part1Warmup?: string[];
    part2CueCard?: string;
    part2Bullets?: string[];
    part3Discussion?: string[];
  }>({
    messages: [{ role: 'user', content: structurePrompt }],
    schemaName: 'speaking_exam_script',
    schema: SPEAKING_SCRIPT_SCHEMA,
    context: 'formatting speaking script',
    reasoningEffort: 'low',
    env: params.env,
  });

  const part1Warmup = (Array.isArray(parsed.part1Warmup) ? parsed.part1Warmup : [])
    .map((q) => String(q).trim())
    .filter(Boolean)
    .slice(0, 5);
  const part2Bullets = (Array.isArray(parsed.part2Bullets) ? parsed.part2Bullets : [])
    .map((b) => String(b).trim())
    .filter(Boolean)
    .slice(0, 5);
  const part3Discussion = (
    Array.isArray(parsed.part3Discussion) ? parsed.part3Discussion : []
  )
    .map((q) => String(q).trim())
    .filter(Boolean)
    .slice(0, 5);

  return {
    id: `spk-script-${Date.now().toString(36)}`,
    examBoardId: preset.id,
    examBoardLabel: preset.label,
    examCode: preset.examCode,
    topicTitle: (
      parsed.topicTitle?.trim() ||
      cleanTopic ||
      preset.defaultTopicHint
    ).slice(0, 140),
    part1Warmup:
      part1Warmup.length > 0
        ? part1Warmup
        : [
            `Could you tell me a little about your daily experience with ${cleanTopic || preset.defaultTopicHint}?`,
            'What part of this subject do you find most interesting to discuss in English?',
          ],
    part2CueCard:
      parsed.part2CueCard?.trim() ||
      `Speak for 1–2 minutes in English about: ${cleanTopic || preset.defaultTopicHint}.`,
    part2Bullets:
      part2Bullets.length > 0
        ? part2Bullets
        : [
            'Describe the background or context clearly',
            'Explain key reasons or personal observations',
            'Evaluate long-term impact or future outlook',
          ],
    part3Discussion:
      part3Discussion.length > 0
        ? part3Discussion
        : [
            'How might attitudes toward this issue change over the next decade?',
            'Do schools and communities have a responsibility to guide young people on this topic?',
          ],
    rubricCriteria: preset.rubricCriteria,
    totalMarks: preset.totalMarks,
    sources: grounded.sources,
    isCustom: Boolean(cleanCustom),
  };
}

export async function evaluateEnglishSpeakingExam(params: {
  script: SpeakingExamScript;
  transcript: SpeakingTranscriptTurn[];
  durationSeconds: number;
  env?: OpenRouterRuntimeEnv;
}): Promise<SpeakingEvaluationResult> {
  const candidateTurns = params.transcript.filter(
    (t) => t.speaker === 'candidate' && t.text.trim().length > 0
  );
  if (candidateTurns.length === 0) {
    throw new OpenRouterApiError(
      400,
      'No spoken candidate English responses were captured in the transcript yet. Speak with the examiner before ending for grading.'
    );
  }

  const formattedTranscript = params.transcript
    .slice(0, 120)
    .map(
      (t) =>
        `[${Math.floor(t.timestampSec / 60)}:${String(t.timestampSec % 60).padStart(2, '0')}] ${
          t.speaker === 'examiner' ? 'EXAMINER' : 'CANDIDATE'
        }: ${t.text}`
    )
    .join('\n');

  const rubricPrompt = params.script.rubricCriteria
    .map((c) => `- ${c.criterion} (Max ${c.maxMarks} marks): ${c.descriptor}`)
    .join('\n');

  const evaluationPrompt = [
    `You are an accredited senior English Speaking Examiner marking a completed live oral examination for ${params.script.examBoardLabel} (${params.script.examCode}).`,
    `EXAM TOPIC: ${params.script.topicTitle}`,
    `DURATION: ${params.durationSeconds} seconds`,
    `OFFICIAL RUBRIC CRITERIA (MUST MATCH CRITERION NAMES EXACTLY):`,
    rubricPrompt,
    `FULL ORAL EXAM TRANSCRIPT:`,
    formattedTranscript,
    `GRADING INSTRUCTIONS:`,
    `- Evaluate STRICTLY the candidate's spoken English performance (grammar accuracy & range, lexical precision, fluency/coherence, interactive responsiveness, and clarity clues).`,
    `- Award realistic integer marks (0..maxMarks) per criterion. Do not inflate short or fragmented answers.`,
    `- For every criterion, include a verbatim short quote from the candidate transcript in 'evidenceQuote' and concrete actionable advice in 'examinerFeedback'.`,
    `- Provide 'cefrBand' (e.g. 'C1 Effective Operational Proficiency' or 'B2 Upper-Intermediate' or 'IELTS Band 7.5'), a concise 'overallVerdict', 2–4 specific 'strengths', and 2–4 concrete 'improvements'.`,
  ].join('\n\n');

  const parsed = await callOpenRouterStructuredJson<
    Partial<SpeakingEvaluationResult>
  >({
    messages: [{ role: 'user', content: evaluationPrompt }],
    schemaName: 'speaking_exam_evaluation',
    schema: SPEAKING_EVALUATION_SCHEMA,
    context: 'evaluating speaking exam',
    reasoningEffort: 'medium',
    env: params.env,
  });

  return sanitizeSpeakingEvaluation(parsed, params.script.rubricCriteria);
}
