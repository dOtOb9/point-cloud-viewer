import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { addLayerToList, createLayerContext, type LayerContext } from "../../app/layer-operations";
import type { Program } from "../../plugin-api";
import type { ViewModel, ViewMsg } from "../../plugins/view/model";
import { ViewpointSection } from "../../plugins/view/view/ViewpointSection";
import type { ViewerLayer } from "../../state/layers";
import { AppearanceDialog } from "./AppearanceDialog";

const info = { pointCount: 10_653_336, min: [0, 0, 0], max: [1, 1, 1], hasColor: true, crs: { epsg: 2992, name: "NAD83 / Oregon GIC Lambert (ft)", kind: "other" } };

function layersShowing(kind: "pointCloud" | "measurement"): LayerContext {
  const layers = createLayerContext({ getRenderer: () => null, getSource: () => null, lastLayerRemoved: () => {}, reportError: () => {} });
  const cloud = { id: "layer-1", name: "autzen-classified.copc.laz", visible: true, colorMode: "rgb", pointShape: "round", pointSize: 4, info, nodeCount: 1 };
  addLayerToList(layers, cloud as unknown as ViewerLayer);
  if (kind === "measurement") {
    const measurement = { ...cloud, id: "layer-2", name: "距離 1", measurement: { kind: "distance", points: [], up: [0, 0, 1] } };
    addLayerToList(layers, measurement as unknown as ViewerLayer);
  }
  return layers;
}

const viewpointModel: ViewModel = { pointCloud: true, view: { projection: "perspective", preset: "isometric", rendererHasLayers: true } };

const viewpointProgram: Program<ViewModel, ViewMsg> = {
  getModel: () => viewpointModel,
  dispatch: () => {},
  subscribe: () => () => {},
};

function AppearanceDialogShowing({ kind }: { kind: "pointCloud" | "measurement" }) {
  const [layers] = useState(() => layersShowing(kind));
  return (
    <AppearanceDialog layers={layers} open onClose={() => {}}>
      <ViewpointSection program={viewpointProgram} />
    </AppearanceDialog>
  );
}

const meta = {
  component: AppearanceDialogShowing,
  parameters: { controls: { include: [] } },
} satisfies Meta<typeof AppearanceDialogShowing>;

export default meta;

type Story = StoryObj<typeof meta>;

export const PointCloudSelected: Story = { name: "点群を選んでいる（見た目と視点）", args: { kind: "pointCloud" } };
export const MeasurementSelected: Story = { name: "計測を選んでいる（視点だけ）", args: { kind: "measurement" } };
