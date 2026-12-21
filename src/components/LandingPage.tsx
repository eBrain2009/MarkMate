import { ArrowRight, Check, FileDown } from 'lucide-react';
import { useState } from 'react';
import {
  FREE_PREVIEW_LIMIT,
  PRO_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_PRICE_USD,
} from '../utils/quota';
import { MarkMateLogo } from './MarkMateLogo';

interface LandingPageProps {
  onSignIn: () => void;
  onStartFree: () => void;
  onBrowseLibrary: () => void;
}

const EXAM_BOARDS: Array<{ name: string; levels: string }> = [
  { name: 'Cambridge CAIE', levels: 'IGCSE · AS & A-Level' },
  { name: 'Edexcel', levels: 'GCSE · IAS · IAL' },
  { name: 'AQA', levels: 'GCSE · A-Level' },
  { name: 'OCR', levels: 'GCSE · A-Level' },
  { name: 'IB', levels: 'MYP · Diploma' },
  { name: 'WJEC', levels: 'GCSE · AS & A-Level' },
];

const PIPELINE_STEPS: Array<{
  num: string;
  title: string;
  detail: string;
  artifact: string;
}> = [
  {
    num: '01',
    title: 'Upload or pick a PDF',
    detail:
      'Every PDF page renders right inside your browser so you can solve blank papers with pen, shapes, and text or upload finished working.',
    artifact: 'Client-side PDF pages',
  },
  {
    num: '02',
    title: 'Scan OCR word boxes',
    detail:
      'MarkMate maps lines and phrases onto a 0–1000 coordinate grid before grading so every mark knows where it belongs.',
    artifact: 'Normalized line anchors',
  },
  {
    num: '03',
    title: 'Run Full or Preview check',
    detail:
      'Full mode searches syllabus marking schemes live via OpenRouter. Preview mode calls your own NVIDIA NIM backend from .env.',
    artifact: 'Server-side API routing',
  },
  {
    num: '04',
    title: 'Draw ink & export .PDF',
    detail:
      'Hand-drawn ticks, error ovals, margin notes, and safe-plotted graphs render onto canvas and export as a structured PDF report.',
    artifact: 'Downloadable marked script',
  },
];

/** Interactive Preview | Full mode comparison matching Paper Studio */
function CheckModeShowcase() {
  const [selected, setSelected] = useState<'preview' | 'full'>('full');
  const isPreview = selected === 'preview';

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Check Mode
          </span>
          <div
            role="tablist"
            aria-label="Preview examiner check modes"
            className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px] font-semibold"
          >
            <button
              type="button"
              role="tab"
              aria-selected={isPreview}
              onClick={() => setSelected('preview')}
              className={`rounded px-2.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
                isPreview
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Preview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isPreview}
              onClick={() => setSelected('full')}
              className={`rounded px-2.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
                !isPreview
                  ? 'bg-blue-800 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Full
            </button>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-700">
          {isPreview
            ? 'Routes checks through your backend NVIDIA NIM settings (NVIDIA_NIM_API_KEY, model, and vision model in .env) for fast passes.'
            : 'Routes checks through OpenRouter with live web mark-scheme search and source citations attached to your paper report.'}
        </p>
      </div>

      <div className="divide-y divide-slate-200 border-y border-slate-200 text-sm">
        <div className="grid grid-cols-[88px_1fr] gap-3 py-3">
          <span className="text-slate-500">Backend</span>
          <span className="font-mono text-xs font-medium text-slate-900 self-center">
            {isPreview ? 'NVIDIA NIM (.env)' : 'OpenRouter + web search'}
          </span>
        </div>
        <div className="grid grid-cols-[88px_1fr] gap-3 py-3">
          <span className="text-slate-500">Key safety</span>
          <span className="text-slate-700">
            Strictly server-side — never sent to browser clients
          </span>
        </div>
        <div className="grid grid-cols-[88px_1fr] gap-3 py-3">
          <span className="text-slate-500">Outputs</span>
          <span className="text-slate-700">
            OCR marks, margin notes, graphs, and criteria scores
          </span>
        </div>
      </div>
    </div>
  );
}

