import type { CheckLedgerEntry, ExamBoard, PastPaper } from '../types.ts';

export type HistoryScope = 'all' | 'mine';
export type HistoryTimeframe = 'all' | '7d' | '30d';

export interface CheckHistoryRecord {
  id: string;
  paperId: string;
  paperTitle: string;
  board: ExamBoard;
  subject: string;
  paperCode: string;
  session: string;
  pageNumber: number;
  checkedAt: string;
  awardedMarks: number;
  totalMarks: number;
  percentage: number | null;
  sourcesCount: number;
  markCodes: string[];
  isOwnedByUser: boolean;
  sourceType: 'my_check' | 'library_paper';
}

export interface OverviewMetrics {
  totalChecks: number;
  scoredChecks: number;
  totalMarksAwarded: number;
  totalMarksPossible: number;
  overallAccuracyPct: number | null;
  bestScorePct: number | null;
  bestPaperCode: string | null;
  recentTrendDeltaPct: number | null;
  activeBoardsCount: number;
  totalSourcesGrounded: number;
}

export interface SubjectBoardStat {
  key: string;
  label: string;
  board: ExamBoard;
  subject: string;
  checksCount: number;
  awarded: number;
  possible: number;
  avgPct: number;
  status: 'strong' | 'developing' | 'focus';
}

export interface DeductionHotspot {
  id: string;
  paperId: string;
  paperTitle: string;
  paperCode: string;
  board: ExamBoard;
  subject: string;
  pageNumber: number;
  question: string;
  awardedMarks: number;
  maxMarks: number;
  lostMarks: number;
  examinerNote: string;
}

export type MistakeTopic =
  | 'Sign & Algebra'
  | 'Units & Rounding'
  | 'Method & Setup'
  | 'Graph & Coordinates'
  | 'Concept & Terms'
  | 'General Accuracy';

export interface MistakeLogEntry {
  id: string;
  paperId: string;
  paperTitle: string;
  paperCode: string;
  board: ExamBoard;
  subject: string;
  pageNumber: number;
  checkedAt: string;
  source: 'annotation' | 'criterion';
  topic: MistakeTopic;
  kind: 'strike' | 'cross' | 'circle' | 'underline' | 'criterion';
  markCode?: string;
  question?: string;
  wrongSnippet?: string;
  correction?: string;
  lostMarks: number;
  note: string;
}

export interface WeakTopicGroup {
  topic: MistakeTopic;
  count: number;
  lostMarks: number;
  percentageOfTotal: number;
}

export interface SmartRecommendation {
  id: string;
  title: string;
  detail: string;
  tone: 'positive' | 'focus' | 'neutral';
  actionPaperId?: string;
  actionLabel?: string;
}

export interface HistoryFilterOptions {
  scope: HistoryScope;
  board: ExamBoard | 'All';
  timeframe: HistoryTimeframe;
  query: string;
  nowMs?: number;
}

function toValidPercent(awarded: number, total: number): number | null {
  if (!Number.isFinite(total) || total <= 0) return null;
  const clampedAwarded = Math.max(0, Math.min(total, awarded));
  return Math.round((clampedAwarded / total) * 1000) / 10;
}

