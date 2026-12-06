import { describe, expect, it } from "vitest";
import type { ConversionPreview } from "../datasource/DataSource";
import type { Effect } from "./tea";
import {
  INITIAL_PREVIEW_MODEL,
  openAfterConversion,
  previewLayerIdFor,
  updatePreview,
  type PreviewEffects,
  type PreviewModel,
  type PreviewMsg,
} from "./preview-layer";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface World {
  shown: Set<string>;
  discards: Map<number, number>;
  cancels: number;
  replacedWithAnotherId: number;
}

type Op = "start" | "preview" | "finish" | "openFails" | "fail" | "cancel" | "sampleCovering" | "sampleNotCovering" | "remove" | "confirm" | "dismiss";
const OPS: Op[] = ["start", "start", "preview", "preview", "preview", "finish", "openFails", "fail", "cancel", "sampleCovering", "sampleNotCovering", "remove", "remove", "confirm", "confirm", "dismiss"];

function fakePreview(conversionId: number, nodes: number): ConversionPreview {
  return {
    conversionId,
    totalPoints: 2_000_000,
    hasColor: false,
    boundsMin: [0, 0, 0],
    boundsMax: [1, 1, 1],
    nodes: Array.from({ length: nodes }, (_, i) => ({ key: `cell-${i}-0@g1`, positionKey: `cell-${i}-0`, pointCount: 1, boundsMin: [0, 0, 0], boundsMax: [1, 1, 1] })),
    replacements: [],
    readNode: () => Promise.resolve(new ArrayBuffer(0)),
    discard: () => Promise.resolve(),
  };
}

function worldEffects(world: World): PreviewEffects {
  return {
    addPreviewLayer: (layerId) => () => {
      if (world.shown.has(layerId)) throw new Error(`added ${layerId} twice`);
      world.shown.add(layerId);
    },
    replacePreviewHierarchy: (layerId, preview) => () => {
      if (layerId !== previewLayerIdFor(preview.conversionId)) world.replacedWithAnotherId++;
      if (!world.shown.has(layerId)) throw new Error(`replaced ${layerId}, which is not shown`);
    },
    removePreviewLayer: (layerId) => () => {
      if (!world.shown.delete(layerId)) throw new Error(`removed ${layerId}, which is not shown`);
    },
    discardPreview: (preview) => () => {
      world.discards.set(preview.conversionId, (world.discards.get(preview.conversionId) ?? 0) + 1);
    },
    cancelConversion: () => {
      world.cancels++;
    },
    reportFailure: () => () => {},
  };
}

interface Open {
  conversionId: number;
}

interface Counts {
  confirmedWhileConverting: number;
  droppedFinishes: number;
  switched: number;
  lateTails: number;
}

