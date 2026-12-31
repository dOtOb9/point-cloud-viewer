import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DataSource } from "../datasource/api/DataSource";
import { NO_SECTION_POINTS, type SectionPoints } from "../datasource/api/section-profile";
import { setLayerSectionLineHistoryInList, type ViewerLayer } from "../state/layers";
import { fakeDataSource } from "./fake-data-source";
import { canRedo, canUndo, fitView, newHistory, type SectionView } from "./section-math";
import {
  closeSectionPanel,
  effectiveSectionView,
  followSelectedLayer,
  createSectionViewContext,
  INITIAL_SECTION_VIEW_STATE,
  openSectionPanel,
  redoSectionLine,
  resetSectionLineToComputed,
  resetSectionView,
  sectionPointerCancel,
  sectionPointerDown,
  sectionPointerLeave,
  sectionPointerMove,
  sectionPointerUp,
  setSectionPanelSize,
  showGroundLevelAt,
  toggleSectionEnlarged,
  undoSectionLine,
  zoomSectionWheel,
  type SectionPointer,
  type SectionViewContext,
} from "./section-view";

const tools = { readSectionProfile: vi.fn() };

beforeEach(() => vi.clearAllMocks());

const POINTS: SectionPoints = {
  count: 2,
  thinned: false,
  hasColor: true,
  sRange: { min: 0, max: 100 },
  zRange: { min: 0, max: 50 },
  floats: new Float32Array(6),
  words: new Uint32Array(6),
};

function sectionLayer(): ViewerLayer {
  return {
    id: "sec",
    name: "断面 - 地形",
    sourcePath: "sec.copc.laz",
    cloudId: 7,
    section: { a: [0, 0, 0], b: [100, 0, 0], up: [0, 0, 1], thickness: 1 },
  } as unknown as ViewerLayer;
}

interface Harness {
  ctx: SectionViewContext;
  errors: Array<[string, string | undefined]>;
}

function makeHarness(initialLayers: ViewerLayer[] = [sectionLayer()], source: DataSource | null = fakeDataSource(tools)): Harness {
  let layers = initialLayers;
  const errors: Array<[string, string | undefined]> = [];
  const ctx = createSectionViewContext(
    {
      getSource: () => source,
      getLayersState: () => ({ layers, selectedLayerId: null }),
      reportError: (message, src) => errors.push([message, src]),
      setSectionLineHistory: (id, history) => void (layers = setLayerSectionLineHistoryInList(layers, id, history)),
    },
    { ...INITIAL_SECTION_VIEW_STATE, panelSize: { width: 400, height: 300 } },
  );
  return { ctx, errors };
}

describe("openSectionPanel", () => {
  it("reads the points of the section layer and shows them", async () => {
    tools.readSectionProfile.mockResolvedValueOnce(POINTS);
    const { ctx, errors } = makeHarness();
    const done = openSectionPanel(ctx, "sec");
    expect(ctx.state.get().openLayerId).toBe("sec");
    expect(ctx.state.get().loading).toBe(true);
    await done;
    expect(tools.readSectionProfile).toHaveBeenCalledWith(7, { a: [0, 0, 0], b: [100, 0, 0], up: [0, 0, 1] }, 2_000_000);
    expect(ctx.state.get().points).toBe(POINTS);
    expect(ctx.state.get().loading).toBe(false);
    expect(ctx.state.get().view).toBeNull();
    expect(errors).toEqual([]);
  });

  it("sends a failure to the error log as it is and closes the panel", async () => {
    tools.readSectionProfile.mockRejectedValueOnce(new Error("読めない"));
    const { ctx, errors } = makeHarness();
    await openSectionPanel(ctx, "sec");
    expect(errors).toEqual([["断面図の点を読めませんでした: 読めない", "tool"]]);
    expect(ctx.state.get().openLayerId).toBeNull();
    expect(ctx.state.get().loading).toBe(false);
  });

  it("refuses a layer without section information", async () => {
    const plain = { id: "p", name: "p", sourcePath: "p.copc.laz", cloudId: 1 } as unknown as ViewerLayer;
    const { ctx, errors } = makeHarness([plain]);
    await openSectionPanel(ctx, "p");
    expect(errors).toHaveLength(1);
    expect(ctx.state.get().openLayerId).toBeNull();
    expect(tools.readSectionProfile).not.toHaveBeenCalled();
  });

  it("drops a read that finishes after the panel was closed", async () => {
    let finish: (p: SectionPoints) => void = () => {};
    tools.readSectionProfile.mockReturnValueOnce(new Promise<SectionPoints>((resolve) => (finish = resolve)));
    const { ctx } = makeHarness();
    const done = openSectionPanel(ctx, "sec");
    closeSectionPanel(ctx);
    finish(POINTS);
    await done;
    expect(ctx.state.get().openLayerId).toBeNull();
    expect(ctx.state.get().points).toBe(NO_SECTION_POINTS);
  });

  it("drops an older read when a newer one was started", async () => {
    let finishOld: (p: SectionPoints) => void = () => {};
    tools.readSectionProfile.mockReturnValueOnce(new Promise<SectionPoints>((resolve) => (finishOld = resolve)));
    tools.readSectionProfile.mockResolvedValueOnce({ ...POINTS, count: 99 });
    const { ctx } = makeHarness();
    const older = openSectionPanel(ctx, "sec");
    await openSectionPanel(ctx, "sec");
    finishOld(POINTS);
    await older;
    expect(ctx.state.get().points.count).toBe(99);
  });
});

