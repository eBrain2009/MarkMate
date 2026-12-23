import type {
  ExaminerAnnotation,
  MarkingCriterion,
  MarkingSchemeSource,
  PageOcrLayout,
  PastPaper,
} from '../types.ts';
import { formatOcrPromptMap, groundAnnotationsWithOcr } from '../utils/ocrGrounding.ts';
import {
  buildMultimodalUserContent,
  classifySafeApiError,
  extractOpenRouterMessageText,
  isValidInlineImageDataUrl,
  parseOpenRouterJson,
  sanitizeSecretValue,
} from '../utils/openrouter.ts';
import { sanitizeAnnotations, summarizePageScore } from '../utils/papers.ts';
import type {
  BatchPageAnnotationResult,
  ExaminerCheckResult,
} from './openrouterService.ts';

export const DEFAULT_NVIDIA_NIM_BASE_URL = 'https://integrate.api.nvidia.com/v1';
export const DEFAULT_NVIDIA_NIM_MODEL = 'meta/llama-3.3-70b-instruct';
export const DEFAULT_NVIDIA_NIM_VISION_MODEL = 'meta/llama-3.2-90b-vision-instruct';

export interface NvidiaNimRuntimeEnv {
  NVIDIA_NIM_API_KEY?: string;
  NVIDIA_NIM_BASE_URL?: string;
  NVIDIA_NIM_MODEL?: string;
  NVIDIA_NIM_VISION_MODEL?: string;
}

export class NvidiaNimApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'NvidiaNimApiError';
  }
}

function readEnvValue(
  key: keyof NvidiaNimRuntimeEnv,
  env?: NvidiaNimRuntimeEnv
): string {
  const fromArg = env?.[key];
  if (typeof fromArg === 'string' && fromArg.trim().length > 0) {
    return sanitizeSecretValue(fromArg);
  }
  if (typeof process !== 'undefined' && process.env) {
    const fromProcess = process.env[key];
    if (typeof fromProcess === 'string' && fromProcess.trim().length > 0) {
      return sanitizeSecretValue(fromProcess);
    }
  }
  return '';
}

export function isNvidiaNimConfigured(env?: NvidiaNimRuntimeEnv): boolean {
  return readEnvValue('NVIDIA_NIM_API_KEY', env).length > 0;
}

export function resolveNvidiaNimBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return DEFAULT_NVIDIA_NIM_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new NvidiaNimApiError(
      400,
      'NVIDIA_NIM_BASE_URL must be a valid https:// URL.'
    );
  }
  if (parsed.protocol !== 'https:') {
    throw new NvidiaNimApiError(
      400,
      'NVIDIA_NIM_BASE_URL must use https:// for security.'
    );
  }
  const normalized = parsed.toString().replace(/\/+$/, '');
  return normalized;
}

function resolveNimConfig(env?: NvidiaNimRuntimeEnv) {
  const apiKey = readEnvValue('NVIDIA_NIM_API_KEY', env);
  if (!apiKey) {
    throw new NvidiaNimApiError(
      400,
      'NVIDIA_NIM_API_KEY is not configured in .env. Add it on the server to use Preview mode.'
    );
  }
  const baseUrl = resolveNvidiaNimBaseUrl(
    readEnvValue('NVIDIA_NIM_BASE_URL', env)
  );
  const textModel =
    readEnvValue('NVIDIA_NIM_MODEL', env) || DEFAULT_NVIDIA_NIM_MODEL;
  const visionModel =
    readEnvValue('NVIDIA_NIM_VISION_MODEL', env) ||
    readEnvValue('NVIDIA_NIM_MODEL', env) ||
    DEFAULT_NVIDIA_NIM_VISION_MODEL;
  return { apiKey, baseUrl, textModel, visionModel };
}

interface NimChatResponse {
  choices?: Array<{
    message?: {
      content?: unknown;
    };
  }>;
  error?: {
    message?: string;
    detail?: string;
  };
  detail?: string;
}

