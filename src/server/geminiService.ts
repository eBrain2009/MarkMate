import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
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
  buildMarkSchemeQuery,
  sanitizeAnnotations,
  summarizePageScore,
} from '../utils/papers.ts';
import {
  getSpeakingPreset,
  sanitizeSpeakingEvaluation,
} from '../utils/speaking.ts';

export function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is missing. Configure it in Settings > Secrets to run live mark scheme searches and examiner annotations.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isNonRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('GEMINI_API_KEY') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('API key not valid')
  );
}

async function withGeminiRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (isNonRetryableGeminiError(err) || attempt === 2) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err ?? '');
      const isTransient =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('fetch failed') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT');
      if (!isTransient) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

function parseInlineImage(dataUrl: string): {
  mimeType: string;
  data: string;
} | null {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl
  );
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function sanitizeHttpUrl(rawUri: string | undefined): string | null {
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

function safeParseGeminiJson<T>(
  rawText: string | undefined,
  context: string
): T {
  let cleaned = (rawText ?? '{}').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  try {
    return JSON.parse(cleaned || '{}') as T;
  } catch {
    throw new Error(
      `Gemini returned malformed JSON while ${context}. Please retry.`
    );
  }
}

export interface ExaminerCheckResult {
  markSchemeSummary: string;
  markSchemeSources: MarkingSchemeSource[];
  annotations: ExaminerAnnotation[];
  criteria: MarkingCriterion[];
  pageScoreAwarded: number;
  pageScoreTotal: number;
}

export async function runExaminerCheckWithWebSearch(params: {
  paper: PastPaper;
  pageNumber: number;
  pageImageDataUrl: string;
  focusNote?: string;
}): Promise<ExaminerCheckResult> {
  const ai = createGeminiClient();
  const inlineImg = parseInlineImage(params.pageImageDataUrl);
  const query = buildMarkSchemeQuery(params.paper, params.pageNumber);

  // Step 1: Search the live web for the official marking scheme via googleSearch grounding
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

  const searchParts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (inlineImg) {
    searchParts.push({ inlineData: inlineImg });
  }
  searchParts.push({ text: searchPrompt });

  const runGroundedSearch = (
    parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    >
  ) =>
    withGeminiRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts }],
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );

  let searchResponse;
  try {
    searchResponse = await runGroundedSearch(searchParts);
  } catch (err) {
    if (inlineImg && !isNonRetryableGeminiError(err)) {
      searchResponse = await runGroundedSearch([{ text: searchPrompt }]);
    } else {
      throw err;
    }
  }

  const markSchemeSummary =
    (searchResponse.text ?? '').trim() ||
    `Marking guidance retrieved for ${params.paper.board} ${params.paper.paperCode}.`;

  const rawChunks =
    searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seenUris = new Set<string>();
  const markSchemeSources: MarkingSchemeSource[] = [];

  for (const chunk of rawChunks) {
    const uri = sanitizeHttpUrl(chunk.web?.uri);
    if (!uri || seenUris.has(uri)) continue;
    seenUris.add(uri);
    markSchemeSources.push({
      title: (chunk.web?.title ?? uri).slice(0, 140),
      uri,
    });
  }

  // Step 2: Generate structured examiner annotations & per-question rubric breakdown
  const annotationPrompt = [
    `You are a senior ${params.paper.board} examiner marking page ${params.pageNumber} of ${params.paper.subject} (${params.paper.paperCode}, ${params.paper.session}).`,
    `Use the following retrieved marking scheme guidance to mark every question and student working visible on this page:`,
    `--- MARKING SCHEME ---`,
    markSchemeSummary,
    `--- END MARKING SCHEME ---`,
    params.focusNote ? `Student note: ${params.focusNote}` : '',
    `Return precise spatial annotations on a 0..1000 coordinate grid (x from left 0 to right 1000, y from top 0 to bottom 1000):`,
    `- Place 'tick' annotations with markCode (like 'M1', 'A1', 'B1') near the right margin (x ~ 660-760) aligned vertically with correct steps.`,
    `- Place 'circle' annotations with width (120-260) and height (32-60) directly over an arithmetic/sign/method error.`,
    `- Place 'cross' annotations with markCode ('A0', 'M0', '0/1') near incorrect conclusions.`,
    `- Place concise 'note' annotations in the margin explaining exact mark scheme deductions or full-mark confirmations.`,
    `Also return a per-question 'criteria' array with awardedMarks, maxMarks, schemePoints, and examinerNote.`,
  ]
    .filter(Boolean)
    .join('\n');

  const analyzeParts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [];
  if (inlineImg) {
    analyzeParts.push({ inlineData: inlineImg });
  }
  analyzeParts.push({ text: annotationPrompt });

  const analysisResponse = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ role: 'user', parts: analyzeParts }],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          annotations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                kind: {
                  type: Type.STRING,
                  description:
                    'One of: tick, cross, circle, underline, note, stamp',
                },
                markCode: {
                  type: Type.STRING,
                  description: 'Examiner code e.g. M1, A1, B1, A0, 0/1',
                },
                label: {
                  type: Type.STRING,
                  description: 'Concise examiner remark for this step',
                },
                x: {
                  type: Type.NUMBER,
                  description: 'Horizontal coordinate 0..1000',
                },
                y: {
                  type: Type.NUMBER,
                  description: 'Vertical coordinate 0..1000',
                },
                width: {
                  type: Type.NUMBER,
                  description: 'Optional width 40..400 for circle/underline',
                },
                height: {
                  type: Type.NUMBER,
                  description: 'Optional height 28..180 for circle',
                },
                tone: {
                  type: Type.STRING,
                  description: 'One of: awarded, deducted, guidance',
                },
              },
              required: ['kind', 'label', 'x', 'y', 'tone'],
            },
          },
          criteria: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                awardedMarks: { type: Type.NUMBER },
                maxMarks: { type: Type.NUMBER },
                schemePoints: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                examinerNote: { type: Type.STRING },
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
      },
    },
  }));

  const parsed = safeParseGeminiJson<{
    annotations?: Partial<ExaminerAnnotation>[];
    criteria?: MarkingCriterion[];
  }>(analysisResponse.text, 'generating examiner annotations');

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
    markSchemeSources,
    annotations,
    criteria,
    pageScoreAwarded: score.awarded,
    pageScoreTotal: score.total,
  };
}

