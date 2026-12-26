import { AiCheckBurstMark, ArrowRight, FileDown } from './HandIcons';
import {
  CANONICAL_PAPERS,
  getCanonicalPaperPath,
} from '../utils/canonicalPapers';
import { NON_AFFILIATION_DISCLAIMER } from '../utils/compliance';
import type { LegalPageId } from '../utils/routing';
import type { ThemeMode } from '../utils/theme';
import {
  FREE_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_PRICE_USD,
} from '../utils/quota';
import {
  InkArrow,
  InkCircle,
  InkHighlight,
  InkTick,
  InkUnderline,
  MessyNote,
} from './HandMarks';
import {
  LiveHeroHeadline,
  LiveHeroScript,
  LiveHeroSubtitle,
} from './LiveHeroScript';
import { MarkMateLogo } from './MarkMateLogo';
import { ThemeToggle } from './ThemeToggle';

interface LandingPageProps {
  onSignIn: () => void;
  onStartFree: () => void;
  onBrowseLibrary: () => void;
  onOpenLegalPage?: (page: LegalPageId) => void;
  onOpenPapersIndex?: () => void;
  onOpenPaperGuide?: (board: string, slug: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const EXAM_BOARDS: Array<{ name: string; levels: string }> = [
  { name: 'Cambridge CAIE', levels: 'IGCSE · AS & A-Level' },
  { name: 'Edexcel', levels: 'GCSE · IAS · IAL' },
  { name: 'OCR', levels: 'GCSE · A-Level' },
  { name: 'IB', levels: 'MYP · Diploma' },
  { name: 'WJEC', levels: 'GCSE · AS & A-Level' },
];

const PIPELINE_STEPS: Array<{
  num: string;
  title: string;
  detail: string;
  artifact: string;
  margin: string;
  tone: 'red' | 'green' | 'amber' | 'ink';
  rotate: number;
}> = [
  {
    num: '01',
    title: 'Upload or pick a PDF',
    detail:
      'Every PDF page renders right inside your browser so you can solve blank papers with pen, shapes, and text or upload finished working.',
    artifact: 'Client-side PDF pages',
    margin: 'up to 60 pgs!',
    tone: 'red',
    rotate: -3,
  },
  {
    num: '02',
    title: 'Scan OCR word boxes',
    detail:
      'MarkMate maps lines and phrases onto a 0–1000 coordinate grid before grading so every mark knows where it belongs.',
    artifact: 'Normalized line anchors',
    margin: 'snaps exact →',
    tone: 'green',
    rotate: 2,
  },
  {
    num: '03',
    title: 'Run an examiner check',
    detail:
      'MarkMate reviews every question and working line against syllabus criteria, catching method errors, sign slips, and missing steps.',
    artifact: 'Structured marking criteria',
    margin: 'M1 / A1 / ECF!',
    tone: 'red',
    rotate: -4,
  },
  {
    num: '04',
    title: 'Draw ink & export .PDF',
    detail:
      'Hand-drawn ticks, error ovals, margin notes, and safe-plotted graphs render onto canvas and export as a structured PDF report.',
    artifact: 'Downloadable marked script',
    margin: 'done! 78/80 ✓',
    tone: 'green',
    rotate: 3,
  },
];

export function LandingPage({
  onSignIn,
  onStartFree,
  onBrowseLibrary,
  onOpenLegalPage,
  onOpenPapersIndex,
  onOpenPaperGuide,
  theme,
  onToggleTheme,
}: LandingPageProps) {
  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900">
      {/* Strict 3-zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/85 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#top"
            className="whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-800 rounded-md"
          >
            <MarkMateLogo size={28} wordmarkClassName="text-lg" />
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#what-we-provide"
              className="whitespace-nowrap shrink-0 hover:text-slate-900 hover:underline underline-offset-4 transition-colors"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="whitespace-nowrap shrink-0 hover:text-slate-900 hover:underline underline-offset-4 transition-colors"
            >
              How it works
            </a>
            <a
              href="#boards"
              className="whitespace-nowrap shrink-0 hover:text-slate-900 hover:underline underline-offset-4 transition-colors"
            >
              Boards
            </a>
            <a
              href="#pricing"
              className="whitespace-nowrap shrink-0 hover:text-slate-900 hover:underline underline-offset-4 transition-colors"
            >
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} variant="icon" />
            <button
              type="button"
              onClick={onSignIn}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Sign in
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Handwritten Examiner Hero Section */}
        <section className="relative overflow-hidden border-b border-slate-200/85 bg-white">
          <div
            aria-hidden="true"
            className="landing-hero-dots pointer-events-none absolute inset-0 opacity-45"
            style={{
              backgroundImage:
                'radial-gradient(rgba(15, 23, 42, 0.08) 1px, transparent 1px)',
              backgroundSize: '22px 22px',
              maskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.85), rgba(0,0,0,0.2) 78%, transparent)',
              WebkitMaskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.85), rgba(0,0,0,0.2) 78%, transparent)',
            }}
          />

          <div className="relative mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-12 lg:gap-10 lg:px-8 lg:py-22">
            <div className="lg:col-span-7">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="font-mono text-xs font-medium text-slate-500">
                  Cambridge CAIE · Edexcel · OCR · IB · WJEC
                </p>
                <span className="inline-flex items-center gap-1.5">
                  <AiCheckBurstMark
                    className="check-burst-spin h-4 w-4 text-[#dc2626] dark:text-[#ff5a5f]"
                    aria-hidden="true"
                  />
                  <MessyNote tone="green" rotate={-3} className="text-2xl">
                    all 5 checked!
                  </MessyNote>
                </span>
              </div>

              <LiveHeroHeadline />

              <LiveHeroSubtitle />

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
                <button
                  type="button"
                  onClick={onStartFree}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-blue-800 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Start marking free</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onBrowseLibrary}
                  className="inline-flex min-h-[46px] items-center justify-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Browse shared library</span>
                </button>

                <div className="hidden sm:inline-flex items-center gap-1 -ml-2">
                  <InkArrow tone="red" className="h-6 w-12 rotate-180 -scale-y-100" />
                  <MessyNote tone="red" rotate={5} className="text-2xl">
                    try free!
                  </MessyNote>
                </div>
              </div>

              <div className="mt-12 grid grid-cols-3 gap-6 border-t border-slate-200 pt-7 sm:max-w-2xl">
                <div>
                  <p className="font-hand text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums leading-none">
                    5
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Exam boards</p>
                </div>
                <div>
                  <p className="font-hand text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums leading-none">
                    <InkUnderline tone="green">{FREE_PLAN_MONTHLY_LIMIT}</InkUnderline>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Free credits/mo</p>
                </div>
                <div>
                  <p className="font-hand text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums leading-none">
                    .PDF
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Annotated export</p>
                </div>
              </div>
            </div>

            {/* Live Ruled Exam Sheet Showing Animated Examiner Ink */}
            <div className="lg:col-span-5">
              <LiveHeroScript />
            </div>
          </div>
        </section>

        {/* What We Provide — Core Product Mechanics */}
        <section
          id="what-we-provide"
          className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl">
              <h2
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
                style={{ textWrap: 'balance' }}
              >
                Exactly what MarkMate{' '}
                <InkUnderline tone="red">provides</InkUnderline>
              </h2>
              <p className="mt-3 text-base text-slate-600 leading-relaxed">
                Built directly into Paper Studio — from coordinate-grounded OCR to downloadable{' '}
                <span className="font-hand text-[1.2em] font-semibold text-slate-900 whitespace-nowrap">
                  hand-marked scripts
                </span>
                .
              </p>
            </div>
            <MessyNote tone="red" rotate={-3} className="text-3xl self-start sm:self-auto">
              real ink, zero drift! ✓
            </MessyNote>
          </div>

          <div className="mt-10 grid grid-cols-1 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white md:grid-cols-3 md:divide-y-0 md:divide-x">
            <article className="flex flex-col p-6 sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <p className="font-hand text-xl font-bold text-[#dc2626] tabular-nums">
                  01. Precision Grounding
                </p>
                <InkTick size={20} />
              </div>
              <h3 className="mt-2 font-display text-xl font-bold tracking-tight text-slate-900">
                OCR word-box grounding keeps marks in the{' '}
                <InkHighlight tone="green">right place</InkHighlight>
              </h3>
              <p className="mt-2.5 text-sm sm:text-[15px] leading-relaxed text-slate-600">
                Before grading, each page is scanned into normalized word and line boxes. Ticks, crosses, circles, and underlines snap onto your real text instead of drifting across the page.
              </p>
              <MessyNote tone="green" rotate={-2} className="mt-4 text-2xl self-start">
                no floating red circles!
              </MessyNote>
            </article>

            <article className="flex flex-col p-6 sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <p className="font-hand text-xl font-bold text-[#dc2626] tabular-nums">
                  02. Visual Corrections
                </p>
                <InkTick size={20} />
              </div>
              <h3 className="mt-2 font-display text-xl font-bold tracking-tight text-slate-900">
                Corrected graphs drawn{' '}
                <InkUnderline tone="amber">directly</InkUnderline> on the page
              </h3>
              <p className="mt-2.5 text-sm sm:text-[15px] leading-relaxed text-slate-600">
                When a sketch misses roots, turning points, or asymptotes, MarkMate plots the corrected curve in open space using a safe math expression parser.
              </p>
              <MessyNote tone="red" rotate={3} className="mt-4 text-2xl self-start">
                show turning pts + roots!
              </MessyNote>
            </article>

            <article className="flex flex-col p-6 sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <p className="font-hand text-xl font-bold text-[#dc2626] tabular-nums">
                  03. Solving &amp; Export
                </p>
                <InkTick size={20} />
              </div>
              <h3 className="mt-2 font-display text-xl font-bold tracking-tight text-slate-900">
                Solve on the PDF, then export a{' '}
                <InkHighlight tone="amber">marked report</InkHighlight>
              </h3>
              <p className="mt-2.5 text-sm sm:text-[15px] leading-relaxed text-slate-600">
                Write directly over exam sheets with pen, highlighter, shapes, and text inside Paper Studio. After checking, export a downloadable PDF with annotated pages, score breakdowns, and examiner notes.
              </p>
              <MessyNote tone="green" rotate={-3} className="mt-4 text-2xl self-start">
                print &amp; revise ✓
              </MessyNote>
            </article>
          </div>
        </section>

        {/* How It Works — Clean 4-Step Pipeline */}
        <section
          id="how-it-works"
          className="border-y border-slate-200/85 bg-white"
        >
          <div className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl">
                <h2
                  className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-[1.28]"
                >
                  <span className="block">How a paper goes from</span>
                  <span className="mt-2 block">
                    <InkHighlight tone="amber">photo or PDF</InkHighlight>{' '}
                    to{' '}
                    <InkUnderline tone="red" double>
                      graded script
                    </InkUnderline>
                  </span>
                </h2>
                <p className="mt-3 text-base text-slate-600">
                  Four direct steps from upload to downloadable examiner feedback.
                </p>
              </div>

              <button
                type="button"
                onClick={onStartFree}
                className="inline-flex min-h-[42px] self-start items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
                <span>Try with a past paper</span>
              </button>
            </div>

            <ol className="mt-10 grid grid-cols-1 divide-y divide-slate-200 border-y border-slate-200 md:grid-cols-2 md:divide-y-0 lg:grid-cols-4">
              {PIPELINE_STEPS.map((step, idx) => (
                <li
                  key={step.num}
                  className={`flex flex-col justify-between py-6 md:p-6 ${
                    idx > 0 ? 'lg:border-l lg:border-slate-200' : 'lg:pl-0'
                  } ${idx === 1 || idx === 3 ? 'md:border-l md:border-slate-200' : 'md:pl-0'} ${
                    idx >= 2 ? 'md:border-t md:border-slate-200 lg:border-t-0' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="relative inline-block px-2 py-0.5">
                        <span className="relative z-10 font-hand text-2xl font-bold text-[#dc2626] dark:text-[#ff5a5f] tabular-nums leading-none">
                          {step.num}
                        </span>
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 140 60"
                          preserveAspectRatio="none"
                          className="pointer-events-none absolute -inset-x-[0.28em] -inset-y-[0.14em] z-0 h-[calc(100%+0.28em)] w-[calc(100%+0.56em)] text-[#dc2626] dark:text-[#ff5a5f]"
                          fill="none"
                        >
                          <path
                            pathLength={1}
                            d="M22 10C58 2 119 4 132 22C142 36 122 54 78 55C32 56 4 46 6 27C8 14 26 7 49 9"
                            stroke="currentColor"
                            strokeWidth="2.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="pipe-circle-ring"
                            style={{ animationDelay: `${idx * 1.15}s` }}
                          />
                        </svg>
                      </span>
                      <MessyNote tone={step.tone} rotate={step.rotate} className="text-2xl">
                        {step.margin}
                      </MessyNote>
                    </div>
                    <h3 className="mt-4 font-display text-base font-bold text-slate-900">
                      {step.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {step.detail}
                    </p>
                  </div>
                  <p className="mt-5 font-mono text-[11px] font-medium text-slate-500">
                    {step.artifact}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Supported Exam Boards */}
        <section
          id="boards"
          className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Supported exam{' '}
                <InkHighlight tone="amber">boards</InkHighlight>
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Papers are organised by board, paper code, session, and qualification in the shared library.
              </p>
            </div>
            <button
              type="button"
              onClick={onBrowseLibrary}
              className="self-start text-sm font-semibold text-blue-800 hover:text-blue-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Open shared library
            </button>
          </div>

          <div className="mt-8 grid grid-cols-2 divide-y divide-slate-200 border-y border-slate-200 sm:grid-cols-3 lg:grid-cols-5 sm:divide-y-0">
            {EXAM_BOARDS.map((board) => (
              <div
                key={board.name}
                className="py-5 pr-4 lg:border-r lg:border-slate-200 lg:px-4 lg:first:pl-0 lg:last:border-r-0 lg:last:pr-0"
              >
                <p className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                  <InkTick size={15} />
                  <span>{board.name}</span>
                </p>
                <p className="mt-1 pl-5 text-xs text-slate-500">{board.levels}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Pricing */}
        <section
          id="pricing"
          className="border-t border-slate-200/85 bg-white"
        >
          <div className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
            <div className="max-w-xl">
              <h2
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
                style={{ textWrap: 'balance' }}
              >
                Simple monthly{' '}
                <InkUnderline tone="green" double>
                  pricing
                </InkUnderline>
              </h2>
              <p className="mt-3 text-base text-slate-600">
                Start free every month, or upgrade when you are working through full mock seasons.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
              {/* Free Tier */}
              <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-7 sm:p-8">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-slate-900">
                      Free Tier
                    </h3>
                    <MessyNote tone="green" rotate={-3} className="text-2xl">
                      {FREE_PLAN_MONTHLY_LIMIT} pages free!
                    </MessyNote>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Start marking past papers every month with zero card required.
                  </p>
                  <div className="mt-6 flex items-baseline gap-1.5">
                    <span className="font-hand text-5xl font-bold text-slate-900 tabular-nums leading-none">
                      <InkUnderline tone="green">$0</InkUnderline>
                    </span>
                    <span className="text-sm text-slate-500">/ month</span>
                  </div>
                  <p className="mt-2 font-mono text-xs text-slate-500 tabular-nums">
                    {FREE_PLAN_MONTHLY_LIMIT} credits / month · 1 credit = 1 page
                  </p>

                  <ul className="mt-6 space-y-2.5 border-t border-slate-200 pt-6 text-sm text-slate-700">
                    <li className="flex items-start gap-2.5">
                      <InkTick size={17} className="mt-0.5" />
                      <span>{FREE_PLAN_MONTHLY_LIMIT} AI check credits each month (expire after 1 month)</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <InkTick size={17} className="mt-0.5" />
                      <span>Browse and share papers across all 5 exam boards</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <InkTick size={17} className="mt-0.5" />
                      <span>Write on PDFs, scan phone photos, and export annotated PDFs</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={onStartFree}
                  className="mt-8 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50 transition-colors"
                >
                  Create free account
                </button>
              </div>

              {/* Pro */}
              <div className="relative flex flex-col justify-between rounded-2xl border border-slate-900 bg-white p-7 sm:p-8 shadow-[0_14px_40px_-24px_rgba(15,23,42,0.22)]">
                <div className="absolute -top-4 right-5 z-10 hidden sm:block">
                  <MessyNote tone="red" rotate={5} className="bg-white dark:bg-[#0a0a0a] px-2 text-2xl">
                    best for mocks!
                  </MessyNote>
                </div>
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-slate-900">
                      MarkMate Pro
                    </h3>
                    <InkCircle tone="red" className="px-2 py-0">
                      <span className="font-mono text-xs font-semibold text-[#dc2626] tabular-nums">
                        $0.02 / credit
                      </span>
                    </InkCircle>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    High-volume monthly credits for full mock exam seasons.
                  </p>
                  <div className="mt-6 flex items-baseline gap-1.5">
                    <span className="font-hand text-5xl font-bold text-slate-900 tabular-nums leading-none">
                      ${PRO_PLAN_PRICE_USD}
                    </span>
                    <span className="text-sm text-slate-500">/ month</span>
                  </div>
                  <p className="mt-2 font-mono text-xs text-slate-600 tabular-nums">
                    <InkHighlight tone="amber">
                      {PRO_PLAN_MONTHLY_LIMIT.toLocaleString()} credits
                    </InkHighlight>{' '}
                    / month · 1 credit = 1 page
                  </p>

                  <ul className="mt-6 space-y-2.5 border-t border-slate-200 pt-6 text-sm text-slate-700">
                    <li className="flex items-start gap-2.5">
                      <InkTick size={17} className="mt-0.5" />
                      <span>Everything in Free Tier</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <InkTick size={17} className="mt-0.5" />
                      <span>{PRO_PLAN_MONTHLY_LIMIT.toLocaleString()} monthly credits (expire exactly 1 month after subscription)</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <InkTick size={17} className="mt-0.5" />
                      <span>History, accuracy analytics, and complete annotated exports</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={onStartFree}
                  className="mt-8 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg bg-blue-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-900 transition-colors"
                >
                  Start with free account
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Final Obsidian / Jet Black CTA */}
        <section className="landing-cta-band bg-slate-900 text-white">
          <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-8 px-4 py-16 sm:px-6 lg:flex-row lg:items-center lg:px-8 lg:py-20">
            <div className="max-w-xl">
              <h2
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-[1.22]"
                style={{ textWrap: 'balance' }}
              >
                Bring real examiner feedback to your{' '}
                <InkUnderline tone="amber" double>
                  <span className="font-hand text-[1.24em] font-bold">next past paper</span>
                </InkUnderline>
                .
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
                Create a free account to save papers, sync marks across devices, and download annotated PDF reports.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5 shrink-0">
              <button
                type="button"
                onClick={onStartFree}
                className="landing-cta-primary inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Create free account</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onBrowseLibrary}
                className="inline-flex min-h-[44px] items-center justify-center text-sm font-semibold text-slate-200 hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Explore shared library
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6 lg:px-8 space-y-5">
          <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
            <MarkMateLogo size={24} wordmarkClassName="text-base" />

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-600">
              <a href="#boards" className="hover:text-slate-900 transition-colors">
                Boards
              </a>
              <button
                type="button"
                onClick={onBrowseLibrary}
                className="hover:text-slate-900 transition-colors"
              >
                Shared Library
              </button>
              <button
                type="button"
                onClick={() => onOpenLegalPage?.('terms')}
                className="hover:text-slate-900 transition-colors"
              >
                Terms
              </button>
              <button
                type="button"
                onClick={() => onOpenLegalPage?.('privacy')}
                className="hover:text-slate-900 transition-colors"
              >
                Privacy
              </button>
              <button
                type="button"
                onClick={() => onOpenLegalPage?.('dmca')}
                className="hover:text-slate-900 transition-colors"
              >
                Copyright / DMCA
              </button>
              <button
                type="button"
                onClick={() => onOpenLegalPage?.('refunds')}
                className="hover:text-slate-900 transition-colors"
              >
                Refunds
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="hover:text-slate-900 transition-colors font-medium text-slate-900"
              >
                Sign in
              </button>
            </div>

            <p className="text-xs text-slate-500 shrink-0">© 2026 MarkMate</p>
          </div>

          <div className="border-t border-slate-100 pt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
            <a
              href="/papers"
              onClick={(e) => {
                if (onOpenPapersIndex) {
                  e.preventDefault();
                  onOpenPapersIndex();
                }
              }}
              className="font-semibold text-slate-700 hover:text-slate-900 hover:underline"
            >
              Paper Guides:
            </a>
            {CANONICAL_PAPERS.map((entry) => (
              <a
                key={getCanonicalPaperPath(entry)}
                href={getCanonicalPaperPath(entry)}
                onClick={(e) => {
                  if (onOpenPaperGuide) {
                    e.preventDefault();
                    onOpenPaperGuide(entry.boardSlug, entry.slug);
                  }
                }}
                className="hover:text-slate-900 hover:underline"
              >
                {entry.paperCode} ({entry.session})
              </a>
            ))}
          </div>

          <p className="border-t border-slate-100 pt-4 text-[11px] leading-relaxed text-slate-500">
            {NON_AFFILIATION_DISCLAIMER}
          </p>
        </div>
      </footer>
    </div>
  );
}