async function callNvidiaNimChat(params: {
  model: string;
  messages: Array<{ role: 'system' | 'user'; content: unknown }>;
  expectJson: boolean;
  maxTokens?: number;
  temperature?: number;
  env?: NvidiaNimRuntimeEnv;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const { apiKey, baseUrl } = resolveNimConfig(params.env);
  const fetcher = params.fetchImpl ?? fetch;
  const endpoint = `${baseUrl}/chat/completions`;

  const makeRequest = async (includeResponseFormat: boolean) => {
    const body: Record<string, unknown> = {
      model: params.model,
      messages: params.messages,
      temperature: params.temperature ?? 0.2,
      max_tokens: params.maxTokens ?? 4096,
    };
    if (includeResponseFormat) {
      body.response_format = { type: 'json_object' };
    }
    return fetcher(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });
  };

  let res = await makeRequest(params.expectJson);
  if (params.expectJson && (res.status === 400 || res.status === 422)) {
    const errText = await res.clone().text().catch(() => '');
    if (/response_format|json_object|unsupported/i.test(errText)) {
      res = await makeRequest(false);
    }
  }

  let data: NimChatResponse | null = null;
  const rawText = await res.text();
  try {
    data = JSON.parse(rawText) as NimChatResponse;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const upstreamMsg =
      data?.error?.message ||
      data?.error?.detail ||
      data?.detail ||
      rawText.slice(0, 220) ||
      `NVIDIA NIM returned HTTP ${res.status}.`;
    const safe = classifySafeApiError(
      new Error(upstreamMsg),
      'Preview mode request failed. Please try again.'
    );
    throw new NvidiaNimApiError(res.status >= 400 ? res.status : safe.status, safe.message);
  }

  const text = extractOpenRouterMessageText(data?.choices?.[0]?.message?.content);
  if (!text) {
    throw new NvidiaNimApiError(
      502,
      'NVIDIA NIM returned an empty response. Check NVIDIA_NIM_MODEL and NVIDIA_NIM_VISION_MODEL in .env.'
    );
  }
  return text;
}

function normalizeCriteria(raw: unknown): MarkingCriterion[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c) => {
    const item = (c ?? {}) as Record<string, unknown>;
    return {
      question: String(item.question ?? 'Question'),
      awardedMarks: Number(item.awardedMarks) || 0,
      maxMarks: Math.max(1, Number(item.maxMarks) || 1),
      schemePoints: Array.isArray(item.schemePoints)
        ? item.schemePoints.map((s) => String(s))
        : [],
      examinerNote: String(item.examinerNote ?? ''),
    };
  });
}

const SINGLE_PAGE_JSON_SHAPE = `{
  "annotations": [
    {
      "kind": "tick | cross | circle | underline | note | stamp | graph",
      "markCode": "M1 | A1 | B1 | A0 | 0/1 | GRAPH",
      "label": "short human-like examiner remark",
      "x": 0-1000,
      "y": 0-1000,
      "width": 160,
      "height": 42,
      "anchorText": "exact short phrase from OCR map or page",
      "tone": "awarded | deducted | guidance",
      "graphSpec": {
        "title": "optional graph title",
        "xLabel": "x",
        "yLabel": "y",
        "xMin": -2,
        "xMax": 6,
        "yMin": -3,
        "yMax": 6,
        "series": [{ "label": "y = ...", "expression": "x^2 - 4x + 3", "style": "solid", "color": "red" }],
        "keyPoints": [{ "x": 2, "y": -1, "label": "(2, -1)" }],
        "asymptotes": [{ "axis": "x", "value": 0, "label": "x=0" }]
      }
    }
  ],
  "criteria": [
    {
      "question": "Q1(a)",
      "awardedMarks": 2,
      "maxMarks": 3,
      "schemePoints": ["M1: ...", "A1: ..."],
      "examinerNote": "Concise feedback"
    }
  ]
}`;

