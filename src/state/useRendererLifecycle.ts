import { useEffect, type RefObject } from "react";
import { TauriSource, reportToBackendConsole } from "../datasource/tauri/tauri";
import { WebSource } from "../datasource/web/web";
import { isTauriEnvironment } from "../datasource/api/environment";
import type { DataSource } from "../datasource/api/DataSource";
import { PointCloudRenderer, type RenderStats } from "../renderer/point-cloud-renderer";
import { attachViewRenderer, detachViewRenderer, type ViewContext } from "../app/view";
import { readStoredAnimationEnabled } from "./motion-setting";
import { getLocalStorage } from "./setting-storage";
import { formatStatsSummary } from "./stats-summary";
import type { GpuErrorSource } from "../renderer/gpu-error-log";
import type { ClassSet } from "../renderer/classification-set";

export interface RendererLifecycleCallbacks {
  onStats: (stats: RenderStats) => void;
  reportError: (message: string, source?: GpuErrorSource) => void;
  setError: (message: string) => void;
  onLayerClasses: (layerId: string, found: ClassSet) => void;
}

export interface RendererLifecycleRefs {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  rendererRef: RefObject<PointCloudRenderer | null>;
  sourceRef: RefObject<DataSource | null>;
  viewContext: ViewContext;
}

export function useRendererLifecycle(
  { canvasRef, rendererRef, sourceRef, viewContext }: RendererLifecycleRefs,
  { onStats, reportError, setError, onLayerClasses }: RendererLifecycleCallbacks,
): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new PointCloudRenderer(canvas);
    const source: DataSource = isTauriEnvironment() ? new TauriSource() : new WebSource();
    rendererRef.current = renderer;
    sourceRef.current = source;
    renderer.setAnimationEnabled(readStoredAnimationEnabled(getLocalStorage()));
    attachViewRenderer(viewContext, renderer);
    viewContext.mapTileSource.set(source);
    if (typeof location !== "undefined" && new URLSearchParams(location.search).has("pcvDebug")) {
      (window as unknown as { __pcvRenderer?: unknown }).__pcvRenderer = renderer;
    }

    renderer.onStatsUpdate((s) => {
      onStats(s);
      reportToBackendConsole(formatStatsSummary(s)).catch((e) => console.error("reportToBackendConsole failed", e));
    });

    renderer.onLayerClassesReported(onLayerClasses);

    renderer.onGpuErrorReported((message) => {
      reportError(message);
      reportToBackendConsole(`[gpu-error] ${message}`).catch((e) => console.error("reportToBackendConsole failed", e));
    });

    renderer.onNodeLoadErrorReported((message) => {
      reportError(message, "node-read");
      reportToBackendConsole(`[node-load-error] ${message}`).catch((e) =>
        console.error("reportToBackendConsole failed", e),
      );
    });

    let cancelled = false;
    renderer
      .init()
      .then(() => {
        if (cancelled) return;
        renderer.start();
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(String(e));
      });

    let fitted = { width: 0, height: 0 };
    const fitToCanvas = () => {
      fitted = { width: canvas.clientWidth, height: canvas.clientHeight };
      renderer.resize(fitted.width, fitted.height);
    };
    const canvasSize = new ResizeObserver(() => {
      if (canvas.clientWidth !== fitted.width || canvas.clientHeight !== fitted.height) fitToCanvas();
    });
    canvasSize.observe(canvas);
    window.addEventListener("resize", fitToCanvas);
    fitToCanvas();

    return () => {
      cancelled = true;
      canvasSize.disconnect();
      window.removeEventListener("resize", fitToCanvas);
      detachViewRenderer(viewContext);
      viewContext.mapTileSource.set(null);
      renderer.dispose();
    };
  }, [canvasRef, rendererRef, sourceRef, viewContext, onStats, reportError, setError, onLayerClasses]);
}
