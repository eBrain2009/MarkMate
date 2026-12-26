import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  Check,
  CreditCard,
  Download,
  FileCheck2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  UserRound,
  XCircle,
} from './HandIcons';
import {
  buildReferralShareUrl,
  formatReferralsCsv,
  type AdminOverviewData,
} from '../utils/adminStats';
import { parseApiJsonResponse } from '../utils/apiResponse';
import { sanitizeReferralSlug } from '../utils/referral';

interface AdminDashboardViewProps {
  user: User | null;
  onRequireAuth?: () => void;
  onBackToLibrary?: () => void;
}

function CopyIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
}

function formatDateShort(rawIso: string): string {
  if (!rawIso) return '—';
  const ms = Date.parse(rawIso);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function AdminDashboardView({
  user,
  onRequireAuth,
  onBackToLibrary,
}: AdminDashboardViewProps) {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState<boolean>(false);
  const [refSearch, setRefSearch] = useState<string>('');
  const [builderSlug, setBuilderSlug] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!user || !user.emailVerified) {
      setData(null);
      setLoading(false);
      setForbidden(true);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/data/admin/overview', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });

      if (res.status === 401 || res.status === 403) {
        setData(null);
        setForbidden(true);
        return;
      }

      const payload = await parseApiJsonResponse<AdminOverviewData>(
        res,
        'Could not load admin overview.'
      );
      setData(payload);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load admin metrics right now.'
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredReferrals = useMemo(() => {
    if (!data) return [];
    const q = refSearch.trim().toLowerCase();
    if (!q) return data.referrals;
    return data.referrals.filter((row) =>
      row.creatorRef.toLowerCase().includes(q)
    );
  }, [data, refSearch]);

  const cleanBuilderSlug = sanitizeReferralSlug(builderSlug);
  const builderShareUrl = buildReferralShareUrl(builderSlug);

  const maxDailySignups = useMemo(() => {
    if (!data) return 1;
    return Math.max(1, ...data.dailySignups.map((pt) => pt.signups));
  }, [data]);

  async function handleCopyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // Clipboard API can be unavailable in restricted contexts; keep UI silent without alert
      setCopiedKey(null);
    }
  }

  function handleExportCsv() {
    if (!data || data.referrals.length === 0) return;
    const csv = formatReferralsCsv(data.referrals);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `markmate-referrals-${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  if (!user || !user.emailVerified || forbidden) {
    return (
      <section className="paper-card mx-auto max-w-xl rounded-2xl p-6 sm:p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
          <XCircle className="h-6 w-6 text-red-600 dark:text-red-400" />
        </div>
        <h1 className="font-hand text-3xl font-bold text-slate-900 dark:text-slate-100">
          Admin Access Restricted
        </h1>
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          This dashboard is restricted to verified MarkMate admin accounts for
          tracking creator referrals, revenue, and usage metrics.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {!user && onRequireAuth && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="paper-btn-ink rounded-lg px-4 py-2 text-sm font-semibold"
            >
              Sign in as admin
            </button>
          )}
          {onBackToLibrary && (
            <button
              type="button"
              onClick={onBackToLibrary}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Back to Library
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-800 dark:text-blue-400">
            <ShieldCheck className="h-4 w-4" />
            <span>Owner Console</span>
          </div>
          <h1 className="mt-1 font-hand text-3xl sm:text-4xl font-bold leading-tight text-slate-900 dark:text-slate-100">
            Admin Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Creator referral attribution, Pro revenue estimate, and marking usage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data || data.referrals.length === 0}
            className="paper-btn-ink inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Notices */}
      {data && !data.referralColumnReady && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <strong>Database migration pending:</strong> Run{' '}
          <code className="font-mono font-semibold">
            migrations/0002_add_referred_by.sql
          </code>{' '}
          on your D1 database to start storing creator referrals on{' '}
          <code className="font-mono">user_profiles</code>. All signups are
          currently shown as organic.
        </div>
      )}

      {data && data.source === 'express-local' && (
        <div
          role="status"
          className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs leading-relaxed text-blue-900 dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200"
        >
          Running on local preview server without Cloudflare D1 binding. Live user
          profiles, subscriptions, and creator referral counts load automatically
          in production on Cloudflare Workers.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="rounded-lg border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-slate-900 dark:text-red-300"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="paper-card flex items-center justify-center gap-3 rounded-2xl py-16 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-blue-800 dark:text-blue-400" />
          <span>Loading referral and revenue overview...</span>
        </div>
      ) : data ? (
        <>
          {/* KPI Summary Grid */}
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <div className="paper-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Estimated MRR</span>
                <CreditCard className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              </div>
              <div className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                ${data.summary.estimatedMrrUsd.toLocaleString()}
                <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
                  /mo
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {data.summary.activeProUsers.toLocaleString()} active Pro
              </p>
            </div>

            <div className="paper-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Total Signups</span>
                <UserRound className="h-4 w-4 text-blue-800 dark:text-blue-400" />
              </div>
              <div className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {data.summary.totalUsers.toLocaleString()}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {data.summary.referredUsers.toLocaleString()} referred (
                {data.summary.totalUsers > 0
                  ? Math.round(
                      (data.summary.referredUsers / data.summary.totalUsers) *
                        100
                    )
                  : 0}
                %)
              </p>
            </div>

            <div className="paper-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Pro Conversion</span>
                <TrendingUp className="h-4 w-4 text-amber-700 dark:text-amber-400" />
              </div>
              <div className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {data.summary.conversionPct.toFixed(1)}%
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {data.summary.freeUsers.toLocaleString()} free ·{' '}
                {data.summary.activeProUsers.toLocaleString()} Pro
              </p>
            </div>

            <div className="paper-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Pages Checked</span>
                <FileCheck2 className="h-4 w-4 text-red-700 dark:text-red-400" />
              </div>
              <div className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {data.summary.totalPagesChecked.toLocaleString()}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {data.summary.checksLast30Days.toLocaleString()} last 30d ·{' '}
                {data.summary.totalPapers.toLocaleString()} papers
              </p>
            </div>
          </div>

          {/* Creator Link Builder + 14-day Trend */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <section className="paper-card rounded-2xl p-5 lg:col-span-5 flex flex-col justify-between gap-4">
              <div>
                <h2 className="font-hand text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Creator Link Builder
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Generate a clean first-touch referral URL for YouTube
                  descriptions, TikTok bios, or tutor partners.
                </p>
              </div>

              <div className="space-y-3">
                <label className="block">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Creator Slug
                  </span>
                  <input
                    type="text"
                    value={builderSlug}
                    onChange={(e) => setBuilderSlug(e.target.value)}
                    placeholder="e.g. physics_with_ali"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>

                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/70">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-700 dark:text-slate-200">
                    {builderShareUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(builderShareUrl, 'builder')}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {copiedKey === 'builder' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <CopyIcon className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                {builderSlug.trim() && !cleanBuilderSlug && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">
                    Use lowercase letters, numbers, hyphens, or underscores.
                  </p>
                )}
              </div>
            </section>

            <section className="paper-card rounded-2xl p-5 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-hand text-2xl font-bold text-slate-900 dark:text-slate-100">
                    14-Day Signup Activity
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Total signups vs. creator-referred signups (UTC)
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-slate-300 dark:bg-slate-600" />
                    Organic
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-blue-800 dark:bg-blue-500" />
                    Referred
                  </span>
                </div>
              </div>

              <div
                className="mt-5 grid grid-cols-14 items-end gap-1.5 h-36 border-b border-slate-200 dark:border-slate-700 pb-1"
                aria-label="Daily signups over the past 14 days"
              >
                {data.dailySignups.map((pt) => {
                  const totalPct =
                    pt.signups > 0
                      ? Math.max(8, Math.round((pt.signups / maxDailySignups) * 100))
                      : 2;
                  const refPct =
                    pt.signups > 0
                      ? Math.round((pt.referredSignups / pt.signups) * 100)
                      : 0;
                  return (
                    <div
                      key={pt.date}
                      title={`${pt.label}: ${pt.signups} total (${pt.referredSignups} referred)`}
                      className="flex h-full flex-col items-center justify-end gap-1"
                    >
                      <div
                        className="relative flex w-full max-w-[26px] flex-col justify-end overflow-hidden rounded-t bg-slate-200 dark:bg-slate-700"
                        style={{ height: `${totalPct}%` }}
                      >
                        {pt.referredSignups > 0 && (
                          <div
                            className="w-full bg-blue-800 dark:bg-blue-500"
                            style={{ height: `${refPct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>{data.dailySignups[0]?.label ?? ''}</span>
                <span>{data.dailySignups[data.dailySignups.length - 1]?.label ?? ''}</span>
              </div>
            </section>
          </div>

          {/* Creator Referral Breakdown Table */}
          <section className="paper-card overflow-hidden rounded-2xl">
            <div className="flex flex-col gap-3 border-b border-slate-200/80 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700/80">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-blue-800 dark:text-blue-400" />
                <h2 className="font-hand text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Creator Referral Breakdown
                </h2>
              </div>
              <label className="relative block sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={refSearch}
                  onChange={(e) => setRefSearch(e.target.value)}
                  placeholder="Filter creator ref..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            {filteredReferrals.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                {data.referrals.length === 0
                  ? 'No referral records yet. Share a ?ref= link above to start attributing signups.'
                  : 'No creators match your filter.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Creator Ref</th>
                      <th className="px-4 py-3 text-right">Signups</th>
                      <th className="px-4 py-3 text-right">Active Pro</th>
                      <th className="px-4 py-3 text-right">Conv. %</th>
                      <th className="px-4 py-3 text-right">Est. MRR</th>
                      <th className="px-4 py-3 text-right">Credits Used</th>
                      <th className="px-5 py-3 text-right">Link</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredReferrals.map((row) => {
                      const shareUrl = row.isOrganic
                        ? 'https://markmate.dev/'
                        : buildReferralShareUrl(row.creatorRef);
                      const copyId = `row-${row.creatorRef}`;
                      return (
                        <tr
                          key={row.creatorRef}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td className="px-5 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {row.isOrganic ? (
                              <span className="text-slate-500 dark:text-slate-400">
                                organic
                              </span>
                            ) : (
                              row.creatorRef
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                            {row.totalSignups.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                            {row.activeProUsers.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                            {row.conversionPct.toFixed(1)}%
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 font-semibold">
                            ${row.estimatedMrrUsd.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {row.totalCreditsUsed.toLocaleString()}
                          </td>
                          <td className="px-5 py-3 text-right">
                            {!row.isOrganic ? (
                              <button
                                type="button"
                                onClick={() => void handleCopyText(shareUrl, copyId)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                              >
                                {copiedKey === copyId ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-600" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <CopyIcon className="h-3 w-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">
                                —
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Recent Signups Table */}
          <section className="paper-card overflow-hidden rounded-2xl">
            <div className="border-b border-slate-200/80 px-5 py-4 dark:border-slate-700/80">
              <h2 className="font-hand text-2xl font-bold text-slate-900 dark:text-slate-100">
                Recent Signups
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Latest 25 accounts by signup date (updated{' '}
                {formatDateShort(data.generatedAt)})
              </p>
            </div>

            {data.recentSignups.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No user profiles loaded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3">User</th>
                      <th className="px-4 py-3">Plan</th>
                      <th className="px-4 py-3">Creator Ref</th>
                      <th className="px-4 py-3 text-right">Credits</th>
                      <th className="px-5 py-3 text-right">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.recentSignups.map((u) => (
                      <tr
                        key={u.uid}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-5 py-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {u.displayName}
                          </div>
                          {u.email && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {u.email}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                              u.planId === 'pro_20'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                                : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {u.planId === 'pro_20' ? 'Pro' : 'Free'}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                          {u.referredBy}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {u.checksUsed.toLocaleString()} /{' '}
                          {u.checksLimit.toLocaleString()}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-slate-500 dark:text-slate-400">
                          {formatDateShort(u.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
