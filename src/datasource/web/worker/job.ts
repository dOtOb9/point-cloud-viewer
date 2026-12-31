import { lastAllocationFailureMessage } from "../../../wasm/pcv-wasm/pcv_wasm.js";
import type { ConversionStageBreakdownDto } from "../../api/conversion-dto";
import type { TrappedDuring } from "../web-protocol";
import { isWasmTrap } from "../worker-recovery";
import { workerState } from "./state";

export interface FinishResultDto {
  point_count: number;
  stage_timings: ConversionStageBreakdownDto;
  warnings?: string[];
}

export const CONVERT_BATCH_SIZE = 64 * 1024;

export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function describeConversionFailure(err: unknown, during: TrappedDuring = "job"): string {
  const baseMessage = err instanceof Error ? err.message : String(err);
  if (!isWasmTrap(err)) return baseMessage;
  workerState.trappedDuring = during;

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
