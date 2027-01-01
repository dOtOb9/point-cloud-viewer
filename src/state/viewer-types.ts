import type { ConvertedFilesContext } from "../app/converted-files";
import type { DisplayContext } from "../app/display-settings";
import type { LayerContext } from "../app/layer-operations";
import type { PreviewProgram } from "../app/preview-layer-effects";
import type { ViewContext } from "../app/view";
import type { ErrorLog } from "./useErrorLog";
import type { FileOpen } from "./useFileOpen";
import type { OpfsStorage } from "./useOpfsStorage";
import type { PointCloudTools } from "./usePointCloudTools";
import type { SectionViewHook } from "./useSectionView";
import type { TempDirSetting } from "./useTempDir";
import type { ViewerStatus } from "./viewer-status";

export interface CopcViewerState {
  status: ViewerStatus;
  getStatus: () => ViewerStatus;
  fileOpen: FileOpen;
  layers: LayerContext;
  preview: PreviewProgram;
  tools: PointCloudTools;
  section: SectionViewHook;
  display: DisplayContext;
  viewContext: ViewContext;
  errors: ErrorLog;
  opfs: OpfsStorage;
  convertedFiles: ConvertedFilesContext;
  tempDirSetting: TempDirSetting;
  isBrowser: boolean;
  pickPoint: (cssX: number, cssY: number) => Promise<{ point: [number, number, number]; refined: boolean } | null>;
  getViewSnapshot: () => { viewProj: number[]; up: readonly [number, number, number] } | null;
  setDoubleTapFlyAllowed: (allowed: boolean) => void;
}
