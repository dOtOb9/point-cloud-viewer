import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { addLayerToList, createLayerContext } from "../../app/layer-operations";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import type { ViewerLayer } from "../../state/layers";
import { LayerInfoSection } from "./LayerInfoSection";

const info = {
  pointCount: 10_653_336,
  min: [193724.11, 258739.28, 123.79],
  max: [194768.34, 260158.28, 187.53],
  hasColor: true,
  crs: { epsg: 2992, name: "NAD83 / Oregon GIC Lambert (ft)", kind: "other" },
};

function LayerInfoWithOwnStore({ hiddenClasses }: { hiddenClasses: bigint }) {
  const [layers] = useState(() => {
    const context = createLayerContext({ getRenderer: () => null, getSource: () => null, lastLayerRemoved: () => {}, reportError: () => {} });
    const foundClasses = (1n << 2n) | (1n << 6n);
    const layer = { id: "layer-1", name: "autzen-classified.copc.laz", visible: true, info, foundClasses, hiddenClasses };
    addLayerToList(context, layer as unknown as ViewerLayer);
    return context;
  });
  return (
    <div className="w-64">
      <LayerInfoSection layers={layers} status={{ kind: "ready" }} toolContext={{} as PointCloudToolsContext} isBrowser />
    </div>
  );
}

const meta = {
  component: LayerInfoWithOwnStore,
  parameters: { controls: { include: [] } },
} satisfies Meta<typeof LayerInfoWithOwnStore>;

export default meta;

type Story = StoryObj<typeof meta>;

export const AllShown: Story = { args: { hiddenClasses: 0n } };
export const PartlyHidden: Story = { args: { hiddenClasses: 1n << 6n } };
