import { describe, expect, it } from "vitest";
import type { ConversionPreview } from "../datasource/api/DataSource";
import type { LayerStats } from "../renderer/render-stats";
import type { Effect } from "./tea";
import {
  INITIAL_PREVIEW_MODEL,
  conversionDialogChange,
  hasConvertingPreview,
  copcCoversPreview,
  isPreviewLayer,
  openAfterConversion,
  previewLayerIdFor,
  previewPointCapFor,
  WEB_PREVIEW_POINT_CAP,
  updatePreview,
  type PreviewEffects,
  type PreviewModel,
  type PreviewMsg,
} from "./preview-layer";

type Labeled = Effect<PreviewMsg> & { label: string };

function labeled(label: string): Labeled {
  return Object.assign(() => {}, { label });
}

const EFFECTS: PreviewEffects = {
  addPreviewLayer: (layerId, preview, name) => labeled(`add ${layerId} ${name} ${preview.nodes.length}`),
  replacePreviewHierarchy: (layerId, preview) => labeled(`replace ${layerId} ${preview.nodes.length}`),
  removePreviewLayer: (layerId) => labeled(`remove ${layerId}`),
  discardPreview: (preview) => labeled(`discard ${preview.conversionId}`),
  cancelConversion: labeled("cancel"),
  reportFailure: (error) => labeled(`report ${String(error)}`),
};

function preview(conversionId: number, nodeCount = 1): ConversionPreview {
  return {
    conversionId,
    totalPoints: 5_000_000,
    hasColor: true,
    boundsMin: [0, 0, 0],
    boundsMax: [100, 100, 10],
    nodes: Array.from({ length: nodeCount }, (_, i) => ({
      key: `cell-${i}-0@g1`,
      positionKey: `cell-${i}-0`,
      pointCount: 10,
      boundsMin: [0, 0, 0],
      boundsMax: [1, 1, 1],
    })),
    replacements: [],
    readNode: () => Promise.resolve(new ArrayBuffer(0)),
    discard: () => Promise.resolve(),
  };
}

function step(model: PreviewModel, msg: PreviewMsg): [PreviewModel, string[]] {
  const [next, effects] = updatePreview(model, msg, EFFECTS);
  return [next, effects.map((e) => (e as Labeled).label)];
}

function run(msgs: PreviewMsg[], from: PreviewModel = INITIAL_PREVIEW_MODEL): [PreviewModel, string[]] {
  let model = from;
  const all: string[] = [];
  for (const msg of msgs) {
    const [next, labels] = step(model, msg);
    model = next;
    all.push(...labels);
  }
  return [model, all];
}

function stats(drawnPoints: number, loadingNodes: number, queuedNodes: number): LayerStats {
  return { drawnPoints, drawnNodes: drawnPoints > 0 ? 1 : 0, loadingNodes, queuedNodes };
}

const arrived = (p: ConversionPreview): PreviewMsg => ({ type: "previewArrived", preview: p, name: "beer.laz" });

describe("previewPointCapFor: the Web preview cap of ADR-0024 (PF-1d AC-3)", () => {
  it("is 4M points while half the point budget max is larger", () => {
    expect(previewPointCapFor(26_843_545)).toBe(WEB_PREVIEW_POINT_CAP);
    expect(previewPointCapFor(8_000_000)).toBe(4_000_000);
  });

  it("is half the point budget max, rounded down, when that is smaller", () => {
    expect(previewPointCapFor(1_677_721)).toBe(838_860);
    expect(previewPointCapFor(0)).toBe(0);
  });
});

