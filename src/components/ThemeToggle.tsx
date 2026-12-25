import { Moon, Sun } from './HandIcons';
import type { ThemeMode } from '../utils/theme';

interface ThemeToggleProps {
  theme: ThemeMode;
  onToggle: () => void;
  variant?: 'icon' | 'row';
  className?: string;
}

export function ThemeToggle({
  theme,
  onToggle,
  variant = 'icon',
  className = '',
}: ThemeToggleProps) {
  const isDark = theme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  if (variant === 'row') {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={isDark}
        onClick={onToggle}
        aria-label={label}
        className={`flex w-full items-center justify-between gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-800 ${className}`.trim()}
      >
        <span className="inline-flex items-center gap-2">
          {isDark ? (
            <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
          )}
          <span>Dark mode</span>
        </span>
        <span
          aria-hidden="true"
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
            isDark
              ? 'border-white/30 bg-white'
              : 'border-slate-300 bg-slate-200'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 rounded-full shadow-xs transition-transform ${
              isDark
                ? 'translate-x-[18px] bg-black'
                : 'translate-x-[2px] bg-white'
            }`}
          />
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 border-slate-900/80 bg-[#fffdf8] text-slate-800 shadow-[2px_2px_0_rgba(15,23,42,0.14)] transition-all hover:-rotate-2 hover:border-[#dc2626] hover:text-[#dc2626] focus-visible:outline-2 focus-visible:outline-blue-800 dark:border-white/25 dark:bg-[#111111] dark:text-slate-100 dark:shadow-[2px_2px_0_rgba(255,255,255,0.08)] dark:hover:border-[#ff5a5f] dark:hover:text-[#ff5a5f] ${className}`.trim()}
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
