import type { HierarchyNodeInfo } from "../datasource/api/DataSource";
import type { ParsedNode } from "../datasource/api/node-format";
import { StaleNodeRequestError } from "../datasource/api/stale-node-error";
import { attachOrbitControls, OrbitCamera } from "./orbit-camera";
import { flyToGoal, pickFlyToPoint } from "./fly-to";
import { multiply, type Mat4 } from "./mat4";
import { buildProjection, DEFAULT_PROJECTION_MODE, fitDistance, orthoHalfHeight, type ProjectionMode } from "./projection";
import { matchViewPreset, viewPresetAngles, type ViewPresetId } from "./view-presets";
import { frustumPlanes } from "./frustum";
import { pointLoadLimits, type PointLoadMultipliers } from "./point-budget";
import { initialAutoPointBudget, stepAutoPointBudget, withManualBudget, type AutoPointBudget } from "./auto-point-budget";
import { screenPointToWorldRay } from "./raycast";
import { cssToCanvasPixels, cursorDirection, pickPointAt, type LastFrame } from "./last-frame";
import { NodeCache, type CachedNode } from "./node-cache";
import { NodeLoader } from "./node-loader";
import { parseLayerNodeKey } from "./layer-key";
import { formatNodeLoadErrorMessage } from "./node-load-error";
import { selectNodesForLayers, type LayerHierarchyNode, type SelectionLayer } from "./node-selection";
import { DEFAULT_CENTER_PRIORITY_STRENGTH, DEFAULT_MIN_CENTER_PRIORITY_WEIGHT } from "./center-priority";
import { DEFAULT_BACKGROUND_MODE, type BackgroundMode } from "./sky";
import { DEFAULT_GRID_ENABLED, gridPlacementFor, type GridPlacement } from "./ground-grid";
import { DEFAULT_EDL_RADIUS_PX, DEFAULT_EDL_STRENGTH } from "./edl";
import type { DrawFrameOptions, NodePointStyle, NodePortion } from "./draw-options";
import { GpuResources } from "./gpu-resources";
import { DEFAULT_POINT_SIZE_PX, focusGoalFor, type FocusGoal, layerFocusBounds, newLayerFocusBounds, sanitizePointSize } from "./layer-focus";
import type { ColorMode } from "./colormap";
import type { ClassSet } from "./classification-set";
import type { SceneBounds } from "./scene-bounds";
import { defaultRenderSettings, readDeviceProfileInput, type PointShape } from "./device-profile";
import { canvasPixelsPerCssPixel, computeCanvasBackingSize, MIN_RENDER_SCALE, type RenderResolution } from "./render-scale";
import { INITIAL_CAMERA_STILLNESS, stepCameraStillness } from "./idle-boost";
import { COARSE_HALF } from "./pick-math";
import { layerStatsOf, type LayerStats, type RenderStats } from "./render-stats";
import { shownFrameOf, showsTheSame, type ShownFrame, type ShownLayerColors } from "./shown-frame";
import { nodeFadeFactor, prefersReducedMotion, resolveMotionEnabled } from "./animation";
import { replaceLayerNodes, stillCached, storeLoadedNode, type NodeReplacement } from "./layer-nodes";
import {
  dropLayer,
  focusBoundsOf,
  growFoundClasses,
  growIntensityRange,
  layerOfNodeKey,
  newLayerTable,
  newRendererLayer,
  putLayer,
  visibleCloudBounds,
  visibleFitBounds,
  visibleLayersOf,
  visibleSceneBounds,
  type RendererLayer,
} from "./layer-table";
import type { LayerInput } from "./layer-input";
import { groundUnderClouds, mapAreasIn3d, seesGroundFromAbove, type MapPlane, type ShownMapArea } from "./map-ground";
import type { MapTileQuad } from "./map-tile-layout";

export type { LayerStats, RenderStats } from "./render-stats";
export type { LayerInput } from "./layer-input";

export interface PlaceBeforeMapView {
  target: [number, number, number];
  distance: number;
  focusedLayerId: string | null;
}

const NOTHING_DRAWN: NodePortion = { drawnPoints: 0, runs: [], shareAtUnitDepth: 0, shareCoveredByAncestors: 0 };
const STATS_INTERVAL_MS = 500;

