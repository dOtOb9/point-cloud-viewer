import type { MapPlane } from "./map-ground";
import {
  FLOATS_PER_VERTEX,
  keysToDrop,
  MAX_MAP_TILE_IMAGES,
  mipLevelCount,
  tilesToDraw,
  tileVertices,
  VERTICES_PER_TILE,
  type MapTileQuad,
} from "./map-tile-layout";
import type { Mat4 } from "./mat4";
import mapTilesWgsl from "./shaders/map-tiles.wgsl?raw";

const TILE_TEXTURE_FORMAT: GPUTextureFormat = "rgba8unorm";
const BYTES_PER_VERTEX = FLOATS_PER_VERTEX * 4;
const BYTES_BEFORE_UV = 16;
const MAX_ANISOTROPY = 8;

function copyWithSmallerLevels(device: GPUDevice, texture: GPUTexture, image: ImageBitmap): void {
  device.queue.copyExternalImageToTexture({ source: image }, { texture }, [image.width, image.height]);
  let larger: ImageBitmap | OffscreenCanvas = image;
  for (let mipLevel = 1; mipLevel < texture.mipLevelCount; mipLevel++) {
    const half: OffscreenCanvas = new OffscreenCanvas(Math.max(1, larger.width >> 1), Math.max(1, larger.height >> 1));
    half.getContext("2d")?.drawImage(larger, 0, 0, half.width, half.height);
    device.queue.copyExternalImageToTexture({ source: half }, { texture, mipLevel }, [half.width, half.height]);
    larger = half;
  }
}

interface StoredTile extends MapTileQuad {
  texture: GPUTexture;
  bindGroup: GPUBindGroup;
}

export class MapTilePass {
  private pipeline: GPURenderPipeline | null = null;
  private sampler: GPUSampler | null = null;
  private vertexBuffer: GPUBuffer | null = null;
  private readonly stored = new Map<string, StoredTile>();
  private current: ReadonlySet<string> = new Set();
  private device: GPUDevice | null = null;

  init(device: GPUDevice, format: GPUTextureFormat, depthFormat: GPUTextureFormat): void {
    this.stored.clear();
    this.device = device;
    const shaderModule = device.createShaderModule({ code: mapTilesWgsl });
    this.pipeline = device.createRenderPipeline({
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: BYTES_PER_VERTEX,
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x4" },
              { shaderLocation: 1, offset: BYTES_BEFORE_UV, format: "float32x2" },
            ],
          },
        ],
      },
      fragment: { module: shaderModule, entryPoint: "fs_main", targets: [{ format }] },
      primitive: { topology: "triangle-list" },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: "always" },
    });
    this.sampler = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", maxAnisotropy: MAX_ANISOTROPY });
    this.vertexBuffer = device.createBuffer({
      size: MAX_MAP_TILE_IMAGES * VERTICES_PER_TILE * BYTES_PER_VERTEX,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
  }

  setCurrent(keys: readonly string[]): void {
    this.current = new Set(keys);
  }

  isEmpty(): boolean {
    return this.stored.size === 0;
  }

  hasImage(key: string): boolean {
    return this.stored.has(key);
  }

  addImage(tile: MapTileQuad, image: ImageBitmap): void {
    const { device, pipeline, sampler } = this;
    if (!device || !pipeline || !sampler || this.stored.has(tile.key)) return;
    const texture = device.createTexture({
      size: [image.width, image.height],
      mipLevelCount: mipLevelCount(image.width, image.height),
      format: TILE_TEXTURE_FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    copyWithSmallerLevels(device, texture, image);
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: sampler },
        { binding: 1, resource: texture.createView() },
      ],
    });
    this.stored.set(tile.key, { ...tile, texture, bindGroup });
    for (const key of keysToDrop([...this.stored.keys()], this.current, MAX_MAP_TILE_IMAGES)) this.drop(key);
  }

  draw(pass: GPURenderPassEncoder, viewProj: Mat4, plane: MapPlane): void {
    const { device, pipeline, vertexBuffer } = this;
    if (!device || !pipeline || !vertexBuffer || this.stored.size === 0) return;
    const tiles = tilesToDraw([...this.stored.values()], this.current, plane.within).slice(-MAX_MAP_TILE_IMAGES);
    device.queue.writeBuffer(vertexBuffer, 0, new Float32Array(tiles.flatMap((tile) => tileVertices(tile.corners, plane.height, viewProj))));
    pass.setPipeline(pipeline);
    pass.setVertexBuffer(0, vertexBuffer);
    tiles.forEach((tile, i) => {
      pass.setBindGroup(0, tile.bindGroup);
      pass.draw(VERTICES_PER_TILE, 1, i * VERTICES_PER_TILE);
    });
  }

  clear(): void {
    for (const key of [...this.stored.keys()]) this.drop(key);
    this.current = new Set();
  }

  private drop(key: string): void {
    this.stored.get(key)?.texture.destroy();
    this.stored.delete(key);
  }
}
