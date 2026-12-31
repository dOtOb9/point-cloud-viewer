import { describe, expect, it, vi } from "vitest";
import type { OpfsUsageBreakdown } from "../datasource/web/opfs";
import { createStorageInfoContext, refreshStorageInfo, requestPersistentStorage, type StorageInfoDeps } from "./storage-info";

const BREAKDOWN = { cachedConversions: [], scratchDirs: [] } as unknown as OpfsUsageBreakdown;

function deps(overrides: Partial<StorageInfoDeps> = {}): StorageInfoDeps {
  return {
    hasOpfs: true,
    estimateQuota: async () => ({ quota: 100, usage: 40 }),
    getUsageBreakdown: async () => BREAKDOWN,
    isPersisted: async () => false,
    askToPersist: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("storage info", () => {
  it("reads the quota, usage, breakdown and persistence into the store", async () => {
    const ctx = createStorageInfoContext(deps());
    await refreshStorageInfo(ctx);
    expect(ctx.state.get()).toEqual({ quotaBytes: 100, usageBytes: 40, persisted: false, breakdown: BREAKDOWN });
  });

  it("does nothing on the desktop, which has no OPFS", async () => {
    const d = deps({ hasOpfs: false });
    const ctx = createStorageInfoContext(d);
    await requestPersistentStorage(ctx);
    expect(ctx.state.get()).toBeNull();
    expect(d.askToPersist).not.toHaveBeenCalled();
  });

  it("keeps the last reading when a refresh fails", async () => {
    let fail = false;
    const ctx = createStorageInfoContext(deps({ estimateQuota: async () => (fail ? Promise.reject(new Error("x")) : { quota: 1, usage: 0 }) }));
    await refreshStorageInfo(ctx);
    fail = true;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await refreshStorageInfo(ctx);
    error.mockRestore();
    expect(ctx.state.get()?.quotaBytes).toBe(1);
  });

  it("asks to persist and then reads again, even when asking fails", async () => {
    let persisted = false;
    const askToPersist = vi.fn(async () => {
      persisted = true;
      throw new Error("denied");
    });
    const ctx = createStorageInfoContext(deps({ askToPersist, isPersisted: async () => persisted }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await requestPersistentStorage(ctx);
    error.mockRestore();
    expect(askToPersist).toHaveBeenCalled();
    expect(ctx.state.get()?.persisted).toBe(true);
  });
});