describe("updatePreview: the preview layer while converting (PF-1c AC-1)", () => {
  it("adds one provisional layer named after the file at the first preview", () => {
    const [model, labels] = step(INITIAL_PREVIEW_MODEL, arrived(preview(7, 3)));
    expect(labels).toEqual(["add preview-7 beer.laz 3"]);
    expect(model.runs).toMatchObject([{ conversionId: 7, layerId: "preview-7", phase: "converting", copcLayerId: null }]);
    expect(isPreviewLayer(model, "preview-7")).toBe(true);
  });

  it("replaces the hierarchy of the same layer at every later preview and keeps the latest one", () => {
    const later = preview(7, 5);
    const [model, labels] = run([arrived(preview(7, 1)), arrived(preview(7, 2)), arrived(later)]);
    expect(labels).toEqual(["add preview-7 beer.laz 1", "replace preview-7 2", "replace preview-7 5"]);
    expect(model.runs).toHaveLength(1);
    expect(model.runs[0].preview).toBe(later);
    expect(model.runs[0].layerId).toBe("preview-7");
  });

  it("keeps the preview when the conversion finishes, and opens the COPC without moving the camera", () => {
    const [converting] = run([arrived(preview(7))]);
    expect(openAfterConversion(converting)).toBe("openKeepingCamera");
    const [finished, labels] = step(converting, { type: "conversionFinished" });
    expect(labels).toEqual([]);
    expect(finished.runs[0].phase).toBe("converted");
    const [switching] = step(finished, { type: "copcLayerAdded", layerId: "layer-3" });
    expect(switching.runs[0]).toMatchObject({ phase: "switching", copcLayerId: "layer-3", layerId: "preview-7" });
  });

  it("keeps the preview and stops when the conversion fails", () => {
    const [model, labels] = run([arrived(preview(7)), { type: "conversionFailed" }]);
    expect(labels).toEqual(["add preview-7 beer.laz 1"]);
    expect(model.runs[0].phase).toBe("stopped");
  });

  it("keeps the preview and stops when the conversion is cancelled from the progress dialog", () => {
    const [model, labels] = run([arrived(preview(7)), { type: "conversionCancelled" }]);
    expect(labels).toEqual(["add preview-7 beer.laz 1"]);
    expect(model.runs[0].phase).toBe("stopped");
  });

  it("keeps the preview and stops when opening the converted COPC fails", () => {
    const [model, labels] = run([arrived(preview(7)), { type: "conversionFinished" }, { type: "conversionFailed" }]);
    expect(labels).toEqual(["add preview-7 beer.laz 1"]);
    expect(model.runs[0].phase).toBe("stopped");
  });

  it("drops a finish that arrives after the user removed the preview and cancelled", () => {
    const [abandoned, labels] = run([
      arrived(preview(7)),
      { type: "previewRemovalRequested", layerId: "preview-7" },
      { type: "previewRemovalConfirmed" },
    ]);
    expect(labels).toEqual(["add preview-7 beer.laz 1", "cancel", "remove preview-7", "discard 7"]);
    expect(openAfterConversion(abandoned)).toBe("drop");
    const [after] = step(abandoned, { type: "conversionFinished" });
    expect(after).toEqual(INITIAL_PREVIEW_MODEL);
    expect(openAfterConversion(after)).toBe("open");
  });

  it("does not bring the removed preview back when one more preview of the cancelled conversion arrives", () => {
    const [abandoned] = run([arrived(preview(7)), { type: "previewRemovalRequested", layerId: "preview-7" }, { type: "previewRemovalConfirmed" }]);
    const [model, labels] = step(abandoned, arrived(preview(7, 4)));
    expect(labels).toEqual([]);
    expect(model.runs).toEqual([]);
  });

  it("opens as before when no preview came, as for an input of a million points or less (PF-1c AC-6)", () => {
    expect(openAfterConversion(INITIAL_PREVIEW_MODEL)).toBe("open");
    const [model, labels] = run([{ type: "conversionFinished" }, { type: "copcLayerAdded", layerId: "layer-1" }]);
    expect(labels).toEqual([]);
    expect(model).toEqual({ ...INITIAL_PREVIEW_MODEL, newestEndedConversionHadNoPreview: true });
  });

  it("reports a failed effect, and only reports it", () => {
    const [model, labels] = step(INITIAL_PREVIEW_MODEL, { type: "effectFailed", error: "boom" });
    expect(labels).toEqual(["report boom"]);
    expect(model).toBe(INITIAL_PREVIEW_MODEL);
  });
});

