interface MarkMateLogoProps {
  size?: number;
  showWordmark?: boolean;
  wordmarkClassName?: string;
  className?: string;
}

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
      className={`shrink-0 ${className}`.trim()}
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="8"
        fill="#0F172A"
        className="markmate-mark-rect"
      />
      <path
        d="M8.8 10.2V7.2C8.8 6.8 9.25 6.58 9.58 6.82L16 11.75L22.42 6.82C22.75 6.58 23.2 6.8 23.2 7.2V10.2L16 15.6L8.8 10.2Z"
        fill="#3B82F6"
      />
      <path
        d="M6.4 23.6V10C6.4 9.25 7.25 8.82 7.86 9.28L16 15.45L24.14 9.28C24.75 8.82 25.6 9.25 25.6 10V23.6C25.6 24.15 25.15 24.6 24.6 24.6H22.3C21.75 24.6 21.3 24.15 21.3 23.6V16.65L16.55 20.32C16.22 20.58 15.78 20.58 15.45 20.32L10.7 16.65V23.6C10.7 24.15 10.25 24.6 9.7 24.6H7.4C6.85 24.6 6.4 24.15 6.4 23.6Z"
        fill="#FFFFFF"
      />
      <path
        d="M16 15.4V20.5"
        stroke="#0F172A"
        strokeOpacity="0.22"
        strokeWidth="1.2"
        strokeLinecap="round"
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
      className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`.trim()}
    >
      <MarkMateMark size={size} />
      {showWordmark && (
        <span
          className={`font-display font-bold tracking-tight text-slate-900 ${wordmarkClassName}`}
        >
          MarkMate
        </span>
      )}
    </span>
  );
}
