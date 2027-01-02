import { onSelectedLayerChange, selectedLayerOf, selectionIncludesPreview, type PluginLayers } from "../app/plugin-layers";
import type { PluginTools, PluginUnits } from "../app/plugin-tools";
import { createStore, type Store } from "../app/store";
import { createProgram } from "../app/tea";
import { isFormControl, isTypingTarget } from "../app/typing-target";
import {
  addMapTileImage,
  clearMapTiles,
  enterMapMode,
  fitAllView,
  hasMapTileImage,
  isMapMode,
  leaveMapMode,
  mapTilesCovering,
  mapViewports,
  setViewProjection,
  showMapTiles,
  showViewPreset,
  type ViewContext,
} from "../app/view";
import {
  PLUGIN_API_VERSION,
  type CornerItem,
  type DialogSpec,
  type Background,
  type BackgroundHandle,
  type Cleanup,
  type MapApi,
  type PcvPlugin,
  type PluginHost,
  type RibbonGroup,
  type RibbonHandle,
  type RibbonItem,
  type SettingsApi,
  type Shortcut,
  type ShortcutHandle,
  type StatusItem,
  type AppearanceSection,
  type ViewApi,
  type LayersApi,
  type ToolsApi,
} from "../plugin-api";
import type { GpuErrorSource } from "../renderer/gpu-error-log";

export interface Registered<T> {
  readonly key: number;
  readonly pluginId: string;
  readonly item: T;
}

export interface PluginHostState {
  readonly ribbon: readonly Registered<RibbonItem>[];
  readonly status: readonly Registered<StatusItem>[];
  readonly appearanceSections: readonly Registered<AppearanceSection>[];
  readonly corners: readonly Registered<CornerItem>[];
  readonly backgrounds: readonly Registered<Background>[];
  readonly dialogs: readonly Registered<DialogSpec>[];
  readonly shortcuts: readonly Registered<Shortcut>[];
}

export interface ShortcutKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
  repeat?: boolean;
  target: unknown;
  preventDefault(): void;
}

export interface PluginHostDeps {
  reportError(message: string, source?: GpuErrorSource): void;
  view: ViewContext;
  layers: PluginLayers;
  tools: PluginTools;
  units: PluginUnits;
  storage?: Pick<Storage, "getItem" | "setItem">;
}

export interface PluginHostCore {
  getState(): PluginHostState;
  subscribe(listener: () => void): () => void;
  activateAll(plugins: readonly PcvPlugin[]): void;
  deactivate(pluginId: string): void;
  deactivateAll(): void;
  report(source: string, error: unknown): void;
  clickRibbonItem(entry: Registered<RibbonItem>): void;
  changeBackgroundVisible(entry: Registered<Background>, visible: boolean): void;
  closeDialog(key: number): void;
  handleKeyDown(event: ShortcutKeyEvent): void;
}

export const APP_SHORTCUT_KEYS: readonly string[] = ["Delete", "Enter", "Escape", "Tab"];

const NO_REGISTRATIONS: PluginHostState = { ribbon: [], status: [], appearanceSections: [], corners: [], backgrounds: [], dialogs: [], shortcuts: [] };

const REFUSED_HANDLE: ShortcutHandle = { setEnabled: () => {} };

export function isEnabled(item: { enabled?: boolean }): boolean {
  return item.enabled !== false;
}

export function ribbonInGroup(ribbon: readonly Registered<RibbonItem>[], group: RibbonGroup): readonly Registered<RibbonItem>[] {
  return ribbon.filter((entry) => entry.item.group === group);
}

export function pluginErrorMessage(source: string, error: unknown): string {
  const body = error instanceof Error ? error.message : String(error);
  return `${source}: ${body}`;
}

export function sameShortcutKey(a: string, b: string): boolean {
  const normalized = (key: string) => (key.length === 1 ? key.toUpperCase() : key);
  return normalized(a) === normalized(b);
}

export function shortcutBlockedByFocus(kind: Shortcut["kind"], target: unknown): boolean {
  return kind === "harmless" ? isTypingTarget(target) : isFormControl(target);
}

function withoutPlugin<T>(entries: readonly Registered<T>[], pluginId: string): readonly Registered<T>[] {
  return entries.some((e) => e.pluginId === pluginId) ? entries.filter((e) => e.pluginId !== pluginId) : entries;
}

