import type { CloudInfoDto, HierarchyNodeDto } from "../shared/copc-dto";
import type { ConversionProgressDto, ConversionStageBreakdownDto } from "../api/conversion-dto";
import type { MapTileCover, MapView } from "../api/DataSource";
import type { ExtractFilter } from "../api/tools";
import type { FilterRequest, ThinRequest } from "../api/thin-filter";
import type { DtmRequest } from "../api/dtm";
import type { RasterExportRequest, RasterPreviewInfo, RasterRequest } from "../api/raster";
import type { SectionLineInput } from "../api/section-profile";
import type { SectionLineRequest } from "../api/section-line";
import type { ConversionPreviewDto } from "../shared/conversion-preview";

export interface OpenRequest {
  type: "open";
  id: number;
  cloudId: number;
  file: File;
}

export interface ReadNodeRequest {
  type: "readNode";
  id: number;
  key: string;
  cloudId: number;
}

export interface ConvertStartRequest {
  type: "convertStart";
  id: number;
  file: File;
  maxPointsPerNode: number;
  isMobile: boolean;
  previewPointCap: number | null;
}

export interface ConvertMultiStartRequest {
  type: "convertMultiStart";
  id: number;
  files: File[];
  maxPointsPerNode: number;
  isMobile: boolean;
}

export type PointFileFormat = "lasLaz" | "pcd" | "ply" | "e57";

export interface PointFileConvertStartRequest {
  type: "pointFileConvertStart";
  id: number;
  files: File[];
  formats: PointFileFormat[];
  maxPointsPerNode: number;
  isMobile: boolean;
}

export interface ConvertCancelRequest {
  type: "convertCancel";
  id: number;
}

export interface CloseRequest {
  type: "close";
  id: number;
  cloudId: number;
}

export interface SectionProfileRequest {
  type: "sectionProfile";
  id: number;
  cloudId: number;
  line: SectionLineInput;
  cap: number;
}

export interface SectionProfileResponse {
  type: "section-profile-result";
  id: number;
  ok: true;
  buffer: ArrayBuffer;
}

export interface PreviewReadNodeRequest {
  type: "previewReadNode";
  id: number;
  conversionId: number;
  key: string;
}

export interface PreviewDiscardRequest {
  type: "previewDiscard";
  id: number;
  conversionId: number;
}

export type PreviewRequest = PreviewReadNodeRequest | PreviewDiscardRequest;

export type WorkerRequest =
  | PreviewReadNodeRequest
  | PreviewDiscardRequest
  | SectionProfileRequest
  | SectionLineStartRequest
  | RasterStartRequest
  | RasterPreviewOpenRequest
  | RasterPreviewRenderRequest
  | RasterPreviewCloseRequest
  | MapTilesRequest
  | ExtractStartRequest
  | ThinStartRequest
  | FilterStartRequest
  | DtmStartRequest
  | ToolMergeStartRequest
  | OpenRequest
  | ReadNodeRequest
  | CloseRequest
  | ConvertStartRequest
  | ConvertMultiStartRequest
  | PointFileConvertStartRequest
  | ConvertCancelRequest;

export interface OpenResponse {
  type: "open-result";
  id: number;
  ok: true;
  info: CloudInfoDto;
  nodes: HierarchyNodeDto[];
  cloudId: number;
}

export interface CloseResponse {
  type: "close-result";
  id: number;
  ok: true;
}

export interface ReadNodeResponse {
  type: "readNode-result";
  id: number;
  ok: true;
  buffer: ArrayBuffer;
}

export interface ReadNodeStaleResponse {
  type: "readNode-stale";
  id: number;
}

export interface ConvertPreviewResponse {
  type: "convert-preview";
  id: number;
  preview: ConversionPreviewDto;
}

export interface PreviewNodeResponse {
  type: "preview-node";
  id: number;
  buffer: ArrayBuffer;
}

export interface PreviewDiscardedResponse {
  type: "preview-discarded";
  id: number;
}

export interface ErrorResponse {
  type: "error";
  id: number;
  ok: false;
  message: string;
}

export interface ConvertProgressResponse {
  type: "convert-progress";
  id: number;
  progress: ConversionProgressDto;
}

export interface ConvertDoneResponse {
  type: "convert-done";
  id: number;
  outputName: string;
  suggestedFileName: string;
  pointCount: number;
  stageTimings: ConversionStageBreakdownDto;
  warnings?: string[];
}

