import DodoPayments from 'dodopayments';
import {
  isDodoFailedOrCancelledStatus,
  isDodoPaidStatus,
  sanitizeExternalCheckoutUrl,
  verifyPaymentOwnership,
  verifyProProductMatch,
} from '../utils/dodoValidation.ts';
import { sanitizeSecretValue } from '../utils/openrouter.ts';
import { loadStore, saveStore, type DodoPaymentRecord } from './store.ts';

let detectedDodoEnv: 'test_mode' | 'live_mode' | null = null;

function getDodoEnvironment(): 'test_mode' | 'live_mode' {
  if (detectedDodoEnv) return detectedDodoEnv;
  const rawEnv = sanitizeSecretValue(process.env.DODO_PAYMENTS_ENV).toLowerCase();
  return rawEnv === 'live_mode' || rawEnv === 'live' ? 'live_mode' : 'test_mode';
}

function getDodoApiKey(): string {
  return sanitizeSecretValue(process.env.DODO_PAYMENTS_API_KEY);
}

function getDodoProductId(): string {
  return sanitizeSecretValue(process.env.DODO_PRO_PRODUCT_ID);
}

function getDodoWebhookKey(): string {
  return sanitizeSecretValue(process.env.DODO_PAYMENTS_WEBHOOK_KEY);
}

function createDodoClient(
  envOverride?: 'test_mode' | 'live_mode'
): DodoPayments {
  const apiKey = getDodoApiKey();
  if (!apiKey) {
    throw new Error(
      'DODO_PAYMENTS_API_KEY is not configured. Add it in Settings > Secrets to enable Dodo Payments checkout.'
    );
  }
  return new DodoPayments({
    bearerToken: apiKey,
    webhookKey: getDodoWebhookKey() || undefined,
    environment: envOverride ?? getDodoEnvironment(),
  });
}

function isDodoUnauthorizedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; name?: unknown; message?: unknown };
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    e.status === 401 ||
    e.name === 'AuthenticationError' ||
    /\b401\b/.test(msg) ||
    msg.includes('unauthorized')
  );
}

async function withDodoClientFallback<T>(
  fn: (client: DodoPayments) => Promise<T>
): Promise<T> {
  const primaryEnv = getDodoEnvironment();
  try {
    return await fn(createDodoClient(primaryEnv));
  } catch (err) {
    if (!isDodoUnauthorizedError(err)) {
      throw err;
    }
    const alternateEnv = primaryEnv === 'live_mode' ? 'test_mode' : 'live_mode';
    try {
      const result = await fn(createDodoClient(alternateEnv));
      detectedDodoEnv = alternateEnv;
      return result;
    } catch (altErr) {
      if (isDodoUnauthorizedError(altErr)) {
        const authErr = new Error(
          'Dodo Payments authentication failed (401 Unauthorized). Check that DODO_PAYMENTS_API_KEY in Settings > Secrets is active and valid for your Dodo account.'
        ) as Error & { status?: number };
        authErr.status = 401;
        throw authErr;
      }
      throw altErr;
    }
  }
}

function upsertPaymentRecord(record: DodoPaymentRecord): void {
  const store = loadStore();
  if (record.sessionId) {
    store.paymentSessions[record.sessionId] = {
      ...store.paymentSessions[record.sessionId],
      ...record,
    };
  }
  if (record.uid) {
    store.userSubscriptions[record.uid] = {
      ...store.userSubscriptions[record.uid],
      ...record,
    };
  }
  saveStore(store);
}

export function getDodoStatus() {
  const hasApiKey = Boolean(getDodoApiKey());
  const hasProductId = Boolean(getDodoProductId());
  const hasWebhookKey = Boolean(getDodoWebhookKey());
  return {
    configured: hasApiKey && hasProductId,
    webhookConfigured: hasWebhookKey,
    environment: getDodoEnvironment(),
    priceUsd: 20,
    monthlyLimit: 1000,
  };
}

