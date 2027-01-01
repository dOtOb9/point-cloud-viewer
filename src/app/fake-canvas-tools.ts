import type { Vec3 } from "../state/measure";
import { createCanvasTools, type CanvasTools } from "./canvas-tools";
import type { CanvasPoint } from "./measure-tool";
import type { PointCloudToolsContext } from "./point-cloud-tools";

const SAME_AS_WORLD = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function createFakeCanvasTools(pickPoint: (at: CanvasPoint) => Vec3 | null = () => null): CanvasTools {
  const toolContext = {
    getLayersState: () => ({ layers: [], selectedLayerId: null }),
    reportError: () => {},
  } as unknown as PointCloudToolsContext;
  return createCanvasTools({
    getCanvas: () => null,
    getViewSnapshot: () => ({ viewProj: [...SAME_AS_WORLD], up: [0, 0, 1] }),
    pickPoint: async (x, y) => {
      const point = pickPoint({ x, y });
      return point && { point };
    },
    addMeasurement: () => {},
    selectLayer: () => {},
    setDoubleTapFlyAllowed: () => {},
    getToolContext: () => toolContext,
  });
}

export function cuttingWith(vertices: readonly CanvasPoint[]): CanvasTools {
  const tools = createFakeCanvasTools();
  tools.layerTool.dispatch({ type: "toggled", mode: "select" });
  for (const at of vertices) tools.layerTool.dispatch({ type: "canvasClicked", at, viewProj: SAME_AS_WORLD });
  return tools;
}

export function drawingSectionThrough(points: readonly (Vec3 | null)[]): CanvasTools {
  const waiting = [...points];
  const tools = createFakeCanvasTools(() => waiting.shift() ?? null);
  tools.layerTool.dispatch({ type: "toggled", mode: "section" });
  points.forEach((_, i) => tools.layerTool.dispatch({ type: "canvasClicked", at: { x: i, y: 0 }, viewProj: SAME_AS_WORLD }));
  return tools;
}

export function measuringWith(kind: "distance" | "height" | "area", pickedCount: number): CanvasTools {
  const tools = createFakeCanvasTools((at) => [at.x, at.y, 0]);
  tools.measure.dispatch({ type: "toggled", kind });
  for (let i = 0; i < pickedCount; i++) tools.measure.dispatch({ type: "canvasClicked", at: { x: i * 10, y: i * i } });
  return tools;
}
