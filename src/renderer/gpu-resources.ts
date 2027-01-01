import type { ParsedNode } from "../datasource/api/node-format";
import { drawBackground } from "./background-pass";
import type { ClassSet } from "./classification-set";
import type { ColorMode, ValueRange } from "./colormap";
import { DepthWindowReader } from "./depth-pick";
import {
  decideDeviceRecovery,
  recordDeviceRecoveryAttempt,
  DEFAULT_DEVICE_RECOVERY_LIMITS,
  type DeviceRecoveryAttempt,
} from "./device-recovery";
import type { DrawFrameOptions } from "./draw-options";
import { EdlPass } from "./edl";
import { GroundGrid } from "./ground-grid";
import { MapTilePass } from "./map-tile-pass";
import type { Mat4 } from "./mat4";
import type { CachedNode } from "./node-cache";
import { PointPass } from "./point-pass";
import { orthoReferenceDistance } from "./projection";
import { clearColorForMode, SkyBackground } from "./sky";

const DEPTH_FORMAT: GPUTextureFormat = "depth24plus";
const OFFSCREEN_COLOR_FORMAT: GPUTextureFormat = "rgba8unorm";

function ignoreRejection(): void {}

const TRANSPARENT: GPUColor = { r: 0, g: 0, b: 0, a: 0 };

function beginClearedPass(encoder: GPUCommandEncoder, color: GPUTextureView, depth: GPUTextureView, clearValue: GPUColor): GPURenderPassEncoder {
  return encoder.beginRenderPass({
    colorAttachments: [{ view: color, clearValue, loadOp: "clear", storeOp: "store" }],
    depthStencilAttachment: { view: depth, depthClearValue: 1.0, depthLoadOp: "clear", depthStoreOp: "store" },
  });
}

export class GpuResources {
  private device: GPUDevice | null = null;
  private context: GPUCanvasContext | null = null;
  private format: GPUTextureFormat = "bgra8unorm";
  private depthTexture: GPUTexture | null = null;
  private depthView: GPUTextureView | null = null;

  private readonly points = new PointPass();
  private readonly sky = new SkyBackground();
  private readonly grid = new GroundGrid();
  readonly mapTiles = new MapTilePass();
  private readonly edl = new EdlPass();

  private offscreenColorTexture: GPUTexture | null = null;
  private offscreenColorView: GPUTextureView | null = null;
  private offscreenDepthTexture: GPUTexture | null = null;
  private offscreenDepthView: GPUTextureView | null = null;

  private lastWidth = 1;
  private lastHeight = 1;
  private canvas: HTMLCanvasElement | null = null;
  private recentRecoveryAttempts: DeviceRecoveryAttempt[] = [];
  private disposed = false;

  constructor(
    private readonly reportError: (message: string) => void,
    private readonly onDeviceRecovered: () => void,
  ) {}

  async init(canvas: HTMLCanvasElement): Promise<void> {
    this.canvas = canvas;
    await this.setupDevice();
  }

  private async setupDevice(): Promise<void> {
    const canvas = this.canvas;
    if (!canvas) {
      throw new Error("setupDevice() called before init() (canvas is not set)");
    }
    if (!("gpu" in navigator) || !navigator.gpu) {
      throw new Error("WebGPU is not supported (navigator.gpu is missing)");
    }
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error("navigator.gpu.requestAdapter() returned null");
    }
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    if (!context) {
      throw new Error("failed to get a webgpu canvas context");
    }

    device.onuncapturederror = (event) => {
      this.reportError(event.error.message);
    };
    device.lost
      .then((info) => this.handleDeviceLost(info))
      .catch(ignoreRejection);

