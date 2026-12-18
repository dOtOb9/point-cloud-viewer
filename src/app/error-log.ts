import { GpuErrorLog, type GpuErrorEntry, type GpuErrorSource } from "../renderer/gpu-error-log";
import { mergeErrorHistory } from "../state/error-history";
import { createStore, type Store } from "./store";

export interface ErrorLogState {
  current: GpuErrorEntry[];
  history: GpuErrorEntry[];
}

export interface ErrorLogActions {
  state: Store<ErrorLogState>;
  reportError: (message: string, source?: GpuErrorSource) => void;
  dismissGpuError: (id: number) => void;
}

export function createErrorLog(): ErrorLogActions {
  const log = new GpuErrorLog();
  const state = createStore<ErrorLogState>({ current: [], history: [] });
  return {
    state,
    reportError: (message, source) => {
      log.report(message, undefined, source);
      const current = log.list();
      state.set({ current, history: mergeErrorHistory(state.get().history, current) });
    },
    dismissGpuError: (id) => {
      log.dismiss(id);
      state.set({ ...state.get(), current: log.list() });
    },
  };
}