describe("copcCoversPreview (PF-1c AC-2)", () => {
  it.each([
    ["draws half the budget while still loading", stats(500_000, 3, 10), 1_000_000, true],
    ["draws more than half the budget", stats(700_000, 1, 0), 1_000_000, true],
    ["draws less than half the budget and still loads", stats(499_999, 1, 0), 1_000_000, false],
    ["draws less than half the budget and still has a queue", stats(100_000, 0, 2), 1_000_000, false],
    ["has nothing left to load though it draws little", stats(80_000, 0, 0), 1_000_000, true],
    ["draws half of an odd budget", stats(500_001, 1, 1), 1_000_001, true],
  ])("%s", (_name, layerStats, budget, covers) => {
    expect(copcCoversPreview(layerStats, budget)).toBe(covers);
  });
});

describe("updatePreview: switching to the COPC (PF-1c AC-2)", () => {
  const [switching] = run([arrived(preview(7)), { type: "conversionFinished" }, { type: "copcLayerAdded", layerId: "layer-3" }]);

  it("keeps the preview while the COPC draws less than half the budget and still loads", () => {
    const [model, labels] = step(switching, { type: "copcStatsSampled", copcLayerId: "layer-3", stats: stats(100_000, 2, 5), pointBudget: 1_000_000 });
    expect(labels).toEqual([]);
    expect(model).toBe(switching);
  });

  it("removes and discards the preview once the COPC draws half the budget", () => {
    const [model, labels] = step(switching, { type: "copcStatsSampled", copcLayerId: "layer-3", stats: stats(500_000, 2, 5), pointBudget: 1_000_000 });
    expect(labels).toEqual(["remove preview-7", "discard 7"]);
    expect(model.runs).toEqual([]);
  });

  it("removes and discards the preview once the COPC has nothing left to load", () => {
    const [, labels] = step(switching, { type: "copcStatsSampled", copcLayerId: "layer-3", stats: stats(10, 0, 0), pointBudget: 1_000_000 });
    expect(labels).toEqual(["remove preview-7", "discard 7"]);
  });

  it("removes the preview when the COPC layer is gone", () => {
    const [, labels] = step(switching, { type: "copcStatsSampled", copcLayerId: "layer-3", stats: null, pointBudget: 1_000_000 });
    expect(labels).toEqual(["remove preview-7", "discard 7"]);
  });

  it("ignores the stats of another layer", () => {
    const [model, labels] = step(switching, { type: "copcStatsSampled", copcLayerId: "layer-9", stats: stats(10, 0, 0), pointBudget: 1_000_000 });
    expect(labels).toEqual([]);
    expect(model).toBe(switching);
  });

  it("does not switch before the COPC layer is added", () => {
    const [converted] = run([arrived(preview(7)), { type: "conversionFinished" }]);
    const [, labels] = step(converted, { type: "copcStatsSampled", copcLayerId: "layer-3", stats: stats(10, 0, 0), pointBudget: 1_000_000 });
    expect(labels).toEqual([]);
  });
});

