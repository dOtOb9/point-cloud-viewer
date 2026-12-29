import halfSizeWgsl from "./shaders/half-size.wgsl?raw";

export interface SmallerLevels {
  fill(texture: GPUTexture): void;
}

export function createSmallerLevels(device: GPUDevice, format: GPUTextureFormat): SmallerLevels {
  const module = device.createShaderModule({ code: halfSizeWgsl });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vs_main" },
    fragment: { module, entryPoint: "fs_main", targets: [{ format }] },
    primitive: { topology: "triangle-list" },
  });
  const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });

  function fill(texture: GPUTexture): void {
    const levelView = (baseMipLevel: number) => texture.createView({ baseMipLevel, mipLevelCount: 1 });
    const encoder = device.createCommandEncoder();
    for (let level = 1; level < texture.mipLevelCount; level++) {
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: levelView(level), loadOp: "clear", storeOp: "store" }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: sampler },
            { binding: 1, resource: levelView(level - 1) },
          ],
        }),
      );
      pass.draw(3);
      pass.end();
    }
    device.queue.submit([encoder.finish()]);
  }

  return { fill };
}
