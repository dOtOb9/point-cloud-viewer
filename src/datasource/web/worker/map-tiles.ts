import { mapTilesCovering } from "../../../wasm/pcv-wasm/pcv_wasm.js";
import type { MapTileCover } from "../../api/DataSource";
import type { MapTilesRequest } from "../web-protocol";
import { scope } from "./state";

export function handleMapTiles(request: MapTilesRequest): void {
  scope.postMessage({ type: "map-tiles-result", id: request.id, cover: mapTilesCovering(request.view) as MapTileCover });
}
