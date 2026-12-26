import type {
  ExamBoard,
  ExaminerAnnotation,
  MarkingCriterion,
  PastPaper,
} from '../types.ts';
import { sanitizeGraphSpec } from './graphMath.ts';

export const EXAM_BOARDS: readonly ExamBoard[] = [
  'Cambridge CAIE',
  'Edexcel',
  'OCR',
  'IB',
  'WJEC',
] as const;

export function normalizePaperCode(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function filterPastPapers(
  papers: PastPaper[],
  options: {
    board: ExamBoard | 'All';
    query: string;
    sharedOnly?: boolean;
  }
): PastPaper[] {
  const normalizedQuery = options.query.trim().toLowerCase();

  return papers.filter((paper) => {
    if (options.sharedOnly && !paper.isCommunityShared) {
      return false;
    }
    if (options.board !== 'All' && paper.board !== options.board) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }

    const haystack = [
      paper.title,
      paper.board,
      paper.subject,
      paper.paperCode,
      paper.session,
      paper.level,
      paper.sharedBy,
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });
}

export function clampCoordinate(val: number, min = 40, max = 960): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, Math.round(val)));
}

export function sanitizeAnnotations(
  rawList: Partial<ExaminerAnnotation>[]
): ExaminerAnnotation[] {
  const validKinds = new Set([
    'tick',
    'cross',
    'circle',
    'strike',
    'highlight',
    'underline',
    'note',
    'stamp',
    'graph',
  ]);
  const validTones = new Set(['awarded', 'deducted', 'guidance']);

  return rawList.map((item, idx) => {
    const kind =
      item.kind && validKinds.has(item.kind) ? item.kind : 'note';
    const tone =
      item.tone && validTones.has(item.tone) ? item.tone : 'guidance';
    const graphSpec = kind === 'graph' ? sanitizeGraphSpec(item.graphSpec) : undefined;
    const rawCorrection =
      typeof item.correction === 'string'
        ? item.correction
            .replace(/[\u0000-\u001F\u007F]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 80)
        : '';

    return {
      id: item.id || `ann-${idx + 1}`,
      kind: kind === 'graph' && !graphSpec ? 'note' : kind,
      markCode: item.markCode ? String(item.markCode).slice(0, 12) : undefined,
      label: String(item.label ?? 'Examiner remark').slice(0, 180),
      x: clampCoordinate(Number(item.x ?? 720), 30, 950),
      y: clampCoordinate(Number(item.y ?? 180 + idx * 110), 40, 940),
      width:
        item.width !== undefined
          ? clampCoordinate(Number(item.width), 36, 520)
          : undefined,
      height:
        item.height !== undefined
          ? clampCoordinate(Number(item.height), 24, 420)
          : undefined,
      tone,
      ...(typeof item.anchorText === 'string' && item.anchorText.trim()
        ? { anchorText: item.anchorText.trim().slice(0, 100) }
        : {}),
      ...(rawCorrection ? { correction: rawCorrection } : {}),
      ...(typeof item.ocrGrounded === 'boolean'
        ? { ocrGrounded: item.ocrGrounded }
        : {}),
      ...(graphSpec ? { graphSpec } : {}),
    };
  });
}

export function summarizePageScore(criteria: MarkingCriterion[]): {
  awarded: number;
  total: number;
} {
  let awarded = 0;
  let total = 0;
  for (const item of criteria) {
    const max = Math.max(0, Number(item.maxMarks) || 0);
    const got = Math.min(max, Math.max(0, Number(item.awardedMarks) || 0));
    awarded += got;
    total += max;
  }
  return { awarded, total };
}

export function buildMarkSchemeQuery(
  paper: Pick<PastPaper, 'board' | 'subject' | 'paperCode' | 'session' | 'level'>,
  pageNumber: number
): string {
  return `${paper.board} ${paper.level} ${paper.subject} ${paper.paperCode} ${paper.session} official mark scheme marking criteria page ${pageNumber}`;
}

