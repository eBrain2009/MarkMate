import { useEffect, useState, type FormEvent } from 'react';
import { Bookmark, Check, Folder, FolderPlus, Loader2, Trash2, X } from './HandIcons';
import type { FolderColor, PaperBookmark, PastPaper, StudyFolder } from '../types';
import {
  FOLDER_COLORS,
  MAX_FOLDERS_PER_USER,
  MAX_FOLDER_NAME_LENGTH,
  getFolderColorMeta,
  sanitizeFolderName,
} from '../utils/bookmarks';

interface BookmarkFolderModalProps {
  paper: PastPaper | null;
  mode: 'assign' | 'manage';
  isSignedIn: boolean;
  folders: StudyFolder[];
  folderCounts: Record<string, number>;
  existingBookmark: PaperBookmark | null;
  onClose: () => void;
  onSaveToFolder: (paper: PastPaper, folderId?: string) => Promise<void>;
  onRemoveBookmark: (paperId: string) => Promise<void>;
  onCreateFolder: (name: string, color: FolderColor) => Promise<StudyFolder | null>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onRequireAuth?: () => void;
}

export function BookmarkFolderModal({
  paper,
  mode,
  isSignedIn,
  folders,
  folderCounts,
  existingBookmark,
  onClose,
  onSaveToFolder,
  onRemoveBookmark,
  onCreateFolder,
  onDeleteFolder,
  onRequireAuth,
}: BookmarkFolderModalProps) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<FolderColor>('red');
  const [showCreateForm, setShowCreateForm] = useState(mode === 'manage');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setShowCreateForm(mode === 'manage');
    setErrorMsg(null);
    setNewName('');
  }, [mode, paper?.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const atFolderCap = folders.length >= MAX_FOLDERS_PER_USER;

  async function handleAssign(folderId?: string) {
    if (!paper || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await onSaveToFolder(paper, folderId);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save bookmark.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (!paper || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await onRemoveBookmark(paper.id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not remove bookmark.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = sanitizeFolderName(newName);
    if (!cleaned) {
      setErrorMsg('Enter a folder name first.');
      return;
    }
    if (atFolderCap) {
      setErrorMsg(`You can keep up to ${MAX_FOLDERS_PER_USER} private folders.`);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await onCreateFolder(cleaned, newColor);
      setNewName('');
      if (created && paper && mode === 'assign') {
        await onSaveToFolder(paper, created.id);
        onClose();
      } else {
        setShowCreateForm(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create folder.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(folderId: string) {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await onDeleteFolder(folderId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete folder.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bookmark-modal-title"
        className="paper-card w-full max-w-md rounded-t-2xl sm:rounded-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4 max-h-[88dvh] overflow-y-auto subtle-scrollbar"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="bookmark-modal-title"
              className="font-display text-base font-bold text-slate-900"
            >
              {mode === 'manage' ? 'Private Study Folders' : 'Save Paper to Folder'}
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {mode === 'manage'
                ? 'Organize your bookmarked past papers privately.'
                : paper?.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!isSignedIn && (
          <div className="rounded-xl border border-dashed border-amber-300/90 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-400/35 dark:bg-amber-950/30 dark:text-amber-100 flex items-center justify-between gap-2">
            <span>Saved on this device only. Sign in to sync across devices.</span>
            {onRequireAuth && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireAuth();
                }}
                className="font-semibold underline whitespace-nowrap shrink-0"
              >
                Sign in
              </button>
            )}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
          >
            {errorMsg}
          </div>
        )}

        {mode === 'assign' && paper && (
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAssign(undefined)}
              className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-all ${
                existingBookmark && !existingBookmark.folderId
                  ? 'paper-btn-ink'
                  : 'paper-control text-slate-800 hover:border-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Bookmark className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Saved Papers (unfiled)</span>
              </span>
              {existingBookmark && !existingBookmark.folderId && (
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
            </button>

            {folders.map((folder) => {
              const colorMeta = getFolderColorMeta(folder.color);
              const selected = existingBookmark?.folderId === folder.id;
              return (
                <button
                  key={folder.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAssign(folder.id)}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-all ${
                    selected
                      ? 'paper-btn-ink'
                      : 'paper-control text-slate-800 hover:border-slate-900'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 rounded-full shrink-0 ${colorMeta.dotClass}`}
                    />
                    <span className="truncate">{folder.name}</span>
                  </span>
                  <span className="inline-flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] tabular-nums opacity-70">
                      {folderCounts[folder.id] ?? 0}
                    </span>
                    {selected && (
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {mode === 'manage' && folders.length > 0 && (
          <ul className="space-y-2">
            {folders.map((folder) => {
              const colorMeta = getFolderColorMeta(folder.color);
              return (
                <li
                  key={folder.id}
                  className="paper-control flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0 text-sm font-medium text-slate-900">
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 rounded-full shrink-0 ${colorMeta.dotClass}`}
                    />
                    <span className="truncate">{folder.name}</span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      ({folderCounts[folder.id] ?? 0})
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDelete(folder.id)}
                    aria-label={`Delete folder ${folder.name}`}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 transition-colors"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {mode === 'manage' && folders.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-500">
            No private folders yet. Create one below to group papers for mocks or revision.
          </div>
        )}

        {/* Create new folder form */}
        {showCreateForm ? (
          <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-3 border-t border-dashed border-slate-200 pt-3.5">
            <div>
              <label
                htmlFor="new-folder-name"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                New folder name
              </label>
              <input
                id="new-folder-name"
                type="text"
                value={newName}
                maxLength={MAX_FOLDER_NAME_LENGTH}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Mock Week, Hard Mechanics..."
                autoFocus
                className="paper-control w-full rounded-lg px-3 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2" role="radiogroup" aria-label="Folder ink color">
                {FOLDER_COLORS.map((c) => {
                  const selected = newColor === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={c.label}
                      onClick={() => setNewColor(c.id)}
                      className={`h-7 w-7 rounded-full transition-transform touch-manipulation ${c.dotClass} ${
                        selected
                          ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-2 ring-offset-[#fffdf8] dark:ring-offset-[#0c0c0c] scale-105'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>

              <button
                type="submit"
                disabled={busy || !sanitizeFolderName(newName) || atFolderCap}
                className="paper-btn-ink inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-45"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{mode === 'assign' ? 'Create & Save' : 'Create Folder'}</span>
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            disabled={atFolderCap}
            onClick={() => setShowCreateForm(true)}
            className="paper-control flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:border-slate-900 disabled:opacity-45"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            <span>Create New Folder</span>
          </button>
        )}

        {mode === 'assign' && existingBookmark && (
          <div className="border-t border-dashed border-slate-200 pt-3 flex justify-between items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <Folder className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bookmarked privately</span>
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRemove()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Remove Bookmark</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
