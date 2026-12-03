import type { CachedNode } from "./node-cache";
import type { LayerHierarchyNode } from "./node-selection";
import { computeSceneBounds, type SceneBounds } from "./scene-bounds";

export interface NodeReplacement {
  oldKey: string;
  newKey: string;
}

export interface LayerNodes {
  keyPrefix: string;
  hierarchy: LayerHierarchyNode[];
  hierarchyByKey: Map<string, LayerHierarchyNode>;
  sceneBounds: SceneBounds | null;
  predecessorByKey: Map<string, string>;
}

export interface ReplacementCache {
  has(key: string): boolean;
  peek(key: string): CachedNode | undefined;
  set(entry: CachedNode): void;
  remove(key: string): void;
}

export interface LoadCanceller {
  cancel(key: string): void;
}

type HierarchyFields = Pick<LayerNodes, "hierarchy" | "hierarchyByKey" | "sceneBounds">;

function hierarchyFieldsOf(hierarchy: LayerHierarchyNode[]): HierarchyFields {
  return {
    hierarchy,
    hierarchyByKey: new Map(hierarchy.map((n) => [n.key, n])),
    sceneBounds: computeSceneBounds(hierarchy),
  };
}

export function layerNodesOf(hierarchy: LayerHierarchyNode[]): Omit<LayerNodes, "keyPrefix"> {
  return { ...hierarchyFieldsOf(hierarchy), predecessorByKey: new Map() };
}

export function replaceLayerNodes(
  layer: LayerNodes,
  next: readonly LayerHierarchyNode[],
  replacements: readonly NodeReplacement[],
  cache: ReplacementCache,
  loader: LoadCanceller | null,
): void {
  const nextByKey = new Map(next.map((n) => [n.key, n]));
  const isCached = (key: string) => cache.has(layer.keyPrefix + key);
  const predecessorByKey = carriedOverPairs(layer.predecessorByKey, nextByKey, isCached);
  addNewPairs(predecessorByKey, replacements, nextByKey, isCached);
  const replacedOldKeys = new Set([...layer.predecessorByKey.values(), ...replacements.map((r) => r.oldKey)]);
  const hierarchy = orderOldGenerationsFirst(next, nextByKey, layer.hierarchyByKey, predecessorByKey, replacedOldKeys);
  dropLeftKeys(layer, hierarchy, replacedOldKeys, cache, loader);

  Object.assign(layer, hierarchyFieldsOf(hierarchy), { predecessorByKey });
  for (const newKey of [...predecessorByKey.keys()]) {
    const cached = cache.peek(layer.keyPrefix + newKey);
    if (!cached) continue;
    inheritFirstDrawn(layer, newKey, cached, cache);
    retirePredecessor(layer, newKey, cache);
  }
}

function carriedOverPairs(
  previous: ReadonlyMap<string, string>,
  nextByKey: ReadonlyMap<string, LayerHierarchyNode>,
  isCached: (key: string) => boolean,
): Map<string, string> {
  const pairs = new Map<string, string>();
  for (const [newKey, oldKey] of previous) {
    if (nextByKey.has(newKey) && isCached(oldKey)) pairs.set(newKey, oldKey);
  }
  return pairs;
}

function addNewPairs(
  predecessorByKey: Map<string, string>,
  replacements: readonly NodeReplacement[],
  nextByKey: ReadonlyMap<string, LayerHierarchyNode>,
  isCached: (key: string) => boolean,
): void {
  for (const { oldKey, newKey } of replacements) {
    const shown = isCached(oldKey) ? oldKey : predecessorByKey.get(oldKey);
    predecessorByKey.delete(oldKey);
    if (shown !== undefined && nextByKey.has(newKey)) predecessorByKey.set(newKey, shown);
  }
}

function orderOldGenerationsFirst(
  next: readonly LayerHierarchyNode[],
  nextByKey: ReadonlyMap<string, LayerHierarchyNode>,
  previousByKey: ReadonlyMap<string, LayerHierarchyNode>,
  predecessorByKey: ReadonlyMap<string, string>,
  replacedOldKeys: ReadonlySet<string>,
): LayerHierarchyNode[] {
  const shownOldKeys = new Set(predecessorByKey.values());
  const shownOldNodes: LayerHierarchyNode[] = [];
  for (const oldKey of shownOldKeys) {
    const node = nextByKey.get(oldKey) ?? previousByKey.get(oldKey);
    if (node) shownOldNodes.push(node);
  }
  return [...shownOldNodes, ...next.filter((n) => !shownOldKeys.has(n.key) && !replacedOldKeys.has(n.key))];
}

function dropLeftKeys(
  layer: LayerNodes,
  hierarchy: readonly LayerHierarchyNode[],
  replacedOldKeys: ReadonlySet<string>,
  cache: ReplacementCache,
  loader: LoadCanceller | null,
): void {
  const keptKeys = new Set(hierarchy.map((n) => n.key));
  const droppedKeys = new Set([...layer.hierarchy.map((n) => n.key), ...replacedOldKeys]);
  for (const key of droppedKeys) {
    if (keptKeys.has(key)) continue;
    loader?.cancel(layer.keyPrefix + key);
    cache.remove(layer.keyPrefix + key);
  }
}

export function storeLoadedNode(
  layer: LayerNodes,
  nodeKey: string,
  cache: ReplacementCache,
  createCachedNode: () => CachedNode | null,
): CachedNode | null {
  if (!layer.hierarchyByKey.has(nodeKey)) return null;
  const cached = createCachedNode();
  if (!cached) return null;
  inheritFirstDrawn(layer, nodeKey, cached, cache);
  cache.set(cached);
  retirePredecessor(layer, nodeKey, cache);
  return cached;
}

function inheritFirstDrawn(layer: LayerNodes, newKey: string, successor: CachedNode, cache: ReplacementCache): void {
  const oldKey = layer.predecessorByKey.get(newKey);
  const predecessor = oldKey === undefined ? undefined : cache.peek(layer.keyPrefix + oldKey);
  if (predecessor && successor.firstDrawnAtMs === null) successor.firstDrawnAtMs = predecessor.firstDrawnAtMs;
}

function retirePredecessor(layer: LayerNodes, newKey: string, cache: ReplacementCache): void {
  const oldKey = layer.predecessorByKey.get(newKey);
  if (oldKey === undefined) return;
  cache.remove(layer.keyPrefix + oldKey);
  layer.predecessorByKey.delete(newKey);
  Object.assign(layer, hierarchyFieldsOf(layer.hierarchy.filter((n) => n.key !== oldKey)));
}

export function stillCached(nodes: readonly CachedNode[], cache: Pick<ReplacementCache, "peek">): CachedNode[] {
  return nodes.filter((node) => cache.peek(node.key) === node);
}
