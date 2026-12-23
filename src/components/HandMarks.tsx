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
