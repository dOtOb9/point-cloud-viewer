import type { Meta, StoryObj } from "@storybook/react-vite";
import type { GpuErrorEntry } from "../../renderer/gpu-error-log";
import { ErrorDialog } from "./ErrorDialog";

const FIRST_AT = Date.UTC(2026, 11, 29, 1, 0, 0);

const conversionError: GpuErrorEntry = {
  id: 1,
  source: "conversion",
  message: "変換に失敗しました: 空き容量が足りません",
  count: 1,
  firstAt: FIRST_AT,
  lastAt: FIRST_AT,
};

const history: GpuErrorEntry[] = [
  conversionError,
  { id: 2, source: "gpu", message: "GPUDevice was lost", count: 3, firstAt: FIRST_AT + 60_000, lastAt: FIRST_AT + 90_000 },
  { id: 3, source: "crs", message: "座標系(CRS)を読み取れませんでした: unsupported WKT", count: 1, firstAt: FIRST_AT + 120_000, lastAt: FIRST_AT + 120_000 },
];

const longMessage = [
  `C:\\data\\${"very-long-directory-name-without-any-space-".repeat(6)}points.laz`,
  ...Array.from({ length: 60 }, (_, i) => `${i + 1}: ノードの読み込みに失敗しました。ファイルが壊れているか、途中で書き換えられた可能性があります。`),
].join("\n");

const meta = {
  component: ErrorDialog,
  args: { open: true, mode: "current", current: [conversionError], history: [], viewerError: null, onClose: () => {}, onShowHistory: () => {} },
} satisfies Meta<typeof ErrorDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OneCurrentError: Story = {};
export const History: Story = { args: { mode: "history", history } };
export const LongMessage: Story = { args: { current: [{ ...conversionError, message: longMessage }] } };
