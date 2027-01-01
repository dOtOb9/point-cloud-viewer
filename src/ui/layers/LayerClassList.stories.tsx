import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { addLayerToList, createLayerContext } from "../../app/layer-operations";
import { useLayerSelection } from "../../state/useLayerSelection";
import type { ViewerLayer } from "../../state/layers";
import { LayerClassList } from "./LayerClassList";

const CODES = [0, 2, 5, 6, 9, 15, 17];
const GROUND_ONLY = ~(1n << 2n) & ((1n << 256n) - 1n);

function LayerClassListWithOwnStore({ hiddenClasses }: { hiddenClasses: bigint }) {
  const [layers] = useState(() => {
    const context = createLayerContext({ getRenderer: () => null, getSource: () => null, lastLayerRemoved: () => {}, reportError: () => {} });
    addLayerToList(context, { id: "layer-1", name: "site.copc.laz", visible: true, hiddenClasses } as ViewerLayer);
    return context;
  });
  const { selectedLayer } = useLayerSelection(layers);
  return (
    <div className="w-64">
      {selectedLayer && <LayerClassList layers={layers} layer={selectedLayer} codes={CODES} id="classes" />}
    </div>
  );
}

const meta = {
  component: LayerClassListWithOwnStore,
  parameters: { controls: { include: [] } },
} satisfies Meta<typeof LayerClassListWithOwnStore>;

export default meta;

type Story = StoryObj<typeof meta>;

export const AllShown: Story = { args: { hiddenClasses: 0n } };
export const GroundOnly: Story = { args: { hiddenClasses: GROUND_ONLY } };
