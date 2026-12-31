import type { ConversionProgress, ConversionStageBreakdown } from "./conversion-dto";
import type { ExtractFilter, ToolOptions, ToolResult } from "./tools";
import type { SectionGroundLine, SectionLineRequest } from "./section-line";
import type { SectionLineInput, SectionPoints } from "./section-profile";
import type { FilterRequest, ThinRequest } from "./thin-filter";
import type { DtmFile, DtmFileKind, DtmRequest, DtmResult } from "./dtm";
import type { RasterExportRequest, RasterExportResult, RasterPreviewImage, RasterPreviewSession, RasterRequest } from "./raster";

export interface CrsInfo {
  epsg?: number;
  name: string;
  kind: "plane-rectangular" | "utm" | "other" | "none";
  error?: string;
  horizontalUnitToMeter?: number;
  verticalUnitToMeter?: number;
}

export interface CloudInfo {
  pointCount: number;
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  scale: readonly [number, number, number];
  offset: readonly [number, number, number];
  hasColor: boolean;
  crs: CrsInfo;
}

export interface MapView {
  epsg: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  unitsPerPixel: number;
}

export interface MapTile {
  zoom: number;
  x: number;
  y: number;
  corners: readonly number[];
}

export interface MapTileCover {
  supported: boolean;
  tiles: readonly MapTile[];
}

export interface HierarchyNodeInfo {
  key: string;
  pointCount: number;
  boundsMin: readonly [number, number, number];
  boundsMax: readonly [number, number, number];
}

export interface PreviewNodeInfo extends HierarchyNodeInfo {
  positionKey: string;
}

export interface PreviewNodeReplacement {
  oldKey: string;
  newKey: string;
}

export interface ConversionPreview {
  conversionId: number;
  totalPoints: number;
  hasColor: boolean;
  boundsMin: readonly [number, number, number];
  boundsMax: readonly [number, number, number];
  nodes: PreviewNodeInfo[];
  replacements: PreviewNodeReplacement[];
  readNode(key: string): Promise<ArrayBuffer>;
  discard(): Promise<void>;
}

export interface OpenedCloud {
  cloudId: number;
  info: CloudInfo;
  nodes: HierarchyNodeInfo[];
}

export interface NodeReader {
  readNode(key: string): Promise<ArrayBuffer>;
}

export interface PrepareOptions {
  tempDir: string | null;
  isMobile: boolean;
  onConverting?: () => void;
  onProgress?: (progress: ConversionProgress) => void;
  onPreview?: (preview: ConversionPreview) => void;
  previewPointCap?: number;
}

export interface ConversionResult {
  outputName: string;
  platform: "web" | "desktop";
  sourceFormat: string;
  stageTimings: ConversionStageBreakdown;
  warnings: string[];
  download: { url: string; fileName: string } | null;
}

export type PrepareOutcome =
  | { kind: "ready"; path: string; conversion: ConversionResult | null }
  | { kind: "failed"; summary: string; details: string }
  | { kind: "cancelled" };

export type SaveDestination = { kind: "download" } | { kind: "file"; path: string };

export type TextFileFormat = "csv" | "dxf";

export interface ExportedCloud {
  path: string;
  cloudId: number;
  fileName: string;
}

export interface PointCloudToolBackend {
  extractToCopc(path: string, filter: ExtractFilter, options: ToolOptions): Promise<ToolResult>;
  computeSectionLine(cloudId: number, line: SectionLineInput, request: SectionLineRequest, options: ToolOptions): Promise<SectionGroundLine>;
  mergeCopcs(paths: string[], options: ToolOptions): Promise<ToolResult>;
  thinCopc(path: string, request: ThinRequest, options: ToolOptions): Promise<ToolResult>;
  filterCopc(path: string, request: FilterRequest, options: ToolOptions): Promise<ToolResult>;
  dtmCopc(path: string, request: DtmRequest, options: ToolOptions): Promise<DtmResult>;
  saveDtmFile(file: DtmFile, kind: DtmFileKind): Promise<void>;
  readSectionProfile(cloudId: number, line: SectionLineInput, cap: number): Promise<SectionPoints>;
  openRasterPreview(path: string): Promise<RasterPreviewSession>;
  renderRasterPreview(sessionId: number, request: RasterRequest): Promise<RasterPreviewImage>;
  closeRasterPreview(sessionId: number): Promise<void>;
  chooseGeoTiffDestination(suggestedName: string): Promise<SaveDestination | null>;
  exportRasterGeoTiff(path: string, request: RasterExportRequest, destination: SaveDestination, options: ToolOptions): Promise<RasterExportResult>;
  saveText(fileName: string, text: string, format: TextFileFormat): Promise<void>;
  choosePointCloudDestination(suggestedName: string): Promise<SaveDestination | null>;
  exportPointCloud(cloud: ExportedCloud, destination: SaveDestination, options: ToolOptions): Promise<void>;
  cancel(): void;
}

export interface DataSource {
  readonly tools: PointCloudToolBackend;

  open(path: string): Promise<OpenedCloud>;

  prepareToOpen(items: string[] | File[], options: PrepareOptions): Promise<PrepareOutcome>;

  fileNameOf(path: string): Promise<string>;

  cancelConversion(): void;

  readNode(cloudId: number, key: string): Promise<ArrayBuffer>;

  close(cloudId: number): Promise<void>;

  mapTilesCovering(view: MapView): Promise<MapTileCover>;

  reportToBackendConsole(message: string): Promise<void>;
}
