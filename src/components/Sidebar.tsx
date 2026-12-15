import type { User } from 'firebase/auth';
import {
  BookOpen,
  CreditCard,
  FileUp,
  LogIn,
  LogOut,
  Mic,
  PenTool,
  PencilRuler,
  UserRound,
} from 'lucide-react';
import type { SubscriptionState } from '../types';
import { getRemainingChecks, getUsagePercent } from '../utils/quota';
import { MarkMateLogo } from './MarkMateLogo';

export type WorkspaceTab =
  | 'library'
  | 'solving'
  | 'studio'
  | 'speaking'
  | 'upload'
  | 'profile'
  | 'billing';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  subscription: SubscriptionState;
  user: User | null;
  onSignOut: () => void;
  onRequireAuth: () => void;
  onOpenMyChannel: () => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: WorkspaceTab;
  label: string;
  icon: typeof BookOpen;
}> = [
  { id: 'library', label: 'Shared Library', icon: BookOpen },
  { id: 'solving', label: 'Solving', icon: PencilRuler },
  { id: 'studio', label: 'Paper Studio', icon: PenTool },
  { id: 'speaking', label: 'Speaking Lab', icon: Mic },
  { id: 'upload', label: 'Upload PDF', icon: FileUp },
  { id: 'profile', label: 'My Channel', icon: UserRound },
  { id: 'billing', label: 'Plan & Usage', icon: CreditCard },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  subscription,
  user,
  onSignOut,
  onRequireAuth,
  onOpenMyChannel,
}: SidebarProps) {
  const remaining = getRemainingChecks(subscription);
  const usagePct = getUsagePercent(subscription);
  const isAtCap = remaining === 0;
  const userLabel =
    user?.displayName || user?.email?.split('@')[0] || 'Guest Preview';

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
        className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:justify-between border-r border-slate-200 bg-white"
      >
        <div className="px-5 py-6">
          <button
            type="button"
            onClick={() => onSelectTab('library')}
            className="text-left rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-800"
          >
            <MarkMateLogo size={28} wordmarkClassName="text-xl" />
          </button>

          <nav
            className="mt-8 flex flex-col gap-1.5"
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
                  className={`flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-800 ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Monthly Subscription Quota Meter & Account */}
        <div className="border-t border-slate-200 p-5 space-y-4">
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
              <span>Monthly checks</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {subscription.checksUsed} / {subscription.checksLimit}
              </span>
            </div>

            <div
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuenow={subscription.checksUsed}
              aria-valuemin={0}
              aria-valuemax={subscription.checksLimit}
              aria-label="Monthly past paper checks used"
            >
              <div
                className={`h-full transition-transform duration-200 ${
                  isAtCap ? 'bg-red-600' : 'bg-blue-800'
                }`}
                style={{ width: `${usagePct}%` }}
              />
            </div>

            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span
                className={
                  isAtCap ? 'font-medium text-red-700' : 'text-slate-500'
                }
              >
                {isAtCap ? 'Limit reached' : `${remaining} remaining`}
              </span>
              <button
                type="button"
                onClick={() => onSelectTab('billing')}
                className="font-medium text-blue-800 hover:underline whitespace-nowrap shrink-0"
              >
                {subscription.planId === 'pro_20'
                  ? 'Manage plan'
                  : 'Upgrade ($20/mo)'}
              </button>
            </div>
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
                  Read-only library preview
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

      {/* Mobile Compact Navigation Bar (<= 15% viewport height) */}
      <div className="lg:hidden border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSelectTab('library')}
            className="text-left rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
          >
            <MarkMateLogo size={24} wordmarkClassName="text-lg" />
          </button>
          <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap shrink-0">
            <span>
              {subscription.checksUsed}/{subscription.checksLimit} checks
            </span>
            <span aria-hidden="true">·</span>
            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                className="font-sans font-medium text-slate-700 hover:text-slate-900"
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={onRequireAuth}
                className="font-sans font-semibold text-blue-800 hover:underline"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
        <nav
          aria-label="Mobile workspace tabs"
          className="mt-2 grid grid-cols-7 gap-0.5"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            const mobileLabel =
              item.id === 'library'
                ? 'Library'
                : item.id === 'solving'
                  ? 'Solving'
                  : item.id === 'studio'
                    ? 'Studio'
                    : item.id === 'speaking'
                      ? 'Speak'
                      : item.id === 'upload'
                        ? 'Upload'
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
                className={`px-0.5 py-1.5 text-[10.5px] font-medium rounded-md text-center transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {mobileLabel}
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
}
