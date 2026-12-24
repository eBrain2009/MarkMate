import type { ExamBoard } from '../types.ts';
import {
  inferPaperMetadataFromFilename,
  type InferredPaperMetadata,
} from './papers.ts';

function createPhotoThumbnailFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  targetWidth = 160,
  quality = 0.62
): string {
  const srcWidth = Math.max(1, sourceCanvas.width);
  const srcHeight = Math.max(1, sourceCanvas.height);
  const width = Math.min(targetWidth, srcWidth);
  const height = Math.max(1, Math.round((srcHeight / srcWidth) * width));

  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = width;
  thumbCanvas.height = height;
  const thumbCtx = thumbCanvas.getContext('2d');
  if (!thumbCtx) return '';
  thumbCtx.fillStyle = '#ffffff';
  thumbCtx.fillRect(0, 0, width, height);
  thumbCtx.drawImage(sourceCanvas, 0, 0, width, height);
  const dataUrl = thumbCanvas.toDataURL('image/jpeg', quality);
  thumbCanvas.width = 0;
  thumbCanvas.height = 0;
  return dataUrl;
}

export const MAX_PHOTO_PAGES = 30;
export const PHOTO_MAX_DIMENSION_PX = 1600;
export const PHOTO_JPEG_QUALITY = 0.82;

export interface PhotoQueueItem {
  id: string;
  fileName: string;
  rotation: 0 | 90 | 180 | 270;
  width: number;
  height: number;
  imageDataUrl: string;
  thumbnailDataUrl: string;
  byteLength: number;
}

const IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|heic|heif)$/i;
const HEIC_EXT_REGEX = /\.(heic|heif)$/i;

export function isHeicFile(file: Pick<File, 'name' | 'type'>): boolean {
  const t = (file.type || '').toLowerCase();
  return t === 'image/heic' || t === 'image/heif' || HEIC_EXT_REGEX.test(file.name);
}

export function isSupportedPhotoFile(file: Pick<File, 'name' | 'type'>): boolean {
  const t = (file.type || '').toLowerCase();
  if (IMAGE_MIME_TYPES.has(t) || t.startsWith('image/')) {
    return true;
  }
  return IMAGE_EXT_REGEX.test(file.name);
}

export function rotateAngleDegrees(
  current: 0 | 90 | 180 | 270,
  delta: 90 | -90 = 90
): 0 | 90 | 180 | 270 {
  const next = (((current + delta) % 360) + 360) % 360;
  if (next === 90 || next === 180 || next === 270) return next;
  return 0;
}

export function reorderPhotoItems<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function movePhotoItem<T>(
  items: readonly T[],
  index: number,
  direction: 'up' | 'down'
): T[] {
  const target = direction === 'up' ? index - 1 : index + 1;
  return reorderPhotoItems(items, index, target);
}

export function formatBytesLabel(approxBase64Len: number): string {
  const bytes = Math.max(0, Math.round((approxBase64Len * 3) / 4));
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildPhotoPaperMetadata(options: {
  title?: string;
  board?: ExamBoard;
  subject?: string;
  paperCode?: string;
  session?: string;
  firstFileName?: string;
  now?: Date;
}): InferredPaperMetadata {
  const inferred = options.firstFileName
    ? inferPaperMetadataFromFilename(
        options.firstFileName.replace(/\.(jpe?g|png|webp|heic|heif)$/i, '')
      )
    : null;

  const dateObj = options.now ?? new Date();
  const dateLabel = dateObj.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });

  const cleanUserTitle = options.title?.trim();
  const fallbackTitle =
    inferred && !/^IMG[_\s-]?\d+$/i.test(inferred.title)
      ? `${inferred.title} (Photo Script)`
      : `Handwritten Paper (${dateLabel})`;

  return {
    title: cleanUserTitle || fallbackTitle,
    board: options.board || inferred?.board || 'Cambridge CAIE',
    subject:
      options.subject?.trim() ||
      (inferred?.subject && inferred.subject !== 'Past Paper'
        ? inferred.subject
        : 'Mathematics'),
    paperCode: options.paperCode?.trim() || inferred?.paperCode || 'PHOTO-01',
    session: options.session?.trim() || inferred?.session || String(dateObj.getUTCFullYear()),
    level: inferred?.level || 'A-Level',
    totalMarks: inferred?.totalMarks || 75,
  };
}

