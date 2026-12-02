import type {
  SpeakingCriterionScore,
  SpeakingEvaluationResult,
  SpeakingExamBoardId,
  SpeakingExamScript,
  SpeakingRubricCriterion,
  SpeakingTranscriptTurn,
  SpeakingVoiceName,
} from '../types';

export interface SpeakingExamPreset {
  id: SpeakingExamBoardId;
  label: string;
  examCode: string;
  searchQueryHint: string;
  defaultTopicHint: string;
  totalMarks: number;
  rubricCriteria: SpeakingRubricCriterion[];
}

export const SPEAKING_VOICES: ReadonlyArray<{
  id: SpeakingVoiceName;
  label: string;
  tone: string;
}> = [
  { id: 'Zephyr', label: 'Zephyr', tone: 'Warm & clear examiner' },
  { id: 'Kore', label: 'Kore', tone: 'Crisp & formal British cadence' },
  { id: 'Puck', label: 'Puck', tone: 'Conversational & encouraging' },
  { id: 'Charon', label: 'Charon', tone: 'Measured & authoritative' },
];

export const SPEAKING_EXAM_PRESETS: ReadonlyArray<SpeakingExamPreset> = [
  {
    id: 'cambridge_0510',
    label: 'Cambridge IGCSE ESL · Speaking',
    examCode: '0510/0511 Paper 5',
    searchQueryHint:
      'Cambridge IGCSE English as a Second Language 0510 0511 Paper 5 Speaking Assessment Card topic conversation questions marking criteria',
    defaultTopicHint: 'Technology in Daily Life & Education',
    totalMarks: 30,
    rubricCriteria: [
      {
        criterion: 'Structure',
        maxMarks: 10,
        descriptor:
          'Accurate range of simple and complex grammatical structures, tense control, and natural sentence linking.',
      },
      {
        criterion: 'Vocabulary',
        maxMarks: 10,
        descriptor:
          'Precise topic-appropriate vocabulary, collocations, and ability to convey nuanced meaning.',
      },
      {
        criterion: 'Development & Fluency',
        maxMarks: 10,
        descriptor:
          'Sustained, well-developed responses without undue hesitation, responding relevantly to prompts.',
      },
    ],
  },
  {
    id: 'ielts_speaking',
    label: 'IELTS Academic · Speaking Parts 1–3',
    examCode: 'IELTS Band 0–9',
    searchQueryHint:
      'IELTS Speaking past cue card Part 1 Part 2 Part 3 official public band descriptors fluency lexical grammar pronunciation',
    defaultTopicHint: 'A Book or Documentary That Changed Your Perspective',
    totalMarks: 36,
    rubricCriteria: [
      {
        criterion: 'Fluency & Coherence',
        maxMarks: 9,
        descriptor:
          'Speaks smoothly with logical organization, discourse markers, and full development of ideas.',
      },
      {
        criterion: 'Lexical Resource',
        maxMarks: 9,
        descriptor:
          'Wide idiomatic and academic vocabulary used accurately with effective paraphrasing.',
      },
      {
        criterion: 'Grammatical Range & Accuracy',
        maxMarks: 9,
        descriptor:
          'Natural mix of simple and complex clause structures with minimal systematic errors.',
      },
      {
        criterion: 'Pronunciation',
        maxMarks: 9,
        descriptor:
          'Clear articulation, natural stress, rhythm, and intonation patterns in spoken English.',
      },
    ],
  },
  {
    id: 'cambridge_c1',
    label: 'Cambridge C1 Advanced (CAE) · Oral',
    examCode: 'C1 Advanced Paper 4',
    searchQueryHint:
      'Cambridge C1 Advanced CAE Speaking Part 1 Part 2 Part 3 Part 4 sample examiner script assessment criteria',
    defaultTopicHint: 'Urban Sustainability & Community Workplaces',
    totalMarks: 25,
    rubricCriteria: [
      {
        criterion: 'Grammatical Resource',
        maxMarks: 5,
        descriptor:
          'Control over complex C1 grammatical forms including conditionals, inversion, and passive structures.',
      },
      {
        criterion: 'Lexical Resource',
        maxMarks: 5,
        descriptor:
          'Appropriate register and precise vocabulary across abstract and familiar topics.',
      },
      {
        criterion: 'Discourse Management',
        maxMarks: 5,
        descriptor:
          'Coherent extended turns with clear signposting and zero irrelevant digression.',
      },
      {
        criterion: 'Pronunciation',
        maxMarks: 5,
        descriptor:
          'Intelligible stress, connected speech, and expressive intonation.',
      },
      {
        criterion: 'Interactive Communication',
        maxMarks: 5,
        descriptor:
          'Active engagement, building naturally on examiner prompts and defending viewpoints.',
      },
    ],
  },
  {
    id: 'edexcel_spoken',
    label: 'Edexcel GCSE English · Spoken Language',
    examCode: '1EN0 Spoken Endorsement',
    searchQueryHint:
      'Pearson Edexcel GCSE English Language Spoken Language Endorsement presentation questions assessment criteria',
    defaultTopicHint: 'Should Artificial Intelligence Be Regulated in Schools?',
    totalMarks: 20,
    rubricCriteria: [
      {
        criterion: 'Presentation & Structure',
        maxMarks: 5,
        descriptor:
          'Logical, persuasive organization for a formal English audience with clear opening and conclusion.',
      },
      {
        criterion: 'Responding to Questions',
        maxMarks: 5,
        descriptor:
          'Thoughtful, perceptive answers to challenging examiner follow-up questions.',
      },
      {
        criterion: 'Sophisticated Vocabulary',
        maxMarks: 5,
        descriptor:
          'Expressive, formal Standard English vocabulary suited to persuasive or analytical speaking.',
      },
      {
        criterion: 'Delivery & Register',
        maxMarks: 5,
        descriptor:
          'Confident pacing, Standard English register, and effective rhetorical control.',
      },
    ],
  },
  {
    id: 'aqa_spoken',
    label: 'AQA GCSE English · Spoken Language',
    examCode: '8700 NEA Spoken',
    searchQueryHint:
      'AQA GCSE English Language 8700 Spoken Language Endorsement official guidance pass merit distinction criteria',
    defaultTopicHint: 'The Impact of Social Media on Youth Journalism',
    totalMarks: 20,
    rubricCriteria: [
      {
        criterion: 'Expressing Ideas & Information',
        maxMarks: 10,
        descriptor:
          'Clear, structured, engaging presentation of complex ideas using Standard English.',
      },
      {
        criterion: 'Listening & Responding',
        maxMarks: 10,
        descriptor:
          'Listens perceptively and elaborates effectively in response to examiner questioning.',
      },
    ],
  },
];