export class PointCloudRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: OrbitCamera;
  private detachControls: () => void = () => {};

  private readonly gpu: GpuResources;

  private readonly layers = newLayerTable();
  private nextLayerSerial = 1;
  private focusedLayerId: string | null = null;
  private cache: NodeCache;
  private loader: NodeLoader | null = null;
  private lastFrame: LastFrame | null = null;
  private doubleTapFlyAllowed = true;
  private lastDrawn: CachedNode[] = [];
  private shownOnCanvas: ShownFrame | null = null;
  private drewPreviousFrame = false;
  private stopWatchingVisibility: () => void = () => {};

  private autoBudget: AutoPointBudget;
  private rafHandle = 0;
  private disposed = false;
  private previousCameraTime: number | null = null;

  private animationEnabled = true;

  private onStats: ((stats: RenderStats) => void) | null = null;
  private lastStatsEmitAt = 0;
  private frameTimestamps: number[] = [];

  private onGpuError: ((message: string) => void) | null = null;

  private onNodeLoadError: ((message: string) => void) | null = null;

  private onLayerClassesFound: ((layerId: string, found: ClassSet) => void) | null = null;

  private backgroundMode: BackgroundMode = DEFAULT_BACKGROUND_MODE;

  private projectionMode: ProjectionMode = DEFAULT_PROJECTION_MODE;

  private gridEnabled = DEFAULT_GRID_ENABLED;
  private gridPlacement: GridPlacement = { gridGroundHeight: 0, gridCellSize: 1, gridFadeDistance: 100 };

  private edlEnabled: boolean;
  private readonly edlStrength = DEFAULT_EDL_STRENGTH;
  private readonly edlRadiusPx = DEFAULT_EDL_RADIUS_PX;

  private centerPriorityStrength = DEFAULT_CENTER_PRIORITY_STRENGTH;
  private minCenterPriorityWeight = DEFAULT_MIN_CENTER_PRIORITY_WEIGHT;

  private resolution: RenderResolution;
  private cameraStillness = INITIAL_CAMERA_STILLNESS;
  private cameraStill = true;
  private readonly pickReachCssPx: number;
  private readonly pointShape: PointShape;
  private readonly isMobileProfile: boolean;
  private readonly loadMultipliers: PointLoadMultipliers;
  private lastDisplayWidthCss = 1;
  private lastDisplayHeightCss = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.camera = new OrbitCamera([0, 0, 0], 100);

    const deviceProfile = defaultRenderSettings(readDeviceProfileInput());
    this.isMobileProfile = deviceProfile.isMobile;
    const { renderScale, movingRenderScale, pixelRatio } = deviceProfile;
    this.resolution = { renderScale, movingRenderScale, pixelRatio };
    this.pickReachCssPx = deviceProfile.pickReachCssPx;
    this.pointShape = deviceProfile.pointShape;
    this.edlEnabled = deviceProfile.edlEnabled;
    this.loadMultipliers = deviceProfile.loadMultipliers;
    this.autoBudget = initialAutoPointBudget(
      deviceProfile.pointBudgetStart,
      deviceProfile.pointBudgetMax,
      deviceProfile.movingFrameTargetMs,
    );

    this.cache = new NodeCache(this.loadLimits().retainedPoints);
    this.loader = new NodeLoader(
      { readNode: (key) => this.readLayerNode(key) },
      (key, node) => this.handleNodeLoaded(key, node),
      (key, error) => this.reportNodeLoadError(key, error),
    );
    this.gpu = new GpuResources(
      (message) => this.reportGpuError(message),
      () => this.handleDeviceRecovered(),
    );
  }

  async init(): Promise<void> {
    await this.gpu.init(this.canvas);

    this.resize(this.canvas.clientWidth || this.canvas.width, this.canvas.clientHeight || this.canvas.height);
    this.detachControls = attachOrbitControls(this.canvas, this.camera, {
      getCursorDirection: (x, y) => (this.lastFrame ? cursorDirection(this.lastFrame, this.camera, this.canvas, x, y) : null),
      onFlyTo: (screenX, screenY) => this.flyToScreenPoint(screenX, screenY),
      isDoubleTapFlyAllowed: () => this.doubleTapFlyAllowed,
    });
    if (!this.disposed) this.stopWatchingVisibility = this.redrawWhenPageReturns();
  }

  private redrawWhenPageReturns(): () => void {
    const forget = () => {
      this.shownOnCanvas = null;
    };
    document.addEventListener("visibilitychange", forget);
    return () => document.removeEventListener("visibilitychange", forget);
  }

  setDoubleTapFlyAllowed(allowed: boolean): void {
    this.doubleTapFlyAllowed = allowed;
  }

  private flyToScreenPoint(screenX: number, screenY: number): void {
    if (!this.lastFrame) return;
    const [px, py] = cssToCanvasPixels(this.canvas, screenX, screenY);
    const ray = screenPointToWorldRay(this.lastFrame.viewProj, px, py, this.canvas.width, this.canvas.height);
    if (!ray) return;
    const boxes: HierarchyNodeInfo[] = [];
    for (const node of this.lastDrawn) {
      const owner = layerOfNodeKey(this.layers, node.key);
      const info = owner?.layer.hierarchyByKey.get(owner.nodeKey);
      if (info) boxes.push(info);
    }
    const hit = pickFlyToPoint(ray, boxes, visibleCloudBounds(this.layers) ?? undefined);
    if (hit) this.camera.animateTo(flyToGoal(hit, this.camera.distance));
  }

  getViewSnapshot(): { viewProj: Mat4; up: readonly [number, number, number] } | null {
    return this.lastFrame && { viewProj: this.lastFrame.viewProj, up: this.camera.getUpAxis() };
  }

  async pickPoint(cssX: number, cssY: number): Promise<{ point: [number, number, number]; refined: boolean } | null> {
    const frame = this.lastFrame;
    if (!frame) return null;
    const [px, py] = cssToCanvasPixels(this.canvas, cssX, cssY).map(Math.floor);
    const { width, height } = this.canvas;
    const coarseHalf = Math.max(COARSE_HALF, Math.round(this.pickReachCssPx * frame.drawOptions.canvasPixelsPerCssPixel));
    return pickPointAt(frame, { width, height }, px, py, coarseHalf, {
      readDrawn: (x0, y0, size) => this.gpu.readDepthWindow(x0, y0, size, frame.drawOptions.edlEnabled),
      redraw: (viewProj, size) => this.gpu.renderDepthWindow(viewProj, size, stillCached(this.lastDrawn, this.cache), frame.drawOptions),
    });
  }

  addLayer(layerId: string, input: LayerInput): void {
    if (this.layers.byId.has(layerId)) this.removeLayer(layerId);
    const layer = newRendererLayer(layerId, this.nextLayerSerial++, input, this.pointShape, this.gpu.createColorSettingsBuffer());
    const hadVisibleLayer = visibleLayersOf(this.layers).length > 0;
    putLayer(this.layers, layer);

    const focus = newLayerFocusBounds(input.camera ?? "fitNodes", layer.sceneBounds, layer.boundsMin, layer.boundsMax);
    if (layer.visible && focus) this.moveCameraTo(layer.id, focus, !hadVisibleLayer);
  }

  replaceLayerHierarchy(layerId: string, hierarchy: LayerHierarchyNode[], replacements: readonly NodeReplacement[]): void {
    const layer = this.layers.byId.get(layerId);
    if (!layer) return;
    replaceLayerNodes(layer, hierarchy, replacements, this.cache, this.loader);
    this.updateGridFromVisibleLayers();
  }

  getLayerStats(layerId: string): LayerStats | null {
    const layer = this.layers.byId.get(layerId);
    return layer ? layerStatsOf(layer.keyPrefix, this.drawnPointCounts(), this.loader) : null;
  }

  removeLayer(layerId: string): void {
    const layer = this.layers.byId.get(layerId);
    if (!layer) return;
    dropLayer(this.layers, layer);
    this.cache.removeByPrefix(layer.keyPrefix);
    layer.colorBuffer?.destroy();
    layer.colorBuffer = null;
    if (this.focusedLayerId === layerId) this.focusedLayerId = null;
    this.updateGridFromVisibleLayers();
  }

  setLayerVisible(layerId: string, visible: boolean): void {
    const layer = this.layers.byId.get(layerId);
    if (!layer) return;
    layer.visible = visible;
    this.updateGridFromVisibleLayers();
  }

  setLayerColorMode(layerId: string, mode: ColorMode): void {
    const layer = this.layers.byId.get(layerId);
    if (layer) layer.colorMode = mode;
  }

  setLayerPointShape(layerId: string, shape: PointShape): void {
    const layer = this.layers.byId.get(layerId);
    if (layer) layer.style = { ...layer.style, shape };
  }

  setLayerPointSize(layerId: string, px: number): void {
    const layer = this.layers.byId.get(layerId);
    if (layer) layer.style = { ...layer.style, sizePx: sanitizePointSize(px) };
  }

  setLayerHiddenClasses(layerId: string, hidden: ClassSet): void {
    const layer = this.layers.byId.get(layerId);
    if (layer) layer.hiddenClasses = hidden;
  }

  private nodeStyleOf(node: CachedNode): NodePointStyle {
    return layerOfNodeKey(this.layers, node.key)?.layer.style ?? { shape: this.pointShape, sizePx: DEFAULT_POINT_SIZE_PX };
  }

  focusLayer(layerId: string, orientation?: { yaw: number; pitch: number }): boolean {
    const layer = this.layers.byId.get(layerId);
    if (!layer) return false;
    this.moveCameraToLayer(layer, false, orientation);
    return true;
  }

  focusBox(min: readonly [number, number, number], max: readonly [number, number, number]): void {
    const bounds = layerFocusBounds(null, min, max);
    this.camera.setSceneScale(bounds.diagonal);
    this.camera.animateTo(this.focusGoal(bounds));
  }

  private focusGoal(bounds: SceneBounds, orientation?: { yaw: number; pitch: number }): FocusGoal {
    const goal = focusGoalFor(bounds, orientation);
    return this.projectionMode === "orthographic" ? { ...goal, distance: this.fitDistanceFor(bounds) } : goal;
  }

  private moveCameraToLayer(layer: RendererLayer, immediate: boolean, orientation?: { yaw: number; pitch: number }): void {
    this.moveCameraTo(layer.id, focusBoundsOf(layer), immediate, orientation);
  }

  private moveCameraTo(layerId: string, bounds: SceneBounds, immediate: boolean, orientation?: { yaw: number; pitch: number }): void {
    this.focusedLayerId = layerId;
    this.camera.setSceneScale(bounds.diagonal);
    this.applyGridBounds(bounds);
    const goal = this.focusGoal(bounds, orientation);
    if (immediate) {
      this.camera.cancelMotion();
      this.camera.target = goal.target;
      this.camera.distance = goal.distance;
      if (goal.yaw !== undefined) this.camera.yaw = goal.yaw;
      if (goal.pitch !== undefined) this.camera.pitch = goal.pitch;
    } else {
      this.camera.animateTo(goal);
    }
  }

  private updateGridFromVisibleLayers(): void {
    const focused = this.focusedLayerId !== null ? this.layers.byId.get(this.focusedLayerId) : undefined;
    const bounds = focused?.visible ? focusBoundsOf(focused) : visibleSceneBounds(this.layers);
    if (bounds) this.applyGridBounds(bounds);
  }

  private applyGridBounds(bounds: SceneBounds): void {
    this.gridPlacement = gridPlacementFor(bounds, this.camera.getUpAxis());
  }

  private readLayerNode(key: string): Promise<ArrayBuffer> {
    const owner = layerOfNodeKey(this.layers, key);
    return owner ? owner.layer.readNode(owner.nodeKey) : Promise.reject(new StaleNodeRequestError(key));
  }

  private useBudget(autoBudget: AutoPointBudget): void {
    this.autoBudget = autoBudget;
    this.cache.maxPoints = this.loadLimits().retainedPoints;
  }

  private loadLimits() {
    return pointLoadLimits(this.autoBudget, this.loadMultipliers, this.cameraStill);
  }

  setPointBudget(budget: number): void {
    this.useBudget(withManualBudget(this.autoBudget, budget));
  }

  getPointBudget(): number {
    return this.autoBudget.budget;
  }

  setAutoPointBudgetEnabled(enabled: boolean): void {
    this.useBudget({ ...this.autoBudget, enabled });
  }

  getAutoPointBudgetEnabled(): boolean {
    return this.autoBudget.enabled;
  }

  setAnimationEnabled(enabled: boolean): void {
    this.animationEnabled = enabled;
  }

  private motionEnabled(): boolean {
    return resolveMotionEnabled(this.animationEnabled, prefersReducedMotion());
  }

  setBackgroundMode(mode: BackgroundMode): void {
    this.backgroundMode = mode;
  }

  setProjectionMode(mode: ProjectionMode): void {
    this.projectionMode = mode;
  }

  enterMapView(): PlaceBeforeMapView {
    this.camera.setMapView(true);
    return { target: [...this.camera.target], distance: this.camera.distance, focusedLayerId: this.focusedLayerId };
  }

  leaveMapView(goBackTo: PlaceBeforeMapView | null): void {
    this.camera.setMapView(false);
    if (!goBackTo || goBackTo.focusedLayerId !== this.focusedLayerId) return;
    this.camera.target = [...goBackTo.target];
    this.camera.distance = goBackTo.distance;
  }

  private heightIsZ(): boolean {
    const [upX, upY, upZ] = this.camera.getUpAxis();
    return upX === 0 && upY === 0 && upZ > 0;
  }

  private groundInView(): ReturnType<typeof groundUnderClouds> {
    const shown = visibleLayersOf(this.layers);
    const ground = groundUnderClouds(shown.length > 0 ? shown : [...this.layers.byId.values()]);
    if (!ground || !seesGroundFromAbove(this.projectionMode, this.camera.eye(), this.camera.target, ground.height)) return null;
    return ground;
  }

  private mapPlane(): MapPlane | null {
    if (!this.heightIsZ()) return null;
    if (this.camera.isMapView()) return { height: this.camera.target[2], within: null };
    const ground = this.groundInView();
    return ground && { height: ground.height, within: ground.around };
  }

  shownMapAreas(): ShownMapArea[] {
    if (!this.heightIsZ()) return [];
    const [x, y] = this.camera.target;
    const halfHeight = orthoHalfHeight(this.camera.distance);
    const halfWidth = (halfHeight * this.lastDisplayWidthCss) / this.lastDisplayHeightCss;
    const unitsPerPixel = (2 * halfHeight) / this.lastDisplayHeightCss;
    if (this.camera.isMapView()) {
      return [{ minX: x - halfWidth, minY: y - halfHeight, maxX: x + halfWidth, maxY: y + halfHeight, unitsPerPixel }];
    }
    const ground = this.groundInView();
    return ground ? mapAreasIn3d(ground.around, this.camera.target, Math.max(halfWidth, halfHeight), unitsPerPixel) : [];
  }

  setMapTiles(keys: readonly string[]): void {
    this.gpu.mapTiles.setCurrent(keys);
  }

  hasMapTileImage(key: string): boolean {
    return this.gpu.mapTiles.hasImage(key);
  }

  addMapTileImage(tile: MapTileQuad, image: ImageBitmap): void {
    this.gpu.mapTiles.addImage(tile, image);
  }

  clearMapTiles(): void {
    this.gpu.mapTiles.clear();
  }

  setViewPreset(id: ViewPresetId): boolean {
    const bounds = visibleFitBounds(this.layers);
    if (!bounds) return false;
    const angles = viewPresetAngles(id, this.camera.getUpAxis());
    this.camera.setSceneScale(bounds.diagonal);
    this.camera.animateTo({ target: bounds.center, distance: this.fitDistanceFor(bounds), ...angles });
    return true;
  }

  fitAll(): boolean {
    const bounds = visibleFitBounds(this.layers);
    if (!bounds) return false;
    this.camera.setSceneScale(bounds.diagonal);
    this.camera.animateTo({ target: bounds.center, distance: this.fitDistanceFor(bounds) });
    return true;
  }

  private fitDistanceFor(bounds: SceneBounds): number {
    return fitDistance(this.projectionMode, bounds.diagonal, this.displayAspect());
  }

  setGridEnabled(enabled: boolean): void {
    this.gridEnabled = enabled;
  }

  setEdlEnabled(enabled: boolean): void {
    this.edlEnabled = enabled;
  }

  getEdlEnabled(): boolean {
    return this.edlEnabled;
  }

  setCenterPriorityStrength(strength: number): void {
    this.centerPriorityStrength = Math.max(0, strength);
  }

  setMinCenterPriorityWeight(minWeight: number): void {
    this.minCenterPriorityWeight = Math.min(1, Math.max(0, minWeight));
  }

  setRenderScale(scale: number): void {
    this.resolution = { ...this.resolution, renderScale: Math.max(MIN_RENDER_SCALE, scale), movingRenderScale: null };
    this.applyCanvasSize();
  }

  getRenderScale(): number {
    return this.resolution.renderScale;
  }

  getPointShape(): PointShape {
    return this.pointShape;
  }

  getIsMobile(): boolean {
    return this.isMobileProfile;
  }

  getAutoPointBudgetMax(): number {
    return this.autoBudget.max;
  }

  onStatsUpdate(callback: (stats: RenderStats) => void): void {
    this.onStats = callback;
  }

  onGpuErrorReported(callback: (message: string) => void): void {
    this.onGpuError = callback;
  }

  private reportGpuError(message: string): void {
    this.shownOnCanvas = null;
    console.error(`[renderer] WebGPU error: ${message}`);
    this.onGpuError?.(message);
  }

  private handleDeviceRecovered(): void {
    this.cache.dispose();
    for (const layer of this.layers.byId.values()) layer.colorBuffer = null;
    this.shownOnCanvas = null;
  }

  private ensureColorBuffer(layer: RendererLayer): GPUBuffer | null {
    if (!layer.colorBuffer) layer.colorBuffer = this.gpu.createColorSettingsBuffer();
    return layer.colorBuffer;
  }

  onLayerClassesReported(callback: (layerId: string, found: ClassSet) => void): void {
    this.onLayerClassesFound = callback;
  }

  onNodeLoadErrorReported(callback: (message: string) => void): void {
    this.onNodeLoadError = callback;
  }

  private reportNodeLoadError(key: string, error: unknown): void {
    const owner = layerOfNodeKey(this.layers, key);
    if (!owner && parseLayerNodeKey(key)) return;
    const label = owner ? `${owner.layer.id}/${owner.nodeKey}` : key;
    const message = formatNodeLoadErrorMessage(label, error);
    console.error(`[renderer] ${message}`);
    this.onNodeLoadError?.(message);
  }

  resize(displayWidthCss: number, displayHeightCss: number): void {
    this.lastDisplayWidthCss = Math.max(1, displayWidthCss);
    this.lastDisplayHeightCss = Math.max(1, displayHeightCss);
    this.camera.setViewportHeightCss(this.lastDisplayHeightCss);
    this.applyCanvasSize();
  }

  private displayAspect(): number {
    return this.lastDisplayWidthCss / this.lastDisplayHeightCss;
  }

  private applyCanvasSize(): void {
    const pixelsPerCss = canvasPixelsPerCssPixel(this.resolution, this.cameraStill);
    const { width, height } = computeCanvasBackingSize(this.lastDisplayWidthCss, this.lastDisplayHeightCss, pixelsPerCss);
    this.canvas.width = width;
    this.canvas.height = height;
    this.gpu.resize(width, height);
    this.shownOnCanvas = null;
  }

  private updateCameraStillness(time: number): void {
    const pose = { eye: this.camera.eye(), target: [...this.camera.target] as [number, number, number] };
    const { state, still } = stepCameraStillness(this.cameraStillness, time, pose, this.camera.isAnimating());
    this.cameraStillness = state;
    const changesSize = canvasPixelsPerCssPixel(this.resolution, still) !== canvasPixelsPerCssPixel(this.resolution, this.cameraStill);
    this.cameraStill = still;
    if (changesSize) this.applyCanvasSize();
  }

  start(): void {
    if (this.rafHandle !== 0) return;
    const frame = (time: number) => {
      if (this.disposed) return;
      this.renderOnce(time);
      this.rafHandle = requestAnimationFrame(frame);
    };
    this.rafHandle = requestAnimationFrame(frame);
  }

  stop(): void {
    if (this.rafHandle !== 0) {
      cancelAnimationFrame(this.rafHandle);
      this.rafHandle = 0;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    this.detachControls();
    this.stopWatchingVisibility();
    this.loader?.dispose();
    this.cache.dispose();
    this.gpu.dispose();
  }

  private handleNodeLoaded(key: string, node: ParsedNode): void {
    if (this.disposed) return;
    const owner = layerOfNodeKey(this.layers, key);
    if (!owner) return;
    const { layer, nodeKey } = owner;
    const colorBuffer = this.ensureColorBuffer(layer);
    if (!colorBuffer) return;
    if (!storeLoadedNode(layer, nodeKey, this.cache, () => this.gpu.createCachedNode(key, node, colorBuffer))) return;
    growIntensityRange(layer, node);
    if (growFoundClasses(layer, node)) this.onLayerClassesFound?.(layer.id, layer.foundClasses);
  }

  private shownBackground(mapPlane: MapPlane | null): Pick<DrawFrameOptions, "backgroundMode" | "gridEnabled"> {
    if (!this.camera.isMapView()) {
      const mapIsShown = mapPlane !== null && !this.gpu.mapTiles.isEmpty();
      return { backgroundMode: this.backgroundMode, gridEnabled: this.gridEnabled && !mapIsShown };
    }
    return { backgroundMode: this.backgroundMode === "sky" ? "solid-dark" : this.backgroundMode, gridEnabled: false };
  }

  private renderOnce(time: number): void {
    if (!this.gpu.isReady()) return;

    this.frameTimestamps.push(time);
    while (this.frameTimestamps.length > 0 && time - this.frameTimestamps[0] > 1000) {
      this.frameTimestamps.shift();
    }

    const motionEnabled = this.motionEnabled();
    if (!motionEnabled && this.camera.motionEnabled) this.camera.cancelMotion();
    this.camera.motionEnabled = motionEnabled;
    if (this.previousCameraTime !== null) this.camera.update(time - this.previousCameraTime);
    this.previousCameraTime = time;

    this.useBudget(
      stepAutoPointBudget(this.autoBudget, {
        time,
        cameraPose: { eye: this.camera.eye(), target: [...this.camera.target] },
        cameraAnimating: this.camera.isAnimating(),
        previousFrameDrawn: this.drewPreviousFrame,
      }),
    );

    this.updateCameraStillness(time);
    const width = this.canvas.width;
    const height = this.canvas.height;
    const aspect = this.displayAspect();
    const fitBounds = visibleFitBounds(this.layers);
    const sceneDiagonal = fitBounds?.diagonal ?? 0;
    const target = this.camera.target;
    const targetToSceneCenter = fitBounds
      ? Math.hypot(target[0] - fitBounds.center[0], target[1] - fitBounds.center[1], target[2] - fitBounds.center[2])
      : 0;
    const projection = buildProjection(this.projectionMode, aspect, this.camera.distance, sceneDiagonal, targetToSceneCenter);
    const view = this.camera.viewMatrix();
    const viewProj = multiply(projection.matrix, view);
    const planes = frustumPlanes(viewProj);

    const visibleLayers = visibleLayersOf(this.layers);
    const selectionLayers: SelectionLayer[] = visibleLayers.map((l) => ({
      keyPrefix: l.keyPrefix,
      hierarchy: l.hierarchy,
    }));
    const selection = selectNodesForLayers(
      selectionLayers,
      planes,
      viewProj,
      width,
      height,
      this.autoBudget.budget,
      this.loadLimits().loadBudget,
      this.cache,
      this.centerPriorityStrength,
      this.minCenterPriorityWeight,
    );

    if (this.loader) {
      this.loader.setWanted(selection.wanted, (key) => this.cache.has(key));
    }

    this.lastDrawn = selection.toDraw;

    for (const node of selection.toDraw) {
      if (node.firstDrawnAtMs === null) node.firstDrawnAtMs = time;
    }

    const mapPlane = this.mapPlane();
    const drawOptions: DrawFrameOptions = {
      nowMs: time,
      fadeEnabled: this.motionEnabled(),
      ...this.shownBackground(mapPlane),
      mapPlane,
      ...this.gridPlacement,
      edlEnabled: this.edlEnabled,
      edlStrength: this.edlStrength,
      edlRadiusPx: this.edlRadiusPx,
      canvasPixelsPerCssPixel: canvasPixelsPerCssPixel(this.resolution, this.cameraStill),
      nodePortion: (node) => selection.portions.get(node.key) ?? NOTHING_DRAWN,
      nodeStyle: (node) => this.nodeStyleOf(node),
      cameraEye: this.camera.eye(),
      cameraTarget: this.camera.target,
      upAxis: this.camera.getUpAxis(),
      projection,
    };
    this.lastFrame = { view, viewProj, projection, aspect, drawOptions };
    this.drewPreviousFrame = this.drawIfChanged(visibleLayers, viewProj, width, height, selection.toDraw, drawOptions);

    this.updateStats(time, visibleLayers.length);
  }

  private drawIfChanged(
    visibleLayers: readonly RendererLayer[],
    viewProj: Mat4,
    width: number,
    height: number,
    nodes: CachedNode[],
    drawOptions: DrawFrameOptions,
  ): boolean {
    const { nowMs, nodePortion, nodeStyle, ...settings } = drawOptions;
    const layerColors = visibleLayers.map((layer) => this.colorsOf(layer));
    const next = shownFrameOf(
      { viewProj, width, height, mapTilesVersion: this.gpu.mapTiles.version, layerColors, settings },
      nodes.map((node) => ({
        node,
        fade: nodeFadeFactor(node.firstDrawnAtMs, nowMs, settings.fadeEnabled),
        portion: nodePortion(node),
        style: nodeStyle(node),
      })),
    );
    if (showsTheSame(this.shownOnCanvas, next)) return false;

    visibleLayers.forEach((layer, i) => this.writeColors(layer, layerColors[i]));
    this.gpu.drawFrame(viewProj, width, height, nodes, drawOptions);
    this.shownOnCanvas = next;
    return true;
  }

  private colorsOf({ colorMode, elevationRange, intensityRange, hiddenClasses }: RendererLayer): ShownLayerColors {
    return { colorMode, elevationRange, intensityRange: intensityRange ?? { min: 0, max: 0 }, hiddenClasses };
  }

  private writeColors(layer: RendererLayer, { colorMode, elevationRange, intensityRange, hiddenClasses }: ShownLayerColors): void {
    const buffer = this.ensureColorBuffer(layer);
    if (buffer) this.gpu.writeColorSettings(buffer, colorMode, elevationRange, intensityRange, hiddenClasses);
  }

  private drawnPointCounts(): { key: string; pointCount: number }[] {
    const frame = this.lastFrame;
    if (!frame) return [];
    return this.lastDrawn.map((node) => ({ key: node.key, pointCount: frame.drawOptions.nodePortion(node).drawnPoints }));
  }

  private updateStats(time: number, visibleLayerCount: number): void {
    if (!this.onStats) return;
    if (time - this.lastStatsEmitAt < STATS_INTERVAL_MS) return;
    this.lastStatsEmitAt = time;

    const drawn = this.drawnPointCounts();
    const drawnPoints = drawn.reduce((sum, n) => sum + n.pointCount, 0);
    const fps =
      this.frameTimestamps.length > 1
        ? (this.frameTimestamps.length - 1) / ((time - this.frameTimestamps[0]) / 1000 || 1)
        : 0;

    this.onStats({
      drawnPoints,
      drawnNodes: drawn.length,
      loadingNodes: this.loader?.loadingCount ?? 0,
      queuedNodes: this.loader?.queuedCount ?? 0,
      cachedNodes: this.cache.size,
      fps,
      pointBudget: this.autoBudget.budget,
      backgroundMode: this.backgroundMode,
      gridEnabled: this.gridEnabled,
      cameraPitch: this.camera.pitch,
      cameraYaw: this.camera.yaw,
      cameraUpAxis: [...this.camera.getUpAxis()],
      cameraEye: this.camera.eye(),
      viewPreset: this.camera.isMapView() ? "top" : matchViewPreset(this.camera.yaw, this.camera.pitch, this.camera.getUpAxis()),
      cameraAnimating: this.camera.isAnimating(),
      idleBoosting: this.autoBudget.idleBoost.boosting,
      autoPointBudgetEnabled: this.autoBudget.enabled,
      edlEnabled: this.edlEnabled,
      edlStrength: this.edlStrength,
      layerCount: this.layers.byId.size,
      visibleLayerCount,
      renderScale: this.resolution.renderScale,
      pointShape: this.pointShape,
      isMobile: this.isMobileProfile,
      pointBudgetMax: this.autoBudget.max,
      centerPriorityStrength: this.centerPriorityStrength,
      minCenterPriorityWeight: this.minCenterPriorityWeight,
    });
  }
}
