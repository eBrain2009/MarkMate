import assert from 'node:assert/strict';
import test from 'node:test';
import type { CheckLedgerEntry, PastPaper } from '../types.ts';
import {
  buildMistakeLog,
  buildUnifiedCheckHistory,
  classifyMistakeTopic,
  computeDeductionHotspots,
  computeOverviewMetrics,
  computeSubjectBoardBreakdown,
  exportHistoryCsv,
  exportMistakeLogCsv,
  filterHistoryRecords,
  generateSmartStudyRecommendations,
  summarizeWeakTopics,
} from './analytics.ts';

function makeSamplePaper(overrides: Partial<PastPaper> = {}): PastPaper {
  return {
    id: 'paper-1',
    ownerId: 'uid_1',
    title: 'Physics Unit 1 Mechanics',
    board: 'Edexcel',
    subject: 'Physics',
    paperCode: 'WPH11/01',
    session: 'May/June 2023',
    level: 'IAS',
    sharedBy: 'Student',
    isCommunityShared: true,
    createdAt: '2026-12-01T10:00:00.000Z',
    totalMarks: 80,
    checkCount: 1,
    markSchemeSources: [{ title: 'Edexcel MS', uri: 'https://pearson.com/ms' }],
    pages: [
      {
        pageNumber: 1,
        originalImageUrl: 'data:image/png;base64,AAAA',
        annotations: [
          {
            id: 'a1',
            kind: 'tick',
            markCode: 'M1',
            label: 'Used F = ma',
            x: 700,
            y: 250,
            tone: 'awarded',
          },
          {
            id: 'a2',
            kind: 'cross',
            markCode: 'A0',
            label: 'Sign error on acceleration',
            x: 700,
            y: 420,
            tone: 'deducted',
          },
        ],
        criteria: [
          {
            question: 'Q1(a)',
            awardedMarks: 2,
            maxMarks: 4,
            schemePoints: ['State F=ma', 'Substitute values'],
            examinerNote: 'Missed negative sign when resolving upward component.',
          },
        ],
        pageScoreAwarded: 2,
        pageScoreTotal: 4,
        lastCheckedAt: '2026-12-10T10:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

test('buildUnifiedCheckHistory merges ledger entries with paper metadata and includes library checked papers', () => {
  const myPaper = makeSamplePaper();
  const communityCheckedPaper = makeSamplePaper({
    id: 'paper-2',
    ownerId: 'uid_other',
    title: 'Pure Math P1',
    board: 'Cambridge CAIE',
    subject: 'Mathematics',
    paperCode: '9709/12',
    pages: [
      {
        pageNumber: 1,
        originalImageUrl: 'data:image/png;base64,AAAA',
        annotations: [],
        criteria: [
          {
            question: 'Q3',
            awardedMarks: 5,
            maxMarks: 5,
            schemePoints: ['Complete integration'],
            examinerNote: 'Full marks',
          },
        ],
        pageScoreAwarded: 5,
        pageScoreTotal: 5,
        lastCheckedAt: '2026-12-12T10:00:00.000Z',
      },
    ],
  });

  const ledger: CheckLedgerEntry[] = [
    {
      id: 'chk-1',
      paperId: 'paper-1',
      paperTitle: 'Physics Unit 1 Mechanics',
      board: 'Edexcel',
      paperCode: 'WPH11/01',
      pageNumber: 1,
      checkedAt: '2026-12-10T10:00:00.000Z',
      scoreAwarded: 2,
      scoreTotal: 4,
      sourcesCount: 1,
    },
  ];

  const records = buildUnifiedCheckHistory({
    papers: [myPaper, communityCheckedPaper],
    ledger,
    currentUserId: 'uid_1',
  });

  assert.equal(records.length, 2);
  assert.equal(records[0].paperId, 'paper-2');
  assert.equal(records[0].isOwnedByUser, false);
  assert.equal(records[1].paperId, 'paper-1');
  assert.equal(records[1].subject, 'Physics');
  assert.deepEqual(records[1].markCodes, ['M1', 'A0']);
  assert.equal(records[1].percentage, 50);
});

test('computeOverviewMetrics computes accuracy, best script, and chronological trend delta', () => {
  const records = [
    {
      id: 'r1',
      paperId: 'p1',
      paperTitle: 'Paper A',
      board: 'Edexcel' as const,
      subject: 'Physics',
      paperCode: 'WPH11/01',
      session: '2023',
      pageNumber: 1,
      checkedAt: '2026-12-01T10:00:00.000Z',
      awardedMarks: 5,
      totalMarks: 10,
      percentage: 50,
      sourcesCount: 1,
      markCodes: [],
      isOwnedByUser: true,
      sourceType: 'my_check' as const,
    },
    {
      id: 'r2',
      paperId: 'p2',
      paperTitle: 'Paper B',
      board: 'Cambridge CAIE' as const,
      subject: 'Mathematics',
      paperCode: '9709/12',
      session: '2024',
      pageNumber: 1,
      checkedAt: '2026-12-10T10:00:00.000Z',
      awardedMarks: 9,
      totalMarks: 10,
      percentage: 90,
      sourcesCount: 2,
      markCodes: [],
      isOwnedByUser: true,
      sourceType: 'my_check' as const,
    },
  ];

  const metrics = computeOverviewMetrics(records);
  assert.equal(metrics.totalChecks, 2);
  assert.equal(metrics.overallAccuracyPct, 70);
  assert.equal(metrics.bestScorePct, 90);
  assert.equal(metrics.bestPaperCode, '9709/12');
  assert.equal(metrics.recentTrendDeltaPct, 40);
  assert.equal(metrics.activeBoardsCount, 2);
  assert.equal(metrics.totalSourcesGrounded, 3);
});

test('computeSubjectBoardBreakdown, computeDeductionHotspots, and recommendations rank weakest priority first', () => {
  const paperWeak = makeSamplePaper({
    id: 'paper-weak',
    board: 'Edexcel',
    subject: 'Physics',
    paperCode: 'WPH11/01',
  });
  const records = buildUnifiedCheckHistory({
    papers: [paperWeak],
    ledger: [
      {
        id: 'chk-w',
        paperId: 'paper-weak',
        paperTitle: 'Physics Unit 1 Mechanics',
        board: 'Edexcel',
        paperCode: 'WPH11/01',
        pageNumber: 1,
        checkedAt: '2026-12-15T10:00:00.000Z',
        scoreAwarded: 2,
        scoreTotal: 4,
        sourcesCount: 1,
      },
    ],
    currentUserId: 'uid_1',
  });

  const breakdown = computeSubjectBoardBreakdown(records);
  assert.equal(breakdown.length, 1);
  assert.equal(breakdown[0].status, 'developing');
  assert.equal(breakdown[0].avgPct, 50);

  const hotspots = computeDeductionHotspots({
    papers: [paperWeak],
    currentUserId: 'uid_1',
    scope: 'mine',
  });
  assert.equal(hotspots.length, 1);
  assert.equal(hotspots[0].lostMarks, 2);
  assert.equal(hotspots[0].question, 'Q1(a)');

  const metrics = computeOverviewMetrics(records);
  const tips = generateSmartStudyRecommendations({
    metrics,
    breakdown,
    hotspots,
    records,
  });
  assert.ok(tips.length >= 2);
  assert.match(tips[0].title, /Recover 2 lost marks/i);
  assert.equal(tips[0].actionPaperId, 'paper-weak');
});

test('filterHistoryRecords filters by scope, board, timeframe, and search query', () => {
  const nowMs = Date.parse('2026-12-17T12:00:00.000Z');
  const records = [
    {
      id: '1',
      paperId: 'p1',
      paperTitle: 'Edexcel Physics Unit 1',
      board: 'Edexcel' as const,
      subject: 'Physics',
      paperCode: 'WPH11/01',
      session: 'May 2020',
      pageNumber: 1,
      checkedAt: '2026-12-16T10:00:00.000Z',
      awardedMarks: 7,
      totalMarks: 10,
      percentage: 70,
      sourcesCount: 1,
      markCodes: [],
      isOwnedByUser: true,
      sourceType: 'my_check' as const,
    },
    {
      id: '2',
      paperId: 'p2',
      paperTitle: 'CAIE Chemistry P2',
      board: 'Cambridge CAIE' as const,
      subject: 'Chemistry',
      paperCode: '9701/22',
      session: 'Oct 2021',
      pageNumber: 2,
      checkedAt: '2026-11-01T10:00:00.000Z',
      awardedMarks: 8,
      totalMarks: 10,
      percentage: 80,
      sourcesCount: 1,
      markCodes: [],
      isOwnedByUser: false,
      sourceType: 'library_paper' as const,
    },
  ];

  assert.equal(
    filterHistoryRecords(records, {
      scope: 'mine',
      board: 'All',
      timeframe: 'all',
      query: '',
      nowMs,
    }).length,
    1
  );

  assert.equal(
    filterHistoryRecords(records, {
      scope: 'all',
      board: 'Cambridge CAIE',
      timeframe: '7d',
      query: '',
      nowMs,
    }).length,
    0
  );

  assert.equal(
    filterHistoryRecords(records, {
      scope: 'all',
      board: 'All',
      timeframe: 'all',
      query: '9701',
      nowMs,
    }).length,
    1
  );
});

test('exportHistoryCsv formats headers and escapes commas safely', () => {
  const csv = exportHistoryCsv([
    {
      id: '1',
      paperId: 'p1',
      paperTitle: 'Physics, Mechanics',
      board: 'Edexcel',
      subject: 'Physics',
      paperCode: 'WPH11/01',
      session: '2020',
      pageNumber: 3,
      checkedAt: '2026-12-17T10:00:00.000Z',
      awardedMarks: 6,
      totalMarks: 8,
      percentage: 75,
      sourcesCount: 2,
      markCodes: [],
      isOwnedByUser: true,
      sourceType: 'my_check',
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^Checked Date,Paper Title,Board/);
  assert.match(lines[1], /"Physics, Mechanics",Edexcel,Physics,WPH11\/01,3,6,8,75%,2/);
});

test('classifyMistakeTopic, buildMistakeLog, summarizeWeakTopics, and exportMistakeLogCsv group dropped marks accurately', () => {
  assert.equal(classifyMistakeTopic('Missing unit (m/s²)'), 'Units & Rounding');
  assert.equal(classifyMistakeTopic('Sign slip differentiating -4x'), 'Sign & Algebra');
  assert.equal(classifyMistakeTopic('Wrong asymptote on curve sketch'), 'Graph & Coordinates');
  assert.equal(classifyMistakeTopic('Missing formula substitution M0'), 'Method & Setup');
  assert.equal(classifyMistakeTopic('Define endothermic accurately'), 'Concept & Terms');

  const p1 = makeSamplePaper({
    id: 'm1',
    pages: [
      {
        pageNumber: 2,
        originalImageUrl: 'data:image/png;base64,AAAA',
        annotations: [
          {
            id: 's1',
            kind: 'strike',
            markCode: 'A0',
            label: 'Sign slip differentiating -4x',
            anchorText: '2x + 4',
            correction: '2x - 4',
            x: 240,
            y: 300,
            tone: 'deducted',
          },
          {
            id: 's2',
            kind: 'strike',
            markCode: 'U0',
            label: 'Missing unit for acceleration',
            anchorText: '4.2',
            correction: '4.2 m/s²',
            x: 280,
            y: 500,
            tone: 'deducted',
          },
        ],
        criteria: [],
        lastCheckedAt: '2026-12-20T10:00:00.000Z',
      },
      {
        pageNumber: 3,
        originalImageUrl: 'data:image/png;base64,AAAA',
        annotations: [],
        criteria: [
          {
            question: 'Q2(b)',
            awardedMarks: 1,
            maxMarks: 3,
            schemePoints: ['Show gradient at vertex'],
            examinerNote: 'Wrong vertex coordinates on sketch graph.',
          },
        ],
        lastCheckedAt: '2026-12-21T10:00:00.000Z',
      },
    ],
  });

  const allEntries = buildMistakeLog({
    papers: [p1],
    currentUserId: 'uid_1',
    scope: 'mine',
  });
  assert.equal(allEntries.length, 3);
  assert.equal(allEntries[0].source, 'criterion');
  assert.equal(allEntries[0].topic, 'Graph & Coordinates');
  assert.equal(allEntries[0].lostMarks, 2);

  const strikeEntries = buildMistakeLog({
    papers: [p1],
    currentUserId: 'uid_1',
    scope: 'mine',
    topic: 'Sign & Algebra',
  });
  assert.equal(strikeEntries.length, 1);
  assert.equal(strikeEntries[0].wrongSnippet, '2x + 4');
  assert.equal(strikeEntries[0].correction, '2x - 4');

  const summary = summarizeWeakTopics(allEntries);
  assert.equal(summary[0].topic, 'Graph & Coordinates');
  assert.equal(summary[0].lostMarks, 2);
  assert.equal(summary[0].percentageOfTotal, 50);

  const csv = exportMistakeLogCsv(allEntries);
  assert.match(csv, /^Checked Date,Topic,Paper Code/);
  assert.match(csv, /2x \+ 4,2x - 4/);
});
