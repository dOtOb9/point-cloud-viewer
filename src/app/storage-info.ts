import type { OpfsUsageBreakdown, QuotaEstimate } from "../datasource/web/opfs";
import { createStore, type Store } from "./store";

export interface OpfsStorageInfo {
  quotaBytes: number;
  usageBytes: number;
  persisted: boolean;
  breakdown: OpfsUsageBreakdown;
}

export interface StorageInfoDeps {
  hasOpfs: boolean;
  estimateQuota: () => Promise<QuotaEstimate>;
  getUsageBreakdown: () => Promise<OpfsUsageBreakdown>;
  isPersisted: () => Promise<boolean>;
  askToPersist: () => Promise<unknown>;
}

export interface StorageInfoContext extends StorageInfoDeps {
  state: Store<OpfsStorageInfo | null>;
}

export function createStorageInfoContext(deps: StorageInfoDeps): StorageInfoContext {
  return { ...deps, state: createStore<OpfsStorageInfo | null>(null) };
}

export async function refreshStorageInfo(ctx: StorageInfoContext): Promise<void> {
  if (!ctx.hasOpfs) return;
  try {
    const [estimate, breakdown, persisted] = await Promise.all([ctx.estimateQuota(), ctx.getUsageBreakdown(), ctx.isPersisted()]);
    ctx.state.set({ quotaBytes: estimate.quota, usageBytes: estimate.usage, persisted, breakdown });
  } catch (e: unknown) {
    console.error("refreshOpfsStorageInfo failed", e);
  }
}

export async function requestPersistentStorage(ctx: StorageInfoContext): Promise<void> {
  if (ctx.hasOpfs) {
    try {
      await ctx.askToPersist();
    } catch (e: unknown) {
      console.error("ensurePersistentStorage failed", e);
    }
  }
  await refreshStorageInfo(ctx);
}
