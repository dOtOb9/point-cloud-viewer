import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONVERSION_PROGRESS_EVENT, TOOL_PROGRESS_EVENT, TauriSource } from "./tauri";
import type { ConversionProgress } from "../api/conversion-dto";
import type { ThinRequest } from "../api/thin-filter";
import type { ToolProgress } from "../api/tools";

const RAW = import.meta.glob(["../../../src-tauri/src/conversion.rs", "../../../src-tauri/src/tools.rs"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const CONVERSION_RS = RAW["../../../src-tauri/src/conversion.rs"];
const TOOLS_RS = RAW["../../../src-tauri/src/tools.rs"];

type Handler = (event: { payload: unknown }) => void;

const bus = vi.hoisted(() => {
  const handlers = new Map<string, Set<(event: { payload: unknown }) => void>>();
  return {
    handlers,
    emit(name: string, payload: unknown): void {
      for (const handler of handlers.get(name) ?? []) handler({ payload });
    },
    listenerCount(name: string): number {
      return handlers.get(name)?.size ?? 0;
    },
  };
});

vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: Handler) => {
    const set = bus.handlers.get(name) ?? new Set<Handler>();
    set.add(handler);
    bus.handlers.set(name, set);
    return () => set.delete(handler);
  },
}));

const core = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args?: unknown) => Promise<unknown>>(async () => undefined),
  convertFileSrc: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => core);

vi.mock("../api/environment", () => ({ isTauriEnvironment: () => true }));

const TOOL_PROGRESS_DTO = { points_read: 3, total_points: 9, elapsed_secs: 0.5 };
const CONVERSION_READING_DTO = { phase: "reading", points_read: 40, total_points: 100, elapsed_secs: 1 };
const CONVERSION_DONE_DTO = {
  output_path: "C:/cache/a.copc.laz",
  source_format: "las",
  stage_timings: {
    source_read_and_decode_secs: 0,
    spill_write_secs: 0,
    lod_index_build_secs: 0,
    node_compression_secs: 0,
    header_and_hierarchy_write_secs: 0,
    total_secs: 0,
    opfs_io_secs: null,
    opfs_read_at_calls: null,
    opfs_cache_hits: null,
    opfs_cache_misses: null,
    opfs_bytes_read_from_opfs: null,
    opfs_read_secs: null,
    opfs_seq_read_calls: null,
    opfs_seq_read_secs: null,
    point_count: 100,
    file_size_bytes: 1,
    input_file_count: 1,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  bus.handlers.clear();
  core.invoke.mockImplementation(async () => undefined);
});

async function thinWhileBothEventsArrive(onProgress: (progress: ToolProgress) => void): Promise<void> {
  core.invoke.mockImplementation(async (command) => {
    if (command !== "thin_copc") return undefined;
    bus.emit(TOOL_PROGRESS_EVENT, TOOL_PROGRESS_DTO);
    bus.emit(CONVERSION_PROGRESS_EVENT, CONVERSION_READING_DTO);
    return { output_path: "C:/tmp/pcv-tools/t.copc.laz", point_count: 3, warnings: [] };
  });
  await new TauriSource().tools.thinCopc("a.copc.laz", {} as ThinRequest, { onProgress });
}

async function convertWhileBothEventsArrive(onProgress: (progress: ConversionProgress) => void): Promise<void> {
  core.invoke.mockImplementation(async (command) => {
    if (command !== "start_las_conversion") return undefined;
    bus.emit(CONVERSION_PROGRESS_EVENT, CONVERSION_READING_DTO);
    bus.emit(TOOL_PROGRESS_EVENT, TOOL_PROGRESS_DTO);
    queueMicrotask(() => bus.emit("conversion-done", CONVERSION_DONE_DTO));
    return { kind: "converting" };
  });
  await new TauriSource().prepareToOpen(["C:/data/a.las"], { tempDir: null, isMobile: false, onProgress });
}

describe("desktop tool progress event", () => {
  it("uses the event name the Rust side sends tool progress on", () => {
    expect(TOOL_PROGRESS_EVENT).toBe("tool-progress");
    expect(TOOLS_RS).toContain(`pub const EVENT_TOOL_PROGRESS: &str = "${TOOL_PROGRESS_EVENT}";`);
    expect(CONVERSION_RS).toContain(`pub const EVENT_PROGRESS: &str = "${CONVERSION_PROGRESS_EVENT}";`);
  });

  it("passes the tool progress event to the tool's onProgress", async () => {
    const received: ToolProgress[] = [];
    await thinWhileBothEventsArrive((p) => received.push(p));
    expect(received).toEqual([{ pointsRead: 3, totalPoints: 9 }]);
  });

  it("does not pass conversion progress to the tool's onProgress", async () => {
    const received: ToolProgress[] = [];
    await thinWhileBothEventsArrive((p) => received.push(p));
    expect(received).not.toContainEqual({ pointsRead: 40, totalPoints: 100 });
    expect(received).toHaveLength(1);
  });

  it("stops listening to tool progress when the tool ends", async () => {
    await thinWhileBothEventsArrive(() => {});
    expect(bus.listenerCount(TOOL_PROGRESS_EVENT)).toBe(0);
  });

  it("stops listening to tool progress when the tool fails", async () => {
    core.invoke.mockRejectedValueOnce(new Error("失敗"));
    await expect(new TauriSource().tools.thinCopc("a.copc.laz", {} as ThinRequest, { onProgress: () => {} })).rejects.toThrow("失敗");
    expect(bus.listenerCount(TOOL_PROGRESS_EVENT)).toBe(0);
  });

  it("does not listen to any progress when the tool has no onProgress", async () => {
    core.invoke.mockImplementation(async () => {
      expect(bus.listenerCount(TOOL_PROGRESS_EVENT)).toBe(0);
      expect(bus.listenerCount(CONVERSION_PROGRESS_EVENT)).toBe(0);
      return { output_path: "x", point_count: 0, warnings: [] };
    });
    await new TauriSource().tools.thinCopc("a.copc.laz", {} as ThinRequest, {});
  });
});

describe("desktop conversion progress event", () => {
  it("passes conversion progress to prepareToOpen's onProgress", async () => {
    const received: ConversionProgress[] = [];
    await convertWhileBothEventsArrive((p) => received.push(p));
    expect(received).toEqual([{ phase: "reading", pointsRead: 40, totalPoints: 100, elapsedSecs: 1 }]);
  });

  it("does not pass tool progress to prepareToOpen's onProgress", async () => {
    const received: ConversionProgress[] = [];
    await convertWhileBothEventsArrive((p) => received.push(p));
    expect(received).toHaveLength(1);
    expect(received.every((p) => p.phase === "reading" && p.pointsRead === 40)).toBe(true);
  });

  it("never listens to the tool progress event while opening", async () => {
    core.invoke.mockImplementation(async (command) => {
      if (command !== "start_las_conversion") return undefined;
      expect(bus.listenerCount(TOOL_PROGRESS_EVENT)).toBe(0);
      expect(bus.listenerCount(CONVERSION_PROGRESS_EVENT)).toBe(1);
      queueMicrotask(() => bus.emit("conversion-done", CONVERSION_DONE_DTO));
      return { kind: "converting" };
    });
    await new TauriSource().prepareToOpen(["C:/data/a.las"], { tempDir: null, isMobile: false, onProgress: () => {} });
  });
});
