import type { User } from 'firebase/auth';
import {
  BarChart3,
  BookOpen,
  CreditCard,
  LogIn,
  LogOut,
  PenTool,
  ShieldCheck,
  UserRound,
} from './HandIcons';
import type { SubscriptionState } from '../types';
import type { ThemeMode } from '../utils/theme';
import {
  formatCycleExpiryDate,
  getRemainingChecks,
  getUsagePercent,
  isPaidPlan,
} from '../utils/quota';
import { MarkMateLogo } from './MarkMateLogo';
import { ThemeToggle } from './ThemeToggle';

export type WorkspaceTab =
  | 'library'
  | 'studio'
  | 'history'
  | 'profile'
  | 'billing'
  | 'admin';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  subscription: SubscriptionState;
  user: User | null;
  isAdmin?: boolean;
  onSignOut: () => void;
  onRequireAuth: () => void;
  onOpenMyChannel: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: WorkspaceTab;
  label: string;
  icon: typeof BookOpen;
}> = [
  { id: 'library', label: 'Shared Library', icon: BookOpen },
  { id: 'studio', label: 'Paper Studio', icon: PenTool },
  { id: 'history', label: 'History & Analytics', icon: BarChart3 },
  { id: 'profile', label: 'My Channel', icon: UserRound },
  { id: 'billing', label: 'Plan & Usage', icon: CreditCard },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  subscription,
  user,
  isAdmin = false,
  onSignOut,
  onRequireAuth,
  onOpenMyChannel,
  theme,
  onToggleTheme,
}: SidebarProps) {
  const remaining = getRemainingChecks(subscription);
  const usagePct = getUsagePercent(subscription);
  const paidUser = isPaidPlan(subscription);
  const isAtCap = remaining === 0;
  const expiryLabel = formatCycleExpiryDate(subscription.billingCycleEnd);
  const userLabel =
    user?.displayName || user?.email?.split('@')[0] || 'Guest';

  function handleNavClick(tab: WorkspaceTab) {
    if (tab === 'profile') {
      onOpenMyChannel();
    } else {
      onSelectTab(tab);
    }
  }

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        aria-label="Workspace navigation"
        className="paper-sidebar hidden lg:flex lg:sticky lg:top-0 lg:h-dvh lg:w-[248px] lg:shrink-0 lg:flex-col lg:justify-between lg:overflow-y-auto subtle-scrollbar"
      >
        <div className="px-4 py-5">
          <button
            type="button"
            onClick={() => onSelectTab('library')}
            className="px-1 text-left rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-800"
          >
            <MarkMateLogo size={26} wordmarkClassName="text-[19px]" />
          </button>

          <nav
            className="mt-7 flex flex-col gap-1"
            aria-label="Primary sections"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-800 ${
                    isActive
                      ? 'paper-btn-ink font-semibold'
                      : 'text-slate-700 border border-transparent hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
            {isAdmin && (
              <button
                type="button"
                onClick={() => onSelectTab('admin')}
                aria-current={activeTab === 'admin' ? 'page' : undefined}
                className={`mt-2 flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-800 ${
                  activeTab === 'admin'
                    ? 'paper-btn-ink font-semibold'
                    : 'text-slate-700 border border-dashed border-slate-300/80 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-white/5'
                }`}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Admin Overview</span>
              </button>
            )}
          </nav>
        </div>

        {/* Bottom Monthly Subscription Quota Meter & Account */}
        <div className="border-t border-slate-200/80 p-4 space-y-3">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} variant="row" />
          <div>
            <div className="flex items-baseline justify-between text-xs">
              <span className="font-semibold text-slate-900">
                {subscription.planName}
              </span>
              <span className="font-mono tabular-nums text-slate-500">
                ${subscription.priceUsdMonthly}/mo
              </span>
            </div>

            <div className="mt-3 flex items-baseline justify-between text-xs text-slate-600">
              <span>Credits left</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {remaining.toLocaleString()} / {subscription.checksLimit.toLocaleString()}
              </span>
            </div>

            <div
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuenow={subscription.checksUsed}
              aria-valuemin={0}
              aria-valuemax={subscription.checksLimit}
              aria-label="Monthly credits used"
            >
              <div
                className={`h-full transition-transform duration-200 ${
                  isAtCap ? 'bg-red-600' : 'bg-blue-800'
                }`}
                style={{ width: `${usagePct}%` }}
              />
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
              <span
                className={
                  isAtCap ? 'font-medium text-red-700' : 'text-slate-500'
                }
              >
                {isAtCap
                  ? 'No credits left'
                  : `Resets ${expiryLabel}`}
              </span>
              <button
                type="button"
                onClick={() => onSelectTab('billing')}
                className="font-medium text-blue-800 hover:underline whitespace-nowrap shrink-0"
              >
                {paidUser ? 'Manage plan' : 'Upgrade'}
              </button>
            </div>
            <p className="mt-1 text-[10px] text-slate-400">
              1 credit = 1 page · expires monthly
            </p>
          </div>

          <div className="border-t border-slate-100 pt-3.5 flex items-center justify-between gap-2">
            {user ? (
              <button
                type="button"
                onClick={onOpenMyChannel}
                className="min-w-0 text-left group"
                aria-label={`Open ${userLabel} channel profile`}
              >
                <div className="truncate text-xs font-semibold text-slate-900 group-hover:text-blue-800 group-hover:underline">
                  {userLabel}
                </div>
                <div className="truncate text-[11px] text-slate-500">
                  View my channel
                </div>
              </button>
            ) : (
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-slate-900">
                  {userLabel}
                </div>
                <div className="truncate text-[11px] text-slate-500">
                  Guest · Read-only
                </div>
              </div>
            )}

            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onRequireAuth}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                <LogIn className="h-3 w-3" aria-hidden="true" />
                <span>Sign in</span>
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Compact Sticky Top App Bar (48px) */}
      <header className="paper-topbar lg:hidden sticky top-0 z-30 flex h-12 items-center justify-between gap-3 px-4">
        <button
          type="button"
          onClick={() => onSelectTab('library')}
          className="text-left rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
        >
          <MarkMateLogo size={22} wordmarkClassName="text-base" />
        </button>

        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap shrink-0">
          <button
            type="button"
            onClick={() => onSelectTab('billing')}
            className="rounded-md px-1.5 py-1 hover:bg-slate-100 text-slate-700"
            aria-label={`${remaining.toLocaleString()} credits remaining (1 credit = 1 page)`}
          >
            {remaining.toLocaleString()} cr
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onSelectTab('admin')}
              aria-label="Admin Overview"
              title="Admin Overview"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${
                activeTab === 'admin'
                  ? 'border-blue-800 bg-blue-800 text-white'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <ThemeToggle
            theme={theme}
            onToggle={onToggleTheme}
            variant="icon"
            className="h-8 w-8"
          />
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[34px] items-center rounded-md px-1.5 font-sans font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            >
              Sign out
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequireAuth}
              className="paper-btn-ink inline-flex min-h-[34px] items-center rounded-lg px-3 font-hand text-[16px] font-bold leading-none"
            >
              Sign in
            </button>
          )}
        </div>
      </header>

      {/* Mobile Fixed Bottom Thumb-Zone Tab Bar (56px, total sticky height ~12% viewport) */}
      <nav
        aria-label="Mobile workspace tabs"
        className="paper-bottombar lg:hidden fixed bottom-0 left-0 right-0 z-40 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid h-14 grid-cols-5 items-stretch px-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const mobileLabel =
              item.id === 'library'
                ? 'Library'
                : item.id === 'studio'
                  ? 'Studio'
                  : item.id === 'history'
                    ? 'History'
                    : item.id === 'profile'
                      ? 'Channel'
                      : 'Plan';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={item.label}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[10px] leading-tight transition-colors whitespace-nowrap shrink-0 touch-manipulation ${
                  isActive
                    ? 'font-bold text-slate-950 dark:text-white'
                    : 'font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-7 rounded-full bg-[#dc2626] dark:bg-[#ff5a5f]"
                  />
                )}
                <Icon
                  className="h-[18px] w-[18px] shrink-0"
                  strokeWidth={isActive ? 2.25 : 1.75}
                  aria-hidden="true"
                />
                <span>{mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
