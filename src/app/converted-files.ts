import type { ConvertedFile } from "../datasource/converted-files";
import type { GpuErrorSource } from "../renderer/gpu-error-log";
import { createStore, type Store } from "./store";

export interface ConvertedFilesState {
  files: ConvertedFile[] | null;
  error: string | null;
}

export interface ConvertedFilesDeps {
  list: () => Promise<ConvertedFile[]>;
  remove: (ids: string[]) => Promise<void>;
  reportError: (message: string, source: GpuErrorSource) => void;
}

export interface ConvertedFilesContext extends ConvertedFilesDeps {
  state: Store<ConvertedFilesState>;
}

export function createConvertedFilesContext(deps: ConvertedFilesDeps): ConvertedFilesContext {
  return { ...deps, state: createStore<ConvertedFilesState>({ files: null, error: null }) };
}

function failWith(ctx: ConvertedFilesContext, cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  ctx.reportError(message, "storage");
  return message;
}

export async function refreshConvertedFiles(ctx: ConvertedFilesContext): Promise<void> {
  ctx.state.set({ files: ctx.state.get().files, error: null });
  try {
    ctx.state.set({ files: await ctx.list(), error: null });
  } catch (e: unknown) {
    ctx.state.set({ files: ctx.state.get().files, error: failWith(ctx, e) });
  }
}

export async function removeConvertedFilesAndRefresh(ctx: ConvertedFilesContext, targets: ConvertedFile[]): Promise<void> {
  let removalError: string | null = null;
  try {
    await ctx.remove(targets.map((file) => file.id));
  } catch (e: unknown) {
    removalError = failWith(ctx, e);
  }
  await refreshConvertedFiles(ctx);
  if (removalError !== null) ctx.state.set({ files: ctx.state.get().files, error: removalError });
}

export function removableFiles(files: ConvertedFile[]): ConvertedFile[] {
  return files.filter((file) => !file.inUse);
}

export function totalSizeBytes(files: ConvertedFile[]): number {
  return files.reduce((total, file) => total + file.sizeBytes, 0);
}
