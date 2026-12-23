import type {
  CheckLedgerEntry,
  SubscriptionPlanId,
  SubscriptionState,
} from '../types.ts';

export const COST_PER_PAGE_USD = 0.02;
export const PRO_PLAN_PRICE_USD = 20;
export const PRO_PLAN_MONTHLY_LIMIT = 1000; // $20.00 / $0.02 per page
export const FREE_PREVIEW_LIMIT = 0; // Preview mode is free for all users; Stable requires paid credits

export function isPaidPlan(
  sub: Pick<SubscriptionState, 'planId'>
): boolean {
  return sub.planId === 'pro_20';
}

export function getRemainingChecks(
  sub: Pick<SubscriptionState, 'checksLimit' | 'checksUsed'>
): number {
  return Math.max(0, sub.checksLimit - sub.checksUsed);
}

export function getUsagePercent(
  sub: Pick<SubscriptionState, 'checksLimit' | 'checksUsed'>
): number {
  if (sub.checksLimit <= 0) return 0;
  const raw = Math.round((sub.checksUsed / sub.checksLimit) * 100);
  return Math.min(100, Math.max(0, raw));
}

export function getPageCostUsd(pageCount: number): number {
  const safePages = Math.max(0, Math.round(pageCount));
  return Math.round(safePages * COST_PER_PAGE_USD * 100) / 100;
}

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return `$${safe.toFixed(2)}`;
}

export function formatCostPerPage(costUsd: number = COST_PER_PAGE_USD): string {
  return formatUsd(costUsd);
}

export function formatCostPerCheck(priceUsd: number, limit: number): string {
  if (priceUsd <= 0 || limit <= 0) return '$0.00';
  return `$${(priceUsd / limit).toFixed(2)}`;
}

export function canRunPaperCheck(
  sub: Pick<SubscriptionState, 'planId' | 'checksLimit' | 'checksUsed'>,
  options?: { mode?: 'preview' | 'full'; pageCount?: number }
): { allowed: boolean; reason?: string; costUsd: number; pageCount: number } {
  const mode = options?.mode ?? 'full';
  const pageCount = Math.max(1, Math.round(options?.pageCount ?? 1));

  // Preview mode is free for all users and consumes zero credits.
  if (mode === 'preview') {
    return { allowed: true, costUsd: 0, pageCount };
  }

  const costUsd = getPageCostUsd(pageCount);

  if (!isPaidPlan(sub)) {
    return {
      allowed: false,
      costUsd,
      pageCount,
      reason: `Only paid users can use Stable mode (${formatUsd(COST_PER_PAGE_USD)}/page). Upgrade to MarkMate Pro or switch to Preview (free for all users).`,
    };
  }

  const remaining = getRemainingChecks(sub);
  if (remaining < pageCount) {
    return {
      allowed: false,
      costUsd,
      pageCount,
      reason: `Insufficient Stable credit: ${pageCount} ${pageCount === 1 ? 'page needs' : 'pages need'} ${formatUsd(costUsd)} (${pageCount} credits), and you have ${formatUsd(getPageCostUsd(remaining))} (${remaining} left). Switch to Preview (free) or wait for renewal.`,
    };
  }

  return { allowed: true, costUsd, pageCount };
}

export function consumePaperCheck(
  sub: SubscriptionState,
  entry: CheckLedgerEntry,
  pageCount: number = 1
): SubscriptionState {
  const safePages = Math.max(1, Math.round(pageCount));
  const check = canRunPaperCheck(sub, { mode: 'full', pageCount: safePages });
  if (!check.allowed) {
    throw new Error(check.reason ?? 'Stable credit balance exceeded.');
  }
  const nextUsed = sub.checksUsed + safePages;
  return {
    ...sub,
    checksUsed: nextUsed,
    status: nextUsed >= sub.checksLimit ? 'limit_reached' : 'active',
    ledger: [entry, ...sub.ledger],
  };
}

export function switchSubscriptionPlan(
  sub: SubscriptionState,
  targetPlan: SubscriptionPlanId
): SubscriptionState {
  if (targetPlan === 'pro_20') {
    const status =
      sub.checksUsed >= PRO_PLAN_MONTHLY_LIMIT ? 'limit_reached' : 'active';
    return {
      ...sub,
      planId: 'pro_20',
      planName: 'MarkMate Pro',
      priceUsdMonthly: PRO_PLAN_PRICE_USD,
      checksLimit: PRO_PLAN_MONTHLY_LIMIT,
      status,
    };
  }

  return {
    ...sub,
    planId: 'starter_free',
    planName: 'Starter Free',
    priceUsdMonthly: 0,
    checksLimit: FREE_PREVIEW_LIMIT,
    status: 'active',
  };
}
