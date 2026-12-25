import { InkHighlight, MessyNote } from './HandMarks';

/**
 * Self-marking hero headline: slashes "guessed" in red ink, pops messy green
 * "marked!" above, draws a double wavy underline under "real examiner", and
 * stamps a crisp green tick at the end.
 */
export function LiveHeroHeadline() {
  return (
    <h1
      aria-label="Every past paper, marked like a real examiner"
      className="mt-6 font-display font-bold tracking-[-0.03em] text-slate-900 leading-[1.18]"
      style={{
        fontSize: 'clamp(2.45rem, 4.9vw, 4.05rem)',
      }}
    >
      <span className="block">Every past paper,</span>
      <span className="mt-[0.58em] block">
        <span aria-hidden="true" className="relative inline-block mr-2">
          <span className="hero-ink-dim h-strike-dim inline-block">guessed</span>
          <span className="hero-ink-pop h-strike-note pointer-events-none font-messy absolute -top-[0.68em] left-[2%] z-20 whitespace-nowrap text-[0.82em] font-bold leading-none text-[#059669] dark:text-[#4ade80] select-none">
            marked!
          </span>
          <svg
            viewBox="0 0 180 40"
            preserveAspectRatio="none"
            className="pointer-events-none absolute -left-[6%] top-[14%] z-10 h-[76%] w-[112%] text-[#dc2626] dark:text-[#ff5a5f]"
            fill="none"
          >
            <path
              pathLength={1}
              d="M3 29C36 22 86 15 177 9"
              stroke="currentColor"
              strokeWidth="4.2"
              strokeLinecap="round"
              className="hero-ink-path h-strike-path"
            />
            <path
              pathLength={1}
              d="M8 21C58 23 114 19 170 22"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinecap="round"
              opacity="0.82"
              className="hero-ink-path h-strike-path"
            />
          </svg>
        </span>{' '}
        like a
      </span>
      <span className="mt-[0.18em] inline-flex items-center gap-2 whitespace-nowrap">
        <InkHighlight tone="amber">
          <span className="relative inline-block">
            <span className="relative z-10 font-hand text-[1.16em] font-bold tracking-normal">
              real examiner
            </span>
            <svg
              aria-hidden="true"
              viewBox="0 0 220 20"
              preserveAspectRatio="none"
              className="pointer-events-none absolute -bottom-[0.1em] -left-[3%] z-0 h-[0.26em] w-[106%] text-[#dc2626] dark:text-[#ff5a5f]"
              fill="none"
            >
              <path
                pathLength={1}
                d="M2 10.5C34 4.5 68 15 104 8.5C140 2.5 178 13.5 218 6"
                stroke="currentColor"
                strokeWidth="3.6"
                strokeLinecap="round"
                className="hero-ink-path h-under-path"
              />
              <path
                pathLength={1}
                d="M16 15.8C60 11.2 108 17.5 160 12.2C184 9.8 202 14.5 212 11.6"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                opacity="0.82"
                className="hero-ink-path h-under-path"
              />
            </svg>
          </span>
        </InkHighlight>
        <svg
          aria-hidden="true"
          width="34"
          height="34"
          viewBox="0 0 32 32"
          fill="none"
          className="-ml-1 -translate-y-1 inline-block shrink-0 text-[#059669] dark:text-[#4ade80]"
        >
          <path
            pathLength={1}
            d="M4 17.5C6.8 20.2 9.4 23.4 11.4 26.2C15.5 18.8 21.8 11.2 28.8 4.6"
            stroke="currentColor"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="hero-ink-path h-tick-path"
          />
        </svg>
      </span>
    </h1>
  );
}

/**
 * Self-marking hero subtitle: underlines "ticks", circles "error circles",
 * crosses out deliberate typo "slps" and writes messy green "slips" above.
 */