export interface BatchPageAnnotationResult {
  pageNumber: number;
  annotations: ExaminerAnnotation[];
  criteria: MarkingCriterion[];
  pageScoreAwarded: number;
  pageScoreTotal: number;
}

export async function searchPaperMarkScheme(params: {
  paper: PastPaper;
  sampleImages?: string[];
  focusNote?: string;
}): Promise<{
  markSchemeSummary: string;
  markSchemeSources: MarkingSchemeSource[];
}> {
  const ai = createGeminiClient();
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

  const searchParts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [];

  for (const imgUrl of (params.sampleImages ?? []).slice(0, 2)) {
    const inlineImg = parseInlineImage(imgUrl);
    if (inlineImg) {
      searchParts.push({ inlineData: inlineImg });
    }
  }
  searchParts.push({ text: searchPrompt });

  const runGroundedSearch = (
    parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    >
  ) =>
    withGeminiRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts }],
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );

  let searchResponse;
  try {
    searchResponse = await runGroundedSearch(searchParts);
  } catch (err) {
    if ((params.sampleImages ?? []).length > 0 && !isNonRetryableGeminiError(err)) {
      searchResponse = await runGroundedSearch([{ text: searchPrompt }]);
    } else {
      throw err;
    }
  }

  const markSchemeSummary =
    (searchResponse.text ?? '').trim() ||
    `Marking guidance retrieved for ${params.paper.board} ${params.paper.paperCode}.`;

  const rawChunks =
    searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seenUris = new Set<string>();
  const markSchemeSources: MarkingSchemeSource[] = [];

  for (const chunk of rawChunks) {
    const uri = sanitizeHttpUrl(chunk.web?.uri);
    if (!uri || seenUris.has(uri)) continue;
    seenUris.add(uri);
    markSchemeSources.push({
      title: (chunk.web?.title ?? uri).slice(0, 140),
      uri,
    });
  }

  return { markSchemeSummary, markSchemeSources };
}