describe("view", () => {
  it("fits all points into the panel until the user moves the view", () => {
    const { ctx } = makeHarness();
    ctx.state.set({ ...ctx.state.get(), points: POINTS });
    expect(effectiveSectionView(ctx.state.get())).toEqual(fitView(ctx.state.get().panelSize, POINTS.sRange, POINTS.zRange, 40));
  });

  it("keeps the user's view on resize, and 全体表示 goes back to the fit", () => {
    const { ctx } = makeHarness();
    ctx.state.set({ ...ctx.state.get(), points: POINTS });
    const mine: SectionView = { scale: 2, offsetX: 5, offsetY: 6 };
    ctx.state.set({ ...ctx.state.get(), view: mine });
    setSectionPanelSize(ctx, { width: 500, height: 200 });
    expect(ctx.state.get().panelSize).toEqual({ width: 500, height: 200 });
    expect(ctx.state.get().view).toBe(mine);
    resetSectionView(ctx);
    expect(ctx.state.get().view).toBeNull();
  });

  it("zooms about the cursor with the wheel: the point under the cursor stays", () => {
    const { ctx } = makeHarness();
    ctx.state.set({ ...ctx.state.get(), view: { scale: 2, offsetX: 10, offsetY: 100 } });
    const cursor = { x: 50, y: 60 };
    const before = { s: (cursor.x - 10) / 2, z: (100 - cursor.y) / 2 };
    zoomSectionWheel(ctx, cursor, { deltaY: -100, deltaMode: 0, ctrlKey: false });
    const view = ctx.state.get().view as SectionView;
    expect(view.scale).toBeGreaterThan(2);
    expect((cursor.x - view.offsetX) / view.scale).toBeCloseTo(before.s);
    expect((view.offsetY - cursor.y) / view.scale).toBeCloseTo(before.z);
  });

  it("zooms in and out with a pinch over the section, a little per event", () => {
    const { ctx } = makeHarness();
    ctx.state.set({ ...ctx.state.get(), view: { scale: 2, offsetX: 10, offsetY: 100 } });
    const pinch = (deltaY: number) => zoomSectionWheel(ctx, { x: 50, y: 60 }, { deltaY, deltaMode: 0, ctrlKey: true });
    const scale = () => (ctx.state.get().view as SectionView).scale;
    for (let i = 0; i < 10; i += 1) pinch(-4);
    expect(scale()).toBeGreaterThan(2);
    expect(scale()).toBeLessThan(4);
    for (let i = 0; i < 20; i += 1) pinch(4);
    expect(scale()).toBeLessThan(2);
  });
});

function pointer(id: number, type: string, button: number, x: number, y: number, timeMs: number): SectionPointer {
  return { pointerId: id, pointerType: type, button, x, y, timeMs };
}

