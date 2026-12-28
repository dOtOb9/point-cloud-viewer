import { createElement } from "react";
import { PLUGIN_API_VERSION, type PcvPlugin, type PluginHost, type Program } from "../../plugin-api";
import { initialMapModel, updateMap, type MapEffects, type MapModel, type MapMsg } from "./model";
import { MapModeButton } from "./view/MapModeButton";

function activateMap(host: PluginHost): () => void {
  const effects: MapEffects = { openMap: () => host.map.open(), closeMap: () => host.map.close() };
  const program: Program<MapModel, MapMsg> = host.program<MapModel, MapMsg>(
    initialMapModel(host.layers.hasPointCloud(), host.map.isOpen()),
    (model, msg) => updateMap(model, msg, effects),
    (error) => ({ type: "effectFailed", error }),
  );
  host.corners.add({ place: "bottomLeft", render: () => createElement(MapModeButton, { program }) });
  const stopLayers = host.layers.subscribe(() => program.dispatch({ type: "layersChanged", pointCloud: host.layers.hasPointCloud() }));
  const stopMap = host.map.subscribe(() => program.dispatch({ type: "mapChanged", open: host.map.isOpen() }));
  return () => {
    stopMap();
    stopLayers();
    host.map.close();
  };
}

export const mapPlugin: PcvPlugin = {
  id: "pcv.map",
  name: "地図",
  apiVersion: PLUGIN_API_VERSION,
  activate: activateMap,
};
