import { useEffect, useState } from "react";
import { hasWorkToLose, pressBackButton } from "../app/back-button";
import type { CanvasTools } from "../app/canvas-tools";
import type { LayerContext } from "../app/layer-operations";
import { createStore, type Store } from "../app/store";
import { exitApp, onAndroidBackButton } from "../datasource/tauri/tauri";
import type { ViewerStatus } from "./viewer-status";

export interface BackButtonInputs {
  canvasTools: CanvasTools;
  layers: LayerContext;
  getStatus: () => ViewerStatus;
}

export interface BackButtonHook {
  askingToExit: Store<boolean>;
  exit: () => void;
}

export function useBackButton({ canvasTools, layers, getStatus }: BackButtonInputs): BackButtonHook {
  const [hook] = useState<BackButtonHook>(() => ({
    askingToExit: createStore(false),
    exit: () => void exitApp().catch((e: unknown) => layers.reportError(`アプリを終了できませんでした: ${String(e)}`)),
  }));

  useEffect(() => {
    let stopped = false;
    let stopListening = () => {};
    onAndroidBackButton(() =>
      pressBackButton({
        canvasTools,
        hasWorkToLose: () => hasWorkToLose(layers.state.get().layers.length, getStatus()),
        askBeforeExit: () => hook.askingToExit.set(true),
        exitApp: hook.exit,
      }),
    )
      .then((stop) => {
        if (stopped) stop();
        else stopListening = stop;
      })
      .catch((e: unknown) => layers.reportError(`「戻る」の操作を受け取れません: ${String(e)}`));
    return () => {
      stopped = true;
      stopListening();
    };
  }, [canvasTools, layers, getStatus, hook]);

  return hook;
}