export async function createDodoProCheckout(params: {
  uid: string;
  email: string;
  name?: string;
  returnUrl: string;
  cancelUrl: string;
  referredBy?: string;
  discountCode?: string;
}): Promise<{ checkoutUrl: string; sessionId: string }> {
  const productId = getDodoProductId();
  if (!productId) {
    throw new Error(
      'DODO_PRO_PRODUCT_ID is not configured. Set your $20/mo MarkMate Pro product ID in Settings > Secrets.'
    );
  }

  const metadata: Record<string, string> = {
    firebase_uid: params.uid,
    plan_id: 'pro_20',
  };
  if (params.referredBy) {
    metadata.referred_by = params.referredBy;
  }
  if (params.discountCode) {
    metadata.promo_code = params.discountCode;
  }

  const session = await withDodoClientFallback((client) =>
    client.checkoutSessions.create({
      product_cart: [
        {
          product_id: productId,
          quantity: 1,
        },
      ],
      customer: {
        email: params.email,
        name: params.name || 'MarkMate Member',
      },
      metadata,
      feature_flags: {
        allow_discount_code: true,
      },
      ...(params.discountCode ? { discount_code: params.discountCode } : {}),
      return_url: params.returnUrl,
      cancel_url: params.cancelUrl,
    })
  );

  const checkoutUrl = sanitizeExternalCheckoutUrl(session.checkout_url);
  if (!checkoutUrl) {
    throw new Error('Dodo Payments did not return a valid HTTPS checkout URL.');
  }

  const now = new Date().toISOString();
  upsertPaymentRecord({
    uid: params.uid,
    email: params.email,
    sessionId: session.session_id,
    planId: 'pro_20',
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  });

  return {
    checkoutUrl,
    sessionId: session.session_id,
  };
}

export function handleDodoWebhookRaw(
  rawBody: string,
  headers: Record<string, string>
): {
  eventType: string;
  sessionId?: string;
  paymentId?: string;
  subscriptionId?: string;
} {
  const webhookKey = getDodoWebhookKey();
  if (!webhookKey) {
    throw new Error('DODO_PAYMENTS_WEBHOOK_KEY is not configured.');
  }

  const client = createDodoClient();
  const event = client.webhooks.unwrap(rawBody, {
    headers: {
      'webhook-id': headers['webhook-id'] ?? '',
      'webhook-signature': headers['webhook-signature'] ?? '',
      'webhook-timestamp': headers['webhook-timestamp'] ?? '',
    },
    key: webhookKey,
  });

  const data = event.data as unknown as {
    checkout_session_id?: string | null;
    payment_id?: string | null;
    subscription_id?: string | null;
    total_amount?: number | null;
    currency?: string | null;
    customer?: {
      customer_id?: string | null;
      email?: string | null;
    } | null;
    metadata?: Record<string, string> | null;
  };

  const sessionId = data.checkout_session_id ?? undefined;
  const paymentId = data.payment_id ?? undefined;
  const subscriptionId = data.subscription_id ?? undefined;
  const store = loadStore();
  const existingSession = sessionId
    ? store.paymentSessions[sessionId]
    : undefined;
  const uid = data.metadata?.firebase_uid || existingSession?.uid;
  const email = data.customer?.email || existingSession?.email;
  const now = new Date().toISOString();

  if (
    event.type === 'payment.succeeded' ||
    event.type === 'subscription.active' ||
    event.type === 'subscription.renewed'
  ) {
    upsertPaymentRecord({
      uid,
      email: email ?? undefined,
      sessionId,
      paymentId,
      subscriptionId,
      customerId: data.customer?.customer_id ?? undefined,
      planId: 'pro_20',
      status: 'active',
      amountCents:
        typeof data.total_amount === 'number' ? data.total_amount : undefined,
      currency: data.currency ?? undefined,
      lastEventType: event.type,
      createdAt: existingSession?.createdAt ?? now,
      updatedAt: now,
    });
  } else if (
    event.type === 'payment.failed' ||
    event.type === 'payment.cancelled' ||
    event.type === 'subscription.cancelled' ||
    event.type === 'subscription.expired' ||
    event.type === 'subscription.on_hold' ||
    event.type === 'subscription.failed'
  ) {
    const nextStatus =
      event.type.includes('cancelled') || event.type.includes('expired')
        ? 'cancelled'
        : 'failed';
    upsertPaymentRecord({
      uid,
      email: email ?? undefined,
      sessionId,
      paymentId,
      subscriptionId,
      customerId: data.customer?.customer_id ?? undefined,
      planId: 'pro_20',
      status: nextStatus,
      lastEventType: event.type,
      createdAt: existingSession?.createdAt ?? now,
      updatedAt: now,
    });
  }

  return {
    eventType: event.type,
    sessionId,
    paymentId,
    subscriptionId,
  };
}

