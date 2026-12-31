import type { Meta, StoryObj } from "@storybook/react-vite";
import type { UpdateCheckState } from "../../../state/useUpdateCheck";
import { UpdateDialog } from "./UpdateDialog";

function updateCheckWith(enabled: boolean): UpdateCheckState {
  return {
    status: enabled ? "none" : "disabled",
    latest: null,
    currentVersion: "9.8.6",
    enabled,
    setEnabled: () => {},
    dismiss: () => {},
    openRelease: async () => {},
    canInstallInApp: true,
    install: { phase: "idle" },
    downloadLatest: async () => {},
    installDownloaded: async () => {},
  };
}

const meta = {
  component: UpdateDialog,
  args: { open: true, onBack: () => {}, onClose: () => {} },
} satisfies Meta<typeof UpdateDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const On: Story = { name: "確認する", args: { update: updateCheckWith(true) } };
export const Off: Story = { name: "確認しない", args: { update: updateCheckWith(false) } };
