import type { Meta, StoryObj } from "@storybook/react-vite";
import type { PointCloudTools } from "../../state/usePointCloudTools";
import { ToolProgressDialog } from "./ToolProgressDialog";

const running = { title: "間引き（autzen-classified.copc.laz）", pointsRead: 4_200_000, totalPoints: 10_653_336 };

function tools(toolProgress: PointCloudTools["toolProgress"]): PointCloudTools {
  return { toolProgress, toolContext: {} } as PointCloudTools;
}

const meta = {
  component: ToolProgressDialog,
  args: { open: true, onCollapse: () => {}, tools: tools(running) },
} satisfies Meta<typeof ToolProgressDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Running: Story = {};
