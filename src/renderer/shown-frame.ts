import type { ClassSet } from "./classification-set";
import type { ColorMode, ValueRange } from "./colormap";
import type { DrawFrameOptions, NodePointStyle, NodePortion } from "./draw-options";
import type { Mat4 } from "./mat4";
import type { CachedNode } from "./node-cache";

export type ShownSettings = Omit<DrawFrameOptions, "nowMs" | "nodePortion" | "nodeStyle">;

export interface ShownLayerColors {
  colorMode: ColorMode;
  elevationRange: ValueRange;
  intensityRange: ValueRange;
  hiddenClasses: ClassSet;
}

export interface ShownNode {
  node: CachedNode;
  fade: number;
  portion: NodePortion;
  style: NodePointStyle;
}

export interface ShownScreen {
  viewProj: Mat4;
  width: number;
  height: number;
  mapTilesVersion: number;
  layerColors: ShownLayerColors[];
  settings: ShownSettings;
}

export interface ShownFrame {
  screen: ShownScreen;
  nodes: ShownNode[];
}

export function shownFrameOf(screen: ShownScreen, nodes: ShownNode[]): ShownFrame {
  return { screen: copyOfValues(screen) as ShownScreen, nodes };
}

export function showsTheSame(drawn: ShownFrame | null, next: ShownFrame): boolean {
  if (drawn === null || drawn.nodes.length !== next.nodes.length) return false;
  return sameValues(drawn.screen, next.screen) && next.nodes.every((node, i) => sameNode(drawn.nodes[i], node));
}

function sameNode(drawn: ShownNode, next: ShownNode): boolean {
  return (
    drawn.node === next.node &&
    drawn.fade === next.fade &&
    sameValues(drawn.portion, next.portion) &&
    sameValues(drawn.style, next.style)
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

function copyOfValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copyOfValues);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyOfValues(item)]));
}

function sameValues(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameValues(item, b[i]));
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && sameValues(a[key], b[key]));
}
