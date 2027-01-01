import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { addLayerToList, createLayerContext } from "../../app/layer-operations";
import type { RasterContext } from "../../app/raster-window";
import type { ViewerLayer } from "../../state/layers";
import { CLOSED_RASTER_WINDOW } from "../../state/raster-window";
import { RasterWindow } from "./RasterWindow";

const info = { min: [0, 0, 0], max: [320, 240, 30], hasColor: true, crs: null };

function RasterWindowWithOwnStore({ hiddenClasses }: { hiddenClasses: bigint }) {
  const [layers] = useState(() => {
    const context = createLayerContext({ getRenderer: () => null, getSource: () => null, lastLayerRemoved: () => {}, reportError: () => {} });
    const layer = { id: "layer-1", name: "autzen-classified.copc.laz", visible: true, hiddenClasses, info };
    addLayerToList(context, layer as unknown as ViewerLayer);
    return context;
  });
  const holder = { state: { ...CLOSED_RASTER_WINDOW, open: true, layerId: "layer-1" }, context: {} as RasterContext };
  return <RasterWindow layers={layers} toolRunning={false} holder={holder} />;
}

const meta = {
  component: RasterWindowWithOwnStore,
  parameters: { controls: { include: [] } },
} satisfies Meta<typeof RasterWindowWithOwnStore>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Settings: Story = { args: { hiddenClasses: 0n } };
export const WithHiddenClassNote: Story = { args: { hiddenClasses: 1n << 6n } };
