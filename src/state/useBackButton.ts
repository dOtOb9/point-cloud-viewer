import { useEffect, useState } from "react";
import { pressBackButton } from "../app/back-button";
import type { CanvasTools } from "../app/canvas-tools";
import type { LayerContext } from "../app/layer-operations";
import { hasConvertingPreview } from "../app/preview-layer";
import type { PreviewProgram } from "../app/preview-layer-effects";
import { exitApp, onAndroidBackButton } from "../datasource/tauri";
import { createStore, type Store } from "../app/store";

export interface BackButtonInputs {
  canvasTools: CanvasTools;
  layers: LayerContext;
  preview: PreviewProgram;
}

export function useBackButton({ canvasTools, layers, preview }: BackButtonInputs): Store<boolean> {
  const [askingToExit] = useState(() => createStore(false));

  useEffect(() => {
    let stopped = false;
    let stopListening = () => {};
    const hasWorkToLose = () => layers.state.get().layers.length > 0 || hasConvertingPreview(preview.getModel());
    onAndroidBackButton(() =>
      pressBackButton({ canvasTools, hasWorkToLose, askBeforeExit: () => askingToExit.set(true), exitApp: () => void exitApp() }),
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
  }, [canvasTools, layers, preview, askingToExit]);

  return askingToExit;
}
