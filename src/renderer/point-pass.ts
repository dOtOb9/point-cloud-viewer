import { NODE_POINT_STRIDE, type ParsedNode } from "../datasource/api/node-format";
import { nodeFadeFactor } from "./animation";
import { CLASS_SET_WORDS, classSetWords, type ClassSet } from "./classification-set";
import { classificationColorsToWgslFunction, ELEVATION_INTENSITY_RAMP, rampToWgslFunction, type ColorMode, type ValueRange } from "./colormap";
import type { DrawFrameOptions, NodePortion } from "./draw-options";
import { multiply, translation, type Mat4 } from "./mat4";
import type { CachedNode } from "./node-cache";
import { buildPointQuadIndices, pointBlocksOf } from "./point-quads";
import { arrangePointsInCells } from "./point-cells";
import pointsWgsl from "./shaders/points.wgsl?raw";

const NODE_UNIFORM_FIELD_BYTES = { mvp: 64, pointSizePx: 4, viewportWidth: 4, viewportHeight: 4, originZ: 4, fade: 4, shareAtUnitDepth: 4, shareCoveredByAncestors: 4 };
const WGSL_UNIFORM_STRUCT_ALIGNMENT_BYTES = 16;
const UNIFORM_BUFFER_SIZE = roundUpToMultiple(
  Object.values(NODE_UNIFORM_FIELD_BYTES).reduce((sum, bytes) => sum + bytes, 0),
  WGSL_UNIFORM_STRUCT_ALIGNMENT_BYTES,
);

const NODE_UNIFORM_FLOAT_INDEX = { pointSizePx: 16, viewportWidth: 17, viewportHeight: 18, originZ: 19, fade: 20, shareAtUnitDepth: 21, shareCoveredByAncestors: 22 };

function roundUpToMultiple(value: number, multiple: number): number {
  return Math.ceil(value / multiple) * multiple;
}

const COLOR_MODE_INDEX: Record<ColorMode, number> = {
  rgb: 0,
  elevation: 1,
  intensity: 2,
  classification: 3,
};

const COLOR_SETTINGS_UNIFORM_F32_FIELDS = ["mode", "elevationMin", "elevationMax", "intensityMin", "intensityMax", "_pad0", "_pad1", "_pad2"] as const;
const COLOR_SETTINGS_UNIFORM_FLOATS = COLOR_SETTINGS_UNIFORM_F32_FIELDS.length;
const COLOR_SETTINGS_UNIFORM_BYTES = (COLOR_SETTINGS_UNIFORM_FLOATS + CLASS_SET_WORDS) * 4;

const ELEVATION_INTENSITY_RAMP_WGSL_FN = "elevationOrIntensityRampColor";
const ELEVATION_INTENSITY_RAMP_WGSL_SRC = rampToWgslFunction(ELEVATION_INTENSITY_RAMP_WGSL_FN, ELEVATION_INTENSITY_RAMP);

const CLASSIFICATION_COLOR_WGSL_SRC = classificationColorsToWgslFunction("classificationColor");

const SHADER_SRC = [ELEVATION_INTENSITY_RAMP_WGSL_SRC, CLASSIFICATION_COLOR_WGSL_SRC, pointsWgsl].join("\n");

interface PointPipelines {
  round: GPURenderPipeline;
  square: GPURenderPipeline;
  roundFade: GPURenderPipeline;
  squareFade: GPURenderPipeline;
}

export type PointTarget = "offscreen" | "swapchain";

function groupIndex(square: boolean, fading: boolean): number {
  return (fading ? 2 : 0) + (square ? 1 : 0);
}

