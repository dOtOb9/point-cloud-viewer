import type { LatestRelease, UpdateDownloadProgress } from "../datasource/api/update-check";
import { isNewerVersion } from "../datasource/api/version-compare";
import { createStore, type Store } from "./store";

export type UpdateStatus = "disabled" | "checking" | "none" | "available" | "dismissed";

export type UpdateInstall =
  | { phase: "idle" }
  | { phase: "downloading"; percent: number | null }
  | { phase: "downloaded" }
  | { phase: "installing" }
  | { phase: "failed"; message: string };

export interface UpdateCheckModel {
  enabled: boolean;
  phase: "checking" | "done";
  dismissed: boolean;
  latest: LatestRelease | null;
  currentVersion: string | null;
  install: UpdateInstall;
}

export interface UpdateCheckDeps {
  checkingAllowed: boolean;
  getAppVersion: () => Promise<string>;
  fetchLatestRelease: () => Promise<LatestRelease | null>;
  openReleasePage: (url: string) => Promise<void>;
  downloadUpdate: (onProgress: (progress: UpdateDownloadProgress) => void) => Promise<void>;
  installDownloadedUpdate: () => Promise<void>;
  saveEnabled: (enabled: boolean) => void;
}

export interface UpdateCheckContext extends UpdateCheckDeps {
  state: Store<UpdateCheckModel>;
  checks: { generation: number };
}

export function createUpdateCheckContext(deps: UpdateCheckDeps, enabled: boolean): UpdateCheckContext {
  return {
    ...deps,
    state: createStore<UpdateCheckModel>({
      enabled,
      phase: "checking",
      dismissed: false,
      latest: null,
      currentVersion: null,
      install: { phase: "idle" },
    }),
    checks: { generation: 0 },
  };
}

export function updateStatus(model: UpdateCheckModel, checkingAllowed: boolean): UpdateStatus {
  if (!checkingAllowed || !model.enabled) return "disabled";
  if (model.phase === "checking") return "checking";
  if (model.dismissed) return "dismissed";
  return model.latest ? "available" : "none";
}

function patch(ctx: UpdateCheckContext, change: Partial<UpdateCheckModel>): void {
  ctx.state.set({ ...ctx.state.get(), ...change });
}

export async function checkForUpdateIfEnabled(ctx: UpdateCheckContext): Promise<void> {
  if (!ctx.checkingAllowed || !ctx.state.get().enabled) return;
  const generation = ++ctx.checks.generation;
  patch(ctx, { phase: "checking", dismissed: false });
  if (ctx.state.get().install.phase === "failed") patch(ctx, { install: { phase: "idle" } });
  try {
    const [version, release] = await Promise.all([ctx.getAppVersion(), ctx.fetchLatestRelease()]);
    if (ctx.checks.generation !== generation) return;
    patch(ctx, {
      currentVersion: version,
      latest: release && isNewerVersion(version, release.tagName) ? release : null,
      phase: "done",
    });
  } catch {
    if (ctx.checks.generation === generation) patch(ctx, { phase: "done" });
  }
}

export function stopUpdateChecks(ctx: UpdateCheckContext): void {
  ctx.checks.generation += 1;
}

export function setUpdateCheckEnabled(ctx: UpdateCheckContext, enabled: boolean): void {
  const wasEnabled = ctx.state.get().enabled;
  patch(ctx, { enabled });
  ctx.saveEnabled(enabled);
  if (enabled && !wasEnabled) void checkForUpdateIfEnabled(ctx);
  if (!enabled && wasEnabled) stopUpdateChecks(ctx);
}

export function dismissUpdate(ctx: UpdateCheckContext): void {
  patch(ctx, { dismissed: true });
}

export async function openLatestRelease(ctx: UpdateCheckContext): Promise<void> {
  const { latest } = ctx.state.get();
  if (latest) await ctx.openReleasePage(latest.htmlUrl);
}

export function downloadPercent({ receivedBytes, totalBytes }: UpdateDownloadProgress): number | null {
  if (!totalBytes) return null;
  return Math.min(100, Math.floor((receivedBytes / totalBytes) * 100));
}

export async function downloadLatestUpdate(ctx: UpdateCheckContext): Promise<void> {
  const { phase } = ctx.state.get().install;
  if (phase !== "idle" && phase !== "failed") return;
  patch(ctx, { install: { phase: "downloading", percent: null } });
  try {
    await ctx.downloadUpdate((progress) => {
      const { install } = ctx.state.get();
      const percent = downloadPercent(progress);
      if (install.phase === "downloading" && install.percent !== percent) patch(ctx, { install: { phase: "downloading", percent } });
    });
    patch(ctx, { install: { phase: "downloaded" }, dismissed: false });
  } catch (e) {
    patch(ctx, { install: { phase: "failed", message: String(e) }, dismissed: false });
  }
}

export async function installDownloadedUpdate(ctx: UpdateCheckContext): Promise<void> {
  if (ctx.state.get().install.phase !== "downloaded") return;
  patch(ctx, { install: { phase: "installing" } });
  try {
    await ctx.installDownloadedUpdate();
  } catch (e) {
    patch(ctx, { install: { phase: "failed", message: String(e) } });
  }
}
