import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONVERSION_PREVIEW_EVENT, TauriSource } from "./tauri";
import type { ConversionPreview, PrepareOptions } from "../api/DataSource";
import type { ConversionPreviewDto } from "../shared/conversion-preview";

const RAW = import.meta.glob(["../../../src-tauri/src/conversion.rs"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const CONVERSION_RS = RAW["../../../src-tauri/src/conversion.rs"];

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
  convertFileSrc: vi.fn((path: string, protocol: string) => `http://${protocol}.localhost/${encodeURIComponent(path)}`),
}));
vi.mock("@tauri-apps/api/core", () => core);

const environment = vi.hoisted(() => ({ isTauri: true }));
vi.mock("../api/environment", () => ({ isTauriEnvironment: () => environment.isTauri }));

const CONVERSION_DONE_DTO = {
  output_path: "C:/cache/a.copc.laz",
  source_format: "laz",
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
    point_count: 2_000_000,
    file_size_bytes: 1,
    input_file_count: 1,
  },
};

function previewDto(conversionId: number, key: string): ConversionPreviewDto {
  return {
    conversion_id: conversionId,
    total_points: 2_000_000,
    has_color: false,
    bounds_min: [0, 0, 0],
    bounds_max: [10, 10, 1],
    nodes: [{ key, position_key: key.split("@")[0], point_count: 5, bounds_min: [0, 0, 0], bounds_max: [1, 1, 1] }],
    replacements: [],
  };
}

const OUR_CONVERSION = 12;

function convertWhile(
  emitDuringStart: () => void,
  emitAfterStart: () => void,
  end: { name: string; payload: unknown } = { name: "conversion-done", payload: CONVERSION_DONE_DTO },
): void {
  core.invoke.mockImplementation(async (command) => {
    if (command !== "start_las_conversion") return undefined;
    emitDuringStart();
    setTimeout(() => {
      emitAfterStart();
      bus.emit(end.name, end.payload);
    }, 0);
    return { kind: "converting", conversion_id: OUR_CONVERSION };
  });
}

function options(onPreview?: (preview: ConversionPreview) => void): PrepareOptions {
  return { tempDir: null, isMobile: false, onPreview };
}

beforeEach(() => {
  vi.clearAllMocks();
  bus.handlers.clear();
  core.invoke.mockImplementation(async () => undefined);
  vi.unstubAllGlobals();
  environment.isTauri = true;
});