export function LandingPage({
  onSignIn,
  onStartFree,
  onBrowseLibrary,
}: LandingPageProps) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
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

          <button
            type="button"
            onClick={onSignIn}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Sign in
          </button>
        </div>
      </header>

      <main id="top">
        {/* Clean typographic Hero Section */}
        <section className="relative overflow-hidden border-b border-slate-200/85 bg-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-45"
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

          <div className="relative mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
            <div className="max-w-3xl">
              <p className="font-mono text-xs font-medium text-slate-500">
                Cambridge CAIE · Edexcel · AQA · OCR · IB · WJEC
              </p>
              <h1
                className="mt-4 font-display font-bold tracking-[-0.032em] text-slate-900 leading-[1.05]"
                style={{
                  fontSize: 'clamp(2.45rem, 5vw, 4.1rem)',
                  textWrap: 'balance',
                }}
              >
                Every past paper, marked like a real examiner.
              </h1>
              <p className="mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-slate-600">
                Upload a PDF or open one from the shared library. MarkMate snaps ticks, error circles, handwritten margin notes, and corrected graphs straight onto your working—then exports a clean annotated PDF.
              </p>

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
              </div>
            </div>

            <div className="mt-12 grid grid-cols-3 gap-6 border-t border-slate-200 pt-7 sm:max-w-2xl lg:max-w-3xl">
              <div>
                <p className="font-mono text-xl sm:text-2xl font-semibold text-slate-900 tabular-nums">
                  6
                </p>
                <p className="mt-0.5 text-xs text-slate-500">Exam boards</p>
              </div>
              <div>
                <p className="font-mono text-xl sm:text-2xl font-semibold text-slate-900 tabular-nums">
                  {FREE_PREVIEW_LIMIT} free
                </p>
                <p className="mt-0.5 text-xs text-slate-500">Checks monthly</p>
              </div>
              <div>
                <p className="font-mono text-xl sm:text-2xl font-semibold text-slate-900 tabular-nums">
                  .PDF
                </p>
                <p className="mt-0.5 text-xs text-slate-500">Annotated export</p>
              </div>
            </div>
          </div>
        </section>

        {/* What We Provide — Core Product Mechanics */}
        <section
          id="what-we-provide"
          className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
        >
          <div className="max-w-2xl">
            <h2
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
              style={{ textWrap: 'balance' }}
            >
              Exactly what MarkMate provides
            </h2>
            <p className="mt-3 text-base text-slate-600 leading-relaxed">
              Core capabilities built directly into Paper Studio—from coordinate-grounded OCR to downloadable annotated scripts.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
            {/* Core Capabilities List (01–03) */}
            <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white lg:col-span-7 flex flex-col justify-between">
              <article className="p-6 sm:p-8 flex-1 flex flex-col justify-center">
                <p className="font-mono text-xs font-medium text-blue-800 tabular-nums">
                  01. Precision Grounding
                </p>
                <h3 className="mt-2 font-display text-xl font-bold tracking-tight text-slate-900">
                  OCR word-box grounding keeps marks in the right place
                </h3>
                <p className="mt-2 max-w-xl text-sm sm:text-[15px] leading-relaxed text-slate-600">
                  Before grading, each page is scanned into normalized word and line boxes. Ticks, crosses, circles, and underlines snap onto your real text instead of drifting across the page.
                </p>
              </article>

              <article className="p-6 sm:p-8 flex-1 flex flex-col justify-center">
                <p className="font-mono text-xs font-medium text-blue-800 tabular-nums">
                  02. Visual Corrections
                </p>
                <h3 className="mt-2 font-display text-xl font-bold tracking-tight text-slate-900">
                  Corrected graphs drawn directly on the page
                </h3>
                <p className="mt-2 max-w-xl text-sm sm:text-[15px] leading-relaxed text-slate-600">
                  When a sketch misses roots, turning points, or asymptotes, MarkMate plots the corrected curve in open space using a safe math expression parser (no dynamic code execution).
                </p>
              </article>

              <article className="p-6 sm:p-8 flex-1 flex flex-col justify-center">
                <p className="font-mono text-xs font-medium text-blue-800 tabular-nums">
                  03. Solving &amp; Export
                </p>
                <h3 className="mt-2 font-display text-xl font-bold tracking-tight text-slate-900">
                  Solve on the PDF, then export a marked report
                </h3>
                <p className="mt-2 max-w-xl text-sm sm:text-[15px] leading-relaxed text-slate-600">
                  Write directly over exam sheets with pen, highlighter, shapes, and text inside Paper Studio. After checking, export a downloadable PDF with annotated pages, score breakdowns, and examiner notes.
                </p>
              </article>
            </div>

            {/* 04 Dual Check Modes (Interactive Showcase kept intact) */}
            <article className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 lg:col-span-5">
              <div>
                <p className="font-mono text-xs font-medium text-blue-800 tabular-nums">
                  04. Dual Check Modes
                </p>
                <h3 className="mt-2 font-display text-xl font-bold tracking-tight text-slate-900">
                  Preview or Full checks per paper
                </h3>
                <p className="mt-2 text-sm sm:text-[15px] leading-relaxed text-slate-600">
                  Toggle modes right inside Paper Studio before running any single-page or full-PDF check.
                </p>
              </div>
              <div className="mt-6">
                <CheckModeShowcase />
              </div>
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
                  className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
                  style={{ textWrap: 'balance' }}
                >
                  How a paper goes from PDF to graded script
                </h2>
                <p className="mt-2.5 text-base text-slate-600">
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
                    <span className="font-mono text-sm font-semibold text-blue-800 tabular-nums">
                      {step.num}
                    </span>
                    <h3 className="mt-3 font-display text-base font-bold text-slate-900">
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
                Supported exam boards
              </h2>
              <p className="mt-1 text-sm text-slate-600">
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

          <div className="mt-8 grid grid-cols-2 divide-y divide-slate-200 border-y border-slate-200 sm:grid-cols-3 lg:grid-cols-6 sm:divide-y-0">
            {EXAM_BOARDS.map((board) => (
              <div
                key={board.name}
                className="py-5 pr-4 lg:border-r lg:border-slate-200 lg:px-4 lg:first:pl-0 lg:last:border-r-0 lg:last:pr-0"
              >
                <p className="font-display text-sm font-bold text-slate-900">
                  {board.name}
                </p>
                <p className="mt-1 text-xs text-slate-500">{board.levels}</p>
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
                Simple monthly pricing
              </h2>
              <p className="mt-2.5 text-base text-slate-600">
                Start free every month, or upgrade when you are working through full mock seasons.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
              {/* Starter Free */}
              <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-7 sm:p-8">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Starter Preview
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Explore the library and try AI examiner marking on real papers.
                  </p>
                  <div className="mt-6 flex items-baseline gap-1.5">
                    <span className="font-mono text-4xl font-bold text-slate-900 tabular-nums">
                      $0
                    </span>
                    <span className="text-sm text-slate-500">/ month</span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                    {FREE_PREVIEW_LIMIT} AI paper checks included monthly
                  </p>

                  <ul className="mt-6 space-y-2.5 border-t border-slate-200 pt-6 text-sm text-slate-700">
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                      <span>Browse and share papers across all 6 exam boards</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                      <span>Write and solve directly on PDFs in Paper Studio</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                      <span>OCR-grounded annotations, plotted graphs, and PDF export</span>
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
              <div className="flex flex-col justify-between rounded-2xl border border-slate-900 bg-white p-7 sm:p-8 shadow-[0_14px_40px_-24px_rgba(15,23,42,0.22)]">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-slate-900">
                      MarkMate Pro
                    </h3>
                    <span className="font-mono text-xs font-medium text-blue-800 tabular-nums">
                      $0.40 / check
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Built for consistent past-paper practice across multiple subjects.
                  </p>
                  <div className="mt-6 flex items-baseline gap-1.5">
                    <span className="font-mono text-4xl font-bold text-slate-900 tabular-nums">
                      ${PRO_PLAN_PRICE_USD}
                    </span>
                    <span className="text-sm text-slate-500">/ month</span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                    {PRO_PLAN_MONTHLY_LIMIT} full AI paper checks every month
                  </p>

                  <ul className="mt-6 space-y-2.5 border-t border-slate-200 pt-6 text-sm text-slate-700">
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
                      <span>Everything in Starter Preview</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
                      <span>50 full multi-page PDF checks per billing cycle</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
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

        {/* Final Obsidian CTA */}
        <section className="bg-slate-900 text-white">
          <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-8 px-4 py-16 sm:px-6 lg:flex-row lg:items-center lg:px-8 lg:py-20">
            <div className="max-w-xl">
              <h2
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white"
                style={{ textWrap: 'balance' }}
              >
                Bring real examiner feedback to your next past paper.
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
                Create a free account to save papers, sync marks across devices, and download annotated PDF reports.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5 shrink-0">
              <button
                type="button"
                onClick={onStartFree}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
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
        <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-4 py-10 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <MarkMateLogo size={24} wordmarkClassName="text-base" />

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm text-slate-600">
            <a href="#what-we-provide" className="hover:text-slate-900 transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-slate-900 transition-colors">
              How it works
            </a>
            <a href="#pricing" className="hover:text-slate-900 transition-colors">
              Pricing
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
              onClick={onSignIn}
              className="hover:text-slate-900 transition-colors"
            >
              Sign in
            </button>
          </div>

          <p className="text-xs text-slate-500">© 2026 MarkMate</p>
        </div>
      </footer>
    </div>
  );
}
