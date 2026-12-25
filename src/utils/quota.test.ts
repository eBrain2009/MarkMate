import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COST_PER_CREDIT_USD,
  COST_PER_PAGE_USD,
  CREDITS_PER_PAGE,
  FREE_PLAN_MONTHLY_LIMIT,
  FREE_PLAN_PRICE_USD,
  PRO_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_PRICE_USD,
  canRunPaperCheck,
  computeOneMonthBillingCycle,
  consumePaperCheck,
  formatCostPerCheck,
  formatCreditsLabel,
  formatCycleExpiryDate,
  formatUsd,
  getCreditsForPages,
  getDaysUntilExpiry,
  getPageCostUsd,
  getRemainingChecks,
  getUsagePercent,
  isBillingCycleExpired,
  normalizeSubscriptionState,
  switchSubscriptionPlan,
} from './quota.ts';
import type { CheckLedgerEntry, SubscriptionState } from '../types.ts';

function makeBaseSub(overrides: Partial<SubscriptionState> = {}): SubscriptionState {
  return {
    planId: 'pro_20',
    planName: 'MarkMate Pro',
    priceUsdMonthly: PRO_PLAN_PRICE_USD,
    checksLimit: PRO_PLAN_MONTHLY_LIMIT,
    checksUsed: 40,
    billingCycleStart: '2026-12-24T12:00:00.000Z',
    billingCycleEnd: '2027-01-24T12:00:00.000Z',
    status: 'active',
    ledger: [],
    ...overrides,
  };
}

function makeEntry(n: number): CheckLedgerEntry {
  return {
    id: `chk-${n}`,
    paperId: 'paper-1',
    paperTitle: 'Pure Mathematics 3',
    board: 'Cambridge CAIE',
    paperCode: '9709/32',
    pageNumber: 1,
    checkedAt: '2026-12-24T12:00:00.000Z',
    scoreAwarded: 7,
    scoreTotal: 9,
    sourcesCount: 2,
  };
}

test('plan constants expose Free Tier (150 credits/mo) and Pro ($20/mo for 1,000 credits, 1 credit = 1 page)', () => {
  assert.equal(CREDITS_PER_PAGE, 1);
  assert.equal(COST_PER_PAGE_USD, 0.02);
  assert.equal(COST_PER_CREDIT_USD, 0.02);
  assert.equal(FREE_PLAN_PRICE_USD, 0);
  assert.equal(FREE_PLAN_MONTHLY_LIMIT, 150);
  assert.equal(PRO_PLAN_PRICE_USD, 20);
  assert.equal(PRO_PLAN_MONTHLY_LIMIT, 1000);
  assert.equal(formatCostPerCheck(PRO_PLAN_PRICE_USD, PRO_PLAN_MONTHLY_LIMIT), '$0.02');
  assert.equal(formatCostPerCheck(FREE_PLAN_PRICE_USD, FREE_PLAN_MONTHLY_LIMIT), 'Free');
  assert.equal(getCreditsForPages(12), 12);
  assert.equal(formatCreditsLabel(1), '1 credit');
  assert.equal(formatCreditsLabel(150), '150 credits');
  assert.equal(getPageCostUsd(28), 0.56);
  assert.equal(formatUsd(getPageCostUsd(28)), '$0.56');
});

test('computeOneMonthBillingCycle adds exactly 1 UTC month with month-end clamping', () => {
  const regular = computeOneMonthBillingCycle(new Date('2026-12-24T14:30:00.000Z'));
  assert.equal(regular.start, '2026-12-24T14:30:00.000Z');
  assert.equal(regular.end, '2027-01-24T14:30:00.000Z');

  const jan31NonLeap = computeOneMonthBillingCycle(new Date('2027-01-31T08:00:00.000Z'));
  assert.equal(jan31NonLeap.end, '2027-02-28T08:00:00.000Z');

  const jan31Leap = computeOneMonthBillingCycle(new Date('2028-01-31T08:00:00.000Z'));
  assert.equal(jan31Leap.end, '2028-02-29T08:00:00.000Z');

  const decYearRoll = computeOneMonthBillingCycle(new Date('2026-12-31T23:59:59.000Z'));
  assert.equal(decYearRoll.end, '2027-01-31T23:59:59.000Z');
});

test('isBillingCycleExpired, formatCycleExpiryDate, and getDaysUntilExpiry work accurately', () => {
  const end = '2027-01-24T12:00:00.000Z';
  assert.equal(isBillingCycleExpired(end, new Date('2027-01-24T11:59:59.000Z')), false);
  assert.equal(isBillingCycleExpired(end, new Date('2027-01-24T12:00:00.000Z')), true);
  assert.equal(isBillingCycleExpired(end, new Date('2027-01-25T00:00:00.000Z')), true);
  assert.equal(formatCycleExpiryDate(end), 'Jan 24, 2027');
  assert.equal(getDaysUntilExpiry(end, new Date('2027-01-20T12:00:00.000Z')), 4);
  assert.equal(getDaysUntilExpiry(end, new Date('2027-01-25T12:00:00.000Z')), 0);
});