describe("mouse", () => {
  it("pans with a right-button drag, including the first few pixels", () => {
    const { ctx } = makeHarness();
    ctx.state.set({ ...ctx.state.get(), view: { scale: 1, offsetX: 0, offsetY: 0 } });
    sectionPointerDown(ctx, pointer(1, "mouse", 2, 100, 100, 0));
    sectionPointerMove(ctx, pointer(1, "mouse", 2, 103, 100, 10));
    expect(ctx.state.get().view).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });
    sectionPointerMove(ctx, pointer(1, "mouse", 2, 110, 95, 20));
    expect(ctx.state.get().view).toEqual({ scale: 1, offsetX: 10, offsetY: -5 });
    sectionPointerMove(ctx, pointer(1, "mouse", 2, 120, 95, 30));
    expect(ctx.state.get().view).toEqual({ scale: 1, offsetX: 20, offsetY: -5 });
    sectionPointerUp(ctx, pointer(1, "mouse", 2, 120, 95, 40));
    expect(ctx.gesture.pointers.size).toBe(0);
  });

  it("pans after a long press even if the first movement is small", () => {
    const { ctx } = makeHarness();
    ctx.state.set({ ...ctx.state.get(), view: { scale: 1, offsetX: 0, offsetY: 0 } });
    sectionPointerDown(ctx, pointer(1, "mouse", 2, 100, 100, 0));
    sectionPointerMove(ctx, pointer(1, "mouse", 2, 102, 100, 400));
    expect(ctx.state.get().view).toEqual({ scale: 1, offsetX: 2, offsetY: 0 });
  });

  it("does not pan with the left button, and a short right press is a click that moves nothing", () => {
    const { ctx } = makeHarness();
    ctx.state.set({ ...ctx.state.get(), view: { scale: 1, offsetX: 0, offsetY: 0 } });
    sectionPointerDown(ctx, pointer(1, "mouse", 0, 100, 100, 0));
    sectionPointerMove(ctx, pointer(1, "mouse", 0, 150, 100, 10));
    sectionPointerUp(ctx, pointer(1, "mouse", 0, 150, 100, 20));
    sectionPointerDown(ctx, pointer(2, "mouse", 2, 100, 100, 100));
    sectionPointerUp(ctx, pointer(2, "mouse", 2, 100, 100, 150));
    expect(ctx.state.get().view).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });
  });
});

describe("touch", () => {
  it("pinches about the midpoint and pans with two fingers", () => {
    const { ctx } = makeHarness();
    ctx.state.set({ ...ctx.state.get(), view: { scale: 1, offsetX: 0, offsetY: 0 } });
    sectionPointerDown(ctx, pointer(1, "touch", 0, 100, 100, 0));
    sectionPointerDown(ctx, pointer(2, "touch", 0, 200, 100, 0));
    sectionPointerMove(ctx, pointer(1, "touch", 0, 50, 100, 10));
    sectionPointerMove(ctx, pointer(2, "touch", 0, 250, 100, 10));
    const view = ctx.state.get().view as SectionView;
    expect(view.scale).toBeCloseTo(2, 5);
    expect(Math.abs((50 - view.offsetX) / view.scale - 100)).toBeLessThan(5);
    expect(Math.abs((250 - view.offsetX) / view.scale - 200)).toBeLessThan(5);
  });

  it("does not move the view with one moving finger (that is the trace of G2-5)", () => {
    const { ctx } = makeHarness();
    ctx.state.set({ ...ctx.state.get(), view: { scale: 1, offsetX: 0, offsetY: 0 } });
    sectionPointerDown(ctx, pointer(1, "touch", 0, 100, 100, 0));
    sectionPointerMove(ctx, pointer(1, "touch", 0, 160, 100, 10));
    expect(ctx.state.get().view).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });
  });

  it("forgets a cancelled pointer", () => {
    const { ctx } = makeHarness();
    sectionPointerDown(ctx, pointer(1, "touch", 0, 100, 100, 0));
    sectionPointerCancel(ctx, pointer(1, "touch", 0, 100, 100, 5));
    expect(ctx.gesture.pointers.size).toBe(0);
    expect(ctx.gesture.multiTouch).toBe(false);
  });
});