export function LiveHeroSubtitle() {
  return (
    <p
      aria-label="Upload a PDF or open one from the shared library. MarkMate snaps ticks, error circles, messy margin notes, and crossed-out slips straight onto your working — then exports a clean annotated PDF."
      className="mt-7 max-w-2xl text-base sm:text-lg leading-[2.65] sm:leading-[2.18] text-slate-600"
    >
      Upload a PDF or open one from the shared library. MarkMate snaps{' '}
      <span aria-hidden="true" className="relative inline-block leading-snug">
        <span className="relative z-10 font-medium text-slate-900">ticks</span>
        <svg
          viewBox="0 0 100 16"
          preserveAspectRatio="none"
          className="pointer-events-none absolute -bottom-[0.18em] -left-[3%] z-0 h-[0.34em] w-[106%] text-[#059669] dark:text-[#4ade80]"
          fill="none"
        >
          <path
            pathLength={1}
            d="M2 10C22 4 42 13 62 7C82 2 90 12 98 6"
            stroke="currentColor"
            strokeWidth="3.6"
            strokeLinecap="round"
            className="hero-ink-path hero-sub-under"
          />
        </svg>
      </span>
      ,{' '}
      <span aria-hidden="true" className="relative inline-block px-1.5 -mx-0.5 leading-snug">
        <span className="relative z-10 font-medium text-slate-900">
          error circles
        </span>
        <svg
          viewBox="0 0 140 50"
          preserveAspectRatio="none"
          className="pointer-events-none absolute -inset-x-[0.22em] -inset-y-[0.12em] z-0 h-[calc(100%+0.24em)] w-[calc(100%+0.44em)] text-[#dc2626] dark:text-[#ff5a5f]"
          fill="none"
        >
          <path
            pathLength={1}
            d="M20 9C56 2 118 4 132 19C141 31 122 44 76 45C28 46 4 38 6 22C8 11 24 6 46 8"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="hero-ink-path hero-sub-circle"
          />
        </svg>
      </span>
      ,{' '}
      <span className="font-script text-[1.14em] text-slate-900">
        messy margin notes
      </span>
      , and crossed-out{' '}
      <span aria-hidden="true" className="relative inline-block leading-snug">
        <span className="hero-ink-dim hero-sub-dim font-medium text-slate-900">
          slps
        </span>
        <span className="hero-ink-pop hero-sub-note pointer-events-none font-messy absolute bottom-[calc(100%-0.22em)] left-0 z-20 whitespace-nowrap text-[1.14em] font-bold leading-none text-[#059669] dark:text-[#4ade80] select-none">
          slips
        </span>
        <svg
          viewBox="0 0 100 32"
          preserveAspectRatio="none"
          className="pointer-events-none absolute -left-[10%] top-[24%] z-10 h-[52%] w-[120%] text-[#dc2626] dark:text-[#ff5a5f]"
          fill="none"
        >
          <path
            pathLength={1}
            d="M3 22C28 16 62 11 97 7"
            stroke="currentColor"
            strokeWidth="3.8"
            strokeLinecap="round"
            className="hero-ink-path hero-sub-strike"
          />
          <path
            pathLength={1}
            d="M7 16C36 18 68 14 93 18"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            className="hero-ink-path hero-sub-strike"
          />
        </svg>
      </span>{' '}
      straight onto your working — then exports a clean{' '}
      <InkHighlight tone="amber" className="text-slate-900 font-medium">
        annotated PDF
      </InkHighlight>
      .
    </p>
  );
}

/**
 * Live choreographed ruled exam sheet showing an AI examiner actively scanning
 * the page and drawing ticks, cross-outs, error circles, messy notes, and the
 * final 4/6 red-ink score stamp.
 */
