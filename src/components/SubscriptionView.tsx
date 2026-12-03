import type { User } from 'firebase/auth';
import { CreditCard, Loader2, LogIn } from 'lucide-react';
import { useState } from 'react';
import { switchToStarterInFirestore } from '../services/firestoreService';
import type { SubscriptionState } from '../types';
import { parseApiJsonResponse } from '../utils/apiResponse';
import {
  FREE_PREVIEW_LIMIT,
  PRO_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_PRICE_USD,
  formatCostPerCheck,
  getRemainingChecks,
  getUsagePercent,
} from '../utils/quota';

export interface DodoStatus {
  configured: boolean;
  webhookConfigured: boolean;
  environment: string;
  priceUsd: number;
  monthlyLimit: number;
}

interface SubscriptionViewProps {
  user: User | null;
  subscription: SubscriptionState;
  dodoStatus: DodoStatus;
  confirmingPayment: boolean;
  paymentNotice: string | null;
  onRequireAuth: () => void;
}

export function SubscriptionView({
  user,
  subscription,
  dodoStatus,
  confirmingPayment,
  paymentNotice,
  onRequireAuth,
}: SubscriptionViewProps) {
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const remaining = getRemainingChecks(subscription);
  const usagePct = getUsagePercent(subscription);
  const costPerCheck = formatCostPerCheck(
    subscription.priceUsdMonthly,
    subscription.checksLimit
  );

  async function handleDodoUpgrade() {
    setErrorMsg(null);
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    setProcessing(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/payments/dodo/checkout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const payload = await parseApiJsonResponse<{
        checkoutUrl?: string;
        sessionId?: string;
        error?: string;
      }>(res, 'Could not initialize Dodo Payments checkout');
      if (!payload.checkoutUrl) {
        throw new Error(
          payload.error ?? 'Could not initialize Dodo Payments checkout.'
        );
      }
      window.location.assign(payload.checkoutUrl);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Dodo Payments checkout failed.'
      );
      setProcessing(false);
    }
  }

  async function handleSwitchStarter() {
    setErrorMsg(null);
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }
    if (subscription.checksUsed > FREE_PREVIEW_LIMIT) {
      setErrorMsg(
        `Starter Preview is capped at ${FREE_PREVIEW_LIMIT} checks/month and you have already consumed ${subscription.checksUsed} checks in this billing cycle.`
      );
      return;
    }

    setProcessing(true);
    try {
      await switchToStarterInFirestore(user.uid, subscription.checksUsed);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not update subscription plan.'
      );
    } finally {
      setProcessing(false);
    }
  }

  return (
    <section aria-labelledby="billing-heading" className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1
            id="billing-heading"
            className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance"
          >
            Subscription &amp; Monthly Check Allowance
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Simple monthly pricing built for focused exam preparation: $20/month
            for 50 full past-paper examiner checks with live web mark scheme
            lookup, billed via Dodo Payments.
          </p>
        </div>

        <div className="text-xs font-mono text-slate-500 whitespace-nowrap shrink-0">
          Dodo Payments · {dodoStatus.environment === 'live_mode' ? 'Live' : 'Test mode'}
        </div>
      </div>

      {confirmingPayment && (
        <div className="flex items-center gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
          <span>Confirming your Dodo Payments checkout session...</span>
        </div>
      )}

      {paymentNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {paymentNotice}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          {errorMsg}
        </div>
      )}

      {!user && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-white px-5 py-4">
          <div className="text-xs text-slate-600">
            <span className="font-semibold text-slate-900">
              Sign in to manage billing.
            </span>{' '}
            Your plan status and monthly check ledger are persisted securely in
            Cloud Firestore.
          </div>
          <button
            type="button"
            onClick={onRequireAuth}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign in</span>
          </button>
        </div>
      )}

      {/* Usage Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Current Plan</div>
          <div className="mt-1.5 font-display text-lg font-bold text-slate-900">
            {subscription.planName}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-600">
            ${subscription.priceUsdMonthly} / month
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">
            Checks Used This Month
          </div>
          <div
            data-testid="quota-used-counter"
            className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-900"
          >
            {subscription.checksUsed} / {subscription.checksLimit}
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full ${
                remaining === 0 ? 'bg-red-600' : 'bg-blue-800'
              }`}
              style={{ width: `${usagePct}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">
            Remaining Allowance
          </div>
          <div className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-900">
            {remaining} checks
          </div>
          <div className="mt-1 text-xs text-slate-600">
            Resets {new Date(subscription.billingCycleEnd).toLocaleDateString()}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">
            Effective Rate
          </div>
          <div className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-900">
            {costPerCheck} / check
          </div>
          <div className="mt-1 text-xs text-slate-600">
            Includes web mark scheme search
          </div>
        </div>
      </div>

      {/* Pricing Plans */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div
          className={`rounded-xl border p-6 flex flex-col justify-between ${
            subscription.planId === 'pro_20'
              ? 'border-blue-800 bg-white'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-blue-800">
                  For active exam revision
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-slate-900">
                  MarkMate Pro
                </h2>
              </div>
              <div className="text-right">
                <span className="font-display text-3xl font-bold tabular-nums text-slate-900">
                  ${PRO_PLAN_PRICE_USD}
                </span>
                <span className="text-xs text-slate-500"> / month</span>
              </div>
            </div>

            <dl className="mt-5 divide-y divide-slate-100 border-t border-slate-100 text-sm">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Monthly past-paper checks</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900">
                  {PRO_PLAN_MONTHLY_LIMIT} checks / mo
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">PDF-to-image page extraction</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  Up to 24 pages / paper
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Live web mark scheme search</dt>
                <dd className="font-medium text-slate-900">
                  Cambridge, Edexcel, AQA, OCR, IB
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Billing provider</dt>
                <dd className="font-medium text-slate-900">Dodo Payments</dd>
              </div>
            </dl>
          </div>

          <div className="mt-6 space-y-2.5">
            {subscription.planId === 'pro_20' ? (
              <div className="w-full rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-center text-sm font-semibold text-blue-900">
                Active Plan · $20/month (50 checks)
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => void handleDodoUpgrade()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-900 transition-colors disabled:opacity-50"
                >
                  {processing ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {processing
                      ? 'Opening Dodo Checkout...'
                      : 'Upgrade via Dodo Payments ($20/mo)'}
                  </span>
                </button>
                {!dodoStatus.configured && (
                  <p className="text-[11px] text-slate-500">
                    Configure{' '}
                    <span className="font-mono text-slate-700">
                      DODO_PAYMENTS_API_KEY
                    </span>{' '}
                    and{' '}
                    <span className="font-mono text-slate-700">
                      DODO_PRO_PRODUCT_ID
                    </span>{' '}
                    in Settings &gt; Secrets to activate hosted Dodo checkout.
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        <div
          className={`rounded-xl border p-6 flex flex-col justify-between ${
            subscription.planId === 'starter_free'
              ? 'border-slate-900 bg-white'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  For initial script testing
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-slate-900">
                  Starter Preview
                </h2>
              </div>
              <div className="text-right">
                <span className="font-display text-3xl font-bold tabular-nums text-slate-900">
                  $0
                </span>
                <span className="text-xs text-slate-500"> / month</span>
              </div>
            </div>

            <dl className="mt-5 divide-y divide-slate-100 border-t border-slate-100 text-sm">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Monthly past-paper checks</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900">
                  {FREE_PREVIEW_LIMIT} checks / mo
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Community past paper browsing</dt>
                <dd className="font-medium text-slate-900">Included</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">PDF-to-image extractor</dt>
                <dd className="font-medium text-slate-900">Included</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Quota cap enforcement</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  Stops at 3 checks
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-6">
            {subscription.planId === 'starter_free' ? (
              <div className="w-full rounded-lg border border-slate-300 bg-slate-100 px-4 py-2.5 text-center text-sm font-semibold text-slate-800">
                Current Plan · Starter Preview
              </div>
            ) : (
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleSwitchStarter()}
                className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                {processing ? 'Updating Plan...' : 'Switch to Starter Preview'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Monthly Check Ledger Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Monthly Past-Paper Check Ledger
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {subscription.ledger.length} recorded checks
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Paper</th>
                <th className="px-4 py-3">Board</th>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3 text-right">Page</th>
                <th className="px-4 py-3 text-right">Mark Score</th>
                <th className="px-4 py-3 text-right">Sources</th>
                <th className="px-5 py-3 text-right">Checked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {subscription.ledger.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-8 text-center text-xs text-slate-500"
                  >
                    No checks consumed yet in this billing cycle.
                  </td>
                </tr>
              ) : (
                subscription.ledger.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {entry.paperTitle}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{entry.board}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {entry.paperCode}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                      {entry.pageNumber}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {entry.scoreAwarded}/{entry.scoreTotal}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                      {entry.sourcesCount}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-slate-500">
                      {new Date(entry.checkedAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
