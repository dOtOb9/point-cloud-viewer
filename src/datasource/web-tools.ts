import type { PointCloudToolBackend, TextFileFormat } from "./DataSource";
import { startDownload } from "./download";
import type { RasterExportRequest, RasterExportResult } from "./raster";
import type { ToolOptions } from "./tools";

type ToolsTheWebSourceRuns = Omit<
  PointCloudToolBackend,
  | "saveDtmFile"
  | "chooseGeoTiffDestination"
  | "exportRasterGeoTiff"
  | "saveText"
  | "choosePointCloudDestination"
  | "exportPointCloud"
  | "cancel"
>;

export interface WebToolRunner extends ToolsTheWebSourceRuns {
  exportRasterGeoTiff(path: string, request: RasterExportRequest, options?: ToolOptions): Promise<RasterExportResult>;
  cancelConversion(): void;
  fileForToolInput(path: string): File;
}

const TEXT_FILE_MIME_TYPES: Record<TextFileFormat, string> = { csv: "text/csv;charset=utf-8", dxf: "application/dxf" };
const DOWNLOAD_URL_LIFETIME_MS = 10_000;

function downloadThenForgetUrl(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  startDownload(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

async function ensureStillReadable(file: File): Promise<void> {
  await file
    .slice(0, 1)
    .arrayBuffer()
    .catch((error: unknown) => {
      throw new Error(`書き出す点群を読めませんでした: ${error instanceof Error ? error.message : String(error)}`);
    });
}

export function webToolsOf(source: WebToolRunner): PointCloudToolBackend {
  return {
    extractToCopc: (path, filter, options) => source.extractToCopc(path, filter, options),
    computeSectionLine: (cloudId, line, request, options) => source.computeSectionLine(cloudId, line, request, options),
    mergeCopcs: (paths, options) => source.mergeCopcs(paths, options),
    thinCopc: (path, request, options) => source.thinCopc(path, request, options),
    filterCopc: (path, request, options) => source.filterCopc(path, request, options),
    dtmCopc: (path, request, options) => source.dtmCopc(path, request, options),
    saveDtmFile: async (file) => {
      if (file.downloadUrl !== null) startDownload(file.downloadUrl, file.fileName);
    },
    readSectionProfile: (cloudId, line, cap) => source.readSectionProfile(cloudId, line, cap),
    openRasterPreview: (path) => source.openRasterPreview(path),
    renderRasterPreview: (sessionId, request) => source.renderRasterPreview(sessionId, request),
    closeRasterPreview: (sessionId) => source.closeRasterPreview(sessionId),
    chooseGeoTiffDestination: async () => ({ kind: "download" }),
    exportRasterGeoTiff: async (path, request, _destination, options) => {
      const result = await source.exportRasterGeoTiff(path, request, options);
      if (result.download) startDownload(result.download.url, result.download.fileName);
      return result;
    },
    saveText: async (fileName, text, format) => {
      downloadThenForgetUrl(new Blob([text], { type: TEXT_FILE_MIME_TYPES[format] }), fileName);
    },
    choosePointCloudDestination: async () => ({ kind: "download" }),
    exportPointCloud: async ({ path, fileName }) => {
      const file = source.fileForToolInput(path);
      await ensureStillReadable(file);
      downloadThenForgetUrl(file, fileName);
    },
    cancel: () => source.cancelConversion(),
  };
}