export interface ConfirmDodoPaymentResult {
  verified: boolean;
  status: string;
  sessionId?: string;
  paymentId?: string;
  subscriptionId?: string;
  customerId?: string;
  error?: string;
}

export async function confirmDodoPayment(params: {
  uid: string;
  email: string;
  sessionId?: string;
  paymentId?: string;
  subscriptionId?: string;
}): Promise<ConfirmDodoPaymentResult> {
  const { uid, email, sessionId, paymentId, subscriptionId } = params;
  const expectedProductId = getDodoProductId();
  const store = loadStore();

  // Check cached verified webhook/session records first, enforcing strict owner match
  if (sessionId && store.paymentSessions[sessionId]) {
    const cached = store.paymentSessions[sessionId];
    if (cached.uid && cached.uid !== uid) {
      return {
        verified: false,
        status: 'forbidden',
        sessionId,
        error: 'This checkout session belongs to a different MarkMate account.',
      };
    }
    if (cached.status === 'active') {
      return {
        verified: true,
        status: 'active',
        sessionId: cached.sessionId,
        paymentId: cached.paymentId,
        subscriptionId: cached.subscriptionId,
        customerId: cached.customerId,
      };
    }
  }

  const now = new Date().toISOString();

  if (sessionId) {
    const session = await withDodoClientFallback((client) =>
      client.checkoutSessions.retrieve(sessionId)
    );
    const sessionOwnerUid = store.paymentSessions[sessionId]?.uid;

    let resolvedPaymentId = session.payment_id ?? undefined;
    let resolvedSubId: string | undefined;
    let resolvedCustomerId: string | undefined;
    let metadataUid: string | undefined;
    let customerEmail = session.customer_email ?? undefined;
    let paymentStatus: string | null | undefined = session.payment_status;
    let cartProductIds: string[] = [];
    let amountCents: number | undefined;
    let currency: string | undefined;

    if (resolvedPaymentId) {
      const pid = resolvedPaymentId;
      const payment = await withDodoClientFallback((client) =>
        client.payments.retrieve(pid)
      );
      resolvedPaymentId = payment.payment_id;
      resolvedSubId =
        payment.subscription_id ?? payment.subscription_ids?.[0] ?? undefined;
      resolvedCustomerId = payment.customer?.customer_id;
      customerEmail = payment.customer?.email ?? customerEmail;
      metadataUid =
        typeof payment.metadata?.firebase_uid === 'string'
          ? payment.metadata.firebase_uid
          : undefined;
      paymentStatus = payment.status ?? paymentStatus;
      cartProductIds = (payment.product_cart ?? []).map((p) => p.product_id);
      amountCents = payment.total_amount;
      currency = payment.currency;
    }

    const ownsPayment = verifyPaymentOwnership({
      expectedUid: uid,
      expectedEmail: email,
      metadataUid,
      customerEmail,
      sessionOwnerUid,
    });
    if (!ownsPayment) {
      return {
        verified: false,
        status: 'forbidden',
        sessionId,
        error:
          'Unable to match this payment session to your signed-in MarkMate account.',
      };
    }

    const matchesProduct = verifyProProductMatch({
      expectedProductId,
      cartProductIds,
    });
    if (!matchesProduct) {
      return {
        verified: false,
        status: 'invalid_product',
        sessionId,
        error: 'Payment was not completed for the MarkMate Pro plan.',
      };
    }

    if (isDodoPaidStatus(paymentStatus)) {
      upsertPaymentRecord({
        uid,
        email,
        sessionId,
        paymentId: resolvedPaymentId,
        subscriptionId: resolvedSubId,
        customerId: resolvedCustomerId,
        planId: 'pro_20',
        status: 'active',
        amountCents,
        currency,
        lastEventType: 'checkout.confirmed',
        createdAt: store.paymentSessions[sessionId]?.createdAt ?? now,
        updatedAt: now,
      });

      return {
        verified: true,
        status: 'active',
        sessionId,
        paymentId: resolvedPaymentId,
        subscriptionId: resolvedSubId,
        customerId: resolvedCustomerId,
      };
    }

    if (isDodoFailedOrCancelledStatus(paymentStatus)) {
      return {
        verified: false,
        status: String(paymentStatus),
        sessionId,
        paymentId: resolvedPaymentId,
        error: `Checkout payment status is ${paymentStatus}. No charge was applied.`,
      };
    }

    return {
      verified: false,
      status: paymentStatus ? String(paymentStatus) : 'pending',
      sessionId,
      paymentId: resolvedPaymentId,
    };
  }

  if (paymentId) {
    const payment = await withDodoClientFallback((client) =>
      client.payments.retrieve(paymentId)
    );
    const ownsPayment = verifyPaymentOwnership({
      expectedUid: uid,
      expectedEmail: email,
      metadataUid:
        typeof payment.metadata?.firebase_uid === 'string'
          ? payment.metadata.firebase_uid
          : undefined,
      customerEmail: payment.customer?.email,
      sessionOwnerUid: payment.checkout_session_id
        ? store.paymentSessions[payment.checkout_session_id]?.uid
        : undefined,
    });
    if (!ownsPayment) {
      return {
        verified: false,
        status: 'forbidden',
        paymentId,
        error: 'This payment record does not belong to your signed-in account.',
      };
    }

    const matchesProduct = verifyProProductMatch({
      expectedProductId,
      cartProductIds: (payment.product_cart ?? []).map((p) => p.product_id),
    });
    if (!matchesProduct) {
      return {
        verified: false,
        status: 'invalid_product',
        paymentId,
        error: 'Payment does not match the MarkMate Pro subscription product.',
      };
    }

    const paid = isDodoPaidStatus(payment.status);
    if (paid) {
      const resolvedSessionId =
        payment.checkout_session_id ?? payment.payment_id;
      const resolvedSubId =
        payment.subscription_id ?? payment.subscription_ids?.[0] ?? undefined;
      upsertPaymentRecord({
        uid,
        email,
        sessionId: resolvedSessionId,
        paymentId: payment.payment_id,
        subscriptionId: resolvedSubId,
        customerId: payment.customer?.customer_id,
        planId: 'pro_20',
        status: 'active',
        amountCents: payment.total_amount,
        currency: payment.currency,
        lastEventType: 'payment.confirmed',
        createdAt: now,
        updatedAt: now,
      });

      return {
        verified: true,
        status: 'active',
        sessionId: resolvedSessionId,
        paymentId: payment.payment_id,
        subscriptionId: resolvedSubId,
        customerId: payment.customer?.customer_id,
      };
    }

    return {
      verified: false,
      status: payment.status ? String(payment.status) : 'pending',
      paymentId: payment.payment_id,
    };
  }

  if (subscriptionId) {
    const sub = await withDodoClientFallback((client) =>
      client.subscriptions.retrieve(subscriptionId)
    );
    const ownsSub = verifyPaymentOwnership({
      expectedUid: uid,
      expectedEmail: email,
      metadataUid:
        typeof sub.metadata?.firebase_uid === 'string'
          ? sub.metadata.firebase_uid
          : undefined,
      customerEmail: sub.customer?.email,
    });
    if (!ownsSub) {
      return {
        verified: false,
        status: 'forbidden',
        subscriptionId,
        error:
          'This subscription does not belong to your signed-in MarkMate account.',
      };
    }

    const matchesProduct = verifyProProductMatch({
      expectedProductId,
      productId: sub.product_id,
    });
    if (!matchesProduct) {
      return {
        verified: false,
        status: 'invalid_product',
        subscriptionId,
        error: 'Subscription product does not match MarkMate Pro.',
      };
    }

    const active = isDodoPaidStatus(sub.status);
    if (active) {
      upsertPaymentRecord({
        uid,
        email,
        sessionId: sub.subscription_id,
        subscriptionId: sub.subscription_id,
        customerId: sub.customer?.customer_id,
        planId: 'pro_20',
        status: 'active',
        amountCents: sub.recurring_pre_tax_amount,
        currency: sub.currency,
        lastEventType: 'subscription.confirmed',
        createdAt: now,
        updatedAt: now,
      });

      return {
        verified: true,
        status: 'active',
        sessionId: sub.subscription_id,
        subscriptionId: sub.subscription_id,
        customerId: sub.customer?.customer_id,
      };
    }

    return {
      verified: false,
      status: String(sub.status),
      subscriptionId: sub.subscription_id,
    };
  }

  return {
    verified: false,
    status: 'missing_reference',
    error: 'Missing Dodo checkout session, payment, or subscription reference.',
  };
}