export async function runNvidiaMarkScheme(params: {
  paper: PastPaper;
  sampleImages?: string[];
  focusNote?: string;
  env?: NvidiaNimRuntimeEnv;
  fetchImpl?: typeof fetch;
}): Promise<{
  markSchemeSummary: string;
  markSchemeSources: MarkingSchemeSource[];
}> {
  const { textModel, visionModel } = resolveNimConfig(params.env);
  const validImages = (params.sampleImages ?? [])
    .filter((u) => isValidInlineImageDataUrl(u))
    .slice(0, 2);

  const prompt = [
    `You are a senior ${params.paper.board} examiner preparing a fast Preview marking scheme from syllabus knowledge:`,
    `Board: ${params.paper.board}`,
    `Qualification: ${params.paper.level}`,
    `Subject: ${params.paper.subject}`,
    `Paper Code: ${params.paper.paperCode}`,
    `Session: ${params.paper.session}`,
    `Total Marks: ${params.paper.totalMarks}`,
    params.focusNote ? `Student focus note: ${params.focusNote}` : '',
    `Provide concise, accurate marking scheme criteria with mark codes (M1, A1, B1, C1), required steps, acceptable alternatives, and common examiner deductions.`,
  ]
    .filter(Boolean)
    .join('\n');

  const content =
    validImages.length > 0
      ? buildMultimodalUserContent({ text: prompt, imageDataUrls: validImages })
      : prompt;

  const text = await callNvidiaNimChat({
    model: validImages.length > 0 ? visionModel : textModel,
    messages: [{ role: 'user', content }],
    expectJson: false,
    maxTokens: 1800,
    env: params.env,
    fetchImpl: params.fetchImpl,
  });

  return {
    markSchemeSummary:
      text.trim() ||
      `Preview marking criteria generated for ${params.paper.board} ${params.paper.paperCode}.`,
    markSchemeSources: [],
  };
}

export async function runNvidiaExaminerCheck(params: {
  paper: PastPaper;
  pageNumber: number;
  pageImageDataUrl: string;
  ocrLayout?: PageOcrLayout;
  focusNote?: string;
  env?: NvidiaNimRuntimeEnv;
  fetchImpl?: typeof fetch;
}): Promise<ExaminerCheckResult> {
  const { visionModel } = resolveNimConfig(params.env);
  const scheme = await runNvidiaMarkScheme({
    paper: params.paper,
    sampleImages: [params.pageImageDataUrl],
    focusNote: params.focusNote,
    env: params.env,
    fetchImpl: params.fetchImpl,
  });

  const ocrPromptMap = formatOcrPromptMap(params.ocrLayout, 60);
  const prompt = [
    `You are a senior ${params.paper.board} examiner marking page ${params.pageNumber} of ${params.paper.subject} (${params.paper.paperCode}, ${params.paper.session}) in fast Preview mode.`,
    `--- MARKING SCHEME ---`,
    scheme.markSchemeSummary.slice(0, 3200),
    `--- END MARKING SCHEME ---`,
    ocrPromptMap
      ? `--- OCR TEXT COORDINATE MAP (0..1000 grid) ---\n${ocrPromptMap}\n--- END OCR MAP ---\nAlways set anchorText to the exact short word/phrase from this OCR map so marks snap onto the right text.`
      : '',
    params.focusNote ? `Student focus note: ${params.focusNote}` : '',
    `Respond ONLY with valid JSON matching this structure (no markdown commentary):`,
    SINGLE_PAGE_JSON_SHAPE,
    `Rules:`,
    `- Coordinates use a 0..1000 grid (x left->right, y top->bottom).`,
    `- Write warm, supportive, concise human examiner remarks.`,
    `- Include 'tick' (M1/A1/B1), 'cross' (A0/M0), 'circle' around errors, 'underline' under key steps, margin 'note' tips, and 'stamp' sub-totals.`,
    `- When a question involves sketching/plotting a graph or fixing a student's graph error, include a 'graph' annotation (width 340, height 215, placed in open space) with 'graphSpec' using a safe math expression in x (e.g. "x^2 - 4x + 3", "sin(x)", "1/x") or explicit points, plus keyPoints and asymptotes.`,
  ]
    .filter(Boolean)
    .join('\n');

  const content = buildMultimodalUserContent({
    text: prompt,
    imageDataUrls: [params.pageImageDataUrl],
  });

  const rawText = await callNvidiaNimChat({
    model: visionModel,
    messages: [
      {
        role: 'system',
        content: 'You are a precise exam grader. Always output strictly valid JSON only.',
      },
      { role: 'user', content },
    ],
    expectJson: true,
    maxTokens: 3600,
    env: params.env,
    fetchImpl: params.fetchImpl,
  });

  const parsed = parseOpenRouterJson<{
    annotations?: Partial<ExaminerAnnotation>[];
    criteria?: MarkingCriterion[];
  }>(rawText, 'parsing Preview examiner annotations');

  const annotations = groundAnnotationsWithOcr(
    sanitizeAnnotations(parsed.annotations ?? []),
    params.ocrLayout
  );
  const criteria = normalizeCriteria(parsed.criteria);
  const score = summarizePageScore(criteria);

  return {
    markSchemeSummary: scheme.markSchemeSummary,
    markSchemeSources: [],
    annotations,
    criteria,
    pageScoreAwarded: score.awarded,
    pageScoreTotal: score.total,
  };
}

