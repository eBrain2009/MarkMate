import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRO_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_PRICE_USD,
  canRunPaperCheck,
  consumePaperCheck,
  formatCostPerCheck,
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
    checksUsed: 4,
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

test('pro plan exposes $20/mo for 50 checks ($0.40/check)', () => {
  assert.equal(PRO_PLAN_PRICE_USD, 20);
  assert.equal(PRO_PLAN_MONTHLY_LIMIT, 50);
  assert.equal(formatCostPerCheck(20, 50), '$0.40');
});

test('getRemainingChecks and getUsagePercent compute accurate bounded figures', () => {
  const sub = makeBaseSub({ checksUsed: 12, checksLimit: 50 });
  assert.equal(getRemainingChecks(sub), 38);
  assert.equal(getUsagePercent(sub), 24);

  const over = makeBaseSub({ checksUsed: 55, checksLimit: 50 });
  assert.equal(getRemainingChecks(over), 0);
  assert.equal(getUsagePercent(over), 100);
});

test('canRunPaperCheck blocks when monthly 50-check cap is reached', () => {
  assert.equal(canRunPaperCheck(makeBaseSub({ checksUsed: 49 })).allowed, true);
  const blocked = canRunPaperCheck(makeBaseSub({ checksUsed: 50 }));
  assert.equal(blocked.allowed, false);
  assert.match(blocked.reason ?? '', /50\/50/);
});

test('consumePaperCheck increments checksUsed, updates status at cap, and prepends ledger', () => {
  const almostFull = makeBaseSub({ checksUsed: 49, checksLimit: 50 });
  const updated = consumePaperCheck(almostFull, makeEntry(50));
  assert.equal(updated.checksUsed, 50);
  assert.equal(updated.status, 'limit_reached');
  assert.equal(updated.ledger.length, 1);
  assert.throws(() => consumePaperCheck(updated, makeEntry(51)));
});

test('switchSubscriptionPlan toggles between $20 Pro (50 checks) and Free Preview (3 checks)', () => {
  const pro = makeBaseSub({ checksUsed: 4 });
  const free = switchSubscriptionPlan(pro, 'starter_free');
  assert.equal(free.checksLimit, 3);
  assert.equal(free.priceUsdMonthly, 0);
  assert.equal(free.status, 'limit_reached');

  const upgraded = switchSubscriptionPlan(free, 'pro_20');
  assert.equal(upgraded.checksLimit, 50);
  assert.equal(upgraded.priceUsdMonthly, 20);
  assert.equal(upgraded.status, 'active');
});