export interface ConvertFailedResponse {
  type: "convert-failed";
  id: number;
  message: string;
  cancelled: boolean;
}

export type TrappedDuring = "read" | "job";

export interface WasmTrappedMessage {
  type: "wasm-trapped";
  during: TrappedDuring;
}

export type WorkerResponse =
  | WasmTrappedMessage
  | ConvertPreviewResponse
  | PreviewNodeResponse
  | PreviewDiscardedResponse
  | SectionProfileResponse
  | SectionLineProgressResponse
  | SectionLineDoneResponse
  | SectionLineFailedResponse
  | ToolProgressResponse
  | ToolDoneResponse
  | ToolFailedResponse
  | RasterDoneResponse
  | RasterPreviewOpenResponse
  | MapTilesResponse
  | RasterPreviewImageResponse
  | RasterPreviewClosedResponse
  | OpenResponse
  | ReadNodeResponse
  | ReadNodeStaleResponse
  | CloseResponse
  | ErrorResponse
  | ConvertProgressResponse
  | ConvertDoneResponse
  | ConvertFailedResponse;

export const DEFAULT_MAX_POINTS_PER_NODE = 100_000;

export interface ExtractStartRequest {
  type: "extractStart";
  id: number;
  file: File;
  filter: ExtractFilter;
  label: string;
}

export interface ToolMergeStartRequest {
  type: "toolMergeStart";
  id: number;
  files: File[];
  isMobile: boolean;
  label: string;
}

export interface ToolProgressResponse {
  type: "tool-progress";
  id: number;
  pointsRead: number;
  totalPoints: number;
}

export interface ToolDoneResponse {
  type: "tool-done";
  id: number;
  outputName: string;
  pointCount: number;
  warnings: string[];
  dtm?: DtmDoneFiles;
}

export interface ToolFailedResponse {
  type: "tool-failed";
  id: number;
  message: string;
  cancelled: boolean;
}

export interface ThinStartRequest {
  type: "thinStart";
  id: number;
  file: File;
  request: ThinRequest;
  label: string;
}

export interface FilterStartRequest {
  type: "filterStart";
  id: number;
  file: File;
  request: FilterRequest;
  label: string;
}

export interface DtmStartRequest {
  type: "dtmStart";
  id: number;
  file: File;
  request: DtmRequest;
  label: string;
}

export interface DtmDoneFiles {
  geotiff: Uint8Array | null;
  landxml: Uint8Array | null;
  width: number;
  height: number;
  cellSize: number;
  tinPoints: number;
  tinTriangles: number;
  groundPoints: number;
}

export interface RasterStartRequest {
  type: "rasterStart";
  id: number;
  file: File;
  options: RasterExportRequest;
}

export interface RasterDoneResponse {
  type: "raster-done";
  id: number;
  geotiff: Uint8Array;
  width: number;
  height: number;
  warnings: string[];
}

export interface RasterPreviewOpenRequest {
  type: "rasterPreviewOpen";
  id: number;
  file: File;
}

export interface MapTilesRequest {
  type: "mapTiles";
  id: number;
  view: MapView;
}

export interface MapTilesResponse {
  type: "map-tiles-result";
  id: number;
  cover: MapTileCover;
}

export interface RasterPreviewOpenResponse {
  type: "raster-preview-open-result";
  id: number;
  info: RasterPreviewInfo;
}

export interface RasterPreviewRenderRequest {
  type: "rasterPreviewRender";
  id: number;
  sessionId: number;
  options: RasterRequest;
}

export interface RasterPreviewImageResponse {
  type: "raster-preview-image";
  id: number;
  buffer: ArrayBuffer;
}

export interface RasterPreviewCloseRequest {
  type: "rasterPreviewClose";
  id: number;
  sessionId: number;
}

export interface RasterPreviewClosedResponse {
  type: "raster-preview-closed";
  id: number;
}

export interface SectionLineStartRequest {
  type: "sectionLineStart";
  id: number;
  cloudId: number;
  line: SectionLineInput;
  request: SectionLineRequest;
}

export interface SectionLineProgressResponse {
  type: "section-line-progress";
  id: number;
  fraction: number;
}

export interface SectionLineDoneResponse {
  type: "section-line-done";
  id: number;
  buffer: ArrayBuffer;
}

export interface SectionLineFailedResponse {
  type: "section-line-failed";
  id: number;
  message: string;
  cancelled: boolean;
}
