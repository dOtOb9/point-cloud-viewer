import type { Meta, StoryObj } from "@storybook/react-vite";
import type { UpdateInstall } from "../../app/update-check";
import type { UpdateCheckState } from "../../state/useUpdateCheck";
import { UpdateNotice } from "./UpdateNotice";

function availableUpdate(canInstallInApp: boolean, install: UpdateInstall): UpdateCheckState {
  return {
    status: "available",
    latest: { tagName: "v9.8.7", htmlUrl: "https://example.com/" },
    currentVersion: "9.8.6",
    enabled: true,
    setEnabled: () => {},
    dismiss: () => {},
    openRelease: async () => {},
    canInstallInApp,
    install,
    downloadLatest: async () => {},
    installDownloaded: async () => {},
  };
}

const meta = {
  component: UpdateNotice,
  args: { glassEnabled: true },
} satisfies Meta<typeof UpdateNotice>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Available: Story = { name: "お知らせ", args: { update: availableUpdate(true, { phase: "idle" }) } };
export const Downloading: Story = { name: "ダウンロード中", args: { update: availableUpdate(true, { phase: "downloading", percent: 42 }) } };
export const Downloaded: Story = { name: "ダウンロード済み", args: { update: availableUpdate(true, { phase: "downloaded" }) } };
export const Installing: Story = { name: "インストール中", args: { update: availableUpdate(true, { phase: "installing" }) } };
export const Failed: Story = {
  name: "失敗",
  args: { update: availableUpdate(true, { phase: "failed", message: "The signature verification failed" }) },
};
export const Android: Story = { name: "Android", args: { update: availableUpdate(false, { phase: "idle" }) } };
