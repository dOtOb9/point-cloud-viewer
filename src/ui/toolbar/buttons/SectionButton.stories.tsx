import type { Meta, StoryObj } from "@storybook/react-vite";
import { createFakeCanvasTools } from "../../../app/fake-canvas-tools";
import type { ViewerLayer } from "../../../state/layers";
import { SectionButton } from "./SectionButton";

const CLOUD = { id: "layer-1" } as unknown as ViewerLayer;
const CLOUD_SELECTED = { layers: [CLOUD], selectedLayerId: CLOUD.id, selectedLayer: CLOUD, selectedLayerIds: [CLOUD.id] };
const NOTHING_OPEN = { layers: [], selectedLayerId: null, selectedLayer: null, selectedLayerIds: [] };

function drawingSection() {
  const tools = createFakeCanvasTools();
  tools.layerTool.dispatch({ type: "toggled", mode: "section" });
  return tools;
}

const meta = {
  component: SectionButton,
  args: { toolRunning: false, selection: CLOUD_SELECTED, tools: createFakeCanvasTools() },
  decorators: [
    (Story) => (
      <div className="flex">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SectionButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Normal: Story = { name: "通常" };
export const Active: Story = { name: "使っている間", args: { tools: drawingSection() } };
export const Disabled: Story = { name: "開く前", args: { selection: NOTHING_OPEN } };
