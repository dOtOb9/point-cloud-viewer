import type { Meta, StoryObj } from "@storybook/react-vite";
import { FolderOpen } from "lucide-react";
import { ToolbarButton } from "./ToolbarButton";

const meta = {
  component: ToolbarButton,
  args: { icon: FolderOpen, label: "開く" },
  decorators: [
    (Story) => (
      <div className="flex">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ToolbarButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
export const Disabled: Story = { args: { disabled: true } };
export const Active: Story = { args: { active: true } };
export const Primary: Story = { args: { primary: true } };
