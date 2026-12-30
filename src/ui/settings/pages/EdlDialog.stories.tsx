import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { createDisplayContext } from "../../../app/display-settings";
import { defaultRenderSettings } from "../../../renderer/device-profile";
import { EdlDialog } from "./EdlDialog";

function EdlDialogWithOwnStore({ edlEnabled }: { edlEnabled: boolean }) {
  const [display] = useState(() => {
    const desktopDefaults = defaultRenderSettings({ deviceMemoryGiB: undefined, pointerCoarse: false });
    return createDisplayContext({ ...desktopDefaults, edlEnabled }, true, () => null);
  });
  return <EdlDialog display={display} open onBack={() => {}} onClose={() => {}} />;
}

const meta = {
  component: EdlDialogWithOwnStore,
  parameters: { controls: { include: ["edlEnabled"] } },
  render: ({ edlEnabled }) => <EdlDialogWithOwnStore key={String(edlEnabled)} edlEnabled={edlEnabled} />,
} satisfies Meta<typeof EdlDialogWithOwnStore>;

export default meta;

type Story = StoryObj<typeof meta>;

export const On: Story = { args: { edlEnabled: true } };
export const Off: Story = { args: { edlEnabled: false } };
