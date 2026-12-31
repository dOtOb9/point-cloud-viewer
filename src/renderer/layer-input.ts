import type { HierarchyNodeInfo } from "../datasource/api/DataSource";
import type { ColorMode } from "./colormap";
import type { PointShape } from "./device-profile";

export type NewLayerCamera = "fitNodes" | "fitInputBounds" | "keep";

export interface LayerInput {
  hierarchy: HierarchyNodeInfo[];
  readNode: (key: string) => Promise<ArrayBuffer>;
  boundsMin: readonly [number, number, number];
  boundsMax: readonly [number, number, number];
  colorMode: ColorMode;
  visible: boolean;
  pointShape?: PointShape;
  pointSizePx?: number;
  camera?: NewLayerCamera;
}