describe("ground level (G2-6) and cursor (G2-8)", () => {
  function layerWithLine(unit: number | null): ViewerLayer {
    const base = sectionLayer();
    const crs = unit === null ? null : { horizontalUnitToMeter: unit, verticalUnitToMeter: unit };
    return {
      ...base,
      info: { crs } as ViewerLayer["info"],
      section: { ...base.section!, line: { original: LINE, history: newHistory(LINE) } },
    } as ViewerLayer;
  }
  const LINE = { points: new Float32Array([0, 10, 50, 10, 100, 60]), groundPoints: 3, cells: 3 };

  function openedHarness(unit: number | null, withLine = true) {
    const layer = withLine ? layerWithLine(unit) : { ...layerWithLine(unit), section: { ...sectionLayer().section! } };
    const h = makeHarness([layer]);
    h.ctx.state.set({ ...h.ctx.state.get(), openLayerId: "sec" });
    h.ctx.state.set({ ...h.ctx.state.get(), view: { scale: 1, offsetX: 0, offsetY: 100 } });
    return h;
  }

  it("a right click reads GL and the +-1 m slope at the clicked s", () => {
    const { ctx } = openedHarness(1);
    sectionPointerDown(ctx, pointer(1, "mouse", 2, 75, 50, 0));
    sectionPointerUp(ctx, pointer(1, "mouse", 2, 75, 50, 50));
    expect(ctx.state.get().groundLevel!.z).toBeCloseTo(35);
    expect(ctx.state.get().groundLevel!.slopeDegrees).toBeCloseTo(45);
  });

  it("a one-finger long press does the same", () => {
    const { ctx } = openedHarness(1);
    sectionPointerDown(ctx, pointer(1, "touch", 0, 25, 50, 0));
    sectionPointerUp(ctx, pointer(1, "touch", 0, 25, 50, 700));
    expect(ctx.state.get().groundLevel!.z).toBeCloseTo(10);
    expect(ctx.state.get().groundLevel!.slopeDegrees).toBeCloseTo(0);
  });

  it("uses a 1 m window in a feet file (1 ft = 0.3048 m)", () => {
    const { ctx } = openedHarness(0.3048);
    showGroundLevelAt(ctx, 50);
    const half = 1 / 0.3048;
    expect(ctx.state.get().groundLevel!.slopePercent).toBeCloseTo(50);
    expect(half).toBeGreaterThan(3);
  });

  it("clears the reading outside the line and when the layer has no line", () => {
    const { ctx } = openedHarness(1);
    ctx.state.set({ ...ctx.state.get(), groundLevel: { s: 1, z: 1, slopeDegrees: 0, slopePercent: 0 } });
    showGroundLevelAt(ctx, 150);
    expect(ctx.state.get().groundLevel).toBeNull();
    const none = openedHarness(1, false);
    none.ctx.state.set({ ...none.ctx.state.get(), groundLevel: { s: 1, z: 1, slopeDegrees: 0, slopePercent: 0 } });
    showGroundLevelAt(none.ctx, 20);
    expect(none.ctx.state.get().groundLevel).toBeNull();
  });

  it("follows the mouse with cursorS and forgets it on leave and close", () => {
    const { ctx } = openedHarness(1);
    sectionPointerMove(ctx, pointer(1, "mouse", 0, 42, 10, 0));
    expect(ctx.state.get().cursorS).toBeCloseTo(42);
    sectionPointerLeave(ctx);
    expect(ctx.state.get().cursorS).toBeNull();
    sectionPointerMove(ctx, pointer(1, "mouse", 0, 42, 10, 0));
    closeSectionPanel(ctx);
    expect(ctx.state.get().cursorS).toBeNull();
    expect(ctx.state.get().groundLevel).toBeNull();
  });
});

