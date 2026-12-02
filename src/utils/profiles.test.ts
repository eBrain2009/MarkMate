import assert from 'node:assert/strict';
import test from 'node:test';
import type { PastPaper } from '../types';
import {
  computeCreatorStats,
  filterCreatorPapers,
  getProfileInitials,
  normalizeHandle,
} from './profiles';

function makePaper(overrides: Partial<PastPaper> = {}): PastPaper {
  return {
    id: 'paper-1',
    ownerId: 'user-a',
    title: 'Pure Math 3',
    board: 'Cambridge CAIE',
    subject: 'Mathematics',
    paperCode: '9709/32',
    session: 'May/June 2024',
    level: 'A-Level',
    sharedBy: 'Alice Khan',
    isCommunityShared: true,
    createdAt: '2026-01-10T00:00:00.000Z',
    totalMarks: 75,
    pages: [
      {
        pageNumber: 1,
        originalImageUrl: 'data:image/png;base64,abc',
        annotations: [],
        criteria: [],
      },
    ],
    checkCount: 0,
    likeCount: 0,
    commentCount: 0,
    ...overrides,
  };
}

test('normalizeHandle strips invalid characters and falls back cleanly', () => {
  assert.equal(normalizeHandle('@Dr.Nadira Khan!'), 'dr.nadirakhan');
  assert.equal(normalizeHandle('   A  ', 'uid9912'), 'user_uid9912');
});

test('getProfileInitials extracts clean 1-2 character monogram', () => {
  assert.equal(getProfileInitials('Nadira Khan'), 'NK');
  assert.equal(getProfileInitials('MarkMate'), 'MA');
  assert.equal(getProfileInitials('   '), 'MM');
});

test('filterCreatorPapers hides private drafts from non-owners and filters annotated scripts', () => {
  const papers: PastPaper[] = [
    makePaper({ id: 'p1', ownerId: 'user-a', isCommunityShared: true, checkCount: 2 }),
    makePaper({ id: 'p2', ownerId: 'user-a', isCommunityShared: false, checkCount: 0 }),
    makePaper({ id: 'p3', ownerId: 'user-b', isCommunityShared: true, checkCount: 1 }),
  ];

  assert.deepEqual(
    filterCreatorPapers(papers, 'user-a', 'viewer-x', 'papers').map((p) => p.id),
    ['p1']
  );
  assert.deepEqual(
    filterCreatorPapers(papers, 'user-a', 'user-a', 'papers').map((p) => p.id),
    ['p1', 'p2']
  );
  assert.deepEqual(
    filterCreatorPapers(papers, 'user-a', 'user-a', 'annotated').map((p) => p.id),
    ['p1']
  );
});

test('computeCreatorStats sums shared papers, checks, likes, and comments accurately', () => {
  const stats = computeCreatorStats([
    makePaper({
      id: 'p1',
      isCommunityShared: true,
      checkCount: 3,
      likeCount: 5,
      commentCount: 2,
    }),
    makePaper({
      id: 'p2',
      isCommunityShared: false,
      checkCount: 0,
      likeCount: 1,
      commentCount: 4,
    }),
  ]);

  assert.deepEqual(stats, {
    totalPapers: 2,
    sharedPapers: 1,
    annotatedPapers: 1,
    totalChecks: 3,
    totalLikes: 6,
    totalComments: 6,
  });
});
