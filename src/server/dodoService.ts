import DodoPayments from 'dodopayments';

const verifiedSessions = new Map<string, { uid?: string; verifiedAt: string }>();

function getDodoEnvironment(): 'test_mode' | 'live_mode' {
  return process.env.DODO_PAYMENTS_ENV === 'live_mode'
    ? 'live_mode'
    : 'test_mode';
}

function createDodoClient(): DodoPayments {
  const apiKey = process.env.DODO_PAYMENTS_API_KEY;
  if (!apiKey) {
    throw new Error(
      'DODO_PAYMENTS_API_KEY is not configured. Add it in Settings > Secrets to enable Dodo Payments checkout.'
    );
  }
  return new DodoPayments({
    bearerToken: apiKey,
    webhookKey: process.env.DODO_PAYMENTS_WEBHOOK_KEY || undefined,
    environment: getDodoEnvironment(),
  });
}

export function getDodoStatus() {
  const hasApiKey = Boolean(process.env.DODO_PAYMENTS_API_KEY);
  const hasProductId = Boolean(process.env.DODO_PRO_PRODUCT_ID);
  const hasWebhookKey = Boolean(process.env.DODO_PAYMENTS_WEBHOOK_KEY);
  return {
    configured: hasApiKey && hasProductId,
    webhookConfigured: hasWebhookKey,
    environment: getDodoEnvironment(),
    priceUsd: 20,
    monthlyLimit: 50,
  };
}

export async function createDodoProCheckout(params: {
  uid: string;
  email: string;
  name?: string;
  returnUrl: string;
}): Promise<{ checkoutUrl: string; sessionId: string }> {
  const productId = process.env.DODO_PRO_PRODUCT_ID;
  if (!productId) {
    throw new Error(
      'DODO_PRO_PRODUCT_ID is not configured. Set your $20/mo MarkMate Pro product ID in Settings > Secrets.'
    );
  }

  const client = createDodoClient();
  const session = await client.checkoutSessions.create({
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
    metadata: {
      firebase_uid: params.uid,
      plan_id: 'pro_20',
    },
    return_url: params.returnUrl,
  });

  if (!session.checkout_url) {
    throw new Error('Dodo Payments did not return a checkout URL.');
  }

  return {
    checkoutUrl: session.checkout_url,
    sessionId: session.session_id,
  };
}

export function handleDodoWebhookRaw(
  rawBody: string,
  headers: Record<string, string>
): { eventType: string; sessionId?: string } {
  const webhookKey = process.env.DODO_PAYMENTS_WEBHOOK_KEY;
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

  if (
    event.type === 'payment.succeeded' ||
    event.type === 'subscription.active' ||
    event.type === 'subscription.renewed'
  ) {
    const data = event.data as unknown as {
      checkout_session_id?: string;
      payment_id?: string;
      subscription_id?: string;
      metadata?: Record<string, string>;
    };
    const key =
      data.checkout_session_id || data.subscription_id || data.payment_id;
    if (key) {
      verifiedSessions.set(key, {
        uid: data.metadata?.firebase_uid,
        verifiedAt: new Date().toISOString(),
      });
    }
    return { eventType: event.type, sessionId: key };
  }

  return { eventType: event.type };
}

export async function confirmDodoSession(
  sessionId: string,
  uid: string
): Promise<{ verified: boolean; sessionId: string }> {
  const cached = verifiedSessions.get(sessionId);
  if (cached && (!cached.uid || cached.uid === uid)) {
    return { verified: true, sessionId };
  }

  const client = createDodoClient();
  const session = await client.checkoutSessions.retrieve(sessionId);
  const status = (session as unknown as { payment_status?: string })
    .payment_status;

  if (status === 'succeeded' || status === 'paid' || status === 'active') {
    verifiedSessions.set(sessionId, {
      uid,
      verifiedAt: new Date().toISOString(),
    });
    return { verified: true, sessionId };
  }

  return { verified: false, sessionId };
}