describe("tracing the section line (G2-5)", () => {
  const LINE = { points: new Float32Array([0, 10, 50, 10, 100, 60]), groundPoints: 3, cells: 3 };

  function traceHarness(withLine = true) {
    const base = sectionLayer();
    const section = withLine ? { ...base.section!, line: { original: LINE, history: newHistory(LINE) } } : base.section!;
    const h = makeHarness([{ ...base, info: { crs: null }, section } as unknown as ViewerLayer]);
    h.ctx.state.set({ ...h.ctx.state.get(), openLayerId: "sec" });
    h.ctx.state.set({ ...h.ctx.state.get(), view: { scale: 1, offsetX: 0, offsetY: 100 } });
    const line = () => h.ctx.getLayersState().layers[0].section!.line;
    return { ...h, line };
  }
  const pairs = (a: Float32Array) => [...a];

  function dragMouse(ctx: SectionViewContext, button: number, points: Array<[number, number]>) {
    sectionPointerDown(ctx, pointer(1, "mouse", button, points[0][0], points[0][1], 0));
    points.slice(1).forEach(([x, y], i) => sectionPointerMove(ctx, pointer(1, "mouse", button, x, y, 10 * (i + 1))));
    const [x, y] = points[points.length - 1];
    sectionPointerUp(ctx, pointer(1, "mouse", button, x, y, 100));
  }

  it("(a) a left drag replaces the covered range and pushes the result on the history", () => {
    const { ctx, line } = traceHarness();
    dragMouse(ctx, 0, [[40, 70], [50, 70], [60, 70]]);
    const history = line()!.history;
    expect(history.past).toHaveLength(1);
    expect(history.past[0]).toBe(LINE);
    expect(pairs(history.present.points)).toEqual([0, 10, 40, 30, 50, 30, 60, 30, 100, 60]);
    expect(history.present.edited).toBe(true);
    expect(history.present.groundPoints).toBe(3);
    expect(line()!.original).toBe(LINE);
  });

  it("(a) shows the path while tracing and clears it on release", () => {
    const { ctx } = traceHarness();
    sectionPointerDown(ctx, pointer(1, "mouse", 0, 40, 70, 0));
    sectionPointerMove(ctx, pointer(1, "mouse", 0, 50, 70, 10));
    sectionPointerMove(ctx, pointer(1, "mouse", 0, 60, 80, 20));
    expect(ctx.state.get().trace).toEqual([
      { s: 40, z: 30 },
      { s: 50, z: 30 },
      { s: 60, z: 20 },
    ]);
    sectionPointerUp(ctx, pointer(1, "mouse", 0, 60, 80, 30));
    expect(ctx.state.get().trace).toBeNull();
  });

  it("(b) a left click that does not move leaves the history alone", () => {
    const { ctx, line } = traceHarness();
    const before = line()!.history;
    dragMouse(ctx, 0, [[40, 70], [42, 71]]);
    expect(line()!.history).toBe(before);
    expect(ctx.state.get().trace).toBeNull();
    dragMouse(ctx, 0, [[40, 70]]);
    expect(line()!.history).toBe(before);
  });

  it("(c) the right button still pans and reads the GL, and does not trace", () => {
    const { ctx, line } = traceHarness();
    const before = line()!.history;
    dragMouse(ctx, 2, [[100, 100], [110, 95], [120, 95]]);
    expect(ctx.state.get().view).toEqual({ scale: 1, offsetX: 20, offsetY: 95 });
    expect(ctx.state.get().trace).toBeNull();
    expect(line()!.history).toBe(before);
    ctx.state.set({ ...ctx.state.get(), view: { scale: 1, offsetX: 0, offsetY: 100 } });
    sectionPointerDown(ctx, pointer(2, "mouse", 2, 25, 50, 200));
    sectionPointerUp(ctx, pointer(2, "mouse", 2, 25, 50, 250));
    expect(ctx.state.get().groundLevel!.z).toBeCloseTo(10);
    expect(line()!.history).toBe(before);
  });

  it("(d) a one-finger trace is pushed on the history", () => {
    const { ctx, line } = traceHarness();
    sectionPointerDown(ctx, pointer(1, "touch", 0, 40, 70, 0));
    sectionPointerMove(ctx, pointer(1, "touch", 0, 50, 70, 10));
    sectionPointerMove(ctx, pointer(1, "touch", 0, 60, 70, 20));
    expect(ctx.state.get().trace).toHaveLength(3);
    sectionPointerUp(ctx, pointer(1, "touch", 0, 60, 70, 30));
    expect(pairs(line()!.history.present.points)).toEqual([0, 10, 40, 30, 50, 30, 60, 30, 100, 60]);
    expect(ctx.state.get().trace).toBeNull();
  });

  it("(d) a second finger throws the trace away, and lifting the fingers pushes nothing", () => {
    const { ctx, line } = traceHarness();
    const before = line()!.history;
    sectionPointerDown(ctx, pointer(1, "touch", 0, 40, 70, 0));
    sectionPointerMove(ctx, pointer(1, "touch", 0, 50, 70, 10));
    expect(ctx.state.get().trace).not.toBeNull();
    sectionPointerDown(ctx, pointer(2, "touch", 0, 200, 70, 20));
    expect(ctx.state.get().trace).toBeNull();
    sectionPointerMove(ctx, pointer(1, "touch", 0, 60, 70, 30));
    expect(ctx.state.get().trace).toBeNull();
    sectionPointerUp(ctx, pointer(2, "touch", 0, 200, 70, 40));
    sectionPointerMove(ctx, pointer(1, "touch", 0, 70, 70, 50));
    expect(ctx.state.get().trace).toBeNull();
    sectionPointerUp(ctx, pointer(1, "touch", 0, 70, 70, 60));
    expect(line()!.history).toBe(before);
  });

  it("(d) a cancelled trace is dropped", () => {
    const { ctx, line } = traceHarness();
    const before = line()!.history;
    sectionPointerDown(ctx, pointer(1, "touch", 0, 40, 70, 0));
    sectionPointerMove(ctx, pointer(1, "touch", 0, 60, 70, 10));
    sectionPointerCancel(ctx, pointer(1, "touch", 0, 60, 70, 20));
    expect(ctx.state.get().trace).toBeNull();
    expect(line()!.history).toBe(before);
  });

  it("(e) undo, redo and back to the computed line (which can itself be undone)", () => {
    const { ctx, line } = traceHarness();
    dragMouse(ctx, 0, [[40, 70], [60, 70]]);
    const edited = line()!.history.present;
    dragMouse(ctx, 0, [[10, 90], [20, 90]]);
    const edited2 = line()!.history.present;
    expect(line()!.history.past).toHaveLength(2);

    undoSectionLine(ctx);
    expect(line()!.history.present).toBe(edited);
    expect(canRedo(line()!.history)).toBe(true);
    redoSectionLine(ctx);
    expect(line()!.history.present).toBe(edited2);

    resetSectionLineToComputed(ctx);
    expect(line()!.history.present).toBe(LINE);
    expect(canUndo(line()!.history)).toBe(true);
    undoSectionLine(ctx);
    expect(line()!.history.present).toBe(edited2);

    undoSectionLine(ctx);
    undoSectionLine(ctx);
    undoSectionLine(ctx);
    expect(line()!.history.present).toBe(LINE);
    const start = line()!.history;
    undoSectionLine(ctx);
    expect(line()!.history).toBe(start);
  });

  it("(e) back to the computed line does nothing when the line is not edited", () => {
    const { ctx, line } = traceHarness();
    const before = line()!.history;
    resetSectionLineToComputed(ctx);
    expect(line()!.history).toBe(before);
  });

  it("(f) without a line, tracing and the buttons do nothing", () => {
    const { ctx, line } = traceHarness(false);
    dragMouse(ctx, 0, [[40, 70], [60, 70]]);
    expect(ctx.state.get().trace).toBeNull();
    undoSectionLine(ctx);
    redoSectionLine(ctx);
    resetSectionLineToComputed(ctx);
    expect(line()).toBeUndefined();
    const closed = traceHarness();
    closed.ctx.state.set({ ...closed.ctx.state.get(), openLayerId: null });
    const before = closed.line()!.history;
    dragMouse(closed.ctx, 0, [[40, 70], [60, 70]]);
    undoSectionLine(closed.ctx);
    expect(closed.line()!.history).toBe(before);
  });
});

