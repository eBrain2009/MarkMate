import type {
  CheckLedgerEntry,
  SubscriptionPlanId,
  SubscriptionState,
} from '../types.ts';

export const PRO_PLAN_PRICE_USD = 20;
export const PRO_PLAN_MONTHLY_LIMIT = 50;
export const FREE_PREVIEW_LIMIT = 3;

export function getRemainingChecks(
  sub: Pick<SubscriptionState, 'checksLimit' | 'checksUsed'>
): number {
  return Math.max(0, sub.checksLimit - sub.checksUsed);
}

export function getUsagePercent(
  sub: Pick<SubscriptionState, 'checksLimit' | 'checksUsed'>
): number {
  if (sub.checksLimit <= 0) return 100;
  const raw = Math.round((sub.checksUsed / sub.checksLimit) * 100);
  return Math.min(100, Math.max(0, raw));
}

export function canRunPaperCheck(
  sub: Pick<SubscriptionState, 'checksLimit' | 'checksUsed'>
): { allowed: boolean; reason?: string } {
  if (sub.checksUsed >= sub.checksLimit) {
    return {
      allowed: false,
      reason: `Monthly limit reached (${sub.checksUsed}/${sub.checksLimit} past paper checks used). Upgrade or wait for your next billing cycle.`,
    };
  }
  return { allowed: true };
}

export function consumePaperCheck(
  sub: SubscriptionState,
  entry: CheckLedgerEntry
): SubscriptionState {
  const check = canRunPaperCheck(sub);
  if (!check.allowed) {
    throw new Error(check.reason ?? 'Monthly check quota exceeded.');
  }
  const nextUsed = sub.checksUsed + 1;
  return {
    ...sub,
    checksUsed: nextUsed,
    status: nextUsed >= sub.checksLimit ? 'limit_reached' : 'active',
    ledger: [entry, ...sub.ledger],
  };
}

export function formatCostPerCheck(priceUsd: number, limit: number): string {
  if (priceUsd <= 0 || limit <= 0) return '$0.00';
  return `$${(priceUsd / limit).toFixed(2)}`;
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

  const status =
    sub.checksUsed >= FREE_PREVIEW_LIMIT ? 'limit_reached' : 'active';
  return {
    ...sub,
    planId: 'starter_free',
    planName: 'Starter Preview',
    priceUsdMonthly: 0,
    checksLimit: FREE_PREVIEW_LIMIT,
    status,
  };
}
