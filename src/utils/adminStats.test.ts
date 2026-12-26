import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ADMIN_EMAILS,
  buildAdminOverviewFromRows,
  buildReferralShareUrl,
  formatReferralsCsv,
  isAdminEmail,
  parseAdminEmails,
  type AdminProfileDbRow,
} from './adminStats.ts';

test('parseAdminEmails falls back to default allowlist when empty or invalid', () => {
  assert.deepEqual(parseAdminEmails(undefined), [...DEFAULT_ADMIN_EMAILS]);
  assert.deepEqual(parseAdminEmails('   '), [...DEFAULT_ADMIN_EMAILS]);
  assert.deepEqual(parseAdminEmails('not-an-email, also-invalid'), [...DEFAULT_ADMIN_EMAILS]);
});

test('parseAdminEmails parses, lowercases, and deduplicates comma-separated emails', () => {
  assert.deepEqual(
    parseAdminEmails(' Owner@MarkMate.dev , ops@markmate.dev, owner@markmate.dev '),
    ['owner@markmate.dev', 'ops@markmate.dev']
  );
});

test('isAdminEmail enforces case-insensitive exact allowlist matching', () => {
  assert.equal(isAdminEmail('DRNADIRAKHANBDS@GMAIL.COM'), true);
  assert.equal(isAdminEmail('student@example.com'), false);
  assert.equal(isAdminEmail(null), false);
  assert.equal(isAdminEmail('ops@markmate.dev', 'ops@markmate.dev,admin@markmate.dev'), true);
  assert.equal(isAdminEmail('drnadirakhanbds@gmail.com', 'ops@markmate.dev'), false);
});

test('buildReferralShareUrl sanitizes slugs and strips trailing slash from base URL', () => {
  assert.equal(
    buildReferralShareUrl(' Physics With Ali! ', 'https://markmate.dev/'),
    'https://markmate.dev/?ref=physicswithali'
  );
  assert.equal(
    buildReferralShareUrl('!!!', 'https://markmate.dev/'),
    'https://markmate.dev/'
  );
  assert.equal(
    buildReferralShareUrl('Physics_Ali-01', 'https://markmate.dev/'),
    'https://markmate.dev/?ref=physics_ali-01'
  );
  assert.equal(buildReferralShareUrl(''), 'https://markmate.dev/');
});

