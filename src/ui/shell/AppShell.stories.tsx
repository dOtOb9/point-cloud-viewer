import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppShell } from "./AppShell";

const UPDATE_CHECK_KEY = "pcv-update-check-enabled";
const THEME_KEY = "pcv-theme-preference";

function neverAnsweringGpu() {
  return { requestAdapter: () => new Promise<null>(() => {}), getPreferredCanvasFormat: () => "bgra8unorm" };
}

function withoutGpuOrNetwork({ globals }: { globals: { theme?: string } }) {
  Object.defineProperty(navigator, "gpu", { configurable: true, value: neverAnsweringGpu() });
  localStorage.setItem(UPDATE_CHECK_KEY, "false");
  localStorage.setItem(THEME_KEY, globals.theme ?? "light");
  return () => {
    delete (navigator as unknown as Record<string, unknown>).gpu;
    localStorage.removeItem(UPDATE_CHECK_KEY);
    localStorage.removeItem(THEME_KEY);
  };
}

const meta = { component: AppShell, beforeEach: withoutGpuOrNetwork } satisfies Meta<typeof AppShell>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Frame: Story = { name: "画面の枠" };
