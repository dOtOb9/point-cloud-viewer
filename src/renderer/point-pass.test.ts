import { beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_POINT_STRIDE, type ParsedNode } from "../datasource/api/node-format";
import type { DrawFrameOptions, NodePortion } from "./draw-options";
import { arrangePointsInCells } from "./point-cells";
import { translation } from "./mat4";
import { PointPass } from "./point-pass";
import { CORNERS_PER_POINT, INDICES_PER_POINT } from "./point-quads";

const POINT_COUNT = 1000;
const IDENTITY = translation(0, 0, 0);

const writes: { buffer: unknown; data: unknown }[] = [];

function fakeDevice(): GPUDevice {
  return {
    createBindGroupLayout: () => ({}),
    createShaderModule: () => ({}),
    createPipelineLayout: () => ({}),
    createRenderPipeline: () => ({}),
    createBindGroup: () => ({}),
    createBuffer: () => ({}),
    queue: { writeBuffer: (buffer: unknown, _offset: number, data: unknown) => writes.push({ buffer, data }) },
  } as unknown as GPUDevice;
}

function nodeOfScatteredPoints(): ParsedNode {
  const positions = new Float32Array((POINT_COUNT * NODE_POINT_STRIDE) / 4);
  for (let word = 0; word < positions.length; word += NODE_POINT_STRIDE / 4) {
    positions[word] = (word * 7) % 100;
    positions[word + 1] = (word * 13) % 100;
  }
  return { origin: [0, 0, 0], pointCount: POINT_COUNT, pointsBytes: new Uint8Array(positions.buffer) } as unknown as ParsedNode;
}

function readyPass(device: GPUDevice): PointPass {
  const pass = new PointPass();
  pass.init(device, "rgba8unorm", "bgra8unorm", "depth32float");
  return pass;
}

beforeEach(() => {
  writes.length = 0;
  vi.stubGlobal("GPUShaderStage", { VERTEX: 1 });
  vi.stubGlobal("GPUBufferUsage", { INDEX: 1, COPY_DST: 2, UNIFORM: 4, STORAGE: 8 });
});

describe("PointPass", () => {
  it("uploads the points in the order of the cells", () => {
    const device = fakeDevice();
    const node = nodeOfScatteredPoints();
    const cached = readyPass(device).createCachedNode(device, "a", node, {} as GPUBuffer)!;
    const uploaded = writes.find(({ buffer }) => buffer === cached.pointBuffer)?.data;
    const arranged = arrangePointsInCells(node.pointsBytes, node.origin);
    expect(uploaded).toEqual(arranged.words);
    expect(cached.occupiedArea).toBe(arranged.occupiedArea);
  });

  it("draws each run from its first point", () => {
    const device = fakeDevice();
    const pass = readyPass(device);
    const cached = pass.createCachedNode(device, "a", nodeOfScatteredPoints(), {} as GPUBuffer)!;
    const portion: NodePortion = {
      drawnPoints: 30,
      runs: [{ firstPoint: 0, pointCount: 10 }, { firstPoint: 500, pointCount: 20 }],
      shareAtUnitDepth: 1,
      shareCoveredByAncestors: 0,
    };
    const drawIndexed = vi.fn();
    const encoder = { setIndexBuffer: vi.fn(), setPipeline: vi.fn(), setBindGroup: vi.fn(), drawIndexed } as unknown as GPURenderPassEncoder;
    const options = { nodePortion: () => portion, nodeStyle: () => ({ shape: "round", sizePx: 2 }), canvasPixelsPerCssPixel: 1, nowMs: 0, fadeEnabled: false } as unknown as DrawFrameOptions;
    pass.draw(device, encoder, "offscreen", IDENTITY, 800, 600, [cached], options);
    expect(drawIndexed.mock.calls).toEqual([
      [10 * INDICES_PER_POINT, 1, 0, 0],
      [20 * INDICES_PER_POINT, 1, 0, 500 * CORNERS_PER_POINT],
    ]);
  });

  it("draws the point size in CSS pixels at any canvas resolution", () => {
    const writes: Float32Array[] = [];
    const device = fakeDevice();
    device.queue.writeBuffer = ((_buffer: GPUBuffer, _offset: number, data: ArrayBuffer) => writes.push(new Float32Array(data.slice(0)))) as unknown as GPUQueue["writeBuffer"];
    const pass = readyPass(device);
    const cached = pass.createCachedNode(device, "a", nodeOfScatteredPoints(), {} as GPUBuffer)!;
    const portion: NodePortion = { drawnPoints: 1, runs: [{ firstPoint: 0, pointCount: 1 }], shareAtUnitDepth: 1, shareCoveredByAncestors: 0 };
    const encoder = { setIndexBuffer: vi.fn(), setPipeline: vi.fn(), setBindGroup: vi.fn(), drawIndexed: vi.fn() } as unknown as GPURenderPassEncoder;
    const options = { nodePortion: () => portion, nodeStyle: () => ({ shape: "round", sizePx: 4 }), canvasPixelsPerCssPixel: 1.75, nowMs: 0, fadeEnabled: false } as unknown as DrawFrameOptions;

    pass.draw(device, encoder, "offscreen", IDENTITY, 1200, 1738, [cached], options);

    expect(writes[writes.length - 1][16]).toBe(7);
  });
});

describe("PointPass colour settings", () => {
  it("writes the words of the hidden classes after the eight floats", () => {
    const device = fakeDevice();
    const buffer = {} as GPUBuffer;
    readyPass(device).writeColorSettings(device, buffer, "classification", { min: 1, max: 2 }, { min: 3, max: 4 }, (1n << 2n) | (1n << 200n));
    const bytes = writes.find((write) => write.buffer === buffer)?.data as ArrayBuffer;
    expect(bytes.byteLength).toBe(64);
    expect([...new Float32Array(bytes, 0, 5)]).toEqual([3, 1, 2, 3, 4]);
    expect([...new Uint32Array(bytes, 32)]).toEqual([4, 0, 0, 0, 0, 0, 256, 0]);
  });
});
