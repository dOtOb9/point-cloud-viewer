export interface RecordingGpu {
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  takeCommands(): string[];
}

interface FakeResource {
  readonly id: string;
  destroy(): void;
  createView(): { readonly id: string };
  getBindGroupLayout(): { readonly id: string };
}

const SWAP_CHAIN = "swap-chain";

function named(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if ("id" in value && typeof value.id === "string") return value.id.startsWith(SWAP_CHAIN) ? SWAP_CHAIN : value.id;
  if (Array.isArray(value)) return value.map(named);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, named(item)]));
}

function bytesOf(data: ArrayBuffer | ArrayBufferView, offset = 0, length?: number): string {
  const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data, offset, length);
  return bytes.join(",");
}

export function createRecordingGpu(): RecordingGpu {
  let commands: string[] = [];
  let resources = 0;

  const resource = (kind: string): FakeResource => {
    const id = `${kind}#${resources++}`;
    return {
      id,
      destroy() {},
      createView: () => ({ id: `${id}.view` }),
      getBindGroupLayout: () => ({ id: `${id}.layout` }),
    };
  };

  const renderPass = () =>
    new Proxy(
      {},
      {
        get: (_target, command) => (...args: unknown[]) => {
          commands.push(`${String(command)} ${JSON.stringify(args.map(named))}`);
        },
      },
    );

  const device = {
    lost: new Promise<never>(() => {}),
    pushErrorScope() {},
    popErrorScope: () => Promise.resolve(null),
    createShaderModule: () => resource("shader"),
    createBindGroupLayout: () => resource("bind-group-layout"),
    createPipelineLayout: () => resource("pipeline-layout"),
    createRenderPipeline: () => resource("pipeline"),
    createSampler: () => resource("sampler"),
    createBuffer: () => resource("buffer"),
    createBindGroup: () => resource("bind-group"),
    createTexture: () => resource("texture"),
    createCommandEncoder: () => ({
      beginRenderPass: (descriptor: unknown) => {
        commands.push(`beginRenderPass ${JSON.stringify(named(descriptor))}`);
        return renderPass();
      },
      finish: () => "command-buffer",
    }),
    queue: {
      writeBuffer: (buffer: FakeResource, at: number, data: ArrayBuffer | ArrayBufferView, offset?: number, length?: number) => {
        commands.push(`writeBuffer ${buffer.id} ${at} ${bytesOf(data, offset, length)}`);
      },
      submit: () => commands.push("submit"),
      copyExternalImageToTexture() {},
    },
  };

  return {
    device: device as unknown as GPUDevice,
    context: { configure() {}, getCurrentTexture: () => resource(SWAP_CHAIN) } as unknown as GPUCanvasContext,
    takeCommands: () => {
      const taken = commands;
      commands = [];
      return taken;
    },
  };
}