export function LiveHeroScript() {
  return (
    <div
      aria-label="Live example marked exam script showing handwritten ticks, crosses, underlines, highlights, and corrections"
      className="exam-lined-sheet hero-live-reel relative mx-auto max-w-[460px] overflow-hidden rounded-xl border border-slate-300/80 pl-11 pr-5 pt-6 pb-6 sm:pl-12 sm:pr-6 lg:rotate-[1.1deg]"
    >
      {/* Subtle sweeping crimson scan beam passing down the sheet once per cycle */}
      <div
        aria-hidden="true"
        className="hs-scan-beam pointer-events-none absolute inset-x-0 top-0 z-10 h-12 bg-gradient-to-b from-transparent via-[#dc2626]/10 to-[#dc2626]/28 dark:via-[#ff5a5f]/14 dark:to-[#ff5a5f]/34 border-b border-[#dc2626]/70 dark:border-[#ff5a5f]/70"
      />

      {/* Red score circle stamp (pops last) */}
      <div className="hero-ink-pop hs-pop-5 absolute top-2.5 right-3 z-20">
        <span className="relative inline-block px-3 py-0.5 bg-white/95 dark:bg-black/95 rounded-full">
          <span className="font-messy text-4xl font-bold text-[#dc2626] dark:text-[#ff5a5f] leading-none tabular-nums">
            4/6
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

      <div className="relative z-10 flex items-baseline justify-between border-b border-slate-200 pb-2 pr-16">
        <p className="font-mono text-[11px] font-medium text-slate-500">
          Q2(b) · Physics WPH11/01
        </p>
        <MessyNote tone="red" rotate={-2} className="text-xl hidden sm:inline-block">
          check working!
        </MessyNote>
      </div>

      <div className="relative z-10 mt-5 space-y-5 font-script text-[19px] sm:text-[21px] leading-[1.35] text-slate-900">
        {/* Step 1: Green underline + tick + M1 */}
        <div className="flex items-start justify-between gap-3">
          <p>
            <span className="text-slate-500 mr-1.5 font-mono text-xs">i.</span>
            <span className="relative inline-block">
              <span className="relative z-10">v = u + a·t</span>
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
          <div className="flex items-center gap-1 shrink-0">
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
            <span className="hero-ink-pop hs-pop-1 font-messy inline-block font-bold text-2xl leading-none text-[#059669] dark:text-[#4ade80] select-none">
              M1
            </span>
          </div>
        </div>

        {/* Step 2: Slash "s = ½ a t²" -> messy red "ut + ½at²!!" + cross -2m + note */}
        <div className="relative pt-3">
          <div className="flex items-start justify-between gap-3">
            <p>
              <span className="text-slate-500 mr-1.5 font-mono text-xs">ii.</span>
              <span className="relative inline-block">
                <span className="hero-ink-dim hs-dim-2 inline-block">
                  s = ½ a t²
                </span>
                <span className="hero-ink-pop hs-pop-2 pointer-events-none font-messy absolute -top-[0.95em] left-[2%] z-20 whitespace-nowrap text-[1.08em] font-bold leading-none text-[#dc2626] dark:text-[#ff5a5f] select-none">
                  ut + ½at²!!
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
            <div className="flex items-center gap-1 shrink-0">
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
              <span className="hero-ink-pop hs-pop-2 font-messy inline-block font-bold text-2xl leading-none text-[#dc2626] dark:text-[#ff5a5f] select-none">
                -2m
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
              no!! u ≠ 0 here — read Q2(a) again
            </span>
          </div>
        </div>

        {/* Step 3: Highlighted wrong unit circled in red */}
        <div className="flex items-start justify-between gap-3">
          <p>
            <span className="text-slate-500 mr-1.5 font-mono text-xs">iii.</span>
            <InkHighlight tone="amber">
              a = 9.81{' '}
              <span className="relative inline-block px-1 py-0">
                <span className="relative z-10">m/s</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 140 60"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute -inset-x-[0.28em] -inset-y-[0.16em] z-0 h-[calc(100%+0.32em)] w-[calc(100%+0.56em)] text-[#dc2626] dark:text-[#ff5a5f]"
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
            </InkHighlight>
          </p>
          <span className="hero-ink-pop hs-pop-3 font-messy text-2xl font-bold leading-none text-[#dc2626] dark:text-[#ff5a5f] shrink-0 select-none">
            m s⁻²!
          </span>
        </div>

        {/* Step 4: Corrected final answer + green tick + A1 + units */}
        <div className="flex items-center justify-between gap-3 border-t border-dashed border-slate-300 pt-3">
          <p className="hero-ink-pop hs-pop-4 font-hand text-2xl font-bold text-[#059669] dark:text-[#4ade80]">
            → s = 18.4 m (3 s.f.)
          </p>
          <div className="flex items-center gap-1 shrink-0">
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
              A1 + units
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