    this.device = device;
    this.context = context;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device, format: this.format, alphaMode: "opaque" });

    await this.initWithErrorScope(device, "点群パイプラインの生成", () => {
      this.points.init(device, OFFSCREEN_COLOR_FORMAT, this.format, DEPTH_FORMAT);
    });

    await this.initWithErrorScope(device, "空の背景(sky)の初期化", () => {
      this.sky.init(device, this.format, DEPTH_FORMAT);
    });
    await this.initWithErrorScope(device, "地面グリッド(ground-grid)の初期化", () => {
      this.grid.init(device, this.format, DEPTH_FORMAT);
    });
    await this.initWithErrorScope(device, "背景地図(map-tiles)の初期化", () => {
      this.mapTiles.init(device, this.format, DEPTH_FORMAT);
    });
    await this.initWithErrorScope(device, "EDL合成パイプラインの初期化", () => {
      this.edl.init(device, this.format, DEPTH_FORMAT);
    });
  }

  private async handleDeviceLost(info: GPUDeviceLostInfo): Promise<void> {
    if (this.disposed) return;

    this.reportError(`WebGPUデバイスが失われました (reason=${info.reason}): ${info.message}`);

    if (info.reason === "destroyed") return;

    const now = Date.now();
    const decision = decideDeviceRecovery(this.recentRecoveryAttempts, now, DEFAULT_DEVICE_RECOVERY_LIMITS);
    if (!decision.shouldRecover) {
      this.reportError(`WebGPUデバイスへの復帰を諦めました: ${decision.reason}`);
      return;
    }
    this.recentRecoveryAttempts = recordDeviceRecoveryAttempt(
      this.recentRecoveryAttempts,
      now,
      DEFAULT_DEVICE_RECOVERY_LIMITS,
    );

    this.device = null;

    try {
      await this.setupDevice();
      this.resize(this.lastWidth, this.lastHeight);
      this.onDeviceRecovered();
      this.reportError("WebGPUデバイスから復帰しました(読み込み済みのノードは破棄し、再読み込みします)");
    } catch (e) {
      this.reportError(`WebGPUデバイスへの復帰に失敗しました: ${String(e)}`);
    }
  }

  private async initWithErrorScope(device: GPUDevice, label: string, fn: () => void): Promise<void> {
    device.pushErrorScope("validation");
    fn();
    const error = await device.popErrorScope();
    if (error) {
      this.reportError(`${label}でバリデーションエラー: ${error.message}`);
    }
  }

  isReady(): boolean {
    return this.device !== null && this.context !== null && this.points.isReady() && this.depthView !== null;
  }

  resize(width: number, height: number): void {
    this.lastWidth = width;
    this.lastHeight = height;
    if (!this.device) return;
    this.depthTexture?.destroy();
    this.depthTexture = this.device.createTexture({
      size: [width, height],
      format: DEPTH_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.depthView = this.depthTexture.createView();

    this.offscreenColorTexture?.destroy();
    this.offscreenColorTexture = this.device.createTexture({
      size: [width, height],
      format: OFFSCREEN_COLOR_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.offscreenColorView = this.offscreenColorTexture.createView();

    this.offscreenDepthTexture?.destroy();
    this.offscreenDepthTexture = this.device.createTexture({
      size: [width, height],
      format: DEPTH_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.offscreenDepthView = this.offscreenDepthTexture.createView();

    this.edl.updateInputTextures(this.device, this.offscreenColorView, this.offscreenDepthView);
  }

  createColorSettingsBuffer(): GPUBuffer | null {
    return this.device ? this.points.createColorSettingsBuffer(this.device) : null;
  }

  writeColorSettings(
    buffer: GPUBuffer,
    colorMode: ColorMode,
    elevationRange: ValueRange,
    intensityRange: ValueRange,
    hiddenClasses: ClassSet,
  ): void {
    if (this.device) this.points.writeColorSettings(this.device, buffer, colorMode, elevationRange, intensityRange, hiddenClasses);
  }

  createCachedNode(key: string, node: ParsedNode, colorSettingsBuffer: GPUBuffer): CachedNode | null {
    return this.device ? this.points.createCachedNode(this.device, key, node, colorSettingsBuffer) : null;
  }

  drawFrame(viewProj: Mat4, width: number, height: number, nodes: CachedNode[], options: DrawFrameOptions): void {
    const device = this.device;
    const context = this.context;
    const { depthView, offscreenColorView, offscreenDepthView } = this;
    if (!device || !context || !depthView || !offscreenColorView || !offscreenDepthView || !this.points.isReady()) return;

    const encoder = device.createCommandEncoder();
    if (options.edlEnabled) {
      const pointsPass = beginClearedPass(encoder, offscreenColorView, offscreenDepthView, TRANSPARENT);
      this.points.draw(device, pointsPass, "offscreen", viewProj, width, height, nodes, options);
      pointsPass.end();
    }

    const pass = beginClearedPass(encoder, context.getCurrentTexture().createView(), depthView, clearColorForMode(options.backgroundMode));
    drawBackground(this.sky, this.grid, device, pass, options, width, height);
    if (options.mapPlane) this.mapTiles.draw(pass, viewProj, options.mapPlane);
    if (options.edlEnabled) this.compositeWithEdl(device, pass, width, height, options);
    else this.points.draw(device, pass, "swapchain", viewProj, width, height, nodes, options);
    pass.end();

    device.queue.submit([encoder.finish()]);
  }

  private compositeWithEdl(device: GPUDevice, pass: GPURenderPassEncoder, width: number, height: number, options: DrawFrameOptions): void {
    this.edl.draw(
      device,
      pass,
      options.edlStrength,
      options.edlRadiusPx * options.canvasPixelsPerCssPixel,
      options.projection.near,
      options.projection.far,
      width,
      height,
      orthoReferenceDistance(options.projection),
    );
  }

  private readonly depthReader = new DepthWindowReader();

  readDepthWindow(x0: number, y0: number, size: number, edlEnabled: boolean): Promise<Float32Array | null> {
    const device = this.device;
    const texture = edlEnabled ? this.offscreenDepthTexture : this.depthTexture;
    if (!device || !texture) return Promise.resolve(null);
    return this.depthReader.read(device, texture, x0, y0, size);
  }

  async renderDepthWindow(
    viewProj: Mat4,
    size: number,
    nodes: CachedNode[],
    options: DrawFrameOptions,
  ): Promise<Float32Array | null> {
    const device = this.device;
    if (!device || !this.points.isReady()) return null;

    const color = device.createTexture({ size: [size, size], format: OFFSCREEN_COLOR_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const depth = device.createTexture({
      size: [size, size],
      format: DEPTH_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    try {
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: color.createView(), clearValue: TRANSPARENT, loadOp: "clear", storeOp: "discard" }],
        depthStencilAttachment: { view: depth.createView(), depthClearValue: 1.0, depthLoadOp: "clear", depthStoreOp: "store" },
      });
      const noFade = { ...options, fadeEnabled: false };
      this.points.draw(device, pass, "offscreen", viewProj, size, size, nodes, noFade);
      pass.end();
      device.queue.submit([encoder.finish()]);
      return await this.depthReader.read(device, depth, 0, 0, size);
    } finally {
      color.destroy();
      depth.destroy();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.mapTiles.clear();
    this.depthTexture?.destroy();
    this.offscreenColorTexture?.destroy();
    this.offscreenDepthTexture?.destroy();
  }
}
