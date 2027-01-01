import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MapTilePass } from "./map-tile-pass";

function fakeDevice(): GPUDevice {
  const anything: unknown = new Proxy(() => anything, {
    get: (_target, key) => {
      if (key === "then") return undefined;
      return key === Symbol.toPrimitive ? () => 0 : anything;
    },
  });
  return anything as GPUDevice;
}

beforeAll(() => {
  vi.stubGlobal("GPUBufferUsage", { VERTEX: 1, COPY_DST: 2, UNIFORM: 4 });
  vi.stubGlobal("GPUTextureUsage", { TEXTURE_BINDING: 1, COPY_DST: 2, RENDER_ATTACHMENT: 4 });
  vi.stubGlobal("GPUShaderStage", { VERTEX: 1, FRAGMENT: 2 });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("MapTilePass version", () => {
  it("changes when the wanted tiles change, and not when the same ones are named again", () => {
    const pass = new MapTilePass();
    const first = pass.version;
    pass.setCurrent(["a", "b"]);
    const named = pass.version;
    expect(named).not.toBe(first);
    pass.setCurrent(["b", "a"]);
    expect(pass.version).toBe(named);
    pass.setCurrent(["a", "c"]);
    expect(pass.version).not.toBe(named);
  });

  it("changes when the GPU resources are made again, because the images are gone", () => {
    const pass = new MapTilePass();
    const before = pass.version;
    pass.init(fakeDevice(), "bgra8unorm", "depth32float");
    expect(pass.version).not.toBe(before);
  });

  it("changes when an image arrives and when it is dropped", () => {
    const pass = new MapTilePass();
    pass.init(fakeDevice(), "bgra8unorm", "depth32float");
    const empty = pass.version;
    const tile = { key: "a", corners: [] } as unknown as Parameters<MapTilePass["addImage"]>[0];
    pass.addImage(tile, { width: 1, height: 1 } as ImageBitmap);
    const added = pass.version;
    expect(added).not.toBe(empty);
    pass.clear();
    expect(pass.version).not.toBe(added);
  });
});