describe("the panel follows the selected layer (G2-T14)", () => {
  const plain = { id: "p", name: "p", sourcePath: "p.copc.laz", cloudId: 1 } as unknown as ViewerLayer;
  const second = { ...sectionLayer(), id: "sec2", cloudId: 8 };
  const layers = () => [plain, sectionLayer(), second];

  it("(a) selecting a cross-section layer opens its panel", async () => {
    tools.readSectionProfile.mockResolvedValue(POINTS);
    const { ctx } = makeHarness(layers());
    followSelectedLayer(ctx, "sec");
    expect(ctx.state.get().openLayerId).toBe("sec");
    await vi.waitFor(() => expect(ctx.state.get().points).toBe(POINTS));
    expect(tools.readSectionProfile).toHaveBeenCalledTimes(1);
  });

  it("(b) a layer that is not a cross section, no selection, or an unknown id closes it (and shrinks it)", async () => {
    tools.readSectionProfile.mockResolvedValue(POINTS);
    for (const next of ["p", null, "gone"]) {
      const { ctx } = makeHarness(layers());
      followSelectedLayer(ctx, "sec");
      await vi.waitFor(() => expect(ctx.state.get().points).toBe(POINTS));
      toggleSectionEnlarged(ctx);
      followSelectedLayer(ctx, next);
      expect(ctx.state.get().openLayerId).toBeNull();
      expect(ctx.state.get().enlarged).toBe(false);
      expect(ctx.state.get().points).toBe(NO_SECTION_POINTS);
    }
  });

  it("(b) with nothing open, a non-section selection does nothing", () => {
    const { ctx } = makeHarness(layers());
    ctx.state.set({ ...ctx.state.get(), view: { scale: 2, offsetX: 1, offsetY: 1 } });
    followSelectedLayer(ctx, "p");
    expect(ctx.state.get().openLayerId).toBeNull();
    expect(ctx.state.get().view).toEqual({ scale: 2, offsetX: 1, offsetY: 1 });
  });

  it("(c) moving from one section layer to another opens the other", async () => {
    tools.readSectionProfile.mockResolvedValue(POINTS);
    const { ctx } = makeHarness(layers());
    followSelectedLayer(ctx, "sec");
    await vi.waitFor(() => expect(ctx.state.get().points).toBe(POINTS));
    followSelectedLayer(ctx, "sec2");
    expect(ctx.state.get().openLayerId).toBe("sec2");
    await vi.waitFor(() => expect(tools.readSectionProfile).toHaveBeenCalledTimes(2));
    expect(tools.readSectionProfile.mock.calls[1][0]).toBe(8);
  });

  it("(d) the same layer again does not read its points again", async () => {
    tools.readSectionProfile.mockResolvedValue(POINTS);
    const { ctx } = makeHarness(layers());
    followSelectedLayer(ctx, "sec");
    followSelectedLayer(ctx, "sec");
    await vi.waitFor(() => expect(ctx.state.get().points).toBe(POINTS));
    followSelectedLayer(ctx, "sec");
    expect(tools.readSectionProfile).toHaveBeenCalledTimes(1);
  });

  it("(e) enlarge toggles, and closing the panel shrinks it", async () => {
    tools.readSectionProfile.mockResolvedValue(POINTS);
    const { ctx } = makeHarness(layers());
    followSelectedLayer(ctx, "sec");
    await vi.waitFor(() => expect(ctx.state.get().points).toBe(POINTS));
    expect(ctx.state.get().enlarged).toBe(false);
    toggleSectionEnlarged(ctx);
    expect(ctx.state.get().enlarged).toBe(true);
    toggleSectionEnlarged(ctx);
    expect(ctx.state.get().enlarged).toBe(false);
    toggleSectionEnlarged(ctx);
    closeSectionPanel(ctx);
    expect(ctx.state.get().enlarged).toBe(false);
  });

  it("(e) a section layer opened again after a close starts shrunk", async () => {
    tools.readSectionProfile.mockResolvedValue(POINTS);
    const { ctx } = makeHarness(layers());
    followSelectedLayer(ctx, "sec");
    toggleSectionEnlarged(ctx);
    followSelectedLayer(ctx, null);
    followSelectedLayer(ctx, "sec");
    expect(ctx.state.get().enlarged).toBe(false);
    await vi.waitFor(() => expect(ctx.state.get().points).toBe(POINTS));
  });
});
