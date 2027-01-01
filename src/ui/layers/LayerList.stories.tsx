import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { addLayerToList, createLayerContext } from "../../app/layer-operations";
import { createPreviewProgram } from "../../app/preview-layer-effects";
import type { ViewerLayer } from "../../state/layers";
import { LayerList } from "./LayerList";

const FOUND = (1n << 2n) | (1n << 5n) | (1n << 6n);

function LayerListWithOwnStore({ visible = true, hiddenClasses, classListOpen }: { visible?: boolean; hiddenClasses: bigint; classListOpen: boolean }) {
  const [{ layers, preview }] = useState(() => {
    const context = createLayerContext({ getRenderer: () => null, getSource: () => null, lastLayerRemoved: () => {}, reportError: () => {} });
    const layer = { id: "layer-1", name: "autzen-classified.copc.laz", visible, foundClasses: FOUND, hiddenClasses, classListOpen };
    addLayerToList(context, layer as ViewerLayer);
    return {
      layers: context,
      preview: createPreviewProgram({
        getRenderer: () => null,
        getSource: () => null,
        addLayerToList: () => {},
        removeLayer: () => {},
        reportError: () => {},
        pointShape: "round",
      }),
    };
  });
  return (
    <div className="w-64">
      <LayerList layers={layers} preview={preview} status={{ kind: "ready" }} />
    </div>
  );
}

const meta = {
  component: LayerListWithOwnStore,
  parameters: { controls: { include: [] } },
} satisfies Meta<typeof LayerListWithOwnStore>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = { args: { hiddenClasses: 0n, classListOpen: false } };
export const Open: Story = { args: { hiddenClasses: 0n, classListOpen: true } };
export const PartlyHidden: Story = { args: { hiddenClasses: 1n << 6n, classListOpen: true } };
export const PartlyHiddenClosed: Story = { args: { hiddenClasses: 1n << 6n, classListOpen: false } };
export const LayerHidden: Story = { args: { visible: false, hiddenClasses: 0n, classListOpen: true } };
export const EveryClassHidden: Story = { args: { hiddenClasses: FOUND, classListOpen: true } };
