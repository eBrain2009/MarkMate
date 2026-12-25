import assert from 'node:assert/strict';
import test from 'node:test';
import type { PaperBookmark, PastPaper, StudyFolder } from '../types';
import {
  computeFolderCounts,
  filterPapersByFolder,
  makeSafeFolderId,
  sanitizeFolderName,
  validateFolderColor,
} from './bookmarks';

function makePaper(id: string, title: string): PastPaper {
  return {
    id,
    title,
    board: 'Cambridge CAIE',
    subject: 'Physics',
    paperCode: '9702/22',
    session: 'May/June 2024',
    level: 'AS & A-Level',
    sharedBy: 'Test User',
    isCommunityShared: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    totalMarks: 60,
    pages: [],
    checkCount: 0,
  };
}

test('sanitizeFolderName trims, collapses whitespace, and caps length', () => {
  assert.equal(sanitizeFolderName('   Mock   Week  1  '), 'Mock Week 1');
  assert.equal(sanitizeFolderName('A'.repeat(80)).length, 48);
});

test('makeSafeFolderId produces Firestore-safe IDs', () => {
  const id = makeSafeFolderId('Physics Mocks / May!');
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.ok(id.startsWith('fld-physics-mocks-may-'));
});

test('validateFolderColor accepts allowed colors and falls back safely', () => {
  assert.equal(validateFolderColor('emerald'), 'emerald');
  assert.equal(validateFolderColor('amber'), 'amber');
  assert.equal(validateFolderColor('purple'), 'red');
});

test('computeFolderCounts and filterPapersByFolder handle saved, foldered, and unfiled papers', () => {
  const folders: StudyFolder[] = [
    {
      id: 'fld-mocks',
      userId: 'u1',
      name: 'Mock Week',
      color: 'red',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'fld-review',
      userId: 'u1',
      name: 'Hard Ones',
      color: 'blue',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  const bookmarks: PaperBookmark[] = [
    {
      paperId: 'p1',
      userId: 'u1',
      folderId: 'fld-mocks',
      paperTitle: 'Paper 1',
      board: 'Cambridge CAIE',
      paperCode: '9702/12',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      paperId: 'p2',
      userId: 'u1',
      paperTitle: 'Paper 2',
      board: 'Edexcel',
      paperCode: 'WPH11/01',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      paperId: 'p3',
      userId: 'u1',
      folderId: 'fld-deleted',
      paperTitle: 'Paper 3',
      board: 'OCR',
      paperCode: 'H556/01',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const counts = computeFolderCounts(folders, bookmarks);
  assert.equal(counts.totalSaved, 3);
  assert.equal(counts.byFolderId['fld-mocks'], 1);
  assert.equal(counts.byFolderId['fld-review'], 0);
  assert.equal(counts.unfiled, 2);

  const papers = [makePaper('p1', 'P1'), makePaper('p2', 'P2'), makePaper('p3', 'P3'), makePaper('p4', 'P4')];
  assert.deepEqual(
    filterPapersByFolder(papers, bookmarks, 'all').map((p) => p.id),
    ['p1', 'p2', 'p3', 'p4']
  );
  assert.deepEqual(
    filterPapersByFolder(papers, bookmarks, 'saved').map((p) => p.id),
    ['p1', 'p2', 'p3']
  );
  assert.deepEqual(
    filterPapersByFolder(papers, bookmarks, 'fld-mocks').map((p) => p.id),
    ['p1']
  );
});
