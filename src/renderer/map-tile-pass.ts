import {
  FLOATS_PER_VERTEX,
  inDrawOrder,
  keysToDrop,
  MAX_MAP_TILE_IMAGES,
  tileVertices,
  VERTICES_PER_TILE,
  type MapArea,
  type MapTileQuad,
} from "./map-tile-layout";
import mapTilesWgsl from "./shaders/map-tiles.wgsl?raw";

const TILE_TEXTURE_FORMAT: GPUTextureFormat = "rgba8unorm";
const BYTES_PER_VERTEX = FLOATS_PER_VERTEX * 4;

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
              { shaderLocation: 0, offset: 0, format: "float32x2" },
              { shaderLocation: 1, offset: 8, format: "float32x2" },
            ],
          },
        ],
      },
      fragment: { module: shaderModule, entryPoint: "fs_main", targets: [{ format }] },
      primitive: { topology: "triangle-list" },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: "always" },
    });
    this.sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    this.vertexBuffer = device.createBuffer({
      size: MAX_MAP_TILE_IMAGES * VERTICES_PER_TILE * BYTES_PER_VERTEX,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
  }

  setCurrent(keys: readonly string[]): void {
    this.current = new Set(keys);
  }

  hasImage(key: string): boolean {
    return this.stored.has(key);
  }

  addImage(tile: MapTileQuad, image: ImageBitmap): void {
    const { device, pipeline, sampler } = this;
    if (!device || !pipeline || !sampler || this.stored.has(tile.key)) return;
    const size = [image.width, image.height];
    const texture = device.createTexture({
      size,
      format: TILE_TEXTURE_FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture({ source: image }, { texture }, size);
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

  draw(pass: GPURenderPassEncoder, area: MapArea): void {
    const { device, pipeline, vertexBuffer } = this;
    if (!device || !pipeline || !vertexBuffer || this.stored.size === 0) return;
    const tiles = inDrawOrder([...this.stored.values()], this.current).slice(-MAX_MAP_TILE_IMAGES);
    device.queue.writeBuffer(vertexBuffer, 0, new Float32Array(tiles.flatMap((tile) => tileVertices(tile.corners, area))));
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
