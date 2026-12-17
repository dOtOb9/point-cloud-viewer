import { layerSelection, type LayerContext, type LayerSelection } from "../app/layer-operations";
import { useStore } from "./useStore";

export function useLayerSelection(layers: LayerContext): LayerSelection {
  return layerSelection(useStore(layers.state), useStore(layers.extraSelectedIds));
}