function runSequence(seed: number, steps: number, counts: Counts): void {
  const random = mulberry32(seed);
  const world: World = { shown: new Set(), discards: new Map(), cancels: 0, replacedWithAnotherId: 0 };
  const effects = worldEffects(world);
  let model: PreviewModel = INITIAL_PREVIEW_MODEL;
  let open: Open | null = null;
  let nextConversionId = 1;
  let nextCopc = 1;
  const history: string[] = [];

  const dispatch = (msg: PreviewMsg) => {
    const [next, toRun] = updatePreview(model, msg, effects);
    model = next;
    for (const effect of toRun) (effect as Effect<PreviewMsg>)(() => {});
  };

  for (let i = 0; i < steps; i++) {
    const op = OPS[Math.floor(random() * OPS.length)];
    history.push(op);
    const where = `seed ${seed}, step ${i}: ${history.join(" ")}`;
    const cancelsBefore = world.cancels;
    const convertingBefore = model.runs.find((r) => r.phase === "converting")?.conversionId ?? null;
    const abandonedBefore = model.abandonedConversionId;

    switch (op) {
      case "start":
        if (open === null) open = { conversionId: nextConversionId++ };
        break;
      case "preview":
        if (open) {
          if (model.abandonedConversionId === open.conversionId) counts.lateTails++;
          dispatch({ type: "previewArrived", preview: fakePreview(open.conversionId, 1 + Math.floor(random() * 4)), name: "a.las" });
        }
        break;
      case "finish":
      case "openFails":
        if (open) {
          const decision = openAfterConversion(model);
          if (decision === "openKeepingCamera") expect(model.runs.some((r) => r.conversionId === open?.conversionId && r.phase === "converting"), where).toBe(true);
          dispatch({ type: "conversionFinished" });
          if (decision === "drop") counts.droppedFinishes++;
          else if (op === "openFails") dispatch({ type: "conversionFailed" });
          else dispatch({ type: "copcLayerAdded", layerId: `copc-${nextCopc++}` });
          open = null;
        }
        break;
      case "fail":
      case "cancel":
        if (open) {
          dispatch({ type: op === "fail" ? "conversionFailed" : "conversionCancelled" });
          open = null;
        }
        break;
      case "sampleCovering":
      case "sampleNotCovering": {
        const switching = model.runs.filter((r) => r.phase === "switching");
        const target = switching[Math.floor(random() * switching.length)];
        if (target?.copcLayerId) {
          const covering = op === "sampleCovering";
          dispatch({
            type: "copcStatsSampled",
            copcLayerId: target.copcLayerId,
            stats: { drawnPoints: covering ? 600 : 100, drawnNodes: 1, loadingNodes: 1, queuedNodes: 1 },
            pointBudget: 1000,
          });
          if (covering) counts.switched++;
        }
        break;
      }
      case "remove": {
        const shown = [...world.shown];
        const target = shown[Math.floor(random() * shown.length)];
        if (target) dispatch({ type: "previewRemovalRequested", layerId: target });
        break;
      }
      case "confirm":
        dispatch({ type: "previewRemovalConfirmed" });
        break;
      case "dismiss":
        dispatch({ type: "previewRemovalDismissed" });
        break;
    }

    if (world.cancels > cancelsBefore) {
      expect(convertingBefore, `${where}: cancelled though nothing was converting`).not.toBeNull();
      expect(model.abandonedConversionId, where).toBe(convertingBefore);
      counts.confirmedWhileConverting++;
    }
    if (abandonedBefore !== null && open === null) expect(model.abandonedConversionId, where).toBeNull();

    const runIds = new Set(model.runs.map((r) => r.layerId));
    expect([...world.shown].sort(), `${where}: shown layers and runs differ`).toEqual([...runIds].sort());
    for (const r of model.runs) {
      expect(r.layerId, where).toBe(previewLayerIdFor(r.conversionId));
      expect(world.discards.get(r.conversionId) ?? 0, `${where}: a live preview was discarded`).toBe(0);
    }
    for (const [conversionId, times] of world.discards) {
      expect(times, `${where}: preview ${conversionId} discarded ${times} times`).toBe(1);
    }
    if (model.confirmingRemovalOf !== null) expect(runIds.has(model.confirmingRemovalOf), where).toBe(true);
    expect(world.replacedWithAnotherId, where).toBe(0);
  }
}

describe("updatePreview over seeded sequences of opens, previews, ends, samples and removals (PF-1c AC-1, AC-5)", () => {
  it("keeps the shown preview layers equal to the runs, discards each preview once and only after it is gone, and cancels only while converting", () => {
    const counts: Counts = { confirmedWhileConverting: 0, droppedFinishes: 0, switched: 0, lateTails: 0 };
    for (let seed = 1; seed <= 1000; seed++) runSequence(seed, 60, counts);
    expect(counts.confirmedWhileConverting).toBeGreaterThan(50);
    expect(counts.droppedFinishes).toBeGreaterThan(20);
    expect(counts.switched).toBeGreaterThan(50);
    expect(counts.lateTails).toBeGreaterThan(20);
  });
});
