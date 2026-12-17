import { useEffect, useState, type RefObject } from "react";
import { createCanvasTools, listenToCanvas, sampleCameraEveryFrame, type CanvasTools } from "../app/canvas-tools";
import { createStore } from "../app/store";
import type { CopcViewerState } from "./useCopcViewer";
import { useProgramModel } from "./useProgramModel";

export interface CanvasToolsInputs {
  viewer: Pick<CopcViewerState, "toolContext" | "getViewSnapshot" | "pickPoint" | "addMeasurement">;
  canvasRef: RefObject<HTMLCanvasElement | null>;
}

export function useCanvasTools(inputs: CanvasToolsInputs): CanvasTools {
  const { viewer, canvasRef } = inputs;
  const [latestToolContext] = useState(() => createStore(viewer.toolContext));
  useEffect(() => latestToolContext.set(viewer.toolContext), [latestToolContext, viewer.toolContext]);

  const [tools] = useState(() =>
    createCanvasTools({
      getCanvas: () => inputs.canvasRef.current,
      getViewSnapshot: viewer.getViewSnapshot,
      pickPoint: viewer.pickPoint,
      addMeasurement: viewer.addMeasurement,
      getToolContext: latestToolContext.get,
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
