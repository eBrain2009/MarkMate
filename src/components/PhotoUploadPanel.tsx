import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Camera,
  Globe,
  ImagePlus,
  Loader2,
  Lock,
  RotateCw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import type { ExamBoard } from '../types';
import { RIGHTS_CONFIRMATION_LABEL } from '../utils/compliance';
import { EXAM_BOARDS, type InferredPaperMetadata } from '../utils/papers';
import {
  buildPhotoPaperMetadata,
  formatBytesLabel,
  MAX_PHOTO_PAGES,
  movePhotoItem,
  processPhotoFileToPage,
  reorderPhotoItems,
  rotateExistingPhotoDataUrl,
  type PhotoQueueItem,
} from '../utils/photoUpload';

interface PhotoUploadPanelProps {
  rightsConfirmed: boolean;
  onChangeRightsConfirmed: (next: boolean) => void;
  onOpenLegalPage?: (page: 'terms' | 'dmca') => void;
  onCreatePhotoPaper: (params: {
    photos: PhotoQueueItem[];
    metadata: InferredPaperMetadata;
    isCommunityShared: boolean;
  }) => void;
}

export function PhotoUploadPanel({
  rightsConfirmed,
  onChangeRightsConfirmed,
  onOpenLegalPage,
  onCreatePhotoPaper,
}: PhotoUploadPanelProps) {
  const [photos, setPhotos] = useState<PhotoQueueItem[]>([]);
  const [title, setTitle] = useState('');
  const [showOptionalMeta, setShowOptionalMeta] = useState(false);
  const [board, setBoard] = useState<ExamBoard | ''>('');
  const [subject, setSubject] = useState('');
  const [paperCode, setPaperCode] = useState('');
  const [sharePublicly, setSharePublicly] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  async function handleIncomingFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);

    const remainingSlots = Math.max(0, MAX_PHOTO_PAGES - photos.length);
    if (remainingSlots === 0) {
      setErrorMsg(`Maximum ${MAX_PHOTO_PAGES} photographed pages per paper reached.`);
      return;
    }

    const incoming = Array.from(fileList).slice(0, remainingSlots);
    setProcessing(true);

    const processed: PhotoQueueItem[] = [];
    const errors: string[] = [];

    for (const file of incoming) {
      try {
        const item = await processPhotoFileToPage(file, 0);
        processed.push(item);
      } catch (err) {
        errors.push(
          err instanceof Error ? err.message : `Could not load ${file.name}`
        );
      }
    }

    if (processed.length > 0) {
      setPhotos((prev) => [...prev, ...processed]);
    }
    if (errors.length > 0) {
      setErrorMsg(errors[0]);
    }
    setProcessing(false);
  }

  async function handleRotatePage(idx: number) {
    const target = photos[idx];
    if (!target) return;
    setErrorMsg(null);
    try {
      const rotated = await rotateExistingPhotoDataUrl(target.imageDataUrl, 90);
      setPhotos((prev) =>
        prev.map((item, i) =>
          i === idx
            ? {
                ...item,
                ...rotated,
              }
            : item
        )
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to rotate image.');
    }
  }

  function handleRemovePage(idx: number) {
    setPhotos((prev) => prev.filter((_, i) => i !== idx));
  }

  function handleCreatePaper() {
    if (photos.length === 0) {
      setErrorMsg('Please add or capture at least one photo of your solved paper.');
      return;
    }
    if (!rightsConfirmed) {
      setErrorMsg(
        'Please confirm you have the right to upload this file before opening in Paper Studio.'
      );
      return;
    }

    const metadata = buildPhotoPaperMetadata({
      title,
      board: board || undefined,
      subject,
      paperCode,
      firstFileName: photos[0]?.fileName,
    });

    onCreatePhotoPaper({
      photos,
      metadata,
      isCommunityShared: sharePublicly,
    });
  }

  return (
    <div className="space-y-4">
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
        multiple
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          void handleIncomingFiles(e.target.files);
          e.target.value = '';
        }}
        className="sr-only"
        aria-label="Choose photos from device"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          void handleIncomingFiles(e.target.files);
          e.target.value = '';
        }}
        className="sr-only"
        aria-label="Capture photo with camera"
      />

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
        >
          {errorMsg}
        </div>
      )}

      {/* Photo Dropzone & Camera Capture Actions */}
      <div
        onDragOver={(e: DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e: DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          setIsDragOver(false);
          void handleIncomingFiles(e.dataTransfer.files);
        }}
        className={`rounded-xl border border-dashed px-4 py-6 sm:px-6 text-center transition-all ${
          isDragOver
            ? 'border-blue-700 bg-blue-50/70'
            : 'border-slate-300 bg-slate-50/80'
        }`}
      >
        {processing ? (
          <div className="flex flex-col items-center justify-center py-3">
            <Loader2
              className="h-6 w-6 animate-spin text-blue-800"
              aria-hidden="true"
            />
            <p className="mt-2.5 text-xs font-semibold text-slate-900">
              Optimizing photos for OCR &amp; AI marking...
            </p>
          </div>
        ) : (
          <>
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800 ring-1 ring-emerald-100">
              <Camera className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 font-display text-sm sm:text-base font-semibold text-slate-900">
              Solved on paper? Snap &amp; upload your handwritten pages
            </p>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Add JPG, PNG, or WEBP photos (up to {MAX_PHOTO_PAGES} pages). Images auto-resize and compress cleanly before grading.
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                data-testid="photo-add-files-btn"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
              >
                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{photos.length > 0 ? 'Add More Photos' : 'Select Photos'}</span>
              </button>

              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                data-testid="photo-camera-capture-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
              >
                <Camera className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                <span>Take Photo</span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Multi-Page Preview & Reorder / Rotate Grid */}
      {photos.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900">
              Page Order ({photos.length} {photos.length === 1 ? 'page' : 'pages'})
            </span>
            <span className="text-[11px] text-slate-500">
              Drag cards or use arrows to reorder · Rotate sideways shots
            </span>
          </div>

          <div
            data-testid="photo-preview-grid"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3"
          >
            {photos.map((photo, idx) => (
              <div
                key={photo.id}
                draggable
                onDragStart={() => setDraggedIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedIdx !== null && draggedIdx !== idx) {
                    setPhotos((prev) => reorderPhotoItems(prev, draggedIdx, idx));
                  }
                  setDraggedIdx(null);
                }}
                onDragEnd={() => setDraggedIdx(null)}
                className={`group rounded-xl border bg-white p-2 space-y-2 transition-all cursor-grab active:cursor-grabbing ${
                  draggedIdx === idx
                    ? 'border-blue-800 opacity-60 ring-1 ring-blue-800'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg border border-slate-100 bg-slate-50">
                  <img
                    src={photo.thumbnailDataUrl || photo.imageDataUrl}
                    alt={`Uploaded page ${idx + 1}`}
                    className="h-full w-full object-contain"
                  />
                  <span className="absolute left-1.5 top-1.5 rounded-md bg-slate-900/85 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                    P{idx + 1}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-slate-500 px-0.5">
                  <span className="truncate">{photo.width}×{photo.height}</span>
                  <span className="shrink-0">{formatBytesLabel(photo.byteLength)}</span>
                </div>

                <div className="flex items-center justify-between gap-1 border-t border-slate-100 pt-1.5">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => setPhotos((prev) => movePhotoItem(prev, idx, 'up'))}
                      aria-label={`Move page ${idx + 1} earlier`}
                      title="Move earlier"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === photos.length - 1}
                      onClick={() => setPhotos((prev) => movePhotoItem(prev, idx, 'down'))}
                      aria-label={`Move page ${idx + 1} later`}
                      title="Move later"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => void handleRotatePage(idx)}
                      aria-label={`Rotate page ${idx + 1} 90 degrees`}
                      title="Rotate 90° clockwise"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemovePage(idx)}
                      aria-label={`Remove page ${idx + 1}`}
                      title="Delete photo"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Quick Paper Title & Optional Metadata */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label
                  htmlFor="photo-paper-title"
                  className="block text-[11px] font-medium text-slate-700 mb-1"
                >
                  Paper Title <span className="text-slate-400">(optional)</span>
                </label>
                <input
                  id="photo-paper-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Kinematics Practice Sheet — Printed Paper"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowOptionalMeta((s) => !s)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{showOptionalMeta ? 'Hide Board / Code' : 'Board / Subject (Optional)'}</span>
              </button>
            </div>

            {showOptionalMeta && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 pt-1">
                <div>
                  <label htmlFor="photo-board" className="block text-[11px] text-slate-600 mb-1">
                    Exam Board
                  </label>
                  <select
                    id="photo-board"
                    value={board}
                    onChange={(e) => setBoard(e.target.value as ExamBoard | '')}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                  >
                    <option value="">Auto / Practice</option>
                    {EXAM_BOARDS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="photo-subject" className="block text-[11px] text-slate-600 mb-1">
                    Subject
                  </label>
                  <input
                    id="photo-subject"
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Physics"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="photo-code" className="block text-[11px] text-slate-600 mb-1">
                    Paper Code
                  </label>
                  <input
                    id="photo-code"
                    type="text"
                    value={paperCode}
                    onChange={(e) => setPaperCode(e.target.value)}
                    placeholder="e.g. 9702/22"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Private-by-default visibility toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 text-xs">
              <div className="inline-flex items-center gap-1.5 text-slate-600">
                {sharePublicly ? (
                  <Globe className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                )}
                <span>
                  Visibility:{' '}
                  <strong className="text-slate-900">
                    {sharePublicly ? 'Shared publicly in Library' : 'Private (only you)'}
                  </strong>
                </span>
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sharePublicly}
                  onChange={(e) => setSharePublicly(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                />
                <span>Opt in to share in Library</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Required Unchecked Rights Confirmation Checkbox */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
        <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={rightsConfirmed}
            onChange={(e) => {
              onChangeRightsConfirmed(e.target.checked);
              if (e.target.checked && errorMsg?.includes('right to upload')) {
                setErrorMsg(null);
              }
            }}
            data-testid="photo-rights-checkbox"
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800 shrink-0"
          />
          <span className="leading-relaxed">
            {RIGHTS_CONFIRMATION_LABEL}{' '}
            {onOpenLegalPage && (
              <span className="inline-flex items-center gap-2 ml-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenLegalPage('terms');
                  }}
                  className="font-semibold text-blue-800 hover:underline"
                >
                  Terms
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenLegalPage('dmca');
                  }}
                  className="font-semibold text-blue-800 hover:underline"
                >
                  Copyright Policy
                </button>
              </span>
            )}
          </span>
        </label>
      </div>

      {photos.length > 0 && (
        <button
          type="button"
          onClick={handleCreatePaper}
          disabled={!rightsConfirmed || processing}
          data-testid="photo-open-studio-btn"
          className="inline-flex w-full min-h-[42px] items-center justify-center gap-2 rounded-lg bg-blue-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-900 transition-colors disabled:opacity-50"
        >
          <span>
            Open {photos.length}-Page Handwritten Paper in Studio
          </span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
