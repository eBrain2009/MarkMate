import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileCheck2,
  Info,
  Loader2,
  LogIn,
  RefreshCw,
  ShieldCheck,
} from './HandIcons';
import { useState } from 'react';
import {
  activateProPlanInFirestore,
  switchToStarterInFirestore,
} from '../services/firestoreService';
import type { SubscriptionState } from '../types';
import { parseApiJsonResponse } from '../utils/apiResponse';
import {
  getStoredReferral,
  sanitizeDiscountCode,
  sanitizeReferralSlug,
} from '../utils/referral';
import { InkCircle, InkHighlight, InkUnderline, MessyNote } from './HandMarks';
import {
  COST_PER_CREDIT_USD,
  FREE_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_MONTHLY_LIMIT,
  PRO_PLAN_PRICE_USD,
  formatCycleExpiryDate,
  formatUsd,
  getRemainingChecks,
  getUsagePercent,
  isPaidPlan,
} from '../utils/quota';

export interface DodoStatus {
  configured: boolean;
  webhookConfigured: boolean;
  environment: string;
  priceUsd: number;
  monthlyLimit: number;
}

export interface PaymentNotice {
  tone: 'success' | 'info' | 'error';
  message: string;
}

interface SubscriptionViewProps {
  user: User | null;
  subscription: SubscriptionState;
  dodoStatus: DodoStatus;
  confirmingPayment: boolean;
  paymentNotice: PaymentNotice | null;
  onPaymentNotice: (notice: PaymentNotice | null) => void;
  onRequireAuth: () => void;
}

const PENDING_SESSION_STORAGE_KEY = 'markmate_pending_dodo_session';