export function getSpeakingPreset(id: SpeakingExamBoardId): SpeakingExamPreset {
  return (
    SPEAKING_EXAM_PRESETS.find((p) => p.id === id) ?? SPEAKING_EXAM_PRESETS[0]
  );
}

export function buildEnglishExaminerSystemInstruction(
  script: SpeakingExamScript
): string {
  const part1 = script.part1Warmup
    .map((q, i) => `  ${i + 1}. ${q}`)
    .join('\n');
  const bullets = script.part2Bullets.map((b) => `  - ${b}`).join('\n');
  const part3 = script.part3Discussion
    .map((q, i) => `  ${i + 1}. ${q}`)
    .join('\n');

  return [
    `You are an official ${script.examBoardLabel} (${script.examCode}) English Speaking Examiner conducting a live practice oral exam.`,
    `CRITICAL LANGUAGE RULE: Conduct this entire examination STRICTLY IN ENGLISH ONLY. If the candidate speaks in any other language, politely remind them in English that this is an English speaking examination and ask them to answer in English.`,
    `EXAM TOPIC: ${script.topicTitle}`,
    `SCRIPT STRUCTURE:`,
    `Part 1 (Warm-up & Introduction — ask one question at a time):`,
    part1,
    `Part 2 (Candidate Cue Card / Presentation Prompt): ${script.part2CueCard}`,
    bullets ? `Key bullet points candidate should cover:\n${bullets}` : '',
    `Part 3 (Analytical Follow-up Discussion — ask 1–2 questions based on what they said):`,
    part3,
    `EXAMINER BEHAVIOR:`,
    `- Speak clearly at natural exam pace, keep each turn concise (1–3 sentences) so the candidate does most of the talking.`,
    `- Ask only ONE question per turn and wait patiently for the candidate's spoken answer.`,
    `- Transition naturally from Part 1 -> Part 2 -> Part 3, giving brief realistic acknowledgements ("Thank you.", "That's an interesting point—could you explain why...?").`,
    `- Do NOT announce numerical marks or grade bands during the live oral interview; simply conclude politely when Part 3 is done so the candidate can view their official written AI score report.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function mergeTranscriptTurn(
  turns: SpeakingTranscriptTurn[],
  speaker: 'examiner' | 'candidate',
  textChunk: string,
  elapsedSec: number
): SpeakingTranscriptTurn[] {
  const cleaned = textChunk.replace(/\s+/g, ' ').trim();
  if (!cleaned) return turns;

  const last = turns[turns.length - 1];
  if (last && last.speaker === speaker) {
    const needsSpace =
      last.text.length > 0 &&
      !/\s$/.test(last.text) &&
      !/^[,.;:!?')]/.test(cleaned);
    const updated: SpeakingTranscriptTurn = {
      ...last,
      text: `${last.text}${needsSpace ? ' ' : ''}${cleaned}`.trim(),
    };
    return [...turns.slice(0, -1), updated];
  }

  return [
    ...turns,
    {
      id: `turn-${turns.length + 1}-${Date.now()}`,
      speaker,
      text: cleaned,
      timestampSec: Math.max(0, Math.round(elapsedSec)),
    },
  ];
}

export function sanitizeSpeakingEvaluation(
  raw: Partial<SpeakingEvaluationResult>,
  rubric: SpeakingRubricCriterion[]
): SpeakingEvaluationResult {
  const rawCriteria = Array.isArray(raw.criteria) ? raw.criteria : [];
  const criteria: SpeakingCriterionScore[] = rubric.map((r, idx) => {
    const matched =
      rawCriteria.find(
        (c) =>
          typeof c?.criterion === 'string' &&
          c.criterion.toLowerCase().trim() === r.criterion.toLowerCase().trim()
      ) ?? rawCriteria[idx];

    const max = Math.max(1, Math.round(r.maxMarks));
    const awardedRaw = Number(matched?.awarded);
    const awarded = Number.isFinite(awardedRaw)
      ? Math.max(0, Math.min(max, Math.round(awardedRaw)))
      : 0;

    return {
      criterion: r.criterion,
      awarded,
      max,
      evidenceQuote: String(
        matched?.evidenceQuote ?? 'Based on overall candidate responses.'
      ).slice(0, 240),
      examinerFeedback: String(
        matched?.examinerFeedback ?? 'Continue practicing full extended responses.'
      ).slice(0, 400),
    };
  });

  const overallMax = criteria.reduce((sum, item) => sum + item.max, 0);
  const overallAwarded = criteria.reduce((sum, item) => sum + item.awarded, 0);

  return {
    overallAwarded,
    overallMax,
    cefrBand: String(raw.cefrBand || 'B2 Upper-Intermediate').slice(0, 40),
    overallVerdict: String(
      raw.overallVerdict ||
        'English speaking exam completed and evaluated against official board criteria.'
    ).slice(0, 1000),
    criteria,
    strengths: Array.isArray(raw.strengths)
      ? raw.strengths
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 6)
      : [],
    improvements: Array.isArray(raw.improvements)
      ? raw.improvements
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 6)
      : [],
  };
}

export function formatExamClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
