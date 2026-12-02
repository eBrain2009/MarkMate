import type {
  ExamBoard,
  ExaminerAnnotation,
  MarkingCriterion,
  PastPaper,
} from '../types.ts';

export const EXAM_BOARDS: readonly ExamBoard[] = [
  'Cambridge CAIE',
  'Edexcel',
  'AQA',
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
    'underline',
    'note',
    'stamp',
  ]);
  const validTones = new Set(['awarded', 'deducted', 'guidance']);

  return rawList.map((item, idx) => {
    const kind =
      item.kind && validKinds.has(item.kind) ? item.kind : 'note';
    const tone =
      item.tone && validTones.has(item.tone) ? item.tone : 'guidance';

    return {
      id: item.id || `ann-${idx + 1}`,
      kind,
      markCode: item.markCode ? String(item.markCode).slice(0, 12) : undefined,
      label: String(item.label ?? 'Examiner remark').slice(0, 180),
      x: clampCoordinate(Number(item.x ?? 720), 30, 950),
      y: clampCoordinate(Number(item.y ?? 180 + idx * 110), 40, 940),
      width:
        item.width !== undefined
          ? clampCoordinate(Number(item.width), 36, 480)
          : undefined,
      height:
        item.height !== undefined
          ? clampCoordinate(Number(item.height), 24, 240)
          : undefined,
      tone,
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
