import { useState } from "react";
import { createErrorLog } from "../app/error-log";
import type { GpuErrorEntry, GpuErrorSource } from "../renderer/gpu-error-log";
import { useStore } from "./useStore";

export interface ErrorLog {
  gpuErrors: GpuErrorEntry[];
  errorHistory: GpuErrorEntry[];
  reportError: (message: string, source?: GpuErrorSource) => void;
  dismissGpuError: (id: number) => void;
}

export function useErrorLog(): ErrorLog {
  const [log] = useState(createErrorLog);
  const { current, history } = useStore(log.state);
  return { gpuErrors: current, errorHistory: history, reportError: log.reportError, dismissGpuError: log.dismissGpuError };
}
