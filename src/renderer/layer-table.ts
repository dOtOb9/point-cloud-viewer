import { computeIntensityRange, type ParsedNode } from "../datasource/api/node-format";
import { classSetOf, NO_CLASSES, type ClassSet } from "./classification-set";
import { extendRange, type ColorMode, type ValueRange } from "./colormap";
import type { PointShape } from "./device-profile";
import type { NodePointStyle } from "./draw-options";
import { layerFocusBounds, sanitizePointSize } from "./layer-focus";
import type { LayerInput } from "./layer-input";
import { layerKeyPrefix, parseLayerNodeKey } from "./layer-key";
import { layerNodesOf, type LayerNodes } from "./layer-nodes";
import { elevationRangeFromCloudBounds, mergeSceneBounds, type SceneBounds } from "./scene-bounds";

type Vec3 = [number, number, number];

export interface RendererLayer extends LayerNodes {
  id: string;
  serial: number;
  readNode: (key: string) => Promise<ArrayBuffer>;
  boundsMin: Vec3;
  boundsMax: Vec3;
  elevationRange: ValueRange;
  intensityRange: ValueRange | null;
  colorMode: ColorMode;
  visible: boolean;
  style: NodePointStyle;
  colorBuffer: GPUBuffer | null;
  foundClasses: ClassSet;
  hiddenClasses: ClassSet;
}

export interface LayerTable {
  readonly byId: Map<string, RendererLayer>;
  readonly bySerial: Map<number, RendererLayer>;
}

export function newLayerTable(): LayerTable {
  return { byId: new Map(), bySerial: new Map() };
}

export function newRendererLayer(
  id: string,
  serial: number,
  input: LayerInput,
  defaultShape: PointShape,
  colorBuffer: GPUBuffer | null,
): RendererLayer {
  return {
    id,
    serial,
    keyPrefix: layerKeyPrefix(serial),
    ...layerNodesOf(input.hierarchy),
    readNode: input.readNode,
    boundsMin: [input.boundsMin[0], input.boundsMin[1], input.boundsMin[2]],
    boundsMax: [input.boundsMax[0], input.boundsMax[1], input.boundsMax[2]],
    elevationRange: elevationRangeFromCloudBounds(input.boundsMin, input.boundsMax),
    intensityRange: null,
    colorMode: input.colorMode,
    visible: input.visible,
    style: { shape: input.pointShape ?? defaultShape, sizePx: sanitizePointSize(input.pointSizePx) },
    colorBuffer,
    foundClasses: NO_CLASSES,
    hiddenClasses: NO_CLASSES,
  };
}

export function growIntensityRange(layer: RendererLayer, node: ParsedNode): void {
  const range = computeIntensityRange(node);
  if (range) layer.intensityRange = extendRange(extendRange(layer.intensityRange, range.min), range.max);
}

export function growFoundClasses(layer: RendererLayer, node: ParsedNode): boolean {
  const grown = layer.foundClasses | classSetOf(node);
  if (grown === layer.foundClasses) return false;
  layer.foundClasses = grown;
  return true;
}

export function putLayer(table: LayerTable, layer: RendererLayer): void {
  table.byId.set(layer.id, layer);
  table.bySerial.set(layer.serial, layer);
}

export function dropLayer(table: LayerTable, layer: RendererLayer): void {
  table.byId.delete(layer.id);
  table.bySerial.delete(layer.serial);
}

export function layerOfNodeKey(table: LayerTable, key: string): { layer: RendererLayer; nodeKey: string } | null {
  const parsed = parseLayerNodeKey(key);
  const layer = parsed ? table.bySerial.get(parsed.serial) : undefined;
  return parsed && layer ? { layer, nodeKey: parsed.nodeKey } : null;
}

export function visibleLayersOf(table: LayerTable): RendererLayer[] {
  return [...table.byId.values()].filter((layer) => layer.visible);
}

export function focusBoundsOf(layer: RendererLayer): SceneBounds {
  return layerFocusBounds(layer.sceneBounds, layer.boundsMin, layer.boundsMax);
}

export function visibleSceneBounds(table: LayerTable): SceneBounds | null {
  return mergeSceneBounds(visibleLayersOf(table).flatMap((layer) => (layer.sceneBounds ? [layer.sceneBounds] : [])));
}

export function visibleCloudBounds(table: LayerTable): { boundsMin: Vec3; boundsMax: Vec3 } | null {
  const visible = visibleLayersOf(table);
  if (visible.length === 0) return null;
  const boundsMin: Vec3 = [Infinity, Infinity, Infinity];
  const boundsMax: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const layer of visible) {
    for (let axis = 0; axis < 3; axis++) {
      boundsMin[axis] = Math.min(boundsMin[axis], layer.boundsMin[axis]);
      boundsMax[axis] = Math.max(boundsMax[axis], layer.boundsMax[axis]);
    }
  }
  return { boundsMin, boundsMax };
}

export function visibleFitBounds(table: LayerTable): SceneBounds | null {
  const cloud = visibleCloudBounds(table);
  return cloud ? layerFocusBounds(null, cloud.boundsMin, cloud.boundsMax) : null;
}