interface HostContext {
  readonly deps: PluginHostDeps;
  readonly store: Store<PluginHostState>;
  readonly active: Map<string, Cleanup>;
  readonly subscriptions: Map<string, Set<() => void>>;
  nextKey: number;
}

function report(ctx: HostContext, source: string, error: unknown): void {
  ctx.deps.reportError(pluginErrorMessage(source, error), "tool");
}

function change(ctx: HostContext, next: (state: PluginHostState) => PluginHostState): void {
  ctx.store.set(next(ctx.store.get()));
}

function register<K extends keyof PluginHostState>(ctx: HostContext, list: K, pluginId: string, item: PluginHostState[K][number]["item"]): number {
  const key = ctx.nextKey++;
  if (!ctx.active.has(pluginId)) return key;
  change(ctx, (s) => ({ ...s, [list]: [...s[list], { key, pluginId, item }] }));
  return key;
}

function setEnabled(ctx: HostContext, list: "ribbon" | "shortcuts", key: number, enabled: boolean): void {
  change(ctx, (s) => {
    const entries: readonly Registered<RibbonItem | Shortcut>[] = s[list];
    const entry = entries.find((e) => e.key === key);
    if (!entry || isEnabled(entry.item) === enabled) return s;
    return { ...s, [list]: entries.map((e) => (e === entry ? { ...e, item: { ...e.item, enabled } } : e)) };
  });
}

function shortcutHandle(ctx: HostContext, key: number): ShortcutHandle {
  return { setEnabled: (enabled) => setEnabled(ctx, "shortcuts", key, enabled) };
}

function setTitle(ctx: HostContext, key: number, title: string): void {
  change(ctx, (s) => {
    const entry = s.ribbon.find((e) => e.key === key);
    if (!entry || entry.item.title === title) return s;
    return { ...s, ribbon: s.ribbon.map((e) => (e === entry ? { ...e, item: { ...e.item, title } } : e)) };
  });
}

function ribbonHandle(ctx: HostContext, key: number): RibbonHandle {
  return {
    setEnabled: (enabled) => setEnabled(ctx, "ribbon", key, enabled),
    setTitle: (title) => setTitle(ctx, key, title),
  };
}

function backgroundHandle(ctx: HostContext, key: number): BackgroundHandle {
  return {
    update: (changed) =>
      change(ctx, (s) => ({ ...s, backgrounds: s.backgrounds.map((e) => (e.key === key ? { ...e, item: { ...e.item, ...changed } } : e)) })),
  };
}

function removeRegistrations(ctx: HostContext, pluginId: string): void {
  change(ctx, (s) => {
    const next = {
      ribbon: withoutPlugin(s.ribbon, pluginId),
      status: withoutPlugin(s.status, pluginId),
      appearanceSections: withoutPlugin(s.appearanceSections, pluginId),
      corners: withoutPlugin(s.corners, pluginId),
      backgrounds: withoutPlugin(s.backgrounds, pluginId),
      dialogs: withoutPlugin(s.dialogs, pluginId),
      shortcuts: withoutPlugin(s.shortcuts, pluginId),
    };
    const unchanged =
      next.ribbon === s.ribbon &&
      next.status === s.status &&
      next.appearanceSections === s.appearanceSections &&
      next.corners === s.corners &&
      next.backgrounds === s.backgrounds &&
      next.dialogs === s.dialogs &&
      next.shortcuts === s.shortcuts;
    return unchanged ? s : next;
  });
}

function removeDialog(ctx: HostContext, key: number): Registered<DialogSpec> | undefined {
  const entry = ctx.store.get().dialogs.find((d) => d.key === key);
  if (entry) change(ctx, (s) => ({ ...s, dialogs: s.dialogs.filter((d) => d.key !== key) }));
  return entry;
}

function closeDialog(ctx: HostContext, key: number): void {
  const entry = removeDialog(ctx, key);
  const onClose = entry?.item.onClose;
  if (entry && onClose) runReported(ctx, entry.pluginId, () => onClose.call(entry.item));
}

function addShortcut(ctx: HostContext, pluginId: string, shortcut: Shortcut): ShortcutHandle {
  if (APP_SHORTCUT_KEYS.some((key) => sameShortcutKey(key, shortcut.key))) {
    report(ctx, pluginId, `ショートカット「${shortcut.key}」はアプリが使っているので登録しませんでした`);
    return REFUSED_HANDLE;
  }
  const taken = ctx.store.get().shortcuts.find((s) => sameShortcutKey(s.item.key, shortcut.key));
  if (taken) {
    report(ctx, pluginId, `ショートカット「${shortcut.key}」は ${taken.pluginId} が使っているので登録しませんでした`);
    return REFUSED_HANDLE;
  }
  return shortcutHandle(ctx, register(ctx, "shortcuts", pluginId, shortcut));
}

