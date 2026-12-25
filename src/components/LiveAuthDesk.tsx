import { useState } from 'react';
import { InkTick, MessyNote } from './HandMarks';

type SampleScriptId = 'math' | 'chem';

interface SampleScript {
  id: SampleScriptId;
  tabLabel: string;
  headerCode: string;
  marginCallout: string;
  score: string;
  step1Text: string;
  step1Mark: string;
  step2Wrong: string;
  step2Correction: string;
  step2Mark: string;
  step2Reason: string;
  step3Prefix: string;
  step3Circled: string;
  step3Note: string;
  step4Answer: string;
  step4Mark: string;
}

const SAMPLE_SCRIPTS: SampleScript[] = [
  {
    id: 'math',
    tabLabel: 'Maths 9709/12',
    headerCode: 'Q4(a) · Pure Maths 9709/12',
    marginCallout: 'show steps!',
    score: '5/6',
    step1Text: 'dy/dx = 6x² − 12x',
    step1Mark: 'M1',
    step2Wrong: '6x² − 12 = 0',
    step2Correction: '6x² − 12x = 0!',
    step2Mark: '-1m',
    step2Reason: 'dropped the x factor here',
    step3Prefix: 'x = 2,',
    step3Circled: 'max point',
    step3Note: 'check d²y/dx²!',
    step4Answer: '→ d²y/dx² = +12 > 0 (min)',
    step4Mark: 'A1 + proof',
  },
  {
    id: 'chem',
    tabLabel: 'Chem WCH11/01',
    headerCode: 'Q3(c) · Chemistry WCH11/01',
    marginCallout: 'units & sign!',
    score: '4/5',
    step1Text: 'n = m / Mr = 0.025 mol',
    step1Mark: 'M1',
    step2Wrong: 'ΔH = q / n = +35.1',
    step2Correction: 'ΔH = −q / n!',
    step2Mark: '-1m',
    step2Reason: 'exothermic — include minus sign',
    step3Prefix: 'ans:',
    step3Circled: '−35.1 J',
    step3Note: 'kJ mol⁻¹!',
    step4Answer: '→ ΔH = −35.1 kJ mol⁻¹',
    step4Mark: 'A1 + units',
  },
];

/**
 * Interactive archival drafting mat replacing the static auth side photo.
 * Renders a taped, ruled exam sheet that marks itself live in 60fps CSS ink,
 * lets students toggle between two real syllabus examples, and notes the key
 * workspace highlights in handwritten examiner style.
 */
