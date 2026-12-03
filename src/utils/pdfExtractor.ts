import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const MAX_PDF_PAGES = 60;

export interface ExtractedPdfPage {
  pageNumber: number;
  imageDataUrl: string;
  width: number;
  height: number;
}

export async function extractPdfToImages(
  file: File,
  options?: {
    maxPages?: number;
    scale?: number;
    onMeta?: (meta: { totalPages: number; extractedCount: number }) => void;
    onProgress?: (current: number, total: number) => void;
  }
): Promise<ExtractedPdfPage[]> {
  const maxPages = Math.min(MAX_PDF_PAGES, Math.max(1, options?.maxPages ?? MAX_PDF_PAGES));
  const scale = options?.scale ?? 1.4;

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const totalToExtract = Math.min(pdf.numPages, maxPages);
  options?.onMeta?.({ totalPages: pdf.numPages, extractedCount: totalToExtract });
  const pages: ExtractedPdfPage[] = [];

  try {
    for (let pageNum = 1; pageNum <= totalToExtract; pageNum++) {
      options?.onProgress?.(pageNum, totalToExtract);
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not initialize 2D canvas for PDF rendering.');
      }

      const width = Math.round(viewport.width);
      const height = Math.round(viewport.height);
      canvas.width = width;
      canvas.height = height;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);

      await page.render({
        canvasContext: ctx,
        viewport,
        canvas,
      }).promise;

      let imageDataUrl = canvas.toDataURL('image/png');
      if (imageDataUrl.length > 520_000) {
        imageDataUrl = canvas.toDataURL('image/jpeg', 0.85);
      }
      if (imageDataUrl.length > 740_000) {
        imageDataUrl = canvas.toDataURL('image/jpeg', 0.68);
      }
      if (imageDataUrl.length > 820_000) {
        imageDataUrl = canvas.toDataURL('image/jpeg', 0.54);
      }

      pages.push({
        pageNumber: pageNum,
        imageDataUrl,
        width,
        height,
      });

      // Release canvas backing memory cleanly for up to 60-page PDFs
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }

  return pages;
}

export async function rasterizeImageToPngDataUrl(
  imageUrl: string,
  targetWidth = 1000
): Promise<string> {
  if (imageUrl.startsWith('data:image/png;base64,')) {
    return imageUrl;
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
      const width = targetWidth;
      const height = Math.round(width * ratio);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () =>
      reject(new Error('Failed to load page image for rasterization.'));
    img.src = imageUrl;
  });
}

export async function rasterizeImageToAiJpegDataUrl(
  imageUrl: string,
  targetWidth = 900
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const width = Math.min(targetWidth, Math.max(560, img.naturalWidth || targetWidth));
      const ratio = (img.naturalHeight || 1358) / Math.max(1, img.naturalWidth || width);
      const height = Math.round(width * ratio);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.74));
    };
    img.onerror = () =>
      reject(new Error('Failed to load page image for AI inspection.'));
    img.src = imageUrl;
  });
}
