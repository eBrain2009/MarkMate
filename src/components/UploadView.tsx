import type { User } from 'firebase/auth';
import { FileText, Loader2, LogIn, Upload } from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { createFirestorePaper } from '../services/firestoreService';
import type { ExamBoard, PastPaper } from '../types';
import { EXAM_BOARDS, normalizePaperCode } from '../utils/papers';
import {
  extractPdfToImages,
  MAX_PDF_PAGES,
  type ExtractedPdfPage,
} from '../utils/pdfExtractor';

interface UploadViewProps {
  user: User | null;
  defaultAuthorName?: string;
  onPaperCreated: (paper: PastPaper) => void;
  onRequireAuth: () => void;
}

export function UploadView({
  user,
  defaultAuthorName,
  onPaperCreated,
  onRequireAuth,
}: UploadViewProps) {
  const defaultAuthor =
    defaultAuthorName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'MarkMate Member';

  const [title, setTitle] = useState('');
  const [board, setBoard] = useState<ExamBoard>('Cambridge CAIE');
  const [subject, setSubject] = useState('Mathematics');
  const [paperCode, setPaperCode] = useState('');
  const [session, setSession] = useState('May/June 2024');
  const [level, setLevel] = useState('A-Level');
  const [totalMarks, setTotalMarks] = useState('75');
  const [sharedBy, setSharedBy] = useState(defaultAuthor);
  const [isCommunityShared, setIsCommunityShared] = useState(true);

  const [extracting, setExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [extractedPages, setExtractedPages] = useState<ExtractedPdfPage[]>([]);
  const [sourceFilename, setSourceFilename] = useState('');
  const [pageCapNotice, setPageCapNotice] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function processPdfFile(file: File) {
    setErrorMsg(null);
    setPageCapNotice(null);
    setExtracting(true);
    setSourceFilename(file.name);
    setExtractProgress({ current: 0, total: 1 });

    try {
      const pages = await extractPdfToImages(file, {
        maxPages: MAX_PDF_PAGES,
        scale: 1.4,
        onMeta: ({ totalPages }) => {
          if (totalPages > MAX_PDF_PAGES) {
            setPageCapNotice(
              `Showing first ${MAX_PDF_PAGES} of ${totalPages} pages — maximum ${MAX_PDF_PAGES} pages per upload.`
            );
          }
        },
        onProgress: (current, total) => setExtractProgress({ current, total }),
      });

      if (pages.length === 0) {
        throw new Error('The selected PDF did not contain any renderable pages.');
      }

      setExtractedPages(pages);

      if (!title.trim()) {
        setTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '));
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to extract PDF pages into images.'
      );
      setExtractedPages([]);
    } finally {
      setExtracting(false);
      setExtractProgress(null);
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (
      file.type !== 'application/pdf' &&
      !file.name.toLowerCase().endsWith('.pdf')
    ) {
      setErrorMsg('Please select a valid .pdf past paper file.');
      return;
    }
    void processPdfFile(file);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    if (
      !title.trim() ||
      !subject.trim() ||
      !paperCode.trim() ||
      !session.trim()
    ) {
      setErrorMsg(
        'Please complete Title, Subject, Paper Code, and Exam Session before publishing.'
      );
      return;
    }

    if (extractedPages.length === 0) {
      setErrorMsg(
        'Please upload a PDF file to extract page images first.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const createdPaper = await createFirestorePaper(user.uid, {
        title: title.trim(),
        board,
        subject: subject.trim(),
        paperCode: normalizePaperCode(paperCode.trim()),
        session: session.trim(),
        level: level.trim() || 'A-Level',
        sharedBy: sharedBy.trim() || defaultAuthor,
        isCommunityShared,
        totalMarks: Number(totalMarks) || 75,
        pages: extractedPages.map((p) => ({
          originalImageUrl: p.imageDataUrl,
        })),
      });

      onPaperCreated(createdPaper);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unexpected upload error.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="upload-heading" className="space-y-6">
      <div>
        <h1
          id="upload-heading"
          className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance"
        >
          Upload Past Paper &amp; Extract PDF to Images
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
          Every PDF page is converted locally into high-resolution page images
          and saved to Cloud Firestore for web-grounded mark scheme checks.
        </p>
      </div>

      {!user && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-white px-5 py-4">
          <div className="text-xs text-slate-600">
            <span className="font-semibold text-slate-900">
              Previewing in public library mode.
            </span>{' '}
            Sign in with your MarkMate account to publish PDFs to Firestore.
          </div>
          <button
            type="button"
            onClick={onRequireAuth}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign in to Publish</span>
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left: PDF Dropzone + Extracted Page Thumbnails */}
        <div className="lg:col-span-6 space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <label
              htmlFor="pdf-file-input"
              className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center transition-colors hover:border-blue-800 hover:bg-slate-100/70"
            >
              {extracting ? (
                <>
                  <Loader2
                    className="h-8 w-8 animate-spin text-blue-800"
                    aria-hidden="true"
                  />
                  <p className="mt-3 font-display text-sm font-semibold text-slate-900">
                    Extracting PDF pages to page images...
                  </p>
                  {extractProgress && (
                    <p className="mt-1 text-xs font-mono tabular-nums text-slate-600">
                      Rendering page {extractProgress.current} of{' '}
                      {extractProgress.total}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <Upload className="h-8 w-8 text-slate-500" aria-hidden="true" />
                  <p className="mt-3 font-display text-sm font-semibold text-slate-900">
                    Choose a PDF past paper or candidate script
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Supports Cambridge CAIE, Edexcel, AQA, OCR, IB, WJEC (up to{' '}
                    {MAX_PDF_PAGES} pages per upload)
                  </p>
                </>
              )}
              <input
                id="pdf-file-input"
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>

            {sourceFilename && !extracting && (
              <div className="mt-4 flex items-center justify-between text-xs text-slate-600 border-t border-slate-100 pt-3">
                <span className="inline-flex items-center gap-2 font-medium text-slate-800 truncate">
                  <FileText
                    className="h-4 w-4 text-blue-800 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="truncate">{sourceFilename}</span>
                </span>
                <span className="font-mono tabular-nums text-slate-700 shrink-0">
                  {extractedPages.length}{' '}
                  {extractedPages.length === 1 ? 'page image' : 'page images'}
                </span>
              </div>
            )}

            {pageCapNotice && !extracting && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {pageCapNotice}
              </p>
            )}
          </div>

          {extractedPages.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Extracted Page Images ({extractedPages.length})
                </h2>
                <span className="text-[11px] font-mono text-slate-500">
                  All {extractedPages.length} pages ready
                </span>
              </div>
              <div
                data-testid="extracted-pages-grid"
                className="mt-3 grid max-h-[460px] grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3"
              >
                {extractedPages.map((page) => (
                  <div
                    key={page.pageNumber}
                    className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                  >
                    <img
                      src={page.imageDataUrl}
                      alt={`Extracted page ${page.pageNumber}`}
                      referrerPolicy="no-referrer"
                      className="aspect-[3/4] w-full object-cover object-top"
                    />
                    <div className="flex items-center justify-between border-t border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600">
                      <span className="font-mono tabular-nums">
                        Page {page.pageNumber}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-400">
                        {page.width}×{page.height}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Metadata Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            Paper Metadata &amp; Sharing Settings
          </h2>

          <div>
            <label
              htmlFor="paper-title"
              className="block text-xs font-medium text-slate-700"
            >
              Paper Title
            </label>
            <input
              id="paper-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Pure Mathematics 3 (Paper 32)"
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="paper-board"
                className="block text-xs font-medium text-slate-700"
              >
                Exam Board
              </label>
              <select
                id="paper-board"
                value={board}
                onChange={(e) => setBoard(e.target.value as ExamBoard)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              >
                {EXAM_BOARDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="paper-code"
                className="block text-xs font-medium text-slate-700"
              >
                Paper Code
              </label>
              <input
                id="paper-code"
                type="text"
                required
                value={paperCode}
                onChange={(e) => setPaperCode(e.target.value)}
                placeholder="e.g. 9709/32 or 9MA0/01"
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="paper-subject"
                className="block text-xs font-medium text-slate-700"
              >
                Subject
              </label>
              <input
                id="paper-subject"
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Mathematics, Physics, Chemistry"
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="paper-session"
                className="block text-xs font-medium text-slate-700"
              >
                Exam Session
              </label>
              <input
                id="paper-session"
                type="text"
                required
                value={session}
                onChange={(e) => setSession(e.target.value)}
                placeholder="e.g. May/June 2024"
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="paper-level"
                className="block text-xs font-medium text-slate-700"
              >
                Qualification Level
              </label>
              <input
                id="paper-level"
                type="text"
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="paper-marks"
                className="block text-xs font-medium text-slate-700"
              >
                Total Marks
              </label>
              <input
                id="paper-marks"
                type="number"
                min={1}
                max={300}
                value={totalMarks}
                onChange={(e) => setTotalMarks(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="paper-author"
                className="block text-xs font-medium text-slate-700"
              >
                Shared By
              </label>
              <input
                id="paper-author"
                type="text"
                value={sharedBy}
                onChange={(e) => setSharedBy(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-start gap-2.5 pt-2">
            <input
              id="share-community"
              type="checkbox"
              checked={isCommunityShared}
              onChange={(e) => setIsCommunityShared(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
            />
            <label htmlFor="share-community" className="text-xs text-slate-600">
              Share extracted pages with the MarkMate community library so other
              students and teachers can review them.
            </label>
          </div>

          <div className="border-t border-slate-100 pt-4 flex items-center justify-end gap-3">
            {user && user.emailVerified ? (
              <button
                type="submit"
                disabled={submitting || extracting}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {submitting ? 'Saving to Firestore...' : 'Publish & Open in Studio'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Sign in to Publish
              </button>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}