export function LiveAuthDesk() {
  const [activeId, setActiveId] = useState<SampleScriptId>('math');
  const script =
    SAMPLE_SCRIPTS.find((item) => item.id === activeId) ?? SAMPLE_SCRIPTS[0];

  return (
    <aside
      aria-label="Live marked exam script preview"
      className="studio-mat relative hidden lg:flex lg:col-span-6 h-full min-h-0 flex-col justify-between overflow-hidden border-l border-slate-200 px-10 py-8 xl:px-14 xl:py-10"
    >
      {/* Top quiet header + interactive sample switcher */}
      <div className="relative z-20 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs font-mono text-slate-600">
          <span className="font-medium text-slate-900">Live sample</span>
          <span aria-hidden="true">·</span>
          <span>hover sheet to replay faster</span>
        </div>

        <div
          role="tablist"
          aria-label="Sample marked script"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
        >
          {SAMPLE_SCRIPTS.map((item) => {
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveId(item.id)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.tabLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Centerpiece: Taped ruled exam sheet with live self-marking choreography */}
      <div className="relative z-10 my-auto flex flex-col items-center justify-center py-6">
        <div className="relative w-full max-w-[468px]">
          {/* Translucent masking tape strip anchoring the paper to the desk */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-3.5 left-1/2 z-30 h-7 w-28 -translate-x-1/2 -rotate-[2.2deg] rounded-[2px] border border-amber-300/60 bg-amber-100/80 dark:border-white/20 dark:bg-white/15 backdrop-blur-[1px]"
          />

          <div
            key={script.id}
            className="exam-lined-sheet hero-live-reel relative overflow-hidden rounded-xl border border-slate-300/80 pl-14 pr-6 pt-7 pb-6 -rotate-[1.1deg] transition-transform duration-200 hover:rotate-0"
          >
            {/* Sweeping crimson examiner scan beam */}
            <div
              aria-hidden="true"
              className="hs-scan-beam pointer-events-none absolute inset-x-0 top-0 z-10 h-12 bg-gradient-to-b from-transparent via-[#dc2626]/10 to-[#dc2626]/28 dark:via-[#ff5a5f]/14 dark:to-[#ff5a5f]/34 border-b border-[#dc2626]/70 dark:border-[#ff5a5f]/70"
            />

            {/* Stamped red oval score */}
            <div className="hero-ink-pop hs-pop-5 absolute top-3 right-3.5 z-20">
              <span className="relative inline-block rounded-full bg-white dark:bg-black px-3 py-0.5">
                <span className="font-messy text-4xl font-bold leading-none text-[#dc2626] dark:text-[#ff5a5f] tabular-nums">
                  {script.score}
                </span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 140 60"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute -inset-x-[0.22em] -inset-y-[0.14em] z-0 h-[calc(100%+0.28em)] w-[calc(100%+0.44em)] text-[#dc2626] dark:text-[#ff5a5f]"
                  fill="none"
                >
                  <path
                    pathLength={1}
                    d="M22 10C58 2 119 4 132 22C142 36 122 54 78 55C32 56 4 46 6 27C8 14 26 7 49 9"
                    stroke="currentColor"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="hero-ink-path hs-path-5"
                  />
                </svg>
              </span>
            </div>

            {/* Question header */}
            <div className="relative z-10 flex items-baseline justify-between border-b border-slate-200 pb-2.5 pr-16">
              <p className="font-mono text-[11px] font-medium text-slate-500">
                {script.headerCode}
              </p>
              <MessyNote tone="red" rotate={-3} className="text-xl">
                {script.marginCallout}
              </MessyNote>
            </div>

            {/* Working lines marked step-by-step */}
            <div className="relative z-10 mt-5 space-y-5 font-script text-[20px] xl:text-[21px] leading-[1.35] text-slate-900">
              {/* Step 1: Green underline + tick + M1 */}
              <div className="flex items-start justify-between gap-3">
                <p>
                  <span className="mr-1.5 font-mono text-xs text-slate-500">i.</span>
                  <span className="relative inline-block">
                    <span className="relative z-10">{script.step1Text}</span>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 180 18"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute -bottom-[0.14em] -left-[3%] z-0 h-[0.28em] w-[106%] text-[#059669] dark:text-[#4ade80]"
                      fill="none"
                    >
                      <path
                        pathLength={1}
                        d="M2 10.5C28 5.2 52 14.5 79 8.8C106 3.5 131 12.6 178 6.4"
                        stroke="currentColor"
                        strokeWidth="3.4"
                        strokeLinecap="round"
                        className="hero-ink-path hs-path-1"
                      />
                    </svg>
                  </span>
                </p>
                <div className="flex shrink-0 items-center gap-1">
                  <svg
                    aria-hidden="true"
                    width="22"
                    height="22"
                    viewBox="0 0 32 32"
                    fill="none"
                    className="inline-block shrink-0 text-[#059669] dark:text-[#4ade80]"
                  >
                    <path
                      pathLength={1}
                      d="M4 17.5C6.8 20.2 9.4 23.4 11.4 26.2C15.5 18.8 21.8 11.2 28.8 4.6"
                      stroke="currentColor"
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="hero-ink-path hs-path-1"
                    />
                  </svg>
                  <span className="hero-ink-pop hs-pop-1 font-messy inline-block text-2xl font-bold leading-none text-[#059669] dark:text-[#4ade80] select-none">
                    {script.step1Mark}
                  </span>
                </div>
              </div>

              {/* Step 2: Slash error + messy correction + arrow */}
              <div className="relative pt-3">
                <div className="flex items-start justify-between gap-3">
                  <p>
                    <span className="mr-1.5 font-mono text-xs text-slate-500">ii.</span>
                    <span className="relative inline-block">
                      <span className="hero-ink-dim hs-dim-2 inline-block">
                        {script.step2Wrong}
                      </span>
                      <span className="hero-ink-pop hs-pop-2 pointer-events-none font-messy absolute -top-[0.95em] left-[2%] z-20 whitespace-nowrap text-[1.08em] font-bold leading-none text-[#dc2626] dark:text-[#ff5a5f] select-none">
                        {script.step2Correction}
                      </span>
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 180 40"
                        preserveAspectRatio="none"
                        className="pointer-events-none absolute -left-[6%] top-[14%] z-10 h-[76%] w-[112%] text-[#dc2626] dark:text-[#ff5a5f]"
                        fill="none"
                      >
                        <path
                          pathLength={1}
                          d="M3 29C36 22 86 15 177 9"
                          stroke="currentColor"
                          strokeWidth="3.8"
                          strokeLinecap="round"
                          className="hero-ink-path hs-path-2"
                        />
                        <path
                          pathLength={1}
                          d="M8 21C58 23 114 19 170 22"
                          stroke="currentColor"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                          opacity="0.82"
                          className="hero-ink-path hs-path-2"
                        />
                      </svg>
                    </span>
                  </p>
                  <div className="flex shrink-0 items-center gap-1">
                    <svg
                      aria-hidden="true"
                      width="20"
                      height="20"
                      viewBox="0 0 32 32"
                      fill="none"
                      className="inline-block shrink-0 text-[#dc2626] dark:text-[#ff5a5f]"
                    >
                      <path
                        pathLength={1}
                        d="M6.5 7.2C12.4 13.6 18.6 19.8 25.4 25.8"
                        stroke="currentColor"
                        strokeWidth="3.4"
                        strokeLinecap="round"
                        className="hero-ink-path hs-path-2"
                      />
                      <path
                        pathLength={1}
                        d="M25.8 6.4C19.2 12.6 12.8 19.2 6.8 26.2"
                        stroke="currentColor"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                        className="hero-ink-path hs-path-2"
                      />
                    </svg>
                    <span className="hero-ink-pop hs-pop-2 font-messy inline-block text-2xl font-bold leading-none text-[#dc2626] dark:text-[#ff5a5f] select-none">
                      {script.step2Mark}
                    </span>
                  </div>
                </div>
                <div className="hero-ink-pop hs-pop-2 mt-1 flex items-center gap-1.5 pl-4">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 88 38"
                    fill="none"
                    className="h-5 w-9 shrink-0 -scale-x-100 rotate-12 text-[#dc2626] dark:text-[#ff5a5f]"
                  >
                    <path
                      pathLength={1}
                      d="M4 29C22 10 52 7 81 18"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      className="hero-ink-path hs-path-2"
                    />
                    <path
                      pathLength={1}
                      d="M71 8.5L82.5 18.5L68.5 23.5"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="hero-ink-path hs-path-2"
                    />
                  </svg>
                  <span className="font-messy text-[22px] font-bold leading-none text-[#dc2626] dark:text-[#ff5a5f]">
                    {script.step2Reason}
                  </span>
                </div>
              </div>

              {/* Step 3: Circled slip + amber note */}
              <div className="flex items-start justify-between gap-3">
                <p>
                  <span className="mr-1.5 font-mono text-xs text-slate-500">iii.</span>
                  <span className="ink-highlight ink-highlight-amber relative inline-block px-1.5 -mx-1">
                    <span className="relative z-10">
                      {script.step3Prefix}{' '}
                      <span className="relative inline-block px-1">
                        <span className="relative z-10">{script.step3Circled}</span>
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 140 60"
                          preserveAspectRatio="none"
                          className="pointer-events-none absolute -inset-x-[0.26em] -inset-y-[0.14em] z-0 h-[calc(100%+0.28em)] w-[calc(100%+0.52em)] text-[#dc2626] dark:text-[#ff5a5f]"
                          fill="none"
                        >
                          <path
                            pathLength={1}
                            d="M22 10C58 2 119 4 132 22C142 36 122 54 78 55C32 56 4 46 6 27C8 14 26 7 49 9"
                            stroke="currentColor"
                            strokeWidth="3.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="hero-ink-path hs-path-3"
                          />
                        </svg>
                      </span>
                    </span>
                  </span>
                </p>
                <span className="hero-ink-pop hs-pop-3 font-messy shrink-0 text-2xl font-bold leading-none text-[#d97706] dark:text-[#facc15] select-none">
                  {script.step3Note}
                </span>
              </div>

              {/* Step 4: Corrected green final line + tick */}
              <div className="flex items-center justify-between gap-3 border-t border-dashed border-slate-300 pt-3">
                <p className="hero-ink-pop hs-pop-4 font-hand text-2xl font-bold text-[#059669] dark:text-[#4ade80]">
                  {script.step4Answer}
                </p>
                <div className="flex shrink-0 items-center gap-1">
                  <svg
                    aria-hidden="true"
                    width="24"
                    height="24"
                    viewBox="0 0 32 32"
                    fill="none"
                    className="inline-block shrink-0 text-[#059669] dark:text-[#4ade80]"
                  >
                    <path
                      pathLength={1}
                      d="M4 17.5C6.8 20.2 9.4 23.4 11.4 26.2C15.5 18.8 21.8 11.2 28.8 4.6"
                      stroke="currentColor"
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="hero-ink-path hs-path-4"
                    />
                  </svg>
                  <span className="hero-ink-pop hs-pop-4 font-messy text-2xl font-bold leading-none text-[#059669] dark:text-[#4ade80] select-none">
                    {script.step4Mark}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Clean tilted index-card slip resting neatly beneath the sheet */}
          <div className="relative z-0 mt-5 ml-3 mr-6 rounded-lg border border-slate-200 bg-white px-5 py-3.5 rotate-[1.1deg] paper-sheet-shadow">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <InkTick size={14} />
                <span>150 free credits/mo</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <InkTick size={14} />
                <span>PDF &amp; phone photo scan</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <InkTick size={14} />
                <span>Annotated .PDF export</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Quiet bottom caption grounded in the 5 supported boards */}
      <div className="relative z-20 flex flex-wrap items-baseline justify-between gap-3 border-t border-slate-200 pt-4">
        <p className="font-mono text-[11px] text-slate-500">
          Cambridge CAIE · Edexcel · OCR · IB · WJEC
        </p>
        <MessyNote tone="green" rotate={-2} className="text-2xl">
          marked like a real examiner!
        </MessyNote>
      </div>
    </aside>
  );
}