export async function reconcileDodoProForUser(params: {
  uid: string;
  email: string;
}): Promise<ConfirmDodoPaymentResult> {
  const { uid, email } = params;
  const store = loadStore();
  const cached = store.userSubscriptions[uid];

  if (cached && cached.status === 'active') {
    return {
      verified: true,
      status: 'active',
      sessionId:
        cached.sessionId || cached.subscriptionId || cached.paymentId || `dodo_${uid}`,
      paymentId: cached.paymentId,
      subscriptionId: cached.subscriptionId,
      customerId: cached.customerId,
    };
  }

  if (!getDodoApiKey()) {
    return {
      verified: false,
      status: 'unconfigured',
      error:
        'Dodo Payments credentials are not yet configured on the server.',
    };
  }

  const expectedProductId = getDodoProductId();
  const customersPage = await withDodoClientFallback((client) =>
    client.customers.list({
      email,
      page_size: 10,
    })
  );

  for (const customer of customersPage.items ?? []) {
    if (customer.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
      continue;
    }

    const subsPage = await withDodoClientFallback((client) =>
      client.subscriptions.list({
        customer_id: customer.customer_id,
        status: 'active',
        page_size: 10,
      })
    );

    for (const sub of subsPage.items ?? []) {
      const matchesProduct = verifyProProductMatch({
        expectedProductId,
        productId: sub.product_id,
      });
      if (!matchesProduct) continue;

      const refId = sub.subscription_id;
      const now = new Date().toISOString();
      upsertPaymentRecord({
        uid,
        email,
        sessionId: refId,
        subscriptionId: sub.subscription_id,
        customerId: customer.customer_id,
        planId: 'pro_20',
        status: 'active',
        amountCents: sub.recurring_pre_tax_amount,
        currency: sub.currency,
        lastEventType: 'subscription.reconciled',
        createdAt: now,
        updatedAt: now,
      });

      return {
        verified: true,
        status: 'active',
        sessionId: refId,
        subscriptionId: sub.subscription_id,
        customerId: customer.customer_id,
      };
    }
  }

  return {
    verified: false,
    status: cached?.status ?? 'not_found',
    error: 'No active MarkMate Pro subscription was found for your email in Dodo Payments.',
  };
}

export async function createDodoCustomerPortal(params: {
  uid: string;
  email: string;
  returnUrl: string;
}): Promise<{ portalUrl: string }> {
  const store = loadStore();
  let customerId = store.userSubscriptions[params.uid]?.customerId;

  if (!customerId) {
    const customersPage = await withDodoClientFallback((client) =>
      client.customers.list({
        email: params.email,
        page_size: 5,
      })
    );
    const matched = (customersPage.items ?? []).find(
      (c) => c.email.trim().toLowerCase() === params.email.trim().toLowerCase()
    );
    customerId = matched?.customer_id;
  }

  if (!customerId) {
    throw new Error(
      'No Dodo customer billing profile found for your account yet. Complete checkout first to manage invoices and payment methods.'
    );
  }

  const targetCustomerId = customerId;
  const portal = await withDodoClientFallback((client) =>
    client.customers.customerPortal.create(targetCustomerId, {
      return_url: params.returnUrl,
    })
  );

  const portalUrl = sanitizeExternalCheckoutUrl(portal.link);
  if (!portalUrl) {
    throw new Error('Dodo Payments did not return a valid customer portal URL.');
  }

  return { portalUrl };
}
