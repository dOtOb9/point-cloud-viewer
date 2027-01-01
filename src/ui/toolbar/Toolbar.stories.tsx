import type { Meta, StoryObj } from "@storybook/react-vite";
import { pluginLayersOf } from "../../app/plugin-layers";
import { pluginToolsOf, pluginUnitsOf } from "../../app/plugin-tools";
import { builtinPlugins } from "../../plugins/builtin";
import { getDisplayUnit } from "../../state/useDisplayUnit";
import { getDtmOutput } from "../../state/useDtmOutput";
import { useShellDialogs } from "../../state/useShellDialogs";
import { usePluginHost } from "../plugins/usePluginHost";
import { useViewerWithoutCanvas } from "../shell/story-viewer";
import { Toolbar } from "./Toolbar";

function ToolbarOfViewer({ withSampleCloud }: { withSampleCloud: boolean }) {
  const { viewer, canvasTools, raster } = useViewerWithoutCanvas(withSampleCloud);
  const dialogs = useShellDialogs(viewer);
  const pluginHost = usePluginHost(builtinPlugins, {
    reportError: viewer.errors.reportError,
    view: viewer.viewContext,
    layers: pluginLayersOf(viewer.tools.toolContext, viewer.layers.state, viewer.layers.extraSelectedIds),
    tools: pluginToolsOf(viewer.tools.toolContext, viewer.tools.progress, { getDisplayUnit, getDtmOutput }),
    units: pluginUnitsOf(viewer.layers.state, getDisplayUnit),
  });
  return (
    <Toolbar
      status={viewer.status}
      fileOpen={viewer.fileOpen}
      layers={viewer.layers}
      tools={viewer.tools}
      glassEnabled={false}
      canvasTools={canvasTools}
      raster={raster.context}
      dialogs={dialogs}
      pluginHost={pluginHost}
    />
  );
}

const meta = {
  component: ToolbarOfViewer,
  decorators: [
    (Story) => (
      <div style={{ zoom: 0.7 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ToolbarOfViewer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoLayer: Story = { name: "レイヤーなし", args: { withSampleCloud: false } };
export const CloudSelected: Story = { name: "点群を選択", args: { withSampleCloud: true } };
