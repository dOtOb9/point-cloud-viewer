import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, type ComponentProps } from "react";
import { cuttingWith, drawingSectionThrough } from "../../app/fake-canvas-tools";
import { LayerToolOverlay } from "./LayerToolOverlay";

const CORNERS = [
  { x: 120, y: 60 },
  { x: 360, y: 80 },
  { x: 300, y: 200 },
];

function OverlayOnCanvas(props: Omit<ComponentProps<typeof LayerToolOverlay>, "canvasRef">) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  return (
    <div className="relative h-96">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <LayerToolOverlay {...props} canvasRef={canvasRef} />
    </div>
  );
}

const meta = {
  component: LayerToolOverlay,
  args: { glassEnabled: true, canvasRef: { current: null } },
  render: ({ tools, glassEnabled }) => <OverlayOnCanvas tools={tools} glassEnabled={glassEnabled} />,
} satisfies Meta<typeof LayerToolOverlay>;

export default meta;

type Story = StoryObj<typeof meta>;

export const CutBeforeCorners: Story = { name: "カット（角を選ぶ前）", args: { tools: cuttingWith([]) } };
export const CutWithThreeCorners: Story = { name: "カット（角を3つ選んだ後）", args: { tools: cuttingWith(CORNERS) } };
export const SectionBeforeFirstPoint: Story = { name: "断面（1点目の前）", args: { tools: drawingSectionThrough([]) } };
export const SectionWithFirstPoint: Story = { name: "断面（2点目の前）", args: { tools: drawingSectionThrough([[-0.4, 0, 0]]) } };
export const SectionNothingThere: Story = {
  name: "断面（点がありません）",
  args: { tools: drawingSectionThrough([]) },
  loaders: [async () => ({ tools: drawingSectionThrough([null]) })],
  render: ({ glassEnabled }, { loaded }) => <OverlayOnCanvas tools={loaded.tools} glassEnabled={glassEnabled} />,
};