describe("desktop conversion preview event", () => {
  it("uses the event name the Rust side sends the preview on", () => {
    expect(CONVERSION_PREVIEW_EVENT).toBe("conversion-preview");
    expect(CONVERSION_RS).toContain(`pub const EVENT_PREVIEW: &str = "${CONVERSION_PREVIEW_EVENT}";`);
  });

  it("passes the started conversion's previews to onPreview, including those that came before start returned", async () => {
    const received: ConversionPreview[] = [];
    convertWhile(
      () => {
        bus.emit(CONVERSION_PREVIEW_EVENT, previewDto(OUR_CONVERSION, "cell-0-0@g1"));
        bus.emit(CONVERSION_PREVIEW_EVENT, previewDto(OUR_CONVERSION - 1, "cell-5-5@g9"));
      },
      () => {
        bus.emit(CONVERSION_PREVIEW_EVENT, previewDto(OUR_CONVERSION, "cell-0-0@g2"));
        bus.emit(CONVERSION_PREVIEW_EVENT, previewDto(OUR_CONVERSION + 1, "cell-7-7@g1"));
      },
    );
    const outcome = await new TauriSource().prepareToOpen(["C:/data/a.laz"], options((p) => received.push(p)));

    expect(outcome.kind).toBe("ready");
    expect(received.map((p) => [p.conversionId, p.nodes[0].key])).toEqual([
      [OUR_CONVERSION, "cell-0-0@g1"],
      [OUR_CONVERSION, "cell-0-0@g2"],
    ]);
    expect(received[0].nodes[0].positionKey).toBe("cell-0-0");
  });

  it.each([
    ["ends", { name: "conversion-done", payload: CONVERSION_DONE_DTO }],
    ["fails", { name: "conversion-failed", payload: { message: "壊れている", cancelled: false } }],
    ["is cancelled", { name: "conversion-failed", payload: { message: "キャンセルされた", cancelled: true } }],
  ])("stops listening to previews when the conversion %s", async (_name, end) => {
    const received: ConversionPreview[] = [];
    convertWhile(() => {}, () => {}, end);
    await new TauriSource().prepareToOpen(["C:/data/a.laz"], options((p) => received.push(p)));

    expect(bus.listenerCount(CONVERSION_PREVIEW_EVENT)).toBe(0);
    bus.emit(CONVERSION_PREVIEW_EVENT, previewDto(OUR_CONVERSION, "cell-0-0@g3"));
    expect(received).toEqual([]);
  });

  it("stops listening to previews when the file needs no conversion", async () => {
    core.invoke.mockImplementation(async () => ({ kind: "already_copc", path: "C:/data/a.copc.laz" }));
    await new TauriSource().prepareToOpen(["C:/data/a.copc.laz"], options(() => {}));
    expect(bus.listenerCount(CONVERSION_PREVIEW_EVENT)).toBe(0);
  });

  it("does not listen to previews when prepareToOpen has no onPreview", async () => {
    convertWhile(
      () => expect(bus.listenerCount(CONVERSION_PREVIEW_EVENT)).toBe(0),
      () => {},
    );
    await new TauriSource().prepareToOpen(["C:/data/a.laz"], options());
  });

  it("reads a preview node from pcv://preview/<conversion id>/<key> and discards through discard_preview", async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal("fetch", fetchMock);
    const received: ConversionPreview[] = [];
    convertWhile(() => {}, () => bus.emit(CONVERSION_PREVIEW_EVENT, previewDto(OUR_CONVERSION, "cell-3-4@g2")));
    await new TauriSource().prepareToOpen(["C:/data/a.laz"], options((p) => received.push(p)));

    const bytes = await received[0].readNode("cell-3-4@g2");
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([1, 2, 3]));
    expect(core.convertFileSrc).toHaveBeenCalledWith(`preview/${OUR_CONVERSION}/cell-3-4@g2`, "pcv");
    expect(fetchMock).toHaveBeenCalledWith(`http://pcv.localhost/${encodeURIComponent(`preview/${OUR_CONVERSION}/cell-3-4@g2`)}`);

    await received[0].discard();
    expect(core.invoke).toHaveBeenCalledWith("discard_preview", { conversionId: OUR_CONVERSION });
  });

  it("does not listen to previews outside Tauri", async () => {
    environment.isTauri = false;
    core.invoke.mockImplementation(async () => {
      expect(bus.listenerCount(CONVERSION_PREVIEW_EVENT)).toBe(0);
      throw new Error("no backend");
    });
    await expect(new TauriSource().prepareToOpen(["C:/data/a.laz"], options(() => {}))).rejects.toThrow("no backend");
    expect(core.invoke).toHaveBeenCalledWith("start_las_conversion", expect.anything());
  });

  it("passes on the backend's message when a preview node cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("unknown pcv:// preview node key: x", { status: 400 })));
    const received: ConversionPreview[] = [];
    convertWhile(() => {}, () => bus.emit(CONVERSION_PREVIEW_EVENT, previewDto(OUR_CONVERSION, "cell-3-4@g1")));
    await new TauriSource().prepareToOpen(["C:/data/a.laz"], options((p) => received.push(p)));

    await expect(received[0].readNode("cell-3-4@g1")).rejects.toThrow("unknown pcv:// preview node key: x");
  });

  it("still reads a COPC node from pcv://<generation>/<key>", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([9]))));
    const bytes = await new TauriSource().readNode(3, "1-0-0-0");
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([9]));
    expect(core.convertFileSrc).toHaveBeenCalledWith("3/1-0-0-0", "pcv");
  });

  it("reports a preview node that is no longer held as a stale request", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("stale", { status: 409 })));
    const received: ConversionPreview[] = [];
    convertWhile(() => {}, () => bus.emit(CONVERSION_PREVIEW_EVENT, previewDto(OUR_CONVERSION, "cell-3-4@g1")));
    await new TauriSource().prepareToOpen(["C:/data/a.laz"], options((p) => received.push(p)));

    await expect(received[0].readNode("cell-3-4@g1")).rejects.toMatchObject({ name: "StaleNodeRequestError" });
  });
});