function subscribeReported(ctx: HostContext, pluginId: string, subscribe: (listener: () => void) => () => void, listener: () => void): () => void {
  if (!ctx.active.has(pluginId)) return () => {};
  const unsubscribeFromStore = subscribe(() => runReported(ctx, pluginId, listener));
  const ofPlugin = ctx.subscriptions.get(pluginId) ?? new Set<() => void>();
  ctx.subscriptions.set(pluginId, ofPlugin);
  const unsubscribe = () => {
    if (!ofPlugin.delete(unsubscribe)) return;
    unsubscribeFromStore();
  };
  ofPlugin.add(unsubscribe);
  return unsubscribe;
}

function dropSubscriptions(ctx: HostContext, pluginId: string): void {
  const ofPlugin = ctx.subscriptions.get(pluginId);
  ctx.subscriptions.delete(pluginId);
  for (const unsubscribe of ofPlugin ?? []) unsubscribe();
}

function subscribeToLayerChanges(ctx: HostContext, listener: () => void): () => void {
  const stopFollowingPointClouds = ctx.deps.view.pointCloud.subscribe(listener);
  const stopFollowingSelection = onSelectedLayerChange(ctx.deps.layers, listener);
  return () => {
    stopFollowingPointClouds();
    stopFollowingSelection();
  };
}

function layersFor(ctx: HostContext, pluginId: string): LayersApi {
  return {
    hasPointCloud: () => ctx.deps.view.pointCloud.get(),
    selected: () => selectedLayerOf(ctx.deps.layers.state.get()),
    selectionIncludesPreview: () => selectionIncludesPreview(ctx.deps.layers),
    exportPointCloud: (layerId) => ctx.deps.layers.exportPointCloud(layerId),
    onChange: (listener) => subscribeReported(ctx, pluginId, (notify) => subscribeToLayerChanges(ctx, notify), listener),
  };
}

function viewFor(ctx: HostContext, pluginId: string): ViewApi {
  return {
    get: () => ctx.deps.view.state.get(),
    onChange: (listener) => subscribeReported(ctx, pluginId, ctx.deps.view.state.subscribe, listener),
    fitAll: () => void fitAllView(ctx.deps.view),
    showPreset: (id) => void showViewPreset(ctx.deps.view, id),
    setProjection: (mode) => setViewProjection(ctx.deps.view, mode),
  };
}

function toolsFor(ctx: HostContext, pluginId: string): ToolsApi {
  return {
    isRunning: () => ctx.deps.tools.isRunning(),
    onChange: (listener) => subscribeReported(ctx, pluginId, ctx.deps.tools.onRunningChange, listener),
    start: (request) => ctx.deps.tools.start(request),
    dtmOutputDescription: () => ctx.deps.tools.dtmOutputDescription(),
  };
}

function mapFor(ctx: HostContext, pluginId: string): MapApi {
  return {
    isOpen: () => isMapMode(ctx.deps.view.map.get()),
    onChange: (listener) => subscribeReported(ctx, pluginId, ctx.deps.view.map.subscribe, listener),
    open: () => enterMapMode(ctx.deps.view),
    close: () => leaveMapMode(ctx.deps.view),
    viewports: () => mapViewports(ctx.deps.view),
    tilesCovering: (viewport) => mapTilesCovering(ctx.deps.view, viewport),
    showTiles: (tiles) => showMapTiles(ctx.deps.view, tiles),
    hasImage: (tile) => hasMapTileImage(ctx.deps.view, tile),
    addImage: (tile, image) => addMapTileImage(ctx.deps.view, tile, image),
    clearTiles: () => clearMapTiles(ctx.deps.view),
  };
}

function settingsFor(ctx: HostContext, pluginId: string): SettingsApi {
  const storageKey = (name: string) => `pcv-plugin:${pluginId}:${name}`;
  return {
    read(name) {
      try {
        return ctx.deps.storage?.getItem(storageKey(name)) ?? null;
      } catch {
        return null;
      }
    },
    write(name, value) {
      try {
        ctx.deps.storage?.setItem(storageKey(name), value);
      } catch (error) {
        report(ctx, pluginId, error);
      }
    },
  };
}

