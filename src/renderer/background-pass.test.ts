import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawBackground } from "./background-pass";
import type { DrawFrameOptions } from "./draw-options";
import { GroundGrid } from "./ground-grid";
import { createRecordingGpu } from "./recording-gpu-device";
import { SkyBackground } from "./sky";

const SKY_LINE_WIDTH_FLOAT = 31;
const GRID_LINE_WIDTH_FLOAT = 30;

function uniformFloats(command: string): Float32Array {
  const bytes = command.split(" ")[3].split(",").map(Number);
  return new Float32Array(Uint8Array.from(bytes).buffer);
}

function lineWidthsFor(canvasPixelsPerCssPixel: number): { sky: number; grid: number } {
  const gpu = createRecordingGpu();
  const sky = new SkyBackground();
  const grid = new GroundGrid();
  sky.init(gpu.device, "bgra8unorm", "depth32float");
  grid.init(gpu.device, "bgra8unorm", "depth32float");
  const pass = gpu.device.createCommandEncoder().beginRenderPass({ colorAttachments: [] });
  gpu.takeCommands();
  const options = {
    backgroundMode: "sky",
    gridEnabled: true,
    gridCellSize: 10,
    gridGroundHeight: 0,
    gridFadeDistance: 100,
    canvasPixelsPerCssPixel,
    cameraEye: [10, 10, 10],
    cameraTarget: [0, 0, 0],
    upAxis: [0, 0, 1],
    projection: { mode: "perspective", halfHeight: 1 },
  } as unknown as DrawFrameOptions;
  drawBackground(sky, grid, gpu.device, pass, options, 800, 600);
  const [skyUniforms, gridUniforms] = gpu.takeCommands().filter((command) => command.startsWith("writeBuffer")).map(uniformFloats);
  return { sky: skyUniforms[SKY_LINE_WIDTH_FLOAT], grid: gridUniforms[GRID_LINE_WIDTH_FLOAT] };
}

beforeEach(() => {
  vi.stubGlobal("GPUTextureUsage", new Proxy({}, { get: () => 1 }));
  vi.stubGlobal("GPUBufferUsage", new Proxy({}, { get: () => 1 }));
  vi.stubGlobal("GPUShaderStage", new Proxy({}, { get: () => 1 }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("drawBackground line widths", () => {
  it("draws the horizon and grid lines as many canvas pixels wide as one CSS pixel covers", () => {
    expect(lineWidthsFor(1.75)).toEqual({ sky: 1.75, grid: 1.75 });
  });

  it("keeps them at least one canvas pixel wide", () => {
    expect(lineWidthsFor(0.5)).toEqual({ sky: 1, grid: 1 });
  });
});
