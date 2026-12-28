import { createElement } from "react";
import { PLUGIN_API_VERSION, type PcvPlugin, type PluginHost, type Program } from "../../plugin-api";
import { createMapEffects, PERMISSION_SETTING, VISIBLE_SETTING } from "./effects";
import { fixedLayerState, initialMapModel, mayLoadTiles, parsePermission, updateMap, type MapModel, type MapMsg } from "./model";
import { BackgroundCredit } from "./view/BackgroundCredit";
import { MapModeButton } from "./view/MapModeButton";
import { PermissionBody } from "./view/PermissionBody";

function activateMap(host: PluginHost): () => void {
  const program: Program<MapModel, MapMsg> = host.program<MapModel, MapMsg>(
    initialMapModel(parsePermission(host.settings.read(PERMISSION_SETTING)), host.settings.read(VISIBLE_SETTING) !== "false"),
    (model, msg) => updateMap(model, msg, effects),
    (error) => ({ type: "effectFailed", error }),
  );
  const effects = createMapEffects(
    host,
    () => mayLoadTiles(program.getModel()),
    () => createElement(PermissionBody, { program }),
  );
  host.corners.add({ place: "bottomLeft", render: () => createElement(MapModeButton, { program }) });
  host.corners.add({ place: "bottomRight", render: () => createElement(BackgroundCredit, { program }) });
  const gsiLayer = host.fixedLayers.add({
    name: "地理院地図",
    ...fixedLayerState(program.getModel()),
    onVisibleChange: (visible) => program.dispatch({ type: "visibleChanged", visible }),
  });
  const stopRow = program.subscribe(() => gsiLayer.update(fixedLayerState(program.getModel())));
  const followLayers = () => program.dispatch({ type: "layersChanged", pointCloud: host.layers.hasPointCloud() });
  const stopLayers = host.layers.subscribe(followLayers);
  const followMap = () => program.dispatch({ type: "mapChanged", open: host.map.isOpen() });
  const stopMap = host.map.subscribe(followMap);
  followLayers();
  followMap();
  return () => {
    stopMap();
    stopLayers();
    stopRow();
    program.dispatch({ type: "layersChanged", pointCloud: false });
    host.map.close();
  };
}

export const mapPlugin: PcvPlugin = {
  id: "pcv.map",
  name: "地図",
  apiVersion: PLUGIN_API_VERSION,
  activate: activateMap,
};
