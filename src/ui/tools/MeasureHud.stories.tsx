import type { Meta, StoryObj } from "@storybook/react-vite";
import { measuringWith } from "../../app/fake-canvas-tools";
import { MeasureHud } from "./MeasureHud";

const meta = {
  component: MeasureHud,
  args: { glassEnabled: true },
  decorators: [
    (Story) => (
      <div className="relative h-96">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MeasureHud>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Distance: Story = { name: "距離（1点目の前）", args: { tools: measuringWith("distance", 0) } };
export const DistanceSecondPoint: Story = { name: "距離（2点目の前）", args: { tools: measuringWith("distance", 1) } };
export const Height: Story = { name: "高さ（1点目の前）", args: { tools: measuringWith("height", 0) } };
export const AreaBeforeCorners: Story = { name: "面積（角を選ぶ前）", args: { tools: measuringWith("area", 0) } };
export const AreaWithThreeCorners: Story = { name: "面積（角を3つ選んだ後）", args: { tools: measuringWith("area", 3) } };
