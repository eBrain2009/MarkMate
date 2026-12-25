import type {
  CheckLedgerEntry,
  SubscriptionPlanId,
  SubscriptionState,
} from '../types.ts';

export const COST_PER_PAGE_USD = 0.02;
export const COST_PER_CREDIT_USD = 0.02;
export const CREDITS_PER_PAGE = 1;

export const FREE_PLAN_PRICE_USD = 0;
export const FREE_PLAN_MONTHLY_LIMIT = 150; // 150 credits/month (1 credit = 1 page), expires in 1 month

export const PRO_PLAN_PRICE_USD = 20;
export const PRO_PLAN_MONTHLY_LIMIT = 1000; // $20/month for 1,000 credits (1 credit = 1 page, $0.02/credit)

export function isPaidPlan(
  sub: Pick<SubscriptionState, 'planId'>
): boolean {
  return sub.planId === 'pro_20';
}

export function getPlanDefaultLimit(planId: SubscriptionPlanId): number {
  return planId === 'pro_20' ? PRO_PLAN_MONTHLY_LIMIT : FREE_PLAN_MONTHLY_LIMIT;
}

export function getPlanDisplayName(planId: SubscriptionPlanId): string {
  return planId === 'pro_20' ? 'MarkMate Pro' : 'Free Tier';
}

/**
 * Adds exactly one calendar month in UTC, clamping the day of month when the
 * target month has fewer days (e.g., Jan 31 -> Feb 28, or Feb 29 on leap years).
 */