export function buildModelKnowledgeFallbackScheme(
  paper: Pick<PastPaper, 'board' | 'subject' | 'paperCode' | 'session' | 'level' | 'totalMarks'>,
  focusNote?: string
): string {
  const cleanFocus = focusNote?.trim();
  return [
    `AI Examiner self-knowledge rubric (${paper.board} ${paper.level} ${paper.subject}, ${paper.paperCode}, ${paper.session}, total ${paper.totalMarks || 75} marks).`,
    `Web mark-scheme lookup was unavailable, so grade directly from official ${paper.board} ${paper.subject} syllabus standards and the printed questions on each page:`,
    `- Allocate standard mark codes strictly: M1/M2 (valid method/formula substitution), A1 (accurate numerical/algebraic/factual result), B1 (independent correct statement/value/graph feature), C1 (communication/units/significant figures), and apply follow-through (FT) credit on valid later steps after an earlier slip.`,
    `- Accept valid alternative solution methods unless the question specifies a required technique.`,
    `- Deduct for missing units, sign/rounding errors, incomplete justifications, or incorrect graph intercepts/asymptotes, and explain each deduction concisely.`,
    cleanFocus ? `Candidate focus instruction: ${cleanFocus}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export const LOCAL_DRAFT_PREFIX = 'local-draft-';

export function isLocalDraftPaperId(paperId: string | null | undefined): boolean {
  return Boolean(paperId && paperId.startsWith(LOCAL_DRAFT_PREFIX));
}

export interface InferredPaperMetadata {
  title: string;
  board: ExamBoard;
  subject: string;
  paperCode: string;
  session: string;
  level: string;
  totalMarks: number;
}

const SUBJECT_PATTERNS: Array<[RegExp, string]> = [
  [/\bmath(?:s|ematics)?\b|\b9709\b|\b9702\b|\b9ma0\b|\b0580\b|\bwma\d+/i, 'Mathematics'],
  [/\bphys(?:ics)?\b|\b9702\b|\b0625\b|\bwph\d+/i, 'Physics'],
  [/\bchem(?:istry)?\b|\b9701\b|\b0620\b|\bwch\d+/i, 'Chemistry'],
  [/\bbio(?:logy)?\b|\b9700\b|\b0610\b|\bwbi\d+/i, 'Biology'],
  [/\becon(?:omics)?\b|\b9708\b|\b0455\b|\bwec\d+/i, 'Economics'],
  [/\bcomp(?:uter)?\b|\b9618\b|\b0478\b/i, 'Computer Science'],
  [/\beng(?:lish)?\b|\b9093\b|\b0500\b/i, 'English'],
];

export function inferPaperMetadataFromFilename(
  filename: string
): InferredPaperMetadata {
  const baseName = filename.replace(/\.pdf$/i, '').trim();
  const cleanTitle =
    baseName.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() ||
    'Past Paper Draft';

  const lower = cleanTitle.toLowerCase();

  let board: ExamBoard = 'Cambridge CAIE';
  if (/\bedexcel\b|\bw(?:ph|ma|ch|bi|ec)\d+|\b9ma\d|\b4ma\d|\bias\b/i.test(lower)) {
    board = 'Edexcel';
  } else if (/\bocr\b/i.test(lower)) {
    board = 'OCR';
  } else if (/\bib\b|\bbaccalaureate\b/i.test(lower)) {
    board = 'IB';
  } else if (/\bwjec\b|\beduqas\b/i.test(lower)) {
    board = 'WJEC';
  }

  let subject = 'Past Paper';
  // Check exact Cambridge codes first (9702 physics vs 9709 maths)
  if (/\b9702\b|\b0625\b|\bphys/i.test(lower) || /\bwph/i.test(lower)) {
    subject = 'Physics';
  } else if (/\b9709\b|\b0580\b|\b9ma0\b|\bmath/i.test(lower) || /\bwma/i.test(lower)) {
    subject = 'Mathematics';
  } else {
    for (const [pattern, label] of SUBJECT_PATTERNS) {
      if (pattern.test(lower)) {
        subject = label;
        break;
      }
    }
  }

  // Cambridge standard filename e.g. 9709_s24_qp_32 or 0580_w23_qp_42
  const caieMatch = baseName.match(/\b(\d{4})[_-]?([msw])(\d{2})(?:[_-]?(?:qp|ms|in)[_-]?(\d{2}))?/i);
  let paperCode = 'PAPER-01';
  let session = '2025';
  if (caieMatch) {
    const [, syllabus, seriesChar, yr, variant] = caieMatch;
    paperCode = variant ? `${syllabus}/${variant}` : syllabus;
    const yearFull = `20${yr}`;
    const s = seriesChar.toLowerCase();
    session =
      s === 's'
        ? `May/June ${yearFull}`
        : s === 'w'
          ? `Oct/Nov ${yearFull}`
          : `Feb/March ${yearFull}`;
  } else {
    const codeMatch = baseName.match(
      /(?:^|[\s_-])([a-z]{1,4}\d{2,4}[a-z]?(?:[_/-]\d{1,2})?|\d{4}[_/-]\d{2})(?=$|[\s_-])/i
    );
    if (codeMatch) {
      paperCode = normalizePaperCode(codeMatch[1].replace(/[_-]+/g, '/'));
    }
    const yearMatch = cleanTitle.match(/(?:^|[^0-9])(20\d{2})(?=$|[^0-9])/);
    const monthMatch = cleanTitle.match(
      /(?:^|[^a-z])(jan|feb|mar|may|jun|june|jul|oct|nov|dec)(?=$|[^a-z])/i
    );
    if (monthMatch && yearMatch) {
      const m =
        monthMatch[1].charAt(0).toUpperCase() +
        monthMatch[1].slice(1).toLowerCase();
      session = `${m} ${yearMatch[1]}`;
    } else if (yearMatch) {
      session = yearMatch[1];
    }
  }

  let level = 'A-Level';
  if (/\bigcse\b|\bgcse\b|\b0580\b|\b0625\b|\b0620\b|\b0610\b/i.test(lower)) {
    level = 'IGCSE';
  } else if (/\bo[\s-]?level\b/i.test(lower)) {
    level = 'O-Level';
  } else if (/\bas[\s-]?level\b|\bias\b/i.test(lower)) {
    level = 'AS-Level';
  } else if (board === 'IB') {
    level = 'IB Diploma';
  }

  return {
    title: cleanTitle,
    board,
    subject,
    paperCode,
    session,
    level,
    totalMarks: 75,
  };
}

