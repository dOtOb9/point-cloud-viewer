import type { Meta, StoryObj } from "@storybook/react-vite";
import type { OpenFilesContext } from "../../app/open-files";
import { createPreviewProgram } from "../../app/preview-layer-effects";
import type { ConversionProgress } from "../../datasource/api/conversion-dto";
import type { FileOpen } from "../../state/useFileOpen";
import { ConversionDialog } from "./ConversionDialog";

function idleOpenFilesContext(): OpenFilesContext {
  return {
    getSource: () => null,
    getRenderer: () => null,
    setStatus: () => {},
    reportError: () => {},
    setConversionProgress: () => {},
    setConvertingFileName: () => {},
    addLayerToList: () => {},
    nextLayerId: () => "layer-1",
    getTempDir: () => null,
    isMobile: false,
    pointShape: "round",
    refreshOpfsStorageInfo: async () => {},
    openLock: { busy: false },
    preview: createPreviewProgram({
      getRenderer: () => null,
      getSource: () => null,
      addLayerToList: () => {},
      removeLayer: () => {},
      reportError: () => {},
      pointShape: "round",
    }),
  };
}

function fileOpenWith(conversionProgress: ConversionProgress | null): FileOpen {
  return { fileOpenContext: idleOpenFilesContext(), conversionProgress, convertingFileName: "tokyo-station-20261229.laz" };
}

const meta = {
  component: ConversionDialog,
  args: { open: true, status: { kind: "converting" }, onClose: () => {} },
} satisfies Meta<typeof ConversionDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Preparing: Story = {
  args: { fileOpen: fileOpenWith({ phase: "preparing", preparing: { step: "startingDecompressWorkers", started: 3, total: 8 } }) },
};
export const Reading: Story = {
  args: { fileOpen: fileOpenWith({ phase: "reading", pointsRead: 123_456_789, totalPoints: 300_000_000, elapsedSecs: 95 }) },
};
export const Writing: Story = {
  args: { fileOpen: fileOpenWith({ phase: "postProcessing", elapsedSecs: 312 }) },
};
export const Done: Story = {
  args: { status: { kind: "ready" }, fileOpen: fileOpenWith(null) },
};