export function SubscriptionView({
  user,
  subscription,
  dodoStatus,
  confirmingPayment,
  paymentNotice,
  onPaymentNotice,
  onRequireAuth,
}: SubscriptionViewProps) {
  const [processing, setProcessing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingCheckout, setPendingCheckout] = useState<{
    checkoutUrl: string;
    sessionId: string;
  } | null>(null);
  const [portalLink, setPortalLink] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState('');
  const [storedRef] = useState<string | null>(() => getStoredReferral());

  const remaining = getRemainingChecks(subscription);
  const usagePct = getUsagePercent(subscription);
  const paidUser = isPaidPlan(subscription);
  const expiryLabel = formatCycleExpiryDate(subscription.billingCycleEnd);

  async function handleDodoUpgrade() {
    setErrorMsg(null);
    onPaymentNotice(null);
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }

    setProcessing(true);
    try {
      const idToken = await user.getIdToken();
      const discountCode = sanitizeDiscountCode(promoInput);
      const referredBy = storedRef || sanitizeReferralSlug(promoInput);
      const res = await fetch('/api/payments/dodo/checkout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ...(referredBy ? { referredBy } : {}),
          ...(discountCode ? { discountCode } : {}),
        }),
      });
      const payload = await parseApiJsonResponse<{
        checkoutUrl?: string;
        sessionId?: string;
        error?: string;
      }>(res, 'Could not initialize Dodo Payments checkout');

      if (!payload.checkoutUrl || !payload.sessionId) {
        throw new Error(
          payload.error ?? 'Could not initialize Dodo Payments checkout.'
        );
      }

      try {
        window.localStorage.setItem(
          PENDING_SESSION_STORAGE_KEY,
          payload.sessionId
        );
      } catch {
        // Ignore storage errors in restricted contexts
      }

      setPendingCheckout({
        checkoutUrl: payload.checkoutUrl,
        sessionId: payload.sessionId,
      });

      const isInsideIframe =
        typeof window !== 'undefined' && window.self !== window.top;
      if (!isInsideIframe) {
        window.location.assign(payload.checkoutUrl);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Dodo Payments checkout failed.'
      );
    } finally {
      setProcessing(false);
    }
  }

  async function handleVerifyPendingCheckout() {
    if (!user || !user.emailVerified || !pendingCheckout) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    setVerifying(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/payments/dodo/confirm', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ sessionId: pendingCheckout.sessionId }),
      });
      const payload = await parseApiJsonResponse<{
        verified?: boolean;
        status?: string;
        sessionId?: string;
        subscriptionId?: string;
        paymentId?: string;
        error?: string;
      }>(res, 'Unable to verify checkout session');

      if (payload.verified) {
        const refId =
          payload.sessionId ||
          payload.subscriptionId ||
          payload.paymentId ||
          pendingCheckout.sessionId;
        await activateProPlanInFirestore(
          user.uid,
          subscription.checksUsed,
          refId
        );
        try {
          window.localStorage.removeItem(PENDING_SESSION_STORAGE_KEY);
        } catch {
          // ignore
        }
        setPendingCheckout(null);
        onPaymentNotice({
          tone: 'success',
          message:
            'MarkMate Pro ($20/month · 1,000 credits, 1 credit = 1 page, valid for 1 month) is now active via Dodo Payments.',
        });
      } else {
        onPaymentNotice({
          tone: 'info',
          message:
            payload.error ??
            `Payment is currently "${payload.status ?? 'pending'}". Complete checkout in the Dodo tab, then click Verify Now again.`,
        });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not verify payment status.'
      );
    } finally {
      setVerifying(false);
    }
  }

  async function handleReconcilePurchase() {
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    onPaymentNotice(null);
    setVerifying(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/payments/dodo/reconcile', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const payload = await parseApiJsonResponse<{
        verified?: boolean;
        sessionId?: string;
        subscriptionId?: string;
        paymentId?: string;
        error?: string;
      }>(res, 'Could not check Dodo subscription status');

      if (payload.verified) {
        const refId =
          payload.sessionId ||
          payload.subscriptionId ||
          payload.paymentId ||
          `dodo_${user.uid}`;
        await activateProPlanInFirestore(
          user.uid,
          subscription.checksUsed,
          refId
        );
        onPaymentNotice({
          tone: 'success',
          message:
            'Verified active MarkMate Pro subscription from Dodo Payments.',
        });
      } else {
        onPaymentNotice({
          tone: 'info',
          message:
            payload.error ??
            'No active MarkMate Pro subscription was found for this account yet.',
        });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to check Dodo subscription status.'
      );
    } finally {
      setVerifying(false);
    }
  }

  async function handleOpenBillingPortal() {
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    setOpeningPortal(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/payments/dodo/portal', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const payload = await parseApiJsonResponse<{
        portalUrl?: string;
        error?: string;
      }>(res, 'Unable to open billing portal');

      if (!payload.portalUrl) {
        throw new Error(payload.error ?? 'Billing portal URL was not returned.');
      }

      setPortalLink(payload.portalUrl);
      const isInsideIframe =
        typeof window !== 'undefined' && window.self !== window.top;
      if (!isInsideIframe) {
        window.location.assign(payload.portalUrl);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to create customer billing portal link.'
      );
    } finally {
      setOpeningPortal(false);
    }
  }

  async function handleSwitchStarter() {
    setErrorMsg(null);
    onPaymentNotice(null);
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }
    setProcessing(true);
    try {
      await switchToStarterInFirestore(user.uid, subscription.checksUsed);
      onPaymentNotice({
        tone: 'info',
        message: `Switched back to Free Tier (${FREE_PLAN_MONTHLY_LIMIT} credits/month · 1 credit = 1 page).`,
      });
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
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1
              id="billing-heading"
              className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance"
            >
              Subscription &amp;{' '}
              <InkUnderline tone="green">Monthly Allowance</InkUnderline>
            </h1>
            <MessyNote tone="red" rotate={-3} className="text-2xl">
              1 credit = 1 pg!
            </MessyNote>
          </div>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            <InkHighlight tone="amber" className="text-slate-900 font-medium">
              Every plan uses simple page credits (1 credit = 1 page).
            </InkHighlight>{' '}
            Free Tier includes {FREE_PLAN_MONTHLY_LIMIT} credits/month, and MarkMate Pro ($20/month) includes{' '}
            {PRO_PLAN_MONTHLY_LIMIT.toLocaleString()} credits ({formatUsd(COST_PER_CREDIT_USD)}/credit). Credits expire exactly 1 month from your cycle start.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0">
          <ShieldCheck className="h-4 w-4 text-blue-800" aria-hidden="true" />
          <span>Secured by Dodo Payments</span>
        </div>
      </div>

      {confirmingPayment && (
        <div className="flex items-center gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <Loader2
            className="h-4 w-4 animate-spin shrink-0"
            aria-hidden="true"
          />
          <span>Confirming your Dodo Payments checkout session...</span>
        </div>
      )}

      {paymentNotice && (
        <div
          role={paymentNotice.tone === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${
            paymentNotice.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : paymentNotice.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-blue-200 bg-blue-50 text-blue-900'
          }`}
        >
          {paymentNotice.tone === 'success' ? (
            <CheckCircle2
              className="h-4 w-4 mt-0.5 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
          ) : (
            <Info className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <span>{paymentNotice.message}</span>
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
        <div className="paper-card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl px-5 py-4">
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
            className="paper-btn-ink inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign in</span>
          </button>
        </div>
      )}

      {/* Usage Summary Strip (2x2 on Phone) */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="paper-card rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            Current Plan
          </div>
          <div className="mt-1.5 font-display text-base sm:text-lg font-bold text-slate-900">
            {subscription.planName}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs font-mono tabular-nums text-slate-600">
            ${subscription.priceUsdMonthly} / month
          </div>
        </div>

        <div className="paper-card rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            Credits Used
          </div>
          <div
            data-testid="quota-used-counter"
            className="mt-1.5 font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900"
          >
            {subscription.checksUsed.toLocaleString()} / {subscription.checksLimit.toLocaleString()}
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full ${
                remaining === 0 ? 'bg-red-600' : 'bg-blue-800'
              }`}
              style={{ width: `${usagePct}%` }}
            />
          </div>
        </div>

        <div className="paper-card rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            Credits Remaining
          </div>
          <div className="mt-1.5 font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900">
            {remaining.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-600">
            Expires {expiryLabel}
          </div>
        </div>

        <div className="paper-card rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            Credit Rate
          </div>
          <div className="mt-1.5 font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900">
            {paidUser ? `${formatUsd(COST_PER_CREDIT_USD)} / credit` : 'Free'}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-600">
            1 credit = 1 checked page
          </div>
        </div>
      </div>

      {/* Pricing Plans */}
      <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-2">
        <div className="paper-card relative rounded-2xl !border-blue-700/80 dark:!border-blue-400/70 p-5 sm:p-6 flex flex-col justify-between ring-1 ring-blue-700/15">
          <div className="absolute -top-4 right-5 z-10 hidden sm:block">
            <MessyNote tone="red" rotate={5} className="bg-[#fffdf8] dark:bg-[#0c0c0c] px-2 text-2xl">
              best for mocks!
            </MessyNote>
          </div>
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-blue-800">
                  {subscription.planId === 'pro_20'
                    ? 'Active · For active exam revision'
                    : 'Recommended · For active exam revision'}
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-slate-900">
                  MarkMate Pro
                </h2>
              </div>
              <div className="text-right shrink-0">
                <span className="font-hand text-5xl font-bold tabular-nums text-slate-900 leading-none">
                  ${PRO_PLAN_PRICE_USD}
                </span>
                <span className="text-xs text-slate-500"> / month</span>
              </div>
            </div>

            <dl className="mt-5 divide-y divide-slate-100 border-t border-slate-100 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">Monthly credit allowance</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                  <InkHighlight tone="amber">
                    {PRO_PLAN_MONTHLY_LIMIT.toLocaleString()} credits / mo
                  </InkHighlight>
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">Credit conversion</dt>
                <dd className="flex items-center gap-2 font-mono tabular-nums text-slate-900 whitespace-nowrap text-xs sm:text-sm">
                  <span>1 credit = 1 page</span>
                  <InkCircle tone="red" className="px-2.5 py-0.5">
                    <span className="font-semibold text-[#dc2626] text-xs">
                      {formatUsd(COST_PER_CREDIT_USD)}
                    </span>
                  </InkCircle>
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">Credit expiry</dt>
                <dd className="font-medium text-slate-900 whitespace-nowrap">
                  Exact 1 month from start
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">Live web mark scheme search</dt>
                <dd className="font-medium text-slate-900 text-right text-xs sm:text-sm">
                  CAIE, Edexcel, OCR, IB, WJEC
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">PDF-to-image page extraction</dt>
                <dd className="font-mono tabular-nums text-slate-900 whitespace-nowrap text-xs sm:text-sm">
                  Up to 60 pages / paper
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-6 space-y-3">
            {subscription.planId === 'pro_20' ? (
              <div className="space-y-2.5">
                <div className="w-full rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-center text-sm font-semibold text-blue-900">
                  Active Plan · $20/month ({PRO_PLAN_MONTHLY_LIMIT.toLocaleString()} credits · expires {expiryLabel})
                </div>

                {subscription.dodoSessionId && (
                  <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                    <span>Dodo Billing Ref</span>
                    <span className="font-mono text-slate-700 truncate max-w-[200px]">
                      {subscription.dodoSessionId}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={openingPortal}
                  onClick={() => void handleOpenBillingPortal()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
                >
                  {openingPortal ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Manage Billing &amp; Invoices</span>
                </button>

                {portalLink && (
                  <a
                    href={portalLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
                  >
                    <span>Open Dodo Customer Portal</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor="dodo-promo-input"
                    className="block text-[11px] font-medium text-slate-600"
                  >
                    Creator or promo code <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="dodo-promo-input"
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    placeholder="e.g. YOUTUBE10"
                    maxLength={32}
                    disabled={processing}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono uppercase tracking-wide text-slate-900 placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                  {storedRef && (
                    <p className="text-[11px] text-emerald-700">
                      Creator referral linked:{' '}
                      <span className="font-mono font-semibold">{storedRef}</span>
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Discount codes can also be entered directly on the Dodo checkout screen.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="dodo-promo-input"
                    className="block text-[11px] font-medium text-slate-600"
                  >
                    Creator or promo code <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="dodo-promo-input"
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    placeholder="e.g. YOUTUBE10"
                    maxLength={32}
                    disabled={processing}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono uppercase tracking-wide text-slate-900 placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                  {storedRef && (
                    <p className="text-[11px] text-emerald-700">
                      Creator referral linked:{' '}
                      <span className="font-mono font-semibold">{storedRef}</span>
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Discount codes can also be entered directly on the Dodo checkout screen.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={processing || verifying}
                  onClick={() => void handleDodoUpgrade()}
                  data-testid="upgrade-pro-btn"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-900 transition-colors disabled:opacity-50"
                >
                  {processing ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {processing
                      ? 'Preparing Dodo Checkout...'
                      : 'Upgrade via Dodo Payments ($20/mo)'}
                  </span>
                </button>

                {pendingCheckout && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/80 p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs text-blue-950">
                        <span className="font-semibold block">
                          Checkout session ready
                        </span>
                        <span className="text-blue-900/80">
                          Complete payment in Dodo&apos;s secure checkout tab,
                          then verify your upgrade below.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPendingCheckout(null)}
                        className="text-[11px] font-medium text-blue-800 hover:underline shrink-0"
                      >
                        Dismiss
                      </button>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <a
                        href={pendingCheckout.checkoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-800 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-900 transition-colors"
                      >
                        <span>Continue to Dodo Checkout</span>
                        <ExternalLink
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      </a>
                      <button
                        type="button"
                        disabled={verifying}
                        onClick={() => void handleVerifyPendingCheckout()}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-50 transition-colors disabled:opacity-50"
                      >
                        {verifying ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <RefreshCw
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        )}
                        <span>I Completed Payment · Verify</span>
                      </button>
                    </div>
                  </div>
                )}

                {user && dodoStatus.configured && (
                  <button
                    type="button"
                    disabled={verifying || processing}
                    onClick={() => void handleReconcilePurchase()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Already paid? Verify / Restore Pro Purchase</span>
                  </button>
                )}

                {!dodoStatus.configured && (
                  <p className="text-xs text-slate-500">
                    Hosted Dodo checkout requires your Dodo Payments API key and
                    MarkMate Pro product ID configured in app Secrets.
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        <div className="paper-card relative rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
          <div className="absolute -top-4 right-5 z-10 hidden sm:block">
            <MessyNote tone="green" rotate={-3} className="bg-[#fffdf8] dark:bg-[#0c0c0c] px-2 text-2xl">
              {FREE_PLAN_MONTHLY_LIMIT} credits / mo!
            </MessyNote>
          </div>
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  {subscription.planId === 'starter_free'
                    ? 'Active · Included for all accounts'
                    : 'Included for all accounts'}
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-slate-900">
                  Free Tier
                </h2>
              </div>
              <div className="text-right shrink-0">
                <span className="font-hand text-5xl font-bold tabular-nums text-slate-900 leading-none">
                  <InkUnderline tone="green">$0</InkUnderline>
                </span>
                <span className="text-xs text-slate-500"> / month</span>
              </div>
            </div>

            <dl className="mt-5 divide-y divide-slate-100 border-t border-slate-100 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">Monthly credit allowance</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                  {FREE_PLAN_MONTHLY_LIMIT} credits / mo
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">Credit conversion</dt>
                <dd className="font-medium text-slate-900 whitespace-nowrap">
                  1 credit = 1 page (Free)
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">Credit expiry</dt>
                <dd className="font-medium text-slate-900 whitespace-nowrap">
                  Exact 1 month from start
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">PDF-to-image page extraction</dt>
                <dd className="font-mono tabular-nums text-slate-900 whitespace-nowrap text-xs sm:text-sm">
                  Up to 60 pages / paper
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <dt className="text-slate-600">Billing</dt>
                <dd className="font-medium text-slate-900 whitespace-nowrap">
                  Free · no card required
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-6">
            {subscription.planId === 'starter_free' ? (
              <div className="w-full rounded-lg border border-slate-300 bg-slate-100 px-4 py-2.5 text-center text-sm font-semibold text-slate-800">
                Current Plan · Free Tier ({FREE_PLAN_MONTHLY_LIMIT} credits / mo)
              </div>
            ) : (
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleSwitchStarter()}
                className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                {processing ? 'Updating Plan...' : 'Switch to Free Tier'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Monthly Check Ledger Table */}
      <div className="paper-card rounded-2xl overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Monthly Past-Paper Check Ledger
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {subscription.ledger.length} recorded checks
          </span>
        </div>

        {subscription.ledger.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
              <FileCheck2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-3 font-display text-sm font-semibold text-slate-900">
              No AI checks recorded this cycle
            </h3>
            <p className="mt-1 max-w-md text-xs text-slate-500 leading-relaxed">
              Every checked page uses 1 credit (Free Tier: {FREE_PLAN_MONTHLY_LIMIT} credits/month · Pro: {PRO_PLAN_MONTHLY_LIMIT.toLocaleString()} credits/month). Each check entry appears here until your monthly cycle resets on {expiryLabel}.
            </p>
          </div>
        ) : (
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
                {subscription.ledger.map((entry) => (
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
                      {new Date(entry.checkedAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
