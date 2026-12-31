import type { DataSource, PointCloudToolBackend } from "../datasource/api/DataSource";
import { basenameOfPath } from "../datasource/shared/file-name";

function notExpected(name: string): () => never {
  return () => {
    throw new Error(`fake DataSource: ${name} was not expected in this test`);
  };
}

export function fakeDataSource(tools: Partial<PointCloudToolBackend> = {}): DataSource {
  return {
    tools: {
      extractToCopc: notExpected("tools.extractToCopc"),
      computeSectionLine: notExpected("tools.computeSectionLine"),
      mergeCopcs: notExpected("tools.mergeCopcs"),
      thinCopc: notExpected("tools.thinCopc"),
      filterCopc: notExpected("tools.filterCopc"),
      dtmCopc: notExpected("tools.dtmCopc"),
      saveDtmFile: notExpected("tools.saveDtmFile"),
      readSectionProfile: notExpected("tools.readSectionProfile"),
      openRasterPreview: notExpected("tools.openRasterPreview"),
      renderRasterPreview: notExpected("tools.renderRasterPreview"),
      closeRasterPreview: notExpected("tools.closeRasterPreview"),
      chooseGeoTiffDestination: notExpected("tools.chooseGeoTiffDestination"),
      exportRasterGeoTiff: notExpected("tools.exportRasterGeoTiff"),
      saveText: notExpected("tools.saveText"),
      choosePointCloudDestination: notExpected("tools.choosePointCloudDestination"),
      exportPointCloud: notExpected("tools.exportPointCloud"),
      cancel: notExpected("tools.cancel"),
      ...tools,
    },
    open: notExpected("open"),
    prepareToOpen: notExpected("prepareToOpen"),
    fileNameOf: async (path) => basenameOfPath(path),
    cancelConversion: notExpected("cancelConversion"),
    readNode: notExpected("readNode"),
    close: notExpected("close"),
    mapTilesCovering: notExpected("mapTilesCovering"),
    reportToBackendConsole: notExpected("reportToBackendConsole"),
  };
}