async function decodeFileToDrawable(
  file: File
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      return {
        width: Math.max(1, bitmap.width),
        height: Math.max(1, bitmap.height),
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall back to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed.'));
      el.src = objectUrl;
    });
    return {
      width: Math.max(1, img.naturalWidth || 1200),
      height: Math.max(1, img.naturalHeight || 1600),
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    if (isHeicFile(file)) {
      throw new Error(
        `Could not decode ${file.name} (HEIC). On iPhone/Android, please pick JPG/PNG or capture directly with Camera.`
      );
    }
    throw err instanceof Error ? err : new Error(`Could not read image ${file.name}.`);
  }
}

export async function processPhotoFileToPage(
  file: File,
  rotation: 0 | 90 | 180 | 270 = 0
): Promise<PhotoQueueItem> {
  if (!isSupportedPhotoFile(file)) {
    throw new Error(`${file.name} is not a supported image (use JPG, PNG, or WEBP).`);
  }

  const drawable = await decodeFileToDrawable(file);
  try {
    const maxDim = Math.max(drawable.width, drawable.height);
    const scale = maxDim > PHOTO_MAX_DIMENSION_PX ? PHOTO_MAX_DIMENSION_PX / maxDim : 1;
    const drawW = Math.max(1, Math.round(drawable.width * scale));
    const drawH = Math.max(1, Math.round(drawable.height * scale));

    const swapAxes = rotation === 90 || rotation === 270;
    const outW = swapAxes ? drawH : drawW;
    const outH = swapAxes ? drawW : drawH;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas to process photo.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.translate(-drawW / 2, -drawH / 2);
    drawable.draw(ctx, drawW, drawH);
    ctx.restore();

    let imageDataUrl = canvas.toDataURL('image/jpeg', PHOTO_JPEG_QUALITY);
    if (imageDataUrl.length > 780_000) {
      imageDataUrl = canvas.toDataURL('image/jpeg', 0.68);
    }
    if (imageDataUrl.length > 820_000) {
      imageDataUrl = canvas.toDataURL('image/jpeg', 0.54);
    }

    const thumbnailDataUrl =
      createPhotoThumbnailFromCanvas(canvas, 160, 0.62) || imageDataUrl;

    canvas.width = 0;
    canvas.height = 0;

    return {
      id: `photo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      fileName: file.name,
      rotation,
      width: outW,
      height: outH,
      imageDataUrl,
      thumbnailDataUrl,
      byteLength: imageDataUrl.length,
    };
  } finally {
    drawable.cleanup();
  }
}

export async function rotateExistingPhotoDataUrl(
  imageDataUrl: string,
  deltaRotation: 90 | -90 = 90
): Promise<{
  imageDataUrl: string;
  thumbnailDataUrl: string;
  width: number;
  height: number;
  byteLength: number;
}> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not rotate photo image.'));
    el.src = imageDataUrl;
  });

  const srcW = Math.max(1, img.naturalWidth);
  const srcH = Math.max(1, img.naturalHeight);
  const outW = srcH;
  const outH = srcW;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable for rotation.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((deltaRotation * Math.PI) / 180);
  ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);

  let rotatedDataUrl = canvas.toDataURL('image/jpeg', PHOTO_JPEG_QUALITY);
  if (rotatedDataUrl.length > 780_000) {
    rotatedDataUrl = canvas.toDataURL('image/jpeg', 0.68);
  }
  const thumbnailDataUrl =
    createPhotoThumbnailFromCanvas(canvas, 160, 0.62) || rotatedDataUrl;

  canvas.width = 0;
  canvas.height = 0;

  return {
    imageDataUrl: rotatedDataUrl,
    thumbnailDataUrl,
    width: outW,
    height: outH,
    byteLength: rotatedDataUrl.length,
  };
}
