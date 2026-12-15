import { lastAllocationFailureMessage } from "../../wasm/pcv-wasm/pcv_wasm.js";
import type { ConversionStageBreakdownDto } from "../conversion-dto";

export interface FinishResultDto {
  point_count: number;
  stage_timings: ConversionStageBreakdownDto;
  warnings?: string[];
}

export const CONVERT_BATCH_SIZE = 64 * 1024;

export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function describeConversionFailure(err: unknown): string {
  const baseMessage = err instanceof Error ? err.message : String(err);
  const looksLikeWasmTrap = /unreachable/i.test(baseMessage) || /RuntimeError/i.test(baseMessage);
  if (!looksLikeWasmTrap) return baseMessage;

  let allocationFailureMessage: string | null | undefined;
  try {
    allocationFailureMessage = lastAllocationFailureMessage();
  } catch {
    allocationFailureMessage = undefined;
  }
  if (allocationFailureMessage) {
    return `${baseMessage}(${allocationFailureMessage})`;
  }
  return `${baseMessage}(メモリ不足の可能性があります。詳しい情報がブラウザの開発者ツールのConsoleに出ている場合があるので確認してください)`;
}
