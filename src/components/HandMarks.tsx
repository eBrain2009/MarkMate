import type { ReactNode } from 'react';

type InkTone = 'red' | 'green' | 'amber' | 'ink';

const TONE_CLASS: Record<InkTone, string> = {
  red: 'text-[#dc2626] dark:text-[#ff5a5f]',
  green: 'text-[#059669] dark:text-[#4ade80]',
  amber: 'text-[#d97706] dark:text-[#facc15]',
  ink: 'text-slate-900 dark:text-white',
};

/**
 * Hand-drawn wavy examiner underline beneath a word or short phrase.
 */
export function InkUnderline({
  children,
  tone = 'red',
  double = false,
  className = '',
}: {
  children: ReactNode;
  tone?: InkTone;
  double?: boolean;
  className?: string;
}) {
  return (
    <span className={`relative inline-block ${className}`.trim()}>
      <span className="relative z-10">{children}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 180 18"
        preserveAspectRatio="none"
        className={`pointer-events-none absolute -bottom-[0.14em] -left-[3%] z-0 h-[0.26em] w-[106%] ${TONE_CLASS[tone]}`}
        fill="none"
      >
        <path
          d="M2 10.5C28 5.2 52 14.5 79 8.8C106 3.5 131 12.6 178 6.4"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        {double && (
          <path
            d="M12 15.2C44 11.4 76 16.8 112 12.5C136 9.8 156 14.1 174 11.4"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            opacity="0.82"
          />
        )}
      </svg>
    </span>
  );
}

/**
 * Messy slanted marker highlighter swipe behind key text.
 */
export function InkHighlight({
  children,
  tone = 'amber',
  className = '',
}: {
  children: ReactNode;
  tone?: 'amber' | 'green' | 'red';
  className?: string;
}) {
  return (
    <span
      className={`ink-highlight ink-highlight-${tone} relative inline-block px-1.5 -mx-1 ${className}`.trim()}
    >
      <span className="relative z-10">{children}</span>
    </span>
  );
}

/**
 * Messy red-pen strike-through / cut crossing out an incorrect word,
 * optionally with a rushed handwritten correction scribbled above.
 */
export function InkStrike({
  children,
  correction,
  correctionTone = 'green',
  correctionOffsetClass = '-top-[0.86em]',
  correctionSizeClass = 'text-[0.74em]',
  className = '',
}: {
  children: ReactNode;
  correction?: string;
  correctionTone?: InkTone;
  correctionOffsetClass?: string;
  correctionSizeClass?: string;
  className?: string;
}) {
  return (
    <span className={`relative inline-block ${className}`.trim()}>
      {correction && (
        <span
          aria-label={`Corrected to ${correction}`}
          className={`pointer-events-none font-messy absolute left-[2%] z-20 -rotate-5 whitespace-nowrap font-bold leading-none select-none ${correctionOffsetClass} ${correctionSizeClass} ${TONE_CLASS[correctionTone]}`.trim()}
        >
          {correction}
        </span>
      )}
      <span className="relative z-0 opacity-60">{children}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 180 40"
        preserveAspectRatio="none"
        className="pointer-events-none absolute -left-[6%] top-[14%] z-10 h-[76%] w-[112%] text-[#dc2626] dark:text-[#ff5a5f]"
        fill="none"
      >
        <path
          d="M3 29C36 22 86 15 177 9"
          stroke="currentColor"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
        <path
          d="M8 21C58 23 114 19 170 22"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.78"
        />
      </svg>
    </span>
  );
}

/**
 * Imperfect hand-drawn oval circle wrapping a key word, price, or score.
 */
