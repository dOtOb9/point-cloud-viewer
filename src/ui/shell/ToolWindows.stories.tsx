import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { createShellDialogsContext } from "../../app/shell-dialogs";
import type { ToolProgressState } from "../../app/point-cloud-tools";
import { useViewerWithoutCanvas } from "./story-viewer";
import { ToolWindows } from "./ToolWindows";

interface Shown {
  toolForm: "thin" | "filter" | null;
  toolProgress: ToolProgressState | null;
}

function ToolWindowsOfViewer({ toolForm, toolProgress }: Shown) {
  const { viewer, canvasTools, raster } = useViewerWithoutCanvas(true);
  const [dialogs] = useState(() => {
    const context = createShellDialogsContext();
    context.state.set({ ...context.state.get(), toolForm });
    return context;
  });
  return (
    <ToolWindows
      viewer={{ ...viewer, tools: { ...viewer.tools, toolProgress } }}
      canvasTools={canvasTools}
      raster={raster}
      dialogs={dialogs}
      glassEnabled={false}
    />
  );
}

const meta = { component: ToolWindowsOfViewer } satisfies Meta<typeof ToolWindowsOfViewer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Thin: Story = { name: "間引きのダイアログ", args: { toolForm: "thin", toolProgress: null } };
export const Filter: Story = { name: "フィルタのダイアログ", args: { toolForm: "filter", toolProgress: null } };
export const Running: Story = {
  name: "DTM の進捗",
  args: { toolForm: null, toolProgress: { title: "DTM を作っています", pointsRead: 4_000_000, totalPoints: 10_000_000 } },
};