test('normalizeSubscriptionState upgrades legacy 0-credit free docs and resets expired cycles', () => {
  const legacyFree = makeBaseSub({
    planId: 'starter_free',
    planName: 'Starter Free',
    priceUsdMonthly: 0,
    checksLimit: 0,
    checksUsed: 0,
  });
  const normalizedLegacy = normalizeSubscriptionState(
    legacyFree,
    new Date('2026-12-25T00:00:00.000Z')
  );
  assert.equal(normalizedLegacy.planName, 'Free Tier');
  assert.equal(normalizedLegacy.checksLimit, 150);

  const expiredPro = makeBaseSub({
    checksUsed: 980,
    status: 'active',
    billingCycleEnd: '2026-12-20T00:00:00.000Z',
  });
  const resetPro = normalizeSubscriptionState(
    expiredPro,
    new Date('2026-12-24T12:00:00.000Z')
  );
  assert.equal(resetPro.checksUsed, 0);
  assert.equal(resetPro.billingCycleStart, '2026-12-24T12:00:00.000Z');
  assert.equal(resetPro.billingCycleEnd, '2027-01-24T12:00:00.000Z');
  assert.equal(resetPro.status, 'active');
});

test('getRemainingChecks and getUsagePercent compute accurate bounded figures', () => {
  const sub = makeBaseSub({ checksUsed: 250, checksLimit: 1000 });
  assert.equal(getRemainingChecks(sub), 750);
  assert.equal(getUsagePercent(sub), 25);

  const over = makeBaseSub({ checksUsed: 1050, checksLimit: 1000 });
  assert.equal(getRemainingChecks(over), 0);
  assert.equal(getUsagePercent(over), 100);

  const free = makeBaseSub({ planId: 'starter_free', checksUsed: 30, checksLimit: 150 });
  assert.equal(getRemainingChecks(free), 120);
  assert.equal(getUsagePercent(free), 20);
});

test('both Free Tier (150) and Pro (1,000) enforce 1 credit = 1 page', () => {
  const freeSub = makeBaseSub({
    planId: 'starter_free',
    planName: 'Free Tier',
    priceUsdMonthly: 0,
    checksLimit: 150,
    checksUsed: 145,
  });

  const okFree = canRunPaperCheck(freeSub, { pageCount: 5 });
  assert.equal(okFree.allowed, true);
  assert.equal(okFree.creditsRequired, 5);
  assert.equal(okFree.costUsd, 0);

  const overFree = canRunPaperCheck(freeSub, { pageCount: 6 });
  assert.equal(overFree.allowed, false);
  assert.match(overFree.reason ?? '', /6 credits/);
  assert.match(overFree.reason ?? '', /Upgrade to MarkMate Pro/i);

  const almostEmptyPro = makeBaseSub({ checksUsed: 995, checksLimit: 1000 });
  assert.equal(canRunPaperCheck(almostEmptyPro, { pageCount: 5 }).allowed, true);
  const tooManyPro = canRunPaperCheck(almostEmptyPro, { pageCount: 6 });
  assert.equal(tooManyPro.allowed, false);
  assert.match(tooManyPro.reason ?? '', /6 credits/);
});

test('canRunPaperCheck treats expired cycle as refreshed credit balance', () => {
  const exhausted = makeBaseSub({
    planId: 'starter_free',
    checksLimit: 150,
    checksUsed: 150,
    billingCycleEnd: '2026-12-20T00:00:00.000Z',
  });
  const check = canRunPaperCheck(exhausted, {
    pageCount: 10,
    now: new Date('2026-12-24T12:00:00.000Z'),
  });
  assert.equal(check.allowed, true);
  assert.equal(check.creditsRequired, 10);
});

test('consumePaperCheck deducts exact page credits (1 credit = 1 page)', () => {
  const almostFull = makeBaseSub({ checksUsed: 990, checksLimit: 1000 });
  const updated = consumePaperCheck(
    almostFull,
    makeEntry(1),
    10,
    new Date('2026-12-24T13:00:00.000Z')
  );
  assert.equal(updated.checksUsed, 1000);
  assert.equal(updated.status, 'limit_reached');
  assert.equal(updated.ledger.length, 1);
  assert.throws(() =>
    consumePaperCheck(updated, makeEntry(2), 1, new Date('2026-12-24T13:00:00.000Z'))
  );
});

test('switchSubscriptionPlan resets credits and starts a fresh 1-month window', () => {
  const now = new Date('2026-12-24T15:00:00.000Z');
  const pro = makeBaseSub({ checksUsed: 400 });
  const free = switchSubscriptionPlan(pro, 'starter_free', now);
  assert.equal(free.planName, 'Free Tier');
  assert.equal(free.checksLimit, 150);
  assert.equal(free.checksUsed, 0);
  assert.equal(free.priceUsdMonthly, 0);
  assert.equal(free.billingCycleStart, '2026-12-24T15:00:00.000Z');
  assert.equal(free.billingCycleEnd, '2027-01-24T15:00:00.000Z');
  assert.equal(free.status, 'active');

  const upgraded = switchSubscriptionPlan(free, 'pro_20', now);
  assert.equal(upgraded.planName, 'MarkMate Pro');
  assert.equal(upgraded.checksLimit, 1000);
  assert.equal(upgraded.checksUsed, 0);
  assert.equal(upgraded.priceUsdMonthly, 20);
  assert.equal(upgraded.billingCycleStart, '2026-12-24T15:00:00.000Z');
  assert.equal(upgraded.billingCycleEnd, '2027-01-24T15:00:00.000Z');
  assert.equal(upgraded.status, 'active');
});