export async function annotatePaperPageBatch(params: {
  paper: PastPaper;
  markSchemeSummary: string;
  pages: Array<{ pageNumber: number; pageImageDataUrl: string }>;
  focusNote?: string;
}): Promise<BatchPageAnnotationResult[]> {
  if (params.pages.length === 0) return [];
  const ai = createGeminiClient();

  const pageNumbersList = params.pages.map((p) => p.pageNumber).join(', ');
  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [
    {
      text: [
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
        .join('\n'),
    },
  ];

  let imageCount = 0;
  for (const p of params.pages) {
    const inlineImg = parseInlineImage(p.pageImageDataUrl);
    if (!inlineImg) continue;
    imageCount += 1;
    parts.push({ text: `--- PAGE ${p.pageNumber} ---` });
    parts.push({ inlineData: inlineImg });
  }

  if (imageCount === 0) {
    throw new Error('No valid page images were provided for AI checking.');
  }

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ role: 'user', parts }],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          pageResults: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                pageNumber: { type: Type.INTEGER },
                annotations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      kind: { type: Type.STRING },
                      markCode: { type: Type.STRING },
                      label: { type: Type.STRING },
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      width: { type: Type.NUMBER },
                      height: { type: Type.NUMBER },
                      tone: { type: Type.STRING },
                    },
                    required: ['kind', 'label', 'x', 'y', 'tone'],
                  },
                },
                criteria: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      awardedMarks: { type: Type.NUMBER },
                      maxMarks: { type: Type.NUMBER },
                      schemePoints: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      examinerNote: { type: Type.STRING },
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
              required: ['pageNumber', 'annotations', 'criteria'],
            },
          },
        },
        required: ['pageResults'],
      },
    },
  }));

  const parsed = safeParseGeminiJson<{
    pageResults?: Array<{
      pageNumber?: number;
      annotations?: Partial<ExaminerAnnotation>[];
      criteria?: MarkingCriterion[];
    }>;
  }>(response.text, 'annotating page batch');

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
}): Promise<SpeakingExamScript> {
  const ai = createGeminiClient();
  const preset = getSpeakingPreset(params.examBoardId);
  const cleanTopic = (params.topicHint ?? '').trim().slice(0, 140);
  const cleanCustom = (params.customScriptText ?? '').trim().slice(0, 4000);

  // Step 1: Search the live web for authentic English speaking scripts / assessment cards & official rubric points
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

  const groundedResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: searchPrompt,
    config: {
      tools: [{ googleSearch: {} }],
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const groundedSummary = (groundedResponse.text ?? '').trim();
  const rawChunks =
    groundedResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seenUris = new Set<string>();
  const sources: MarkingSchemeSource[] = [];
  for (const chunk of rawChunks) {
    const uri = sanitizeHttpUrl(chunk.web?.uri);
    if (!uri || seenUris.has(uri)) continue;
    seenUris.add(uri);
    sources.push({
      title: (chunk.web?.title ?? uri).slice(0, 140),
      uri,
    });
  }

  // Step 2: Format into strict structured English SpeakingExamScript JSON
  const structurePrompt = [
    `Convert the retrieved English speaking exam material into a clean, ready-to-conduct ${preset.label} (${preset.examCode}) oral script.`,
    `STRICT LANGUAGE RULE: Every single question, cue card prompt, bullet point, and title MUST be in natural Standard English.`,
    cleanCustom
      ? `Preserve the user's supplied speaking script wording faithfully:\n${cleanCustom}\n`
      : `Requested topic focus: ${cleanTopic || preset.defaultTopicHint}`,
    `Retrieved exam reference:\n${groundedSummary || preset.searchQueryHint}`,
  ].join('\n\n');

  const structuredResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: structurePrompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          topicTitle: { type: Type.STRING },
          part1Warmup: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          part2CueCard: { type: Type.STRING },
          part2Bullets: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          part3Discussion: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'topicTitle',
          'part1Warmup',
          'part2CueCard',
          'part2Bullets',
          'part3Discussion',
        ],
      },
    },
  });

  const parsed = safeParseGeminiJson<{
    topicTitle?: string;
    part1Warmup?: string[];
    part2CueCard?: string;
    part2Bullets?: string[];
    part3Discussion?: string[];
  }>(structuredResponse.text, 'formatting speaking script');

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
    sources,
    isCustom: Boolean(cleanCustom),
  };
}

export async function evaluateEnglishSpeakingExam(params: {
  script: SpeakingExamScript;
  transcript: SpeakingTranscriptTurn[];
  durationSeconds: number;
}): Promise<SpeakingEvaluationResult> {
  const candidateTurns = params.transcript.filter(
    (t) => t.speaker === 'candidate' && t.text.trim().length > 0
  );
  if (candidateTurns.length === 0) {
    throw new Error(
      'No spoken candidate English responses were captured in the transcript yet. Speak with the examiner before ending for grading.'
    );
  }

  const ai = createGeminiClient();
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

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: evaluationPrompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          cefrBand: { type: Type.STRING },
          overallVerdict: { type: Type.STRING },
          criteria: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                criterion: { type: Type.STRING },
                awarded: { type: Type.NUMBER },
                max: { type: Type.NUMBER },
                evidenceQuote: { type: Type.STRING },
                examinerFeedback: { type: Type.STRING },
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
          strengths: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          improvements: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'cefrBand',
          'overallVerdict',
          'criteria',
          'strengths',
          'improvements',
        ],
      },
    },
  });

  const parsed = safeParseGeminiJson<Partial<SpeakingEvaluationResult>>(
    response.text,
    'evaluating speaking exam'
  );

  return sanitizeSpeakingEvaluation(parsed, params.script.rubricCriteria);
}
