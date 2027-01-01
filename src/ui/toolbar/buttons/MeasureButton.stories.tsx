import type { Meta, StoryObj } from "@storybook/react-vite";
import { createFakeCanvasTools } from "../../../app/fake-canvas-tools";
import type { ViewerLayer } from "../../../state/layers";
import { MeasureButton } from "./MeasureButton";

const CLOUD = { id: "layer-1" } as unknown as ViewerLayer;
const CLOUD_SELECTED = { layers: [CLOUD], selectedLayerId: CLOUD.id, selectedLayer: CLOUD, selectedLayerIds: [CLOUD.id] };
const NOTHING_OPEN = { layers: [], selectedLayerId: null, selectedLayer: null, selectedLayerIds: [] };

function measuring() {
  const tools = createFakeCanvasTools();
  tools.measure.dispatch({ type: "toggled", kind: "distance" });
  return tools;
}

const meta = {
  component: MeasureButton,
  args: { kind: "distance", selection: CLOUD_SELECTED, tools: createFakeCanvasTools() },
  decorators: [
    (Story) => (
      <div className="flex">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MeasureButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Distance: Story = { name: "距離" };
export const Height: Story = { name: "高さ", args: { kind: "height" } };
export const Area: Story = { name: "面積", args: { kind: "area" } };
export const Active: Story = { name: "使っている間", args: { tools: measuring() } };
export const Disabled: Story = { name: "開く前", args: { selection: NOTHING_OPEN } };