function createQuadIndexBuffer(device: GPUDevice): GPUBuffer {
  const indices = buildPointQuadIndices();
  const buffer = device.createBuffer({
    size: indices.byteLength,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(buffer, 0, indices);
  return buffer;
}

export class PointPass {
  private uniformLayout: GPUBindGroupLayout | null = null;
  private quadIndexBuffer: GPUBuffer | null = null;
  private pipelines: Record<PointTarget, PointPipelines> | null = null;
  private readonly groupsScratch: CachedNode[][] = [[], [], [], []];

  init(device: GPUDevice, offscreenFormat: GPUTextureFormat, swapchainFormat: GPUTextureFormat, depthFormat: GPUTextureFormat): void {
    const uniformLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: "uniform" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: "uniform" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: "read-only-storage" },
        },
      ],
    });

    const shaderModule = device.createShaderModule({ code: SHADER_SRC });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [uniformLayout] });
    const vertexState: GPUVertexState = { module: shaderModule, entryPoint: "vs_main" };

    const buildPointsPipeline = (fragmentEntryPoint: string, targetFormat: GPUTextureFormat): GPURenderPipeline =>
      device.createRenderPipeline({
        layout: pipelineLayout,
        vertex: vertexState,
        fragment: {
          module: shaderModule,
          entryPoint: fragmentEntryPoint,
          targets: [{ format: targetFormat }],
        },
        primitive: { topology: "triangle-list" },
        depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: "less" },
      });

    const buildPipelines = (targetFormat: GPUTextureFormat): PointPipelines => ({
      round: buildPointsPipeline("fs_main_round", targetFormat),
      square: buildPointsPipeline("fs_main_square", targetFormat),
      roundFade: buildPointsPipeline("fs_main_round_fade", targetFormat),
      squareFade: buildPointsPipeline("fs_main_square_fade", targetFormat),
    });
    this.quadIndexBuffer = createQuadIndexBuffer(device);
    this.uniformLayout = uniformLayout;
    this.pipelines = { offscreen: buildPipelines(offscreenFormat), swapchain: buildPipelines(swapchainFormat) };
  }

  isReady(): boolean {
    return this.pipelines !== null;
  }

  createColorSettingsBuffer(device: GPUDevice): GPUBuffer {
    return device.createBuffer({
      size: COLOR_SETTINGS_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  writeColorSettings(
    device: GPUDevice,
    buffer: GPUBuffer,
    colorMode: ColorMode,
    elevationRange: ValueRange,
    intensityRange: ValueRange,
    hiddenClasses: ClassSet,
  ): void {
    const bytes = new ArrayBuffer(COLOR_SETTINGS_UNIFORM_BYTES);
    const data = new Float32Array(bytes, 0, COLOR_SETTINGS_UNIFORM_FLOATS);
    data[0] = COLOR_MODE_INDEX[colorMode];
    data[1] = elevationRange.min;
    data[2] = elevationRange.max;
    data[3] = intensityRange.min;
    data[4] = intensityRange.max;
    new Uint32Array(bytes, data.byteLength).set(classSetWords(hiddenClasses));
    device.queue.writeBuffer(buffer, 0, bytes);
  }

  createCachedNode(device: GPUDevice, key: string, node: ParsedNode, colorSettingsBuffer: GPUBuffer): CachedNode | null {
    if (!this.uniformLayout) return null;

    const { words, cells, occupiedArea } = arrangePointsInCells(node.pointsBytes, node.origin);
    const pointBuffer = device.createBuffer({
      size: Math.max(node.pointsBytes.byteLength, NODE_POINT_STRIDE),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(pointBuffer, 0, words);

    const uniformBuffer = device.createBuffer({
      size: UNIFORM_BUFFER_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const bindGroup = device.createBindGroup({
      layout: this.uniformLayout,
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: { buffer: colorSettingsBuffer } },
        { binding: 2, resource: { buffer: pointBuffer } },
      ],
    });

    return {
      key,
      origin: node.origin,
      pointCount: node.pointCount,
      cells,
      occupiedArea,
      pointBuffer,
      uniformBuffer,
      bindGroup,
      firstDrawnAtMs: null,
    };
  }

  draw(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    target: PointTarget,
    viewProj: Mat4,
    width: number,
    height: number,
    nodes: CachedNode[],
    options: DrawFrameOptions,
  ): void {
    if (!this.pipelines || !this.quadIndexBuffer) return;
    pass.setIndexBuffer(this.quadIndexBuffer, "uint16");
    const pipelines = this.pipelines[target];
    const uniformData = new Float32Array(UNIFORM_BUFFER_SIZE / 4);
    const groups = this.groupsScratch;
    for (const g of groups) g.length = 0;

    for (const node of nodes) {
      const square = options.nodeStyle(node).shape === "square";
      const fading = nodeFadeFactor(node.firstDrawnAtMs, options.nowMs, options.fadeEnabled) < 1;
      groups[groupIndex(square, fading)].push(node);
    }
    const order: Array<[boolean, boolean, GPURenderPipeline]> = [
      [false, false, pipelines.round],
      [true, false, pipelines.square],
      [false, true, pipelines.roundFade],
      [true, true, pipelines.squareFade],
    ];
    for (const [square, fading, pipeline] of order) {
      const list = groups[groupIndex(square, fading)];
      if (list.length === 0) continue;
      pass.setPipeline(pipeline);
      for (const node of list) {
        const fade = fading ? nodeFadeFactor(node.firstDrawnAtMs, options.nowMs, options.fadeEnabled) : 1;
        const scaledPointSizePx = options.nodeStyle(node).sizePx * options.canvasPixelsPerCssPixel;
        this.drawNode(device, pass, node, viewProj, width, height, scaledPointSizePx, fade, options.nodePortion(node), uniformData);
      }
      list.length = 0;
    }
  }

  private drawNode(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    node: CachedNode,
    viewProj: Mat4,
    width: number,
    height: number,
    scaledPointSizePx: number,
    fade: number,
    portion: NodePortion,
    uniformData: Float32Array,
  ): void {
    const model = translation(node.origin[0], node.origin[1], node.origin[2]);
    const mvp = multiply(viewProj, model);
    uniformData.set(mvp, 0);
    uniformData[NODE_UNIFORM_FLOAT_INDEX.pointSizePx] = scaledPointSizePx;
    uniformData[NODE_UNIFORM_FLOAT_INDEX.viewportWidth] = width;
    uniformData[NODE_UNIFORM_FLOAT_INDEX.viewportHeight] = height;
    uniformData[NODE_UNIFORM_FLOAT_INDEX.originZ] = node.origin[2];
    uniformData[NODE_UNIFORM_FLOAT_INDEX.fade] = fade;
    uniformData[NODE_UNIFORM_FLOAT_INDEX.shareAtUnitDepth] = portion.shareAtUnitDepth;
    uniformData[NODE_UNIFORM_FLOAT_INDEX.shareCoveredByAncestors] = portion.shareCoveredByAncestors;
    device.queue.writeBuffer(node.uniformBuffer, 0, uniformData.buffer, uniformData.byteOffset, uniformData.byteLength);

    pass.setBindGroup(0, node.bindGroup);
    for (const run of portion.runs) {
      for (const { indexCount, baseVertex } of pointBlocksOf(run)) pass.drawIndexed(indexCount, 1, 0, baseVertex);
    }
  }
}
