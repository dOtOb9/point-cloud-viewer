import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawFrameOptions } from "./draw-options";
import type { Mat4 } from "./mat4";

const gpuLog = vi.hoisted(() => ({
  frames: [] as { viewProj: number[]; width: number; height: number; options: DrawFrameOptions }[],
  resizes: [] as [number, number][],
  depthWindowSizes: [] as number[],
}));

vi.mock("./gpu-resources", () => ({
  GpuResources: class {
    isReady() {
      return true;
    }
    resize(width: number, height: number) {
      gpuLog.resizes.push([width, height]);
    }
    dispose() {}
    readonly mapTiles = { isEmpty: () => true };
    drawFrame(viewProj: Mat4, width: number, height: number, _nodes: unknown, options: DrawFrameOptions) {
      gpuLog.frames.push({ viewProj: [...viewProj], width, height, options });
    }
    readDepthWindow(_x0: number, _y0: number, size: number) {
      gpuLog.depthWindowSizes.push(size);
      return Promise.resolve(null);
    }
  },
}));

const { PointCloudRenderer } = await import("./point-cloud-renderer");
type Renderer = InstanceType<typeof PointCloudRenderer>;

const CSS_WIDTH = 686;
const CSS_HEIGHT = 993;

function useDevice({ touch, devicePixelRatio }: { touch: boolean; devicePixelRatio: number }): void {
  vi.stubGlobal("devicePixelRatio", devicePixelRatio);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: touch && query === "(pointer: coarse)" }));
  vi.stubGlobal("navigator", { deviceMemory: touch ? 4 : 8 });
}

function newRenderer(): { renderer: Renderer; canvas: HTMLCanvasElement } {
  const canvas = {
    width: 0,
    height: 0,
    getBoundingClientRect: () => ({ width: CSS_WIDTH, height: CSS_HEIGHT }),
  } as unknown as HTMLCanvasElement;
  const renderer = new PointCloudRenderer(canvas);
  renderer.resize(CSS_WIDTH, CSS_HEIGHT);
  return { renderer, canvas };
}

function renderAt(renderer: Renderer, timeMs: number) {
  renderer["renderOnce"](timeMs);
  return gpuLog.frames[gpuLog.frames.length - 1];
}

function turnCamera(renderer: Renderer): void {
  renderer["camera"].rotate(0.1, 0);
}

beforeEach(() => {
  gpuLog.frames.length = 0;
  gpuLog.resizes.length = 0;
  gpuLog.depthWindowSizes.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("canvas resolution on a touch device", () => {
  beforeEach(() => useDevice({ touch: true, devicePixelRatio: 1.75 }));

  it("draws at the screen pixels while the camera is still", () => {
    const { renderer, canvas } = newRenderer();
    const frame = renderAt(renderer, 0);
    expect([canvas.width, canvas.height]).toEqual([1201, 1738]);
    expect(frame.options.canvasPixelsPerCssPixel).toBe(1.75);
  });

  it("draws at half the screen pixels while the camera moves", () => {
    const { renderer, canvas } = newRenderer();
    renderAt(renderer, 0);
    turnCamera(renderer);
    const frame = renderAt(renderer, 16);
    expect([canvas.width, canvas.height]).toEqual([600, 869]);
    expect([frame.width, frame.height]).toEqual([600, 869]);
    expect(frame.options.canvasPixelsPerCssPixel).toBe(0.875);
  });

  it("returns to the screen pixels after the camera has stopped for a moment", () => {
    const { renderer, canvas } = newRenderer();
    renderAt(renderer, 0);
    turnCamera(renderer);
    renderAt(renderer, 16);
    renderAt(renderer, 400);
    expect(canvas.width).toBe(600);
    renderAt(renderer, 600);
    expect(canvas.width).toBe(1201);
  });

  it("switches the size even when the point budget is set by hand", () => {
    const { renderer, canvas } = newRenderer();
    renderer.setPointBudget(500_000);
    renderAt(renderer, 0);
    turnCamera(renderer);
    renderAt(renderer, 16);
    expect(canvas.width).toBe(600);
  });

  it("reallocates the GPU textures only when the size changes", () => {
    const { renderer } = newRenderer();
    renderAt(renderer, 0);
    const before = gpuLog.resizes.length;
    renderAt(renderer, 16);
    renderAt(renderer, 32);
    expect(gpuLog.resizes.length).toBe(before);
  });

  it("projects identically at both sizes", () => {
    const { renderer } = newRenderer();
    renderAt(renderer, 0);
    turnCamera(renderer);
    const moving = renderAt(renderer, 16);
    const still = renderAt(renderer, 600);
    expect(still.width).not.toBe(moving.width);
    expect(still.viewProj).toEqual(moving.viewProj);
  });

  it("uses a resolution chosen by the user both still and moving", () => {
    const { renderer, canvas } = newRenderer();
    renderer.setRenderScale(0.75);
    renderAt(renderer, 0);
    expect(canvas.width).toBe(900);
    turnCamera(renderer);
    renderAt(renderer, 16);
    expect(canvas.width).toBe(900);
  });

  it("searches the same distance on screen for a picked point at any resolution", async () => {
    const { renderer } = newRenderer();
    renderAt(renderer, 0);
    await renderer.pickPoint(100, 100);
    turnCamera(renderer);
    renderAt(renderer, 16);
    await renderer.pickPoint(100, 100);
    expect(gpuLog.depthWindowSizes).toEqual([29, 15]);
  });
});

describe("canvas resolution on a desktop with a scaled display", () => {
  beforeEach(() => useDevice({ touch: false, devicePixelRatio: 1.5 }));

  it("keeps the CSS size whether the camera moves or not, and the same pick window", async () => {
    const { renderer, canvas } = newRenderer();
    renderAt(renderer, 0);
    turnCamera(renderer);
    const frame = renderAt(renderer, 16);
    await renderer.pickPoint(100, 100);
    expect([canvas.width, canvas.height]).toEqual([CSS_WIDTH, CSS_HEIGHT]);
    expect(frame.options.canvasPixelsPerCssPixel).toBe(1);
    expect(gpuLog.depthWindowSizes).toEqual([9]);
  });
});
