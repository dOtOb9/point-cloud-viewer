import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { addLayerToList, createLayerContext, type LayerContext } from "../../app/layer-operations";
import { createPreviewProgram } from "../../app/preview-layer-effects";
import { fakePluginHost } from "../../core/fake-plugin-host";
import type { ViewerLayer } from "../../state/layers";
import { LayerActions } from "./LayerActions";

const info = { pointCount: 10_653_336, min: [0, 0, 0], max: [1, 1, 1], hasColor: true, crs: { name: "", kind: "none" } };

function layersShowing(kind: "none" | "pointCloud" | "measurementWithPointCloud"): LayerContext {
  const layers = createLayerContext({ getRenderer: () => null, getSource: () => null, lastLayerRemoved: () => {}, reportError: () => {} });
  if (kind === "none") return layers;
  const cloud = { id: "layer-1", name: "autzen-classified.copc.laz", visible: true, colorMode: "rgb", pointShape: "round", pointSize: 4, info, nodeCount: 1 };
  addLayerToList(layers, cloud as unknown as ViewerLayer);
  if (kind === "measurementWithPointCloud") {
    const measurement = { ...cloud, id: "layer-2", name: "距離 1", measurement: { kind: "distance", points: [], up: [0, 0, 1] } };
    addLayerToList(layers, measurement as unknown as ViewerLayer);
  }
  return layers;
}

function LayerActionsShowing({ kind }: { kind: "none" | "pointCloud" | "measurementWithPointCloud" }) {
  const [shown] = useState(() => ({
    layers: layersShowing(kind),
    preview: createPreviewProgram({
      getRenderer: () => null,
      getSource: () => null,
      addLayerToList: () => {},
      removeLayer: () => {},
      reportError: () => {},
      pointShape: "round",
    }),
    pluginHost: fakePluginHost(),
  }));
  return <LayerActions {...shown} />;
}

const meta = {
  component: LayerActionsShowing,
  parameters: { controls: { include: [] } },
} satisfies Meta<typeof LayerActionsShowing>;

export default meta;

type Story = StoryObj<typeof meta>;

export const PointCloudSelected: Story = { name: "点群を選んでいる", args: { kind: "pointCloud" } };
export const MeasurementSelected: Story = { name: "計測を選んでいる（見た目は押せる）", args: { kind: "measurementWithPointCloud" } };
export const NoLayer: Story = { name: "レイヤーが無い", args: { kind: "none" } };