export function buildUnifiedCheckHistory(params: {
  papers: PastPaper[];
  ledger: CheckLedgerEntry[];
  currentUserId: string | null;
}): CheckHistoryRecord[] {
  const { papers, ledger, currentUserId } = params;
  const paperMap = new Map<string, PastPaper>();
  for (const p of papers) {
    paperMap.set(p.id, p);
  }

  const records: CheckHistoryRecord[] = [];
  const coveredPaperIdsFromLedger = new Set<string>();

  for (const entry of ledger) {
    const matchedPaper = paperMap.get(entry.paperId);
    coveredPaperIdsFromLedger.add(entry.paperId);

    const markCodes = new Set<string>();
    if (matchedPaper) {
      for (const page of matchedPaper.pages) {
        for (const ann of page.annotations) {
          if (ann.markCode && ann.markCode.trim()) {
            markCodes.add(ann.markCode.trim());
          }
        }
      }
    }

    records.push({
      id: entry.id,
      paperId: entry.paperId,
      paperTitle: entry.paperTitle || matchedPaper?.title || 'Past Paper',
      board: entry.board || matchedPaper?.board || 'Cambridge CAIE',
      subject: matchedPaper?.subject || 'Past Paper',
      paperCode: entry.paperCode || matchedPaper?.paperCode || '',
      session: matchedPaper?.session || '',
      pageNumber: entry.pageNumber,
      checkedAt: entry.checkedAt,
      awardedMarks: entry.scoreAwarded,
      totalMarks: entry.scoreTotal,
      percentage: toValidPercent(entry.scoreAwarded, entry.scoreTotal),
      sourcesCount: entry.sourcesCount,
      markCodes: Array.from(markCodes).slice(0, 8),
      isOwnedByUser: true,
      sourceType: 'my_check',
    });
  }

  for (const paper of papers) {
    const checkedPages = paper.pages.filter(
      (pg) =>
        Boolean(pg.lastCheckedAt) ||
        (typeof pg.pageScoreTotal === 'number' && pg.pageScoreTotal > 0) ||
        pg.criteria.length > 0
    );

    if (checkedPages.length === 0) continue;

    const isOwner = Boolean(currentUserId && paper.ownerId === currentUserId);
    if (isOwner && coveredPaperIdsFromLedger.has(paper.id)) {
      continue;
    }

    let awarded = 0;
    let total = 0;
    let latestTs = paper.createdAt;
    const markCodes = new Set<string>();

    for (const pg of checkedPages) {
      awarded += pg.pageScoreAwarded ?? 0;
      total += pg.pageScoreTotal ?? 0;
      if (pg.lastCheckedAt && pg.lastCheckedAt > latestTs) {
        latestTs = pg.lastCheckedAt;
      }
      for (const ann of pg.annotations) {
        if (ann.markCode && ann.markCode.trim()) {
          markCodes.add(ann.markCode.trim());
        }
      }
    }

    records.push({
      id: `paper-hist-${paper.id}`,
      paperId: paper.id,
      paperTitle: paper.title,
      board: paper.board,
      subject: paper.subject || 'Past Paper',
      paperCode: paper.paperCode,
      session: paper.session,
      pageNumber: checkedPages.length,
      checkedAt: latestTs,
      awardedMarks: awarded,
      totalMarks: total,
      percentage: toValidPercent(awarded, total),
      sourcesCount: paper.markSchemeSources?.length ?? 0,
      markCodes: Array.from(markCodes).slice(0, 8),
      isOwnedByUser: isOwner,
      sourceType: isOwner ? 'my_check' : 'library_paper',
    });
  }

  return records.sort((a, b) => b.checkedAt.localeCompare(a.checkedAt));
}

