import { PRO_PLAN_PRICE_USD } from './quota.ts';
import { sanitizeReferralSlug } from './referral.ts';

export const DEFAULT_ADMIN_EMAILS: ReadonlyArray<string> = [
  'drnadirakhanbds@gmail.com',
];

export interface AdminProfileDbRow {
  uid: string;
  email: string;
  display_name: string;
  plan_id: string;
  subscription_status: string;
  checks_limit: number;
  checks_used: number;
  referred_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminReferralRow {
  creatorRef: string;
  isOrganic: boolean;
  totalSignups: number;
  activeProUsers: number;
  conversionPct: number;
  estimatedMrrUsd: number;
  totalCreditsUsed: number;
}

export interface AdminRecentUserRow {
  uid: string;
  displayName: string;
  email: string;
  planId: 'pro_20' | 'starter_free';
  status: string;
  referredBy: string;
  checksUsed: number;
  checksLimit: number;
  createdAt: string;
}

export interface AdminDailySignupPoint {
  date: string; // YYYY-MM-DD
  label: string;
  signups: number;
  referredSignups: number;
}

export interface AdminOverviewData {
  generatedAt: string;
  source: 'cloudflare-d1' | 'express-local';
  referralColumnReady: boolean;
  summary: {
    totalUsers: number;
    referredUsers: number;
    activeProUsers: number;
    freeUsers: number;
    estimatedMrrUsd: number;
    conversionPct: number;
    totalCreditsUsed: number;
    totalPagesChecked: number;
    checksLast30Days: number;
    totalPapers: number;
  };
  referrals: AdminReferralRow[];
  dailySignups: AdminDailySignupPoint[];
  recentSignups: AdminRecentUserRow[];
}

export function parseAdminEmails(raw?: string | null): string[] {
  if (!raw || !raw.trim()) {
    return [...DEFAULT_ADMIN_EMAILS];
  }
  const parsed = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.includes('@'));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : [...DEFAULT_ADMIN_EMAILS];
}

export function isAdminEmail(
  email: string | null | undefined,
  adminEmailsRaw?: string | null
): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return parseAdminEmails(adminEmailsRaw).includes(normalized);
}

export function buildReferralShareUrl(
  rawSlug: string,
  baseUrl = 'https://markmate.dev'
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const slug = sanitizeReferralSlug(rawSlug);
  if (!slug) return `${cleanBase}/`;
  return `${cleanBase}/?ref=${encodeURIComponent(slug)}`;
}

