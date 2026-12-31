import { useEffect } from "react";
import { addLayerToState, type ViewerLayer } from "../../state/layers";
import { useCanvasTools } from "../../state/useCanvasTools";
import { useCopcViewer } from "../../state/useCopcViewer";
import { useRasterWindow } from "../../state/useRasterWindow";

const SAMPLE_CLOUD: ViewerLayer = {
  id: "layer-1",
  name: "sample.copc.laz",
  info: { pointCount: 1_000_000, min: [0, 0, 0], max: [100, 100, 10], scale: [0.001, 0.001, 0.001], offset: [0, 0, 0], hasColor: true, crs: { name: "", kind: "none" } },
  nodeCount: 1,
  visible: true,
  colorMode: "rgb",
  pointShape: "round",
  pointSize: 1,
  cloudId: 1,
  sourcePath: "sample.copc.laz",
  conversionBreakdownText: null,
  download: null,
};

export function useViewerWithoutCanvas(withSampleCloud: boolean) {
  const [canvasRef, viewer] = useCopcViewer();
  const canvasTools = useCanvasTools({ viewer, canvasRef });
  const raster = useRasterWindow(viewer.tools.toolContext);
  const { state } = viewer.layers;
  useEffect(() => {
    if (withSampleCloud) state.set(addLayerToState({ layers: [], selectedLayerId: null }, SAMPLE_CLOUD));
  }, [state, withSampleCloud]);
  return { viewer, canvasTools, raster };
}