export function InkCircle({
  children,
  tone = 'red',
  className = '',
}: {
  children: ReactNode;
  tone?: InkTone;
  className?: string;
}) {
  return (
    <span className={`relative inline-block px-2 py-0.5 ${className}`.trim()}>
      <span className="relative z-10">{children}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 140 60"
        preserveAspectRatio="none"
        className={`pointer-events-none absolute -inset-x-[0.28em] -inset-y-[0.14em] z-0 h-[calc(100%+0.28em)] w-[calc(100%+0.56em)] ${TONE_CLASS[tone]}`}
        fill="none"
      >
        <path
          d="M22 10C58 2 119 4 132 22C142 36 122 54 78 55C32 56 4 46 6 27C8 14 26 7 49 9"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/**
 * Energetic hand-drawn examiner tick (checkmark).
 */
export function InkTick({
  size = 20,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={`inline-block shrink-0 text-[#059669] dark:text-[#4ade80] ${className}`.trim()}
    >
      <path
        d="M4 17.5C6.8 20.2 9.4 23.4 11.4 26.2C15.5 18.8 21.8 11.2 28.8 4.6"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Rushed hand-drawn examiner red cross (X).
 */
export function InkCross({
  size = 20,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={`inline-block shrink-0 text-[#dc2626] dark:text-[#ff5a5f] ${className}`.trim()}
    >
      <path
        d="M6.5 7.2C12.4 13.6 18.6 19.8 25.4 25.8"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M25.8 6.4C19.2 12.6 12.8 19.2 6.8 26.2"
        stroke="currentColor"
        strokeWidth="3.0"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Hand-drawn curved scribble arrow pointing toward a corrected item.
 */
export function InkArrow({
  tone = 'red',
  className = '',
}: {
  tone?: InkTone;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 88 38"
      fill="none"
      className={`inline-block shrink-0 ${TONE_CLASS[tone]} ${className}`.trim()}
    >
      <path
        d="M4 29C22 10 52 7 81 18"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M71 8.5L82.5 18.5L68.5 23.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Ultra-messy tilted handwritten examiner margin scrawl.
 */
export function MessyNote({
  children,
  tone = 'red',
  rotate = -4,
  className = '',
}: {
  children: ReactNode;
  tone?: InkTone;
  rotate?: number;
  className?: string;
}) {
  return (
    <span
      className={`font-messy inline-block font-bold leading-[0.96] tracking-[0.01em] select-none ${TONE_CLASS[tone]} ${className}`.trim()}
      style={{ transform: `rotate(${rotate}deg)` }}
    >
      {children}
    </span>
  );
}

/**
 * Animated examiner-marked sentence: starts with subtle student typos, then
 * suddenly crosses them out in red ink, circles key terms, underlines red-ink,
 * scribbles messy green corrections above, and stamps a green tick at the end.
 */
export function LiveExaminerSentence() {
  return (
    <p
      aria-label="Grade your answers against official mark schemes with red-ink annotations, question-by-question marks, and examiner feedback."
      className="live-examiner-group mt-6 pt-1 text-sm leading-[2.45] text-slate-600"
    >
      {/* 1. Cross out "Grabe" -> scribble "Grade" */}
      <span aria-hidden="true" className="relative inline-block mr-[0.05em]">
        <span className="live-ink-wrong font-medium text-slate-800">Grabe</span>
        <span className="live-ink-note live-note-1 pointer-events-none font-messy absolute -top-[0.92em] left-[0%] z-20 whitespace-nowrap text-[1.28em] font-bold leading-none text-[#059669] dark:text-[#4ade80] select-none">
          Grade
        </span>
        <svg
          aria-hidden="true"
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
            className="live-ink-path live-strike-1"
          />
          <path
            pathLength={1}
            d="M6 15C38 17 70 14 94 17"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            className="live-ink-path live-strike-1"
          />
        </svg>
      </span>{' '}
      your answers against official{' '}
      {/* 2. Hand-drawn circle around "mark schemes" */}
      <span aria-hidden="true" className="relative inline-block px-2 -mx-0.5 leading-snug">
        <span className="relative z-10 font-medium text-slate-800">
          mark schemes
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 150 48"
          preserveAspectRatio="none"
          className="pointer-events-none absolute -inset-x-[0.2em] -inset-y-[0.28em] z-0 h-[calc(100%+0.56em)] w-[calc(100%+0.4em)] text-[#d97706] dark:text-[#facc15]"
          fill="none"
        >
          <path
            pathLength={1}
            d="M20 9C56 2 124 3 141 18C152 29 133 43 82 44C30 45 4 36 6 21C8 10 25 6 48 8"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="live-ink-path live-circle-2"
          />
        </svg>
      </span>{' '}
      with{' '}
      {/* 3. Wavy red examiner underline under "red-ink" */}
      <span aria-hidden="true" className="relative inline-block leading-snug">
        <span className="relative z-10 font-medium text-slate-800">red-ink</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 120 16"
          preserveAspectRatio="none"
          className="pointer-events-none absolute -bottom-[0.26em] -left-[3%] z-0 h-[0.42em] w-[106%] text-[#dc2626] dark:text-[#ff5a5f]"
          fill="none"
        >
          <path
            pathLength={1}
            d="M2 10C22 4 42 13 62 7C82 2 102 12 118 5"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            className="live-ink-path live-under-3"
          />
        </svg>
      </span>{' '}
      annotations, question-by-question marks, and examiner{' '}
      {/* 4. Cross out "fedbak" -> scribble "feedback" */}
      <span aria-hidden="true" className="relative inline-block">
        <span className="live-ink-wrong-2 font-medium text-slate-800">fedbak</span>
        <span className="live-ink-note live-note-4 pointer-events-none font-messy absolute -top-[0.88em] left-[0%] z-20 whitespace-nowrap text-[1.28em] font-bold leading-none text-[#059669] dark:text-[#4ade80] select-none">
          feedback
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 100 32"
          preserveAspectRatio="none"
          className="pointer-events-none absolute -left-[10%] top-[24%] z-10 h-[52%] w-[120%] text-[#dc2626] dark:text-[#ff5a5f]"
          fill="none"
        >
          <path
            pathLength={1}
            d="M4 23C30 16 64 11 96 7"
            stroke="currentColor"
            strokeWidth="3.8"
            strokeLinecap="round"
            className="live-ink-path live-strike-4"
          />
          <path
            pathLength={1}
            d="M7 16C36 18 68 14 93 18"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            className="live-ink-path live-strike-4"
          />
        </svg>
      </span>
      <span aria-hidden="true">.</span>{' '}
      {/* 5. Final examiner green tick + "fixed!" stamp */}
      <span
        aria-hidden="true"
        className="relative inline-flex items-center gap-1 align-middle ml-0.5"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 32 32"
          fill="none"
          className="inline-block shrink-0 text-[#059669] dark:text-[#4ade80] -mt-0.5"
        >
          <path
            pathLength={1}
            d="M4 17.5C6.8 20.2 9.4 23.4 11.4 26.2C15.5 18.8 21.8 11.2 28.8 4.6"
            stroke="currentColor"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="live-ink-path live-tick-5"
          />
        </svg>
        <span className="live-ink-note live-note-5 font-messy text-[1.45em] font-bold leading-none text-[#059669] dark:text-[#4ade80] select-none">
          fixed!
        </span>
      </span>
    </p>
  );
}
