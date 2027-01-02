import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { createDisplayContext } from "../../app/display-settings";
import { fakePluginLayers } from "../../app/fake-plugin-layers";
import { fakePluginTools, fakePluginUnits } from "../../app/fake-plugin-tools";
import { addLayerToList, createLayerContext } from "../../app/layer-operations";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import { createPreviewProgram } from "../../app/preview-layer-effects";
import { createViewContext, syncViewWithLayers } from "../../app/view";
import { viewPlugin } from "../../plugins/view";
import { createPluginHost } from "../../core/plugin-host";
import { defaultRenderSettings, readDeviceProfileInput } from "../../renderer/device-profile";
import type { ViewerLayer } from "../../state/layers";
import { LayerPanel } from "./LayerPanel";

const info = { pointCount: 10_653_336, min: [193724.11, 258739.28, 123.79], max: [194768.34, 260158.28, 187.53], hasColor: true, crs: { epsg: 2992, name: "NAD83 / Oregon GIC Lambert (ft)", kind: "other" } };

function LayerPanelWithOwnStore({ open, classListOpen }: { open: boolean; classListOpen: boolean }) {
  const [program] = useState(() => {
    const layers = createLayerContext({ getRenderer: () => null, getSource: () => null, lastLayerRemoved: () => {}, reportError: () => {} });
    const foundClasses = (1n << 2n) | (1n << 5n) | (1n << 6n);
    const layer = { id: "layer-1", name: "autzen-classified.copc.laz", visible: true, info, foundClasses, classListOpen, nodeCount: 1 };
    addLayerToList(layers, layer as unknown as ViewerLayer);
    const view = createViewContext();
    syncViewWithLayers(view, [layer as unknown as ViewerLayer]);
    const pluginHost = createPluginHost({ reportError: () => {}, view, layers: fakePluginLayers(), tools: fakePluginTools(), units: fakePluginUnits() });
    pluginHost.activateAll([viewPlugin]);
    return {
      layers,
      preview: createPreviewProgram({
        getRenderer: () => null,
        getSource: () => null,
        addLayerToList: () => {},
        removeLayer: () => {},
        reportError: () => {},
        pointShape: "round",
      }),
      display: createDisplayContext(defaultRenderSettings(readDeviceProfileInput()), true, () => null),
      pluginHost,
    };
  });
  return (
    <LayerPanel {...program} status={{ kind: "ready" }} toolContext={{} as PointCloudToolsContext} isBrowser open={open} onToggleOpen={() => {}} glassEnabled={false} />
  );
}

const meta = {
  component: LayerPanelWithOwnStore,
  parameters: { controls: { include: [] } },
} satisfies Meta<typeof LayerPanelWithOwnStore>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = { args: { open: true, classListOpen: false } };
export const ClassesOpen: Story = { args: { open: true, classListOpen: true } };
export const Closed: Story = { args: { open: false, classListOpen: false } };
