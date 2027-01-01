import type { Meta, StoryObj } from "@storybook/react-vite";
import { createFakeCanvasTools } from "../../../app/fake-canvas-tools";
import type { ViewerLayer } from "../../../state/layers";
import { SelectPointsButton } from "./SelectPointsButton";

const CLOUD = { id: "layer-1" } as unknown as ViewerLayer;
const CLOUD_SELECTED = { layers: [CLOUD], selectedLayerId: CLOUD.id, selectedLayer: CLOUD, selectedLayerIds: [CLOUD.id] };
const NOTHING_OPEN = { layers: [], selectedLayerId: null, selectedLayer: null, selectedLayerIds: [] };

function cutting() {
  const tools = createFakeCanvasTools();
  tools.layerTool.dispatch({ type: "toggled", mode: "select" });
  return tools;
}

const meta = {
  component: SelectPointsButton,
  args: { toolRunning: false, selection: CLOUD_SELECTED, tools: createFakeCanvasTools() },
  decorators: [
    (Story) => (
      <div className="flex">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SelectPointsButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Normal: Story = { name: "通常" };
export const Active: Story = { name: "使っている間", args: { tools: cutting() } };
export const Disabled: Story = { name: "開く前", args: { selection: NOTHING_OPEN } };