describe("updatePreview: removing the preview (PF-1c AC-5)", () => {
  const [converting] = run([arrived(preview(7))]);

  it("asks to confirm, and does nothing else, when the user removes the preview while converting", () => {
    const [model, labels] = step(converting, { type: "previewRemovalRequested", layerId: "preview-7" });
    expect(labels).toEqual([]);
    expect(model.confirmingRemovalOf).toBe("preview-7");
    expect(model.runs).toEqual(converting.runs);
  });

  it("cancels the conversion, removes the layer and discards the preview when confirmed", () => {
    const [model, labels] = run([{ type: "previewRemovalRequested", layerId: "preview-7" }, { type: "previewRemovalConfirmed" }], converting);
    expect(labels).toEqual(["cancel", "remove preview-7", "discard 7"]);
    expect(model).toEqual({ runs: [], abandonedConversionId: 7, confirmingRemovalOf: null, newestEndedConversionHadNoPreview: false });
  });

  it("does nothing when the user dismisses the confirmation", () => {
    const [model, labels] = run([{ type: "previewRemovalRequested", layerId: "preview-7" }, { type: "previewRemovalDismissed" }], converting);
    expect(labels).toEqual([]);
    expect(model).toEqual(converting);
  });

  it("does not cancel anything when the conversion finished while the confirmation was open", () => {
    const [, labels] = run(
      [{ type: "previewRemovalRequested", layerId: "preview-7" }, { type: "conversionFinished" }, { type: "previewRemovalConfirmed" }],
      converting,
    );
    expect(labels).toEqual(["remove preview-7", "discard 7"]);
  });

  it.each([
    ["converted", [{ type: "conversionFinished" }]],
    ["switching", [{ type: "conversionFinished" }, { type: "copcLayerAdded", layerId: "layer-3" }]],
    ["stopped", [{ type: "conversionFailed" }]],
  ] as [string, PreviewMsg[]][])("removes a %s preview at once, without asking and without cancelling", (_phase, msgs) => {
    const [before] = run(msgs, converting);
    const [model, labels] = step(before, { type: "previewRemovalRequested", layerId: "preview-7" });
    expect(labels).toEqual(["remove preview-7", "discard 7"]);
    expect(model.runs).toEqual([]);
    expect(model.confirmingRemovalOf).toBeNull();
  });

  it("closes the confirmation when the preview it asks about was switched away", () => {
    const [model] = run(
      [
        { type: "previewRemovalRequested", layerId: "preview-7" },
        { type: "conversionFinished" },
        { type: "copcLayerAdded", layerId: "layer-3" },
        { type: "copcStatsSampled", copcLayerId: "layer-3", stats: stats(10, 0, 0), pointBudget: 1_000_000 },
      ],
      converting,
    );
    expect(model.confirmingRemovalOf).toBeNull();
    const [, labels] = step(model, { type: "previewRemovalConfirmed" });
    expect(labels).toEqual([]);
  });
});

describe("updatePreview leaves the model as it is for messages that do not apply", () => {
  it("ignores a COPC layer added while the preview is still converting", () => {
    const [converting] = run([arrived(preview(7))]);
    const [model, labels] = step(converting, { type: "copcLayerAdded", layerId: "layer-3" });
    expect(model).toBe(converting);
    expect(labels).toEqual([]);
  });

  it("ignores a removal request for a layer that is not a preview", () => {
    const [converting] = run([arrived(preview(7))]);
    const [model, labels] = step(converting, { type: "previewRemovalRequested", layerId: "layer-1" });
    expect(model).toBe(converting);
    expect(labels).toEqual([]);
  });
});

