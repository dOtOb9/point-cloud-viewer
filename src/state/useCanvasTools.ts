import { useEffect, useState, type RefObject } from "react";
import { createCanvasTools, listenToCanvas, sampleCameraEveryFrame, type CanvasTools } from "../app/canvas-tools";
import { addMeasurement, selectLayer } from "../app/layer-operations";
import type { CopcViewerState } from "./useCopcViewer";
import { useProgramModel } from "./useProgramModel";

export interface CanvasToolsInputs {
  viewer: Pick<CopcViewerState, "tools" | "layers" | "getViewSnapshot" | "pickPoint" | "setDoubleTapFlyAllowed">;
  canvasRef: RefObject<HTMLCanvasElement | null>;
}

export function useCanvasTools(inputs: CanvasToolsInputs): CanvasTools {
  const { viewer, canvasRef } = inputs;
  const [tools] = useState(() =>
    createCanvasTools({
      getCanvas: () => inputs.canvasRef.current,
      getViewSnapshot: viewer.getViewSnapshot,
      pickPoint: viewer.pickPoint,
      addMeasurement: (measurement) => addMeasurement(viewer.layers, measurement),
      selectLayer: (id) => selectLayer(viewer.layers, id),
      setDoubleTapFlyAllowed: viewer.setDoubleTapFlyAllowed,
      getToolContext: () => viewer.tools.toolContext,
    }),
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    return canvas ? listenToCanvas(tools, canvas) : undefined;
  }, [tools, canvasRef]);

  const drawingPolygon = useProgramModel(tools.layerTool).polygon !== null;
  useEffect(() => (drawingPolygon ? sampleCameraEveryFrame(tools) : undefined), [tools, drawingPolygon]);

  return tools;
}