export async function annotateNvidiaPageBatch(params: {
  paper: PastPaper;
  markSchemeSummary: string;
  pages: Array<{
    pageNumber: number;
    pageImageDataUrl: string;
    ocrLayout?: PageOcrLayout;
  }>;
  focusNote?: string;
  env?: NvidiaNimRuntimeEnv;
  fetchImpl?: typeof fetch;
}): Promise<BatchPageAnnotationResult[]> {
  if (params.pages.length === 0) return [];
  const { visionModel } = resolveNimConfig(params.env);

  const pageNumbersList = params.pages.map((p) => p.pageNumber).join(', ');
  const instructionText = [
    `You are a senior ${params.paper.board} examiner marking pages [${pageNumbersList}] of ${params.paper.subject} (${params.paper.paperCode}, ${params.paper.session}) in fast Preview mode.`,
    `--- MARKING SCHEME ---`,
    params.markSchemeSummary.slice(0, 3200),
    `--- END MARKING SCHEME ---`,
    params.focusNote ? `Student focus note: ${params.focusNote}` : '',
    `Respond ONLY with valid JSON matching: { "pageResults": [{ "pageNumber": 1, "annotations": [...], "criteria": [...] }] }`,
    `Each page entry uses this shape:`,
    SINGLE_PAGE_JSON_SHAPE,
    `Rules:`,
    `- Include one item in pageResults for EVERY page number in [${pageNumbersList}].`,
    `- Coordinates use a 0..1000 grid. Set anchorText from each page's OCR map when available.`,
    `- Include human-like margin notes, ticks/crosses/circles/underlines, and stamps.`,
    `- Whenever a question asks to sketch/plot a graph or the student's graph has errors, add a 'graph' annotation (width 340, height 215) with 'graphSpec' (safe expression in x or explicit points, keyPoints, asymptotes).`,
    `- For blank/cover/formula-only pages, return one guidance 'note' ('INFO') and empty criteria [].`,
  ]
    .filter(Boolean)
    .join('\n');

  const segments: Array<
    { kind: 'text'; text: string } | { kind: 'image'; dataUrl: string }
  > = [{ kind: 'text', text: instructionText }];

  let validCount = 0;
  for (const p of params.pages) {
    if (!isValidInlineImageDataUrl(p.pageImageDataUrl)) continue;
    validCount += 1;
    const ocrMap = formatOcrPromptMap(p.ocrLayout, 50);
    segments.push({
      kind: 'text',
      text: ocrMap
        ? `--- PAGE ${p.pageNumber} ---\nOCR TEXT COORDINATE MAP (0..1000 grid):\n${ocrMap}`
        : `--- PAGE ${p.pageNumber} ---`,
    });
    segments.push({ kind: 'image', dataUrl: p.pageImageDataUrl });
  }

  if (validCount === 0) {
    throw new NvidiaNimApiError(
      400,
      'No valid page images were provided for Preview checking.'
    );
  }

  const rawText = await callNvidiaNimChat({
    model: visionModel,
    messages: [
      {
        role: 'system',
        content: 'You are a precise exam grader. Always output strictly valid JSON only.',
      },
      { role: 'user', content: buildMultimodalUserContent({ segments }) },
    ],
    expectJson: true,
    maxTokens: 4096,
    env: params.env,
    fetchImpl: params.fetchImpl,
  });

  const parsed = parseOpenRouterJson<{
    pageResults?: Array<{
      pageNumber?: number;
      annotations?: Partial<ExaminerAnnotation>[];
      criteria?: MarkingCriterion[];
    }>;
  }>(rawText, 'parsing Preview batch annotations');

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
    const annotations = groundAnnotationsWithOcr(
      sanitizeAnnotations(raw.annotations ?? []),
      p.ocrLayout
    );
    const criteria = normalizeCriteria(raw.criteria);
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