function hostFor(ctx: HostContext, pluginId: string): PluginHost {
  return {
    ribbon: { add: (item) => ribbonHandle(ctx, register(ctx, "ribbon", pluginId, item)) },
    dialogs: {
      open(dialog) {
        const key = register(ctx, "dialogs", pluginId, dialog);
        return { close: () => void removeDialog(ctx, key) };
      },
    },
    status: { add: (item) => void register(ctx, "status", pluginId, item) },
    appearanceSections: { add: (section) => void register(ctx, "appearanceSections", pluginId, section) },
    corners: { add: (item) => void register(ctx, "corners", pluginId, item) },
    backgrounds: { add: (background) => backgroundHandle(ctx, register(ctx, "backgrounds", pluginId, background)) },
    shortcuts: { add: (shortcut) => addShortcut(ctx, pluginId, shortcut) },
    errors: { report: (source, error) => report(ctx, source, error) },
    layers: layersFor(ctx, pluginId),
    view: viewFor(ctx, pluginId),
    map: mapFor(ctx, pluginId),
    units: ctx.deps.units,
    tools: toolsFor(ctx, pluginId),
    settings: settingsFor(ctx, pluginId),
    program: (init, update, effectFailed) =>
      createProgram(init, update, {
        effectFailed(error) {
          const msg = effectFailed(error);
          report(ctx, pluginId, error);
          return msg;
        },
        report: (error) => report(ctx, pluginId, error),
      }),
  };
}

function activateOne(ctx: HostContext, plugin: PcvPlugin): void {
  if (plugin.apiVersion !== PLUGIN_API_VERSION) {
    report(ctx, plugin.id, `apiVersion ${String(plugin.apiVersion)} に対応していないので読み込みませんでした（このアプリは ${PLUGIN_API_VERSION}）`);
    return;
  }
  if (ctx.active.has(plugin.id)) {
    report(ctx, plugin.id, "同じ id のプラグインが既に読み込まれているので、後のものを読み込みませんでした");
    return;
  }
  ctx.active.set(plugin.id, () => {});
  try {
    ctx.active.set(plugin.id, plugin.activate(hostFor(ctx, plugin.id)));
  } catch (error) {
    ctx.active.delete(plugin.id);
    removeRegistrations(ctx, plugin.id);
    dropSubscriptions(ctx, plugin.id);
    report(ctx, plugin.id, error);
  }
}

function deactivate(ctx: HostContext, pluginId: string): void {
  const cleanup = ctx.active.get(pluginId);
  if (!cleanup) return;
  ctx.active.delete(pluginId);
  removeRegistrations(ctx, pluginId);
  dropSubscriptions(ctx, pluginId);
  try {
    cleanup();
  } catch (error) {
    report(ctx, pluginId, error);
  }
}

function runReported(ctx: HostContext, pluginId: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    report(ctx, pluginId, error);
  }
}

export function createPluginHost(deps: PluginHostDeps): PluginHostCore {
  const ctx: HostContext = {
    deps,
    store: createStore<PluginHostState>(NO_REGISTRATIONS),
    active: new Map(),
    subscriptions: new Map(),
    nextKey: 1,
  };

  return {
    getState: ctx.store.get,
    subscribe: ctx.store.subscribe,
    activateAll(plugins) {
      for (const plugin of plugins) activateOne(ctx, plugin);
    },
    deactivate: (pluginId) => deactivate(ctx, pluginId),
    deactivateAll() {
      for (const pluginId of [...ctx.active.keys()].reverse()) deactivate(ctx, pluginId);
    },
    report: (source, error) => report(ctx, source, error),
    clickRibbonItem(entry) {
      if (!isEnabled(entry.item)) return;
      runReported(ctx, entry.pluginId, () => entry.item.onClick());
    },
    changeBackgroundVisible(entry, visible) {
      if (!isEnabled(entry.item)) return;
      runReported(ctx, entry.pluginId, () => entry.item.onVisibleChange(visible));
    },
    closeDialog: (key) => closeDialog(ctx, key),
    handleKeyDown(event) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.repeat) return;
      const entry = ctx.store.get().shortcuts.find((s) => sameShortcutKey(s.item.key, event.key));
      if (!entry || !isEnabled(entry.item) || shortcutBlockedByFocus(entry.item.kind, event.target)) return;
      event.preventDefault();
      runReported(ctx, entry.pluginId, () => entry.item.run());
    },
  };
}
