import type { ReactNode } from "react";
import type { EffectFailed, Program, Update } from "../app/tea";

export type { Dispatch, Effect, EffectFailed, Program, Update } from "../app/tea";
export { parsePositive, parseWholeAtLeast, roundedText } from "../app/number-input";

export const PLUGIN_API_VERSION = 1;

export type IconComponent = object;

export type RibbonGroup = "file" | "tool";

export interface RibbonItem {
  label: string;
  icon: IconComponent;
  group: RibbonGroup;
  title?: string;
  enabled?: boolean;
  disabledTitle?: string;
  testId?: string;
  onClick(): void;
}

export interface RibbonHandle {
  setEnabled(enabled: boolean): void;
  setTitle(title: string): void;
}

export interface StatusItem {
  render(): ReactNode;
}

export interface AppearanceSection {
  render(): ReactNode;
}

export type CornerPlace = "bottomLeft" | "bottomRight";

export interface CornerItem {
  place: CornerPlace;
  render(): ReactNode;
}

export interface Background {
  name: string;
  visible: boolean;
  enabled?: boolean;
  note?: string;
  picture(): ReactNode;
  onVisibleChange(visible: boolean): void;
}

export interface BackgroundHandle {
  update(change: Partial<Pick<Background, "visible" | "enabled" | "note">>): void;
}

export type DialogWidth = "normal" | "narrow";

export interface DialogSpec {
  title: string;
  placement?: "center" | "side";
  width?: DialogWidth;
  closeButtonLabel?: string;
  render(): ReactNode;
  footer?(): ReactNode;
  onClose?(): void;
}

export interface DialogHandle {
  close(): void;
}

export type ShortcutKind = "harmless" | "irreversible";

export interface Shortcut {
  key: string;
  label: string;
  kind: ShortcutKind;
  enabled?: boolean;
  run(): void;
}

export interface ShortcutHandle {
  setEnabled(enabled: boolean): void;
}

export interface SelectedLayer {
  readonly id: string;
  readonly name: string;
  readonly kind: "pointCloud" | "measurement" | "preview";
}

export interface LayersApi {
  hasPointCloud(): boolean;
  selected(): SelectedLayer | null;
  selectionIncludesPreview(): boolean;
  exportPointCloud(layerId: string): void;
  onChange(listener: () => void): () => void;
}

export type DisplayLength = number;

export interface UnitsApi {
  metersToDisplayLength(meters: number): DisplayLength;
  selectedLayerLabel(): string;
}

export interface CsfValues {
  clothResolution: DisplayLength;
  rigidness: number;
  timeStep: number;
  classThresholdUpper: DisplayLength;
  classThresholdLower: DisplayLength;
  iterations: number;
  slopeSmooth: boolean;
  hdiff: DisplayLength;
  convergenceThreshold: DisplayLength;
}

export interface DtmToolRequest {
  readonly kind: "dtm";
  readonly layerId: string;
  readonly csf: CsfValues;
  readonly cellSize: DisplayLength;
}

export type ToolRequest = DtmToolRequest;

export interface ToolsApi {
  isRunning(): boolean;
  onChange(listener: () => void): () => void;
  start(request: ToolRequest): void;
  dtmOutputDescription(): string;
}

export type ProjectionMode = "perspective" | "orthographic";

export type ViewPresetId = "top" | "front" | "back" | "left" | "right" | "isometric";

export const VIEW_PRESET_IDS: readonly ViewPresetId[] = ["top", "front", "back", "left", "right", "isometric"];

export interface ViewState {
  readonly projection: ProjectionMode;
  readonly preset: ViewPresetId | null;
  readonly rendererHasLayers: boolean;
}

export interface ViewApi {
  get(): ViewState;
  onChange(listener: () => void): () => void;
  fitAll(): void;
  showPreset(id: ViewPresetId): void;
  setProjection(mode: ProjectionMode): void;
}

export interface MapViewport {
  readonly epsg: number | null;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly unitsPerPixel: number;
}

export interface MapTile {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
  readonly corners: readonly number[];
}

export interface MapTileCover {
  readonly supported: boolean;
  readonly tiles: readonly MapTile[];
}

export interface MapApi {
  isOpen(): boolean;
  onChange(listener: () => void): () => void;
  open(): void;
  close(): void;
  viewports(): readonly MapViewport[];
  tilesCovering(viewport: MapViewport): Promise<MapTileCover>;
  showTiles(tiles: readonly MapTile[]): void;
  hasImage(tile: MapTile): boolean;
  addImage(tile: MapTile, image: ImageBitmap): void;
  clearTiles(): void;
}

export interface SettingsApi {
  read(name: string): string | null;
  write(name: string, value: string): void;
}

export interface PluginHost {
  ribbon: { add(item: RibbonItem): RibbonHandle };
  dialogs: { open(dialog: DialogSpec): DialogHandle };
  status: { add(item: StatusItem): void };
  appearanceSections: { add(section: AppearanceSection): void };
  corners: { add(item: CornerItem): void };
  backgrounds: { add(background: Background): BackgroundHandle };
  shortcuts: { add(shortcut: Shortcut): ShortcutHandle };
  errors: { report(source: string, error: unknown): void };
  layers: LayersApi;
  view: ViewApi;
  map: MapApi;
  units: UnitsApi;
  tools: ToolsApi;
  settings: SettingsApi;
  program<Model, Msg>(
    init: Model, 
    update: Update<Model, Msg>, 
    effectFailed: EffectFailed<Msg>
  ): Program<Model, Msg>;
}

export type Cleanup = () => void;

export interface PcvPlugin {
  id: string;
  name: string;
  apiVersion: typeof PLUGIN_API_VERSION;
  activate(host: PluginHost): Cleanup;
}
