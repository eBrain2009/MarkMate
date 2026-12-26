import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  FileUp,
  ShieldCheck,
  XCircle,
} from './HandIcons';
import {
  CANONICAL_PAPERS,
  buildCanonicalPaperOwnershipNotice,
  getCanonicalPaperPath,
  hasWorkedGuidance,
  type CanonicalPaperEntry,
} from '../utils/canonicalPapers';
import { NON_AFFILIATION_DISCLAIMER } from '../utils/compliance';
import type { LegalPageId } from '../utils/routing';
import type { ThemeMode } from '../utils/theme';
import { InkHighlight, InkUnderline, MessyNote } from './HandMarks';
import { MarkMateLogo } from './MarkMateLogo';
import { ThemeToggle } from './ThemeToggle';

interface PaperSeoPageProps {
  paper: CanonicalPaperEntry | null;
  isIndex: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBackHome: () => void;
  onOpenPapersIndex: () => void;
  onSelectPaper: (board: string, slug: string) => void;
  onStartCheckPdf: () => void;
  onOpenLibrary: () => void;
  onOpenLegalPage: (page: LegalPageId) => void;
  onSignIn: () => void;
}

export function PaperSeoPage({
  paper,
  isIndex,
  theme,
  onToggleTheme,
  onBackHome,
  onOpenPapersIndex,
  onSelectPaper,
  onStartCheckPdf,
  onOpenLibrary,
  onOpenLegalPage,
  onSignIn,
}: PaperSeoPageProps) {
  const showIndex = isIndex || !paper;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/85 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onBackHome();
            }}
            className="shrink-0 whitespace-nowrap rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-800"
          >
            <MarkMateLogo size={26} wordmarkClassName="text-lg" />
          </a>

          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <button
              type="button"
              onClick={onSignIn}
              className="hidden sm:inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={onStartCheckPdf}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              Check my PDF
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[960px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        {showIndex ? (
          <div className="space-y-8">
            <nav aria-label="Breadcrumb" className="text-xs text-slate-500 flex items-center gap-1.5">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onBackHome();
                }}
                className="hover:text-slate-900 hover:underline"
              >
                Home
              </a>
              <span>/</span>
              <span className="font-medium text-slate-800">Paper Guides</span>
            </nav>

            <section className="exam-lined-sheet rounded-2xl border border-slate-200/90 bg-white py-6 pr-6 pl-10 sm:py-10 sm:pr-10 sm:pl-12 shadow-sm">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold uppercase tracking-wider text-blue-800">
                <span>Metadata-only revision guides</span>
                <MessyNote tone="red" rotate={-2} className="text-base normal-case tracking-normal">
                  Updated: Dec 2026
                </MessyNote>
              </div>
              <h1 className="mt-2 font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
                Past Paper <InkUnderline tone="red">Breakdown Guides</InkUnderline> &amp; Mark Tips
              </h1>
              <p className="mt-3 max-w-2xl text-sm sm:text-base text-slate-600 leading-relaxed">
                Explore original revision metadata, common mark-loss traps, and 6-marker keywords across key exam units. Official question papers and mark schemes belong to their respective exam boards and are never reproduced here.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onStartCheckPdf}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-bold text-white shadow-sm hover:bg-red-700"
                >
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  Upload &amp; Check Completed PDF Free
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onOpenLibrary}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Browse Shared Library
                </button>
              </div>
            </section>

            {!isIndex && !paper && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                We couldn&apos;t find a canonical guide for that exact URL. Browse the verified guides below.
              </div>
            )}

            <section aria-label="Canonical paper guides" className="grid gap-4 sm:grid-cols-2">
              {CANONICAL_PAPERS.map((entry) => {
                const path = getCanonicalPaperPath(entry);
                return (
                  <a
                    key={path}
                    href={path}
                    onClick={(e) => {
                      e.preventDefault();
                      onSelectPaper(entry.boardSlug, entry.slug);
                    }}
                    className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-blue-800">
                          {entry.paperCode}
                        </span>
                        <span>{entry.updatedLabel}</span>
                      </div>
                      <h2 className="mt-2 font-display text-lg font-bold text-slate-900 group-hover:text-blue-900">
                        {entry.boardName} {entry.subject} — {entry.unit} ({entry.session})
                      </h2>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 line-clamp-2">
                        {entry.overview}
                      </p>
                    </div>
                    <div className="mt-4 flex items-center justify-between text-xs font-semibold text-slate-700">
                      <span>
                        {entry.totalMarks} marks · {entry.durationMinutes} min
                      </span>
                      <span className="inline-flex items-center gap-1 text-red-700 group-hover:translate-x-0.5 transition-transform">
                        Read guide
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </a>
                );
              })}
            </section>
          </div>
        ) : (
          <article className="space-y-7">
            <nav aria-label="Breadcrumb" className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onBackHome();
                }}
                className="hover:text-slate-900 hover:underline"
              >
                Home
              </a>
              <span>/</span>
              <a
                href="/papers"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPapersIndex();
                }}
                className="hover:text-slate-900 hover:underline"
              >
                Paper Guides
              </a>
              <span>/</span>
              <span className="font-medium text-slate-800">
                {paper.paperCode} ({paper.session})
              </span>
            </nav>

            {/* Hero Metadata Sheet */}
            <header className="exam-lined-sheet rounded-2xl border border-slate-200/90 bg-white py-6 pr-6 pl-10 sm:py-9 sm:pr-9 sm:pl-12 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-mono text-xs font-bold uppercase tracking-wide text-blue-900">
                  {paper.qualification}
                </span>
                <span className="text-xs font-medium text-slate-500">
                  {paper.updatedLabel}
                </span>
              </div>

              <h1 className="mt-3 font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-slate-900 leading-tight">
                {paper.paperCode} {paper.session} —{' '}
                <InkHighlight tone="amber">
                  {hasWorkedGuidance(paper)
                    ? 'Solved Breakdown & Mark Tips'
                    : 'Check & Mark Breakdown'}
                </InkHighlight>
              </h1>

              <p className="mt-3 text-sm sm:text-base text-slate-700 leading-relaxed max-w-3xl">
                {paper.overview}
              </p>

              {/* Paper Metadata Row */}
              <dl className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-slate-200/80 pt-5 text-sm">
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Exam Board
                  </dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">{paper.boardName}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Subject &amp; Unit
                  </dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {paper.subject} ({paper.unit})
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Total Marks
                  </dt>
                  <dd className="mt-0.5 font-mono font-bold text-red-700">
                    {paper.totalMarks} marks
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Duration
                  </dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {paper.durationMinutes} min
                  </dd>
                </div>
              </dl>

              {/* Primary CTA */}
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onStartCheckPdf}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-bold text-white shadow-sm hover:bg-red-700 transition-colors"
                >
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  Upload Your Finished PDF for Free Red-Pen Marking
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <a
                  href="/papers"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenPapersIndex();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  All paper guides
                </a>
              </div>
            </header>

            {/* Common Mistakes */}
            <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs">
              <div className="flex items-center gap-2.5">
                <XCircle className="h-5 w-5 text-red-600 shrink-0" aria-hidden="true" />
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Common Mark-Loss Traps
                </h2>
              </div>
              <ul className="mt-4 space-y-3 text-sm text-slate-700 leading-relaxed">
                {paper.commonMistakes.map((mistake, idx) => (
                  <li key={idx} className="flex items-start gap-3">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-50 font-mono text-xs font-bold text-red-700 border border-red-200">
                      {idx + 1}
                    </span>
                    <span>{mistake}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* 6-Marker Keywords */}
            <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs">
              <div className="flex items-center gap-2.5">
                <BookOpen className="h-5 w-5 text-blue-800 shrink-0" aria-hidden="true" />
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Key Terms &amp; 6-Marker Keywords
                </h2>
              </div>
              <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 text-sm text-slate-800">
                {paper.sixMarkerKeywords.map((kw, idx) => (
                  <li
                    key={idx}
                    className="flex items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 font-medium"
                  >
                    <span className="font-hand text-lg text-emerald-700 leading-none" aria-hidden="true">
                      ✓
                    </span>
                    <span>{kw}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Original Worked Guidance (when available) */}
            {hasWorkedGuidance(paper) && (
              <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-4">
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Worked Guidance &amp; Mark Tips
                </h2>
                <div className="grid gap-4 sm:grid-cols-3">
                  {paper.workedGuidance.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-4"
                    >
                      <h3 className="text-sm font-bold text-slate-900">{item.topic}</h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                        {item.tip}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Ownership Notice */}
            <aside className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-100/80 p-4 text-xs leading-relaxed text-slate-600">
              <ShieldCheck className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
              <p>{buildCanonicalPaperOwnershipNotice(paper)}</p>
            </aside>

            {/* Related Guides */}
            <section className="pt-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
                More {paper.boardName} Guides
              </h2>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                {CANONICAL_PAPERS.filter(
                  (other) =>
                    other.boardSlug !== paper.boardSlug || other.slug !== paper.slug
                )
                  .slice(0, 3)
                  .map((other) => (
                    <a
                      key={getCanonicalPaperPath(other)}
                      href={getCanonicalPaperPath(other)}
                      onClick={(e) => {
                        e.preventDefault();
                        onSelectPaper(other.boardSlug, other.slug);
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs hover:border-blue-300 transition-colors"
                    >
                      <p className="font-mono font-bold text-blue-900">{other.paperCode}</p>
                      <p className="mt-0.5 text-slate-700 font-medium">
                        {other.subject} · {other.session}
                      </p>
                    </a>
                  ))}
              </div>
            </section>
          </article>
        )}
      </main>

      <footer className="mt-12 border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-[1120px] px-4 py-8 sm:px-6 lg:px-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-4">
              <button type="button" onClick={onBackHome} className="hover:text-slate-900">
                Home
              </button>
              <button type="button" onClick={onOpenPapersIndex} className="hover:text-slate-900">
                Paper Guides
              </button>
              <button type="button" onClick={onOpenLibrary} className="hover:text-slate-900">
                Shared Library
              </button>
              <button
                type="button"
                onClick={() => onOpenLegalPage('dmca')}
                className="hover:text-slate-900"
              >
                Copyright / DMCA
              </button>
              <button
                type="button"
                onClick={() => onOpenLegalPage('privacy')}
                className="hover:text-slate-900"
              >
                Privacy
              </button>
              <a href="mailto:markmate@markmate.dev" className="hover:text-slate-900">
                markmate@markmate.dev
              </a>
            </div>
            <p className="text-slate-500">© 2026 MarkMate</p>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            {NON_AFFILIATION_DISCLAIMER}
          </p>
        </div>
      </footer>
    </div>
  );
}