export function filterHistoryRecords(
  records: CheckHistoryRecord[],
  options: HistoryFilterOptions
): CheckHistoryRecord[] {
  const nowMs = options.nowMs ?? Date.now();
  const q = options.query.trim().toLowerCase();
  const cutoffMs =
    options.timeframe === '7d'
      ? nowMs - 7 * 24 * 60 * 60 * 1000
      : options.timeframe === '30d'
        ? nowMs - 30 * 24 * 60 * 60 * 1000
        : null;

  return records.filter((rec) => {
    if (options.scope === 'mine' && !rec.isOwnedByUser) {
      return false;
    }
    if (options.board !== 'All' && rec.board !== options.board) {
      return false;
    }
    if (cutoffMs !== null) {
      const parsedMs = Date.parse(rec.checkedAt);
      if (Number.isFinite(parsedMs) && parsedMs < cutoffMs) {
        return false;
      }
    }
    if (q) {
      const haystack = [
        rec.paperTitle,
        rec.paperCode,
        rec.subject,
        rec.board,
        rec.session,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function computeOverviewMetrics(
  records: CheckHistoryRecord[]
): OverviewMetrics {
  if (records.length === 0) {
    return {
      totalChecks: 0,
      scoredChecks: 0,
      totalMarksAwarded: 0,
      totalMarksPossible: 0,
      overallAccuracyPct: null,
      bestScorePct: null,
      bestPaperCode: null,
      recentTrendDeltaPct: null,
      activeBoardsCount: 0,
      totalSourcesGrounded: 0,
    };
  }

  const boards = new Set<ExamBoard>();
  let totalAwarded = 0;
  let totalPossible = 0;
  let totalSources = 0;
  let bestScorePct: number | null = null;
  let bestPaperCode: string | null = null;
  const chronologicalScored: number[] = [];

  const chronological = [...records].sort((a, b) =>
    a.checkedAt.localeCompare(b.checkedAt)
  );

  for (const rec of chronological) {
    boards.add(rec.board);
    totalAwarded += rec.awardedMarks;
    totalPossible += rec.totalMarks;
    totalSources += rec.sourcesCount;

    if (rec.percentage !== null) {
      chronologicalScored.push(rec.percentage);
      if (bestScorePct === null || rec.percentage > bestScorePct) {
        bestScorePct = rec.percentage;
        bestPaperCode = rec.paperCode || rec.paperTitle;
      }
    }
  }

  let recentTrendDeltaPct: number | null = null;
  if (chronologicalScored.length >= 2) {
    const splitIdx = Math.floor(chronologicalScored.length / 2);
    const earlier = chronologicalScored.slice(0, splitIdx);
    const recent = chronologicalScored.slice(splitIdx);
    const avg = (arr: number[]) =>
      arr.reduce((sum, v) => sum + v, 0) / arr.length;
    recentTrendDeltaPct =
      Math.round((avg(recent) - avg(earlier)) * 10) / 10;
  }

  return {
    totalChecks: records.length,
    scoredChecks: chronologicalScored.length,
    totalMarksAwarded: totalAwarded,
    totalMarksPossible: totalPossible,
    overallAccuracyPct: toValidPercent(totalAwarded, totalPossible),
    bestScorePct,
    bestPaperCode,
    recentTrendDeltaPct,
    activeBoardsCount: boards.size,
    totalSourcesGrounded: totalSources,
  };
}

export function computeSubjectBoardBreakdown(
  records: CheckHistoryRecord[]
): SubjectBoardStat[] {
  const groups = new Map<
    string,
    {
      board: ExamBoard;
      subject: string;
      checksCount: number;
      awarded: number;
      possible: number;
    }
  >();

  for (const rec of records) {
    if (rec.totalMarks <= 0) continue;
    const subjectLabel =
      rec.subject && rec.subject !== 'Past Paper' ? rec.subject : 'General';
    const key = `${rec.board}::${subjectLabel}`;
    const existing = groups.get(key) ?? {
      board: rec.board,
      subject: subjectLabel,
      checksCount: 0,
      awarded: 0,
      possible: 0,
    };
    existing.checksCount += 1;
    existing.awarded += rec.awardedMarks;
    existing.possible += rec.totalMarks;
    groups.set(key, existing);
  }

  const stats: SubjectBoardStat[] = [];
  for (const [key, g] of groups.entries()) {
    const avgPct = toValidPercent(g.awarded, g.possible) ?? 0;
    const status: SubjectBoardStat['status'] =
      avgPct >= 75 ? 'strong' : avgPct >= 50 ? 'developing' : 'focus';
    stats.push({
      key,
      label:
        g.subject === 'General' ? g.board : `${g.subject} · ${g.board}`,
      board: g.board,
      subject: g.subject,
      checksCount: g.checksCount,
      awarded: g.awarded,
      possible: g.possible,
      avgPct,
      status,
    });
  }

  return stats.sort((a, b) => a.avgPct - b.avgPct || b.checksCount - a.checksCount);
}

export function computeDeductionHotspots(params: {
  papers: PastPaper[];
  currentUserId: string | null;
  scope: HistoryScope;
}): DeductionHotspot[] {
  const hotspots: DeductionHotspot[] = [];

  for (const paper of params.papers) {
    const isOwner = Boolean(
      params.currentUserId && paper.ownerId === params.currentUserId
    );
    if (params.scope === 'mine' && !isOwner) continue;

    for (const page of paper.pages) {
      page.criteria.forEach((crit, idx) => {
        const lostMarks = Math.max(0, crit.maxMarks - crit.awardedMarks);
        if (lostMarks <= 0) return;

        hotspots.push({
          id: `${paper.id}-p${page.pageNumber}-q${idx}`,
          paperId: paper.id,
          paperTitle: paper.title,
          paperCode: paper.paperCode,
          board: paper.board,
          subject: paper.subject,
          pageNumber: page.pageNumber,
          question: crit.question,
          awardedMarks: crit.awardedMarks,
          maxMarks: crit.maxMarks,
          lostMarks,
          examinerNote:
            crit.examinerNote.trim() ||
            crit.schemePoints[0] ||
            'Review marking scheme criteria for full method marks.',
        });
      });
    }
  }

  return hotspots
    .sort((a, b) => b.lostMarks - a.lostMarks || a.awardedMarks - b.awardedMarks)
    .slice(0, 6);
}

export function classifyMistakeTopic(text: string): MistakeTopic {
  const lower = text.toLowerCase();
  if (
    /\b(unit|units|m\/s|kg|mol|joule|newton|watt|ohm|hz|s\.f\.|sig\s*fig|d\.p\.|decimal|round|rounding|standard\s*form)\b/.test(
      lower
    )
  ) {
    return 'Units & Rounding';
  }
  if (
    /\b(graph|curve|sketch|plot|axis|axes|intercept|asymptote|vertex|gradient|slope|tangent|coordinate|coordinates)\b/.test(
      lower
    )
  ) {
    return 'Graph & Coordinates';
  }
  if (
    /\b(sign|negative|positive|minus|plus|algebra|factoris|expand|bracket|simplify|equation|differenti|integrat|coeff|arithmetic|calc)\b/.test(
      lower
    )
  ) {
    return 'Sign & Algebra';
  }
  if (
    /\b(method|formula|substitut|setup|working|step|missing\s*work|derive|rearrang|m0|m1)\b/.test(
      lower
    )
  ) {
    return 'Method & Setup';
  }
  if (
    /\b(define|definition|term|terminology|explain|reason|state|endotherm|exotherm|oxidis|reduc|keyword|wording|concept|bond|force)\b/.test(
      lower
    )
  ) {
    return 'Concept & Terms';
  }
  return 'General Accuracy';
}

export function buildMistakeLog(params: {
  papers: PastPaper[];
  currentUserId: string | null;
  scope: HistoryScope;
  board?: ExamBoard | 'All';
  topic?: MistakeTopic | 'All';
  query?: string;
}): MistakeLogEntry[] {
  const entries: MistakeLogEntry[] = [];
  const q = (params.query ?? '').trim().toLowerCase();
  const boardFilter = params.board ?? 'All';
  const topicFilter = params.topic ?? 'All';

  for (const paper of params.papers) {
    const isOwner = Boolean(
      params.currentUserId && paper.ownerId === params.currentUserId
    );
    if (params.scope === 'mine' && !isOwner) continue;
    if (boardFilter !== 'All' && paper.board !== boardFilter) continue;

    for (const page of paper.pages) {
      const checkedAt = page.lastCheckedAt || paper.createdAt;
      const deductedAnnotations = page.annotations.filter(
        (ann) => ann.tone === 'deducted'
      );

      for (const ann of deductedAnnotations) {
        const combined = [ann.markCode, ann.label, ann.anchorText, ann.correction]
          .filter(Boolean)
          .join(' ');
        const topic = classifyMistakeTopic(combined);
        const kind: MistakeLogEntry['kind'] =
          ann.kind === 'strike' ||
          ann.kind === 'cross' ||
          ann.kind === 'circle' ||
          ann.kind === 'underline'
            ? ann.kind
            : 'cross';

        entries.push({
          id: `ann-${paper.id}-p${page.pageNumber}-${ann.id}`,
          paperId: paper.id,
          paperTitle: paper.title,
          paperCode: paper.paperCode,
          board: paper.board,
          subject: paper.subject,
          pageNumber: page.pageNumber,
          checkedAt,
          source: 'annotation',
          topic,
          kind,
          markCode: ann.markCode,
          wrongSnippet: ann.anchorText?.trim() || undefined,
          correction: ann.correction?.trim() || undefined,
          lostMarks: 1,
          note: ann.label || 'Mark deducted by examiner.',
        });
      }

      // Include dropped criteria where no page-level deducted annotation already explains them
      if (deductedAnnotations.length === 0) {
        page.criteria.forEach((crit, idx) => {
          const lostMarks = Math.max(0, crit.maxMarks - crit.awardedMarks);
          if (lostMarks <= 0) return;
          const note =
            crit.examinerNote.trim() ||
            crit.schemePoints[0] ||
            'Review marking scheme criteria to recover lost marks.';
          const topic = classifyMistakeTopic(`${crit.question} ${note}`);
          entries.push({
            id: `crit-${paper.id}-p${page.pageNumber}-q${idx}`,
            paperId: paper.id,
            paperTitle: paper.title,
            paperCode: paper.paperCode,
            board: paper.board,
            subject: paper.subject,
            pageNumber: page.pageNumber,
            checkedAt,
            source: 'criterion',
            topic,
            kind: 'criterion',
            question: crit.question,
            lostMarks,
            note,
          });
        });
      }
    }
  }

  return entries
    .filter((entry) => {
      if (topicFilter !== 'All' && entry.topic !== topicFilter) return false;
      if (q) {
        const hay = [
          entry.paperTitle,
          entry.paperCode,
          entry.board,
          entry.subject,
          entry.topic,
          entry.question,
          entry.markCode,
          entry.wrongSnippet,
          entry.correction,
          entry.note,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt) || b.lostMarks - a.lostMarks);
}

export function summarizeWeakTopics(entries: MistakeLogEntry[]): WeakTopicGroup[] {
  const map = new Map<MistakeTopic, { count: number; lostMarks: number }>();
  let totalLost = 0;

  for (const e of entries) {
    const prev = map.get(e.topic) ?? { count: 0, lostMarks: 0 };
    prev.count += 1;
    prev.lostMarks += e.lostMarks;
    totalLost += e.lostMarks;
    map.set(e.topic, prev);
  }

  return Array.from(map.entries())
    .map(([topic, data]) => ({
      topic,
      count: data.count,
      lostMarks: data.lostMarks,
      percentageOfTotal:
        totalLost > 0 ? Math.round((data.lostMarks / totalLost) * 100) : 0,
    }))
    .sort((a, b) => b.lostMarks - a.lostMarks || b.count - a.count);
}

export function exportMistakeLogCsv(entries: MistakeLogEntry[]): string {
  const headers = [
    'Checked Date',
    'Topic',
    'Paper Code',
    'Board',
    'Subject',
    'Page',
    'Mark Code',
    'Wrong Answer',
    'Correction',
    'Lost Marks',
    'Examiner Note',
  ];

  const rows = entries.map((e) => [
    e.checkedAt,
    e.topic,
    e.paperCode || e.paperTitle,
    e.board,
    e.subject,
    e.pageNumber,
    e.markCode || e.question || '',
    e.wrongSnippet || '',
    e.correction || '',
    e.lostMarks,
    e.note,
  ]);

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}

export function generateSmartStudyRecommendations(params: {
  metrics: OverviewMetrics;
  breakdown: SubjectBoardStat[];
  hotspots: DeductionHotspot[];
  records: CheckHistoryRecord[];
}): SmartRecommendation[] {
  const { metrics, breakdown, hotspots, records } = params;
  if (records.length === 0) {
    return [
      {
        id: 'empty-start',
        title: 'Run your first AI Examiner check',
        detail:
          'Upload a past paper or open one from the Shared Library to start tracking accuracy, board mastery, and question-level deductions.',
        tone: 'neutral',
      },
    ];
  }

  const tips: SmartRecommendation[] = [];

  if (hotspots.length > 0) {
    const top = hotspots[0];
    tips.push({
      id: 'top-hotspot',
      title: `Recover ${top.lostMarks} lost ${top.lostMarks === 1 ? 'mark' : 'marks'} in ${top.paperCode || top.paperTitle}`,
      detail: `${top.question} (Page ${top.pageNumber}) scored ${top.awardedMarks}/${top.maxMarks}: ${top.examinerNote}`,
      tone: 'focus',
      actionPaperId: top.paperId,
      actionLabel: 'Review in Studio',
    });
  }

  if (breakdown.length > 0) {
    const weakest = breakdown[0];
    const strongest = breakdown[breakdown.length - 1];
    if (weakest.avgPct < 75) {
      tips.push({
        id: 'weakest-area',
        title: `Priority revision: ${weakest.label} (${weakest.avgPct}%)`,
        detail: `You earned ${weakest.awarded} of ${weakest.possible} marks across ${weakest.checksCount} ${weakest.checksCount === 1 ? 'check' : 'checks'}. Re-drilling past questions here gives the fastest score gain.`,
        tone: 'focus',
      });
    } else if (strongest) {
      tips.push({
        id: 'strong-mastery',
        title: `Strong consistency in ${strongest.label} (${strongest.avgPct}%)`,
        detail: `Scored ${strongest.awarded}/${strongest.possible} marks across ${strongest.checksCount} ${strongest.checksCount === 1 ? 'check' : 'checks'}. Try timed full-paper runs to maintain exam pace.`,
        tone: 'positive',
      });
    }
  }

  if (metrics.recentTrendDeltaPct !== null) {
    if (metrics.recentTrendDeltaPct >= 3) {
      tips.push({
        id: 'trend-up',
        title: `Upward accuracy trend (+${metrics.recentTrendDeltaPct}%)`,
        detail: `Your recent checked scripts improved by ${metrics.recentTrendDeltaPct} percentage points compared with earlier checks.`,
        tone: 'positive',
      });
    } else if (metrics.recentTrendDeltaPct <= -3) {
      tips.push({
        id: 'trend-down',
        title: `Recent accuracy dipped (${metrics.recentTrendDeltaPct}%)`,
        detail: `Recent scores are ${Math.abs(metrics.recentTrendDeltaPct)} percentage points below your earlier baseline. Re-check mark scheme steps before submitting.`,
        tone: 'focus',
      });
    } else {
      tips.push({
        id: 'trend-steady',
        title: 'Steady scoring trajectory',
        detail: `Your accuracy stays within ${Math.abs(metrics.recentTrendDeltaPct)}% of your baseline across ${metrics.scoredChecks} scored checks.`,
        tone: 'neutral',
      });
    }
  }

  if (tips.length < 3) {
    const latest = records[0];
    tips.push({
      id: 'latest-revisit',
      title: `Latest script: ${latest.paperCode || latest.paperTitle}`,
      detail: `Checked ${new Date(latest.checkedAt).toLocaleDateString()} (${latest.awardedMarks}/${latest.totalMarks} marks). Open it in Studio to export an annotated PDF or retry missed parts.`,
      tone: 'neutral',
      actionPaperId: latest.paperId,
      actionLabel: 'Open Script',
    });
  }

  return tips.slice(0, 4);
}

function escapeCsvCell(raw: string | number): string {
  const s = String(raw ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportHistoryCsv(records: CheckHistoryRecord[]): string {
  const headers = [
    'Checked Date',
    'Paper Title',
    'Board',
    'Subject',
    'Paper Code',
    'Page',
    'Marks Awarded',
    'Max Marks',
    'Accuracy %',
    'Web Sources',
  ];

  const rows = records.map((rec) => [
    rec.checkedAt,
    rec.paperTitle,
    rec.board,
    rec.subject,
    rec.paperCode,
    rec.pageNumber,
    rec.awardedMarks,
    rec.totalMarks,
    rec.percentage !== null ? `${rec.percentage}%` : '',
    rec.sourcesCount,
  ]);

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}