export function computeOneMonthBillingCycle(startDate: Date = new Date()): {
  start: string;
  end: string;
} {
  const start = new Date(startDate.getTime());
  const targetYear = start.getUTCFullYear();
  const targetMonthIndex = start.getUTCMonth() + 1;
  const endYear = targetYear + Math.floor(targetMonthIndex / 12);
  const endMonth = targetMonthIndex % 12;

  const daysInEndMonth = new Date(Date.UTC(endYear, endMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(start.getUTCDate(), daysInEndMonth);

  const end = new Date(
    Date.UTC(
      endYear,
      endMonth,
      clampedDay,
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds(),
      start.getUTCMilliseconds()
    )
  );

  return {
    start: start.toISOString(),
    end: end.toISOString(),
  };
}

export function isBillingCycleExpired(
  billingCycleEnd: string | undefined,
  now: Date = new Date()
): boolean {
  if (!billingCycleEnd) return false;
  const endMs = Date.parse(billingCycleEnd);
  if (!Number.isFinite(endMs)) return false;
  return now.getTime() >= endMs;
}

export function formatCycleExpiryDate(isoDate: string | undefined): string {
  if (!isoDate) return '—';
  const parsed = new Date(isoDate);
  if (!Number.isFinite(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function getDaysUntilExpiry(
  billingCycleEnd: string | undefined,
  now: Date = new Date()
): number {
  if (!billingCycleEnd) return 0;
  const endMs = Date.parse(billingCycleEnd);
  if (!Number.isFinite(endMs)) return 0;
  const diffMs = endMs - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

/**
 * Normalizes legacy plan names/limits (e.g. old 0-credit free docs) and resets
 * displayed credit usage if the 1-month billing window has already expired.
 */
export function normalizeSubscriptionState(
  sub: SubscriptionState,
  now: Date = new Date()
): SubscriptionState {
  const isPro = isPaidPlan(sub);
  const planId: SubscriptionPlanId = isPro ? 'pro_20' : 'starter_free';
  const planName = getPlanDisplayName(planId);
  const priceUsdMonthly = isPro ? PRO_PLAN_PRICE_USD : FREE_PLAN_PRICE_USD;
  const normalizedLimit =
    sub.checksLimit === PRO_PLAN_MONTHLY_LIMIT ||
    sub.checksLimit === FREE_PLAN_MONTHLY_LIMIT
      ? sub.checksLimit
      : getPlanDefaultLimit(planId);

  const expired = isBillingCycleExpired(sub.billingCycleEnd, now);
  if (expired) {
    const freshCycle = computeOneMonthBillingCycle(now);
    return {
      ...sub,
      planId,
      planName,
      priceUsdMonthly,
      checksLimit: normalizedLimit,
      checksUsed: 0,
      billingCycleStart: freshCycle.start,
      billingCycleEnd: freshCycle.end,
      status: 'active',
    };
  }

  const safeUsed = Math.max(0, Math.round(sub.checksUsed));
  return {
    ...sub,
    planId,
    planName,
    priceUsdMonthly,
    checksLimit: normalizedLimit,
    checksUsed: safeUsed,
    status: safeUsed >= normalizedLimit ? 'limit_reached' : 'active',
  };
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

export function getCreditsForPages(pageCount: number): number {
  const safePages = Math.max(0, Math.round(pageCount));
  return safePages * CREDITS_PER_PAGE;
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
  if (priceUsd <= 0 || limit <= 0) return 'Free';
  return `$${(priceUsd / limit).toFixed(2)}`;
}

export function formatCreditsLabel(credits: number): string {
  const safe = Math.max(0, Math.round(credits));
  return `${safe.toLocaleString()} ${safe === 1 ? 'credit' : 'credits'}`;
}

export function canRunPaperCheck(
  sub: Pick<
    SubscriptionState,
    'planId' | 'checksLimit' | 'checksUsed' | 'billingCycleEnd'
  >,
  options?: { pageCount?: number; now?: Date }
): {
  allowed: boolean;
  reason?: string;
  costUsd: number;
  creditsRequired: number;
  pageCount: number;
} {
  const pageCount = Math.max(1, Math.round(options?.pageCount ?? 1));
  const creditsRequired = getCreditsForPages(pageCount);
  const costUsd = isPaidPlan(sub) ? getPageCostUsd(pageCount) : 0;
  const expired = isBillingCycleExpired(sub.billingCycleEnd, options?.now);
  const effectiveUsed = expired ? 0 : Math.max(0, Math.round(sub.checksUsed));
  const remaining = Math.max(0, sub.checksLimit - effectiveUsed);

  if (remaining < creditsRequired) {
    const expiryHint = sub.billingCycleEnd
      ? ` Credits reset on ${formatCycleExpiryDate(sub.billingCycleEnd)}.`
      : '';
    const upgradeHint = isPaidPlan(sub)
      ? ''
      : ' Upgrade to MarkMate Pro ($20/month for 1,000 credits) for more pages.';
    return {
      allowed: false,
      costUsd,
      creditsRequired,
      pageCount,
      reason: `Insufficient credits: ${pageCount} ${pageCount === 1 ? 'page needs' : 'pages need'} ${formatCreditsLabel(creditsRequired)} (1 credit = 1 page), and you have ${remaining.toLocaleString()} remaining.${upgradeHint}${expiryHint}`,
    };
  }

  return { allowed: true, costUsd, creditsRequired, pageCount };
}

export function consumePaperCheck(
  sub: SubscriptionState,
  entry: CheckLedgerEntry,
  pageCount: number = 1,
  now: Date = new Date()
): SubscriptionState {
  const safePages = Math.max(1, Math.round(pageCount));
  const normalized = normalizeSubscriptionState(sub, now);
  const check = canRunPaperCheck(normalized, { pageCount: safePages, now });
  if (!check.allowed) {
    throw new Error(check.reason ?? 'Monthly credit balance exceeded.');
  }
  const nextUsed = normalized.checksUsed + check.creditsRequired;
  return {
    ...normalized,
    checksUsed: nextUsed,
    status: nextUsed >= normalized.checksLimit ? 'limit_reached' : 'active',
    ledger: [entry, ...normalized.ledger],
  };
}

export function switchSubscriptionPlan(
  sub: SubscriptionState,
  targetPlan: SubscriptionPlanId,
  now: Date = new Date()
): SubscriptionState {
  const cycle = computeOneMonthBillingCycle(now);
  if (targetPlan === 'pro_20') {
    return {
      ...sub,
      planId: 'pro_20',
      planName: 'MarkMate Pro',
      priceUsdMonthly: PRO_PLAN_PRICE_USD,
      checksLimit: PRO_PLAN_MONTHLY_LIMIT,
      checksUsed: 0,
      billingCycleStart: cycle.start,
      billingCycleEnd: cycle.end,
      status: 'active',
    };
  }

  return {
    ...sub,
    planId: 'starter_free',
    planName: 'Free Tier',
    priceUsdMonthly: FREE_PLAN_PRICE_USD,
    checksLimit: FREE_PLAN_MONTHLY_LIMIT,
    checksUsed: 0,
    billingCycleStart: cycle.start,
    billingCycleEnd: cycle.end,
    status: 'active',
  };
}
