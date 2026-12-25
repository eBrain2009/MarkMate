interface MarkMateLogoProps {
  size?: number;
  showWordmark?: boolean;
  wordmarkClassName?: string;
  className?: string;
}

/**
 * Hand-inked MarkMate notebook emblem: slightly organic rounded-ink square
 * with a scribbled scholar "M" and a vibrant red examiner tick.
 */
export function MarkMateMark({
  size = 28,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 -rotate-3 transition-transform duration-150 group-hover:rotate-0 drop-shadow-[1.5px_2px_0_rgba(220,38,38,0.28)] dark:drop-shadow-none ${className}`.trim()}
    >
      {/* Organic hand-sketched obsidian tile */}
      <path
        d="M8.6 1.5C13.6 1.1 18.6 1.4 23.4 1.5C27.9 1.6 30.5 4.3 30.5 8.8C30.6 13.8 30.4 18.8 30.5 23.4C30.6 27.9 27.9 30.5 23.4 30.5C18.5 30.6 13.5 30.4 8.6 30.5C4.1 30.6 1.4 27.9 1.5 23.4C1.6 18.5 1.3 13.5 1.5 8.6C1.6 4.1 4.2 1.8 8.6 1.5Z"
        fill="#0F172A"
        className="markmate-mark-rect"
      />
      {/* Subtle hand-drawn red examiner ribbon/accent at top */}
      <path
        d="M9.6 8.3C11.8 10 13.9 11.7 16 13.4C18.1 11.6 20.3 9.9 22.6 8.2"
        stroke="#ff5a5f"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Expressive hand-inked "M" stroke */}
      <path
        d="M7.9 23.2C8 19.3 7.8 14.9 8.1 11.1C10.8 13.4 13.3 15.6 16 17.7C18.7 15.6 21.3 13.3 23.9 11C24.2 14.9 23.9 19.2 24.1 23.2"
        stroke="#FFFFFF"
        strokeWidth="3.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MarkMateLogo({
  size = 28,
  showWordmark = true,
  wordmarkClassName = 'text-xl',
  className = '',
}: MarkMateLogoProps) {
  return (
    <span
      className={`group inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`.trim()}
    >
      <MarkMateMark size={size} />
      {showWordmark && (
        <span className={wordmarkClassName}>
          <span className="relative inline-block -rotate-1 font-hand text-[1.36em] font-bold tracking-normal text-slate-900 leading-none">
            MarkMate
            <svg
              aria-hidden="true"
              viewBox="0 0 120 12"
              preserveAspectRatio="none"
              className="pointer-events-none absolute -bottom-[0.14em] left-[2%] h-[0.26em] w-[96%] text-[#dc2626] dark:text-[#ff5a5f]"
              fill="none"
            >
              <path
                d="M2 7.5C28 3.2 66 9.8 118 4.4"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            </svg>
          </span>
        </span>
      )}
    </span>
  );
}