function toDayKey(rawIso: string | null | undefined): string | null {
  if (!rawIso) return null;
  const ms = Date.parse(rawIso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

function formatDayLabel(dayKey: string): string {
  const ms = Date.parse(`${dayKey}T00:00:00Z`);
  if (!Number.isFinite(ms)) return dayKey;
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function buildAdminOverviewFromRows(params: {
  profiles: ReadonlyArray<AdminProfileDbRow>;
  totalPagesChecked: number;
  checksLast30Days: number;
  totalPapers: number;
  referralColumnReady: boolean;
  source: 'cloudflare-d1' | 'express-local';
  now?: Date;
}): AdminOverviewData {
  const now = params.now ?? new Date();
  let activeProUsers = 0;
  let referredUsers = 0;
  let totalCreditsUsed = 0;

  const refMap = new Map<
    string,
    {
      isOrganic: boolean;
      totalSignups: number;
      activeProUsers: number;
      totalCreditsUsed: number;
    }
  >();

  // Prepare last 14 UTC days for trend bars
  const dayBuckets = new Map<string, { signups: number; referredSignups: number }>();
  const orderedDayKeys: string[] = [];
  for (let i = 13; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const key = d.toISOString().slice(0, 10);
    orderedDayKeys.push(key);
    dayBuckets.set(key, { signups: 0, referredSignups: 0 });
  }

  for (const row of params.profiles) {
    const isPro =
      row.plan_id === 'pro_20' &&
      (row.subscription_status === 'active' || row.subscription_status === 'limit_reached');
    if (isPro) activeProUsers += 1;

    const creditsUsed = Math.max(0, Number(row.checks_used) || 0);
    totalCreditsUsed += creditsUsed;

    const cleanRef = sanitizeReferralSlug(row.referred_by);
    const refKey = cleanRef || 'organic';
    if (cleanRef) referredUsers += 1;

    const bucket = refMap.get(refKey) ?? {
      isOrganic: !cleanRef,
      totalSignups: 0,
      activeProUsers: 0,
      totalCreditsUsed: 0,
    };
    bucket.totalSignups += 1;
    if (isPro) bucket.activeProUsers += 1;
    bucket.totalCreditsUsed += creditsUsed;
    refMap.set(refKey, bucket);

    const createdKey = toDayKey(row.created_at || row.updated_at);
    if (createdKey && dayBuckets.has(createdKey)) {
      const dayEntry = dayBuckets.get(createdKey)!;
      dayEntry.signups += 1;
      if (cleanRef) dayEntry.referredSignups += 1;
    }
  }

  const totalUsers = params.profiles.length;
  const freeUsers = Math.max(0, totalUsers - activeProUsers);
  const estimatedMrrUsd = activeProUsers * PRO_PLAN_PRICE_USD;
  const conversionPct =
    totalUsers > 0 ? Math.round((activeProUsers / totalUsers) * 1000) / 10 : 0;

  const referrals: AdminReferralRow[] = Array.from(refMap.entries())
    .map(([creatorRef, stats]) => ({
      creatorRef,
      isOrganic: stats.isOrganic,
      totalSignups: stats.totalSignups,
      activeProUsers: stats.activeProUsers,
      conversionPct:
        stats.totalSignups > 0
          ? Math.round((stats.activeProUsers / stats.totalSignups) * 1000) / 10
          : 0,
      estimatedMrrUsd: stats.activeProUsers * PRO_PLAN_PRICE_USD,
      totalCreditsUsed: stats.totalCreditsUsed,
    }))
    .sort((a, b) => {
      if (b.activeProUsers !== a.activeProUsers) return b.activeProUsers - a.activeProUsers;
      if (b.totalSignups !== a.totalSignups) return b.totalSignups - a.totalSignups;
      return a.creatorRef.localeCompare(b.creatorRef);
    });

  const dailySignups: AdminDailySignupPoint[] = orderedDayKeys.map((date) => {
    const counts = dayBuckets.get(date) ?? { signups: 0, referredSignups: 0 };
    return {
      date,
      label: formatDayLabel(date),
      signups: counts.signups,
      referredSignups: counts.referredSignups,
    };
  });

  const recentSignups: AdminRecentUserRow[] = [...params.profiles]
    .sort((a, b) => (b.created_at || b.updated_at).localeCompare(a.created_at || a.updated_at))
    .slice(0, 25)
    .map((row) => ({
      uid: row.uid,
      displayName: row.display_name || 'MarkMate Member',
      email: row.email || '',
      planId: row.plan_id === 'pro_20' ? 'pro_20' : 'starter_free',
      status: row.subscription_status || 'active',
      referredBy: sanitizeReferralSlug(row.referred_by) || 'organic',
      checksUsed: Math.max(0, Number(row.checks_used) || 0),
      checksLimit: Math.max(0, Number(row.checks_limit) || 0),
      createdAt: row.created_at || row.updated_at || '',
    }));

  return {
    generatedAt: now.toISOString(),
    source: params.source,
    referralColumnReady: params.referralColumnReady,
    summary: {
      totalUsers,
      referredUsers,
      activeProUsers,
      freeUsers,
      estimatedMrrUsd,
      conversionPct,
      totalCreditsUsed,
      totalPagesChecked: Math.max(0, Math.round(params.totalPagesChecked)),
      checksLast30Days: Math.max(0, Math.round(params.checksLast30Days)),
      totalPapers: Math.max(0, Math.round(params.totalPapers)),
    },
    referrals,
    dailySignups,
    recentSignups,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  // Mitigate spreadsheet formula injection when exported CSV is opened in Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatReferralsCsv(referrals: ReadonlyArray<AdminReferralRow>): string {
  const header = [
    'creator_ref',
    'total_signups',
    'active_pro_users',
    'conversion_pct',
    'estimated_mrr_usd',
    'total_credits_used',
  ].join(',');

  const lines = referrals.map((row) =>
    [
      row.creatorRef,
      row.totalSignups,
      row.activeProUsers,
      row.conversionPct,
      row.estimatedMrrUsd,
      row.totalCreditsUsed,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header, ...lines].join('\n');
}