test('buildAdminOverviewFromRows aggregates MRR, conversion, referrals, 14-day buckets, and recent slice', () => {
  const now = new Date('2026-12-26T12:00:00.000Z');
  const profiles: AdminProfileDbRow[] = [
    {
      uid: 'u1',
      email: 'a@example.com',
      display_name: 'Alice',
      plan_id: 'pro_20',
      subscription_status: 'active',
      checks_limit: 500,
      checks_used: 45,
      referred_by: 'ali_physics',
      created_at: '2026-12-26T08:00:00.000Z',
      updated_at: '2026-12-26T08:00:00.000Z',
    },
    {
      uid: 'u2',
      email: 'b@example.com',
      display_name: 'Bob',
      plan_id: 'starter_free',
      subscription_status: 'active',
      checks_limit: 15,
      checks_used: 10,
      referred_by: 'ALI_PHYSICS',
      created_at: '2026-12-26T09:00:00.000Z',
      updated_at: '2026-12-26T09:00:00.000Z',
    },
    {
      uid: 'u3',
      email: 'c@example.com',
      display_name: 'Cara',
      plan_id: 'pro_20',
      subscription_status: 'limit_reached',
      checks_limit: 500,
      checks_used: 500,
      referred_by: null,
      created_at: '2026-12-20T10:00:00.000Z',
      updated_at: '2026-12-20T10:00:00.000Z',
    },
    {
      uid: 'u4',
      email: 'd@example.com',
      display_name: 'Dan',
      plan_id: 'pro_20',
      subscription_status: 'canceled',
      checks_limit: 15,
      checks_used: 5,
      referred_by: 'bio_creator',
      created_at: '2026-11-01T10:00:00.000Z',
      updated_at: '2026-11-01T10:00:00.000Z',
    },
  ];

  const overview = buildAdminOverviewFromRows({
    profiles,
    totalPagesChecked: 560,
    checksLast30Days: 120,
    totalPapers: 32,
    referralColumnReady: true,
    source: 'cloudflare-d1',
    now,
  });

  assert.equal(overview.summary.totalUsers, 4);
  assert.equal(overview.summary.referredUsers, 3);
  assert.equal(overview.summary.activeProUsers, 2);
  assert.equal(overview.summary.freeUsers, 2);
  assert.equal(overview.summary.estimatedMrrUsd, 40);
  assert.equal(overview.summary.conversionPct, 50);
  assert.equal(overview.summary.totalCreditsUsed, 560);
  assert.equal(overview.summary.totalPagesChecked, 560);
  assert.equal(overview.summary.checksLast30Days, 120);
  assert.equal(overview.summary.totalPapers, 32);

  // Sorted by activeProUsers desc, then totalSignups desc, then creatorRef asc
  assert.equal(overview.referrals[0].creatorRef, 'ali_physics');
  assert.equal(overview.referrals[0].totalSignups, 2);
  assert.equal(overview.referrals[0].activeProUsers, 1);
  assert.equal(overview.referrals[0].conversionPct, 50);
  assert.equal(overview.referrals[0].estimatedMrrUsd, 20);
  assert.equal(overview.referrals[1].creatorRef, 'organic');
  assert.equal(overview.referrals[1].isOrganic, true);
  assert.equal(overview.referrals[2].creatorRef, 'bio_creator');
  assert.equal(overview.referrals[2].activeProUsers, 0);

  assert.equal(overview.dailySignups.length, 14);
  const todayBucket = overview.dailySignups[13];
  assert.equal(todayBucket.date, '2026-12-26');
  assert.equal(todayBucket.signups, 2);
  assert.equal(todayBucket.referredSignups, 2);

  // Recent signups sorted newest first
  assert.equal(overview.recentSignups[0].uid, 'u2');
  assert.equal(overview.recentSignups[3].uid, 'u4');
});

test('buildAdminOverviewFromRows caps recentSignups at 25 users', () => {
  const many: AdminProfileDbRow[] = Array.from({ length: 32 }, (_, idx) => ({
    uid: `u${idx}`,
    email: `u${idx}@example.com`,
    display_name: `User ${idx}`,
    plan_id: 'starter_free',
    subscription_status: 'active',
    checks_limit: 15,
    checks_used: 0,
    created_at: new Date(Date.UTC(2026, 11, 1, idx)).toISOString(),
    updated_at: new Date(Date.UTC(2026, 11, 1, idx)).toISOString(),
  }));

  const overview = buildAdminOverviewFromRows({
    profiles: many,
    totalPagesChecked: 0,
    checksLast30Days: 0,
    totalPapers: 0,
    referralColumnReady: false,
    source: 'cloudflare-d1',
  });
  assert.equal(overview.recentSignups.length, 25);
  assert.equal(overview.referralColumnReady, false);
});

test('formatReferralsCsv escapes spreadsheet formula prefixes and commas', () => {
  const csv = formatReferralsCsv([
    {
      creatorRef: '=HYPERLINK("https://evil.example")',
      isOrganic: false,
      totalSignups: 3,
      activeProUsers: 1,
      conversionPct: 33.3,
      estimatedMrrUsd: 20,
      totalCreditsUsed: 42,
    },
    {
      creatorRef: '+SUM(A1:A2)',
      isOrganic: false,
      totalSignups: 1,
      activeProUsers: 0,
      conversionPct: 0,
      estimatedMrrUsd: 0,
      totalCreditsUsed: 5,
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(
    lines[0],
    'creator_ref,total_signups,active_pro_users,conversion_pct,estimated_mrr_usd,total_credits_used'
  );
  assert.ok(lines[1].startsWith('"\'=HYPERLINK(""https://evil.example"")"'));
  assert.ok(lines[2].startsWith("'+SUM(A1:A2)"));
});
