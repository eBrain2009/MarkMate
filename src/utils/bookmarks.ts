import type {
  FolderColor,
  PaperBookmark,
  PastPaper,
  StudyFolder,
} from '../types';

export const MAX_FOLDER_NAME_LENGTH = 48;
export const MAX_FOLDERS_PER_USER = 30;
export const MAX_BOOKMARKS_PER_USER = 200;

export const GUEST_FOLDERS_STORAGE_KEY = 'markmate_guest_folders_v1';
export const GUEST_BOOKMARKS_STORAGE_KEY = 'markmate_guest_bookmarks_v1';

export type LibraryFolderFilter = 'all' | 'saved' | string;

export const FOLDER_COLORS: ReadonlyArray<{
  id: FolderColor;
  label: string;
  dotClass: string;
  hex: string;
}> = [
  { id: 'red', label: 'Red Ink', dotClass: 'bg-[#dc2626]', hex: '#dc2626' },
  { id: 'blue', label: 'Royal Blue', dotClass: 'bg-[#1d4ed8]', hex: '#1d4ed8' },
  { id: 'emerald', label: 'Green Tick', dotClass: 'bg-[#047857]', hex: '#047857' },
  { id: 'amber', label: 'Highlighter Gold', dotClass: 'bg-[#d97706]', hex: '#d97706' },
  { id: 'slate', label: 'Charcoal Ink', dotClass: 'bg-slate-800 dark:bg-slate-200', hex: '#1e293b' },
];

export function getFolderColorMeta(color: FolderColor) {
  return FOLDER_COLORS.find((c) => c.id === color) ?? FOLDER_COLORS[0];
}

export function sanitizeFolderName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_FOLDER_NAME_LENGTH);
}

export function makeSafeFolderId(rawName: string): string {
  const slug = rawName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `fld-${slug || 'folder'}-${suffix}`;
}

export function validateFolderColor(raw: unknown): FolderColor {
  if (
    raw === 'slate' ||
    raw === 'red' ||
    raw === 'blue' ||
    raw === 'emerald' ||
    raw === 'amber'
  ) {
    return raw;
  }
  return 'red';
}

export function computeFolderCounts(
  folders: StudyFolder[],
  bookmarks: PaperBookmark[]
): {
  totalSaved: number;
  unfiled: number;
  byFolderId: Record<string, number>;
} {
  const validIds = new Set(folders.map((f) => f.id));
  const byFolderId: Record<string, number> = {};
  for (const f of folders) byFolderId[f.id] = 0;

  let unfiled = 0;
  for (const bm of bookmarks) {
    if (bm.folderId && validIds.has(bm.folderId)) {
      byFolderId[bm.folderId] = (byFolderId[bm.folderId] ?? 0) + 1;
    } else {
      unfiled += 1;
    }
  }

  return {
    totalSaved: bookmarks.length,
    unfiled,
    byFolderId,
  };
}

export function filterPapersByFolder(
  papers: PastPaper[],
  bookmarks: PaperBookmark[],
  folderFilter: LibraryFolderFilter
): PastPaper[] {
  if (folderFilter === 'all') return papers;

  const bookmarkMap = new Map<string, PaperBookmark>();
  for (const bm of bookmarks) {
    bookmarkMap.set(bm.paperId, bm);
  }

  if (folderFilter === 'saved') {
    return papers.filter((p) => bookmarkMap.has(p.id));
  }

  return papers.filter((p) => bookmarkMap.get(p.id)?.folderId === folderFilter);
}

export function loadGuestFolders(): StudyFolder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_FOLDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is StudyFolder => Boolean(item?.id && item?.name))
      .slice(0, MAX_FOLDERS_PER_USER)
      .map((f) => ({
        id: String(f.id).slice(0, 120),
        userId: 'guest',
        name: sanitizeFolderName(String(f.name)),
        color: validateFolderColor(f.color),
        createdAt: String(f.createdAt ?? new Date().toISOString()),
        updatedAt: String(f.updatedAt ?? new Date().toISOString()),
      }));
  } catch {
    return [];
  }
}

export function saveGuestFolders(folders: StudyFolder[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      GUEST_FOLDERS_STORAGE_KEY,
      JSON.stringify(folders.slice(0, MAX_FOLDERS_PER_USER))
    );
  } catch {
    // ignore storage quota errors in restricted frames
  }
}

export function loadGuestBookmarks(): PaperBookmark[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is PaperBookmark => Boolean(item?.paperId && item?.paperTitle))
      .slice(0, MAX_BOOKMARKS_PER_USER)
      .map((b) => ({
        paperId: String(b.paperId).slice(0, 120),
        userId: 'guest',
        folderId: b.folderId ? String(b.folderId).slice(0, 120) : undefined,
        paperTitle: String(b.paperTitle).slice(0, 140),
        board: b.board,
        paperCode: String(b.paperCode ?? '').slice(0, 24),
        createdAt: String(b.createdAt ?? new Date().toISOString()),
        updatedAt: String(b.updatedAt ?? new Date().toISOString()),
      }));
  } catch {
    return [];
  }
}

export function saveGuestBookmarks(bookmarks: PaperBookmark[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      GUEST_BOOKMARKS_STORAGE_KEY,
      JSON.stringify(bookmarks.slice(0, MAX_BOOKMARKS_PER_USER))
    );
  } catch {
    // ignore storage quota errors in restricted frames
  }
}