describe("updatePreview keeps as many ended previews as the desktop keeps stores (PF-1c audit R1 F-2, R2 F-2)", () => {
  const started: PreviewMsg = { type: "conversionStarted" };

  it("removes and discards the older of two stopped previews when the next conversion starts, before any preview of it", () => {
    const [twoStopped] = run([started, arrived(preview(1)), { type: "conversionFailed" }, started, arrived(preview(2)), { type: "conversionCancelled" }]);
    const [model, labels] = step(twoStopped, started);
    expect(labels).toEqual(["remove preview-1", "discard 1"]);
    expect(model.runs.map((r) => [r.conversionId, r.phase])).toEqual([[2, "stopped"]]);
  });

  it("removes them even when the conversion that starts is too small to send a preview", () => {
    const [twoStopped] = run([started, arrived(preview(1)), { type: "conversionCancelled" }, started, arrived(preview(2)), { type: "conversionCancelled" }]);
    const [model] = run([started, { type: "conversionFinished" }, { type: "copcLayerAdded", layerId: "layer-1" }], twoStopped);
    expect(model.runs.map((r) => r.conversionId)).toEqual([2]);
  });

  it("counts a preview that waits to switch, as the desktop does, and keeps only the newest ended one", () => {
    const [before] = run([
      started,
      arrived(preview(1)),
      { type: "conversionFailed" },
      started,
      arrived(preview(2)),
      { type: "conversionFinished" },
      { type: "copcLayerAdded", layerId: "layer-1" },
    ]);
    const [model, labels] = step(before, started);
    expect(labels).toEqual(["remove preview-1", "discard 1"]);
    expect(model.runs.map((r) => [r.conversionId, r.phase])).toEqual([[2, "switching"]]);
  });

  it("keeps no ended preview when the newest ended conversion sent none, since the desktop may hold that one store instead (PF-1c audit R2 F-2)", () => {
    const [before] = run([started, arrived(preview(1)), { type: "conversionFailed" }, started, { type: "conversionCancelled" }]);
    expect(before.newestEndedConversionHadNoPreview).toBe(true);
    const [model, labels] = step(before, started);
    expect(labels).toEqual(["remove preview-1", "discard 1"]);
    expect(model.runs).toEqual([]);
  });

  it("keeps the newest ended preview again once a later conversion sends a preview", () => {
    const [before] = run([started, { type: "conversionCancelled" }, started, arrived(preview(2)), { type: "conversionFailed" }]);
    expect(before.newestEndedConversionHadNoPreview).toBe(false);
    const [model, labels] = step(before, started);
    expect(labels).toEqual([]);
    expect(model.runs.map((r) => r.conversionId)).toEqual([2]);
  });

  it("keeps the preview of the conversion that is still running", () => {
    const [converting] = run([started, arrived(preview(1))]);
    const [model, labels] = step(converting, started);
    expect(labels).toEqual([]);
    expect(model).toBe(converting);
  });
});

describe("conversionDialogChange (PF-1c audit R1 F-1)", () => {
  const idle = { converting: false, convertingPreviewShown: false };
  const converting = { converting: true, convertingPreviewShown: false };
  const previewing = { converting: true, convertingPreviewShown: true };

  it("opens the progress dialog when a conversion starts", () => {
    expect(conversionDialogChange(idle, converting)).toBe("open");
  });

  it("closes it when the preview of the running conversion appears", () => {
    expect(conversionDialogChange(converting, previewing)).toBe("close");
  });

  it("does not open it when the preview came before the status turned to converting", () => {
    expect(conversionDialogChange({ converting: false, convertingPreviewShown: true }, previewing)).toBe("keep");
  });

  it("leaves it as it is while nothing changes, and when the conversion ends", () => {
    expect(conversionDialogChange(previewing, previewing)).toBe("keep");
    expect(conversionDialogChange(previewing, idle)).toBe("keep");
  });

  it("opens it for the next conversion even though a stopped preview of an earlier one is still in the list", () => {
    const [left] = run([arrived(preview(1)), { type: "conversionFailed" }]);
    expect(left.runs.map((r) => r.phase)).toEqual(["stopped"]);
    const before = { converting: false, convertingPreviewShown: hasConvertingPreview(left) };
    const after = { converting: true, convertingPreviewShown: hasConvertingPreview(left) };
    expect(conversionDialogChange(before, after)).toBe("open");
  });

  it("opens it for the next conversion while an earlier preview still waits to switch to its COPC", () => {
    const [switching] = run([arrived(preview(1)), { type: "conversionFinished" }, { type: "copcLayerAdded", layerId: "layer-1" }]);
    expect(conversionDialogChange({ converting: false, convertingPreviewShown: hasConvertingPreview(switching) }, { converting: true, convertingPreviewShown: hasConvertingPreview(switching) })).toBe("open");
  });
});

describe("previewLayerIdFor", () => {
  it("names the layer after the conversion, apart from the layer-N ids of opened files", () => {
    expect(previewLayerIdFor(12)).toBe("preview-12");
  });
});
