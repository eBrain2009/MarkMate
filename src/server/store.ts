import fs from 'fs';
import path from 'path';
import type { PastPaper, SubscriptionState } from '../types.ts';
import { FREE_PREVIEW_LIMIT } from '../utils/quota.ts';

export interface AppStore {
  papers: PastPaper[];
  subscription: SubscriptionState;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'markmate-store.json');

function createEmptySubscription(): SubscriptionState {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  );
  return {
    planId: 'starter_free',
    planName: 'Starter Preview',
    priceUsdMonthly: 0,
    checksLimit: FREE_PREVIEW_LIMIT,
    checksUsed: 0,
    billingCycleStart: start.toISOString(),
    billingCycleEnd: end.toISOString(),
    status: 'active',
    ledger: [],
  };
}

function ensureSafeStorePath(): string {
  if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store file path');
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  return STORE_PATH;
}

export function loadStore(): AppStore {
  const filePath = ensureSafeStorePath();
  if (!fs.existsSync(filePath)) {
    const initial: AppStore = {
      papers: [],
      subscription: createEmptySubscription(),
    };
    saveStore(initial);
    return initial;
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppStore>;
    if (!Array.isArray(parsed.papers) || !parsed.subscription) {
      throw new Error('Corrupt store shape');
    }
    return {
      papers: parsed.papers,
      subscription: parsed.subscription,
    };
  } catch {
    const fallback: AppStore = {
      papers: [],
      subscription: createEmptySubscription(),
    };
    saveStore(fallback);
    return fallback;
  }
}

export function saveStore(store: AppStore): void {
  const filePath = ensureSafeStorePath();
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}
