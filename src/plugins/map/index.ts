import { createElement } from "react";
import { PLUGIN_API_VERSION, type Cleanup, type PcvPlugin, type PluginHost, type Program } from "../../plugin-api";
import { createMapEffects, PERMISSION_SETTING, VISIBLE_SETTING, type RunningBackground } from "./effects";
import { backgroundButtonState, initialMapModel, isTileLoadingAllowed, parsePermission, updateMap, type MapModel, type MapMsg } from "./model";
import { BackgroundCredit } from "./view/BackgroundCredit";
import { MapModeButton } from "./view/MapModeButton";
import { MapSketch } from "./view/MapSketch";

function activateMap(host: PluginHost): Cleanup {
  const program: Program<MapModel, MapMsg> = host.program<MapModel, MapMsg>(
    initialMapModel(
      parsePermission(host.settings.read(PERMISSION_SETTING)), 
      host.settings.read(VISIBLE_SETTING) !== "false"
    ),
    (model, msg) => updateMap(model, msg, effects),
    (error) => ({ type: "effectFailed", error }),
  );


  const runningBackground: RunningBackground = { current: null };

  const effects = createMapEffects(
    host, 
    runningBackground, 
    () => isTileLoadingAllowed(program.getModel())
  );

  host.corners.add({ 
    place: "bottomLeft", 
    render: () => createElement(MapModeButton, { program }) 
  });

  host.corners.add({ 
    place: "bottomRight", 
    render: () => createElement(BackgroundCredit, { program }) 
  });

  const backgroundButton = host.backgrounds.add({
    name: "地理院地図",
    ...backgroundButtonState(program.getModel()),
    picture: () => createElement(MapSketch),
    onVisibleChange: (visible) => program.dispatch({ type: "visibleChanged", visible }),
  });

  const unsubscribeFromProgram = program.subscribe(
    () => backgroundButton.update(backgroundButtonState(program.getModel()))
  );

  const followLayers = () => program.dispatch({ 
    type: "layersChanged", 
    pointCloud: host.layers.hasPointCloud() 
  });
  
  const stopFollowingLayers = host.layers.onChange(followLayers);
  
  const followMap = () => program.dispatch({ type: "mapChanged", open: host.map.isOpen() });
  const stopFollowingMap = host.map.onChange(followMap);
  followLayers(); 
  followMap();

  
  function deactivateHandler(): void {
    stopFollowingMap();
    stopFollowingLayers();
    unsubscribeFromProgram();
    program.dispatch({ type: "layersChanged", pointCloud: false });
    host.map.close();
  }

  return deactivateHandler;
}

export const mapPlugin: PcvPlugin = {
  id: "pcv.map",
  name: "地図",
  apiVersion: PLUGIN_API_VERSION,
  activate: activateMap,
};
