import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COST_PER_PAGE_USD,
  FREE_PREVIEW_LIMIT,
  PRO_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_PRICE_USD,
  canRunPaperCheck,
  consumePaperCheck,
  formatCostPerCheck,
  formatUsd,
  getPageCostUsd,
  getRemainingChecks,
  getUsagePercent,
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
    billingCycleStart: '2026-12-01T00:00:00.000Z',
    billingCycleEnd: '2027-01-01T00:00:00.000Z',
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
    checkedAt: '2026-12-02T07:00:00.000Z',
    scoreAwarded: 7,
    scoreTotal: 9,
    sourcesCount: 2,
  };
}

test('pro plan exposes $20/mo for 1,000 pages at $0.02/page', () => {
  assert.equal(COST_PER_PAGE_USD, 0.02);
  assert.equal(PRO_PLAN_PRICE_USD, 20);
  assert.equal(PRO_PLAN_MONTHLY_LIMIT, 1000);
  assert.equal(FREE_PREVIEW_LIMIT, 0);
  assert.equal(formatCostPerCheck(PRO_PLAN_PRICE_USD, PRO_PLAN_MONTHLY_LIMIT), '$0.02');
  assert.equal(getPageCostUsd(28), 0.56);
  assert.equal(formatUsd(getPageCostUsd(28)), '$0.56');
});

test('getRemainingChecks and getUsagePercent compute accurate bounded figures', () => {
  const sub = makeBaseSub({ checksUsed: 250, checksLimit: 1000 });
  assert.equal(getRemainingChecks(sub), 750);
  assert.equal(getUsagePercent(sub), 25);

  const over = makeBaseSub({ checksUsed: 1050, checksLimit: 1000 });
  assert.equal(getRemainingChecks(over), 0);
  assert.equal(getUsagePercent(over), 100);

  const free = makeBaseSub({ planId: 'starter_free', checksUsed: 0, checksLimit: 0 });
  assert.equal(getRemainingChecks(free), 0);
  assert.equal(getUsagePercent(free), 0);
});

test('Preview mode is free for all users and Stable mode requires a paid plan and credits', () => {
  const freeSub = makeBaseSub({
    planId: 'starter_free',
    planName: 'Starter Free',
    priceUsdMonthly: 0,
    checksLimit: 0,
    checksUsed: 0,
  });

  const previewFree = canRunPaperCheck(freeSub, { mode: 'preview', pageCount: 28 });
  assert.equal(previewFree.allowed, true);
  assert.equal(previewFree.costUsd, 0);

  const stableFree = canRunPaperCheck(freeSub, { mode: 'full', pageCount: 1 });
  assert.equal(stableFree.allowed, false);
  assert.match(stableFree.reason ?? '', /Only paid users/i);

  const almostEmptyPro = makeBaseSub({ checksUsed: 995, checksLimit: 1000 });
  assert.equal(canRunPaperCheck(almostEmptyPro, { mode: 'full', pageCount: 5 }).allowed, true);
  const tooMany = canRunPaperCheck(almostEmptyPro, { mode: 'full', pageCount: 6 });
  assert.equal(tooMany.allowed, false);
  assert.match(tooMany.reason ?? '', /\$0\.12/);
});

test('consumePaperCheck deducts exact page count at $0.02/page', () => {
  const almostFull = makeBaseSub({ checksUsed: 990, checksLimit: 1000 });
  const updated = consumePaperCheck(almostFull, makeEntry(1), 10);
  assert.equal(updated.checksUsed, 1000);
  assert.equal(updated.status, 'limit_reached');
  assert.equal(updated.ledger.length, 1);
  assert.throws(() => consumePaperCheck(updated, makeEntry(2), 1));
});

test('switchSubscriptionPlan toggles between $20 Pro (1,000 pages) and Starter Free (0 Stable credits)', () => {
  const pro = makeBaseSub({ checksUsed: 40 });
  const free = switchSubscriptionPlan(pro, 'starter_free');
  assert.equal(free.checksLimit, 0);
  assert.equal(free.priceUsdMonthly, 0);
  assert.equal(free.status, 'active');

  const upgraded = switchSubscriptionPlan(free, 'pro_20');
  assert.equal(upgraded.checksLimit, 1000);
  assert.equal(upgraded.priceUsdMonthly, 20);
  assert.equal(upgraded.status, 'active');
});
