export const MIN_RENDER_SCALE = 0.05;

export interface CanvasBackingSize {
  width: number;
  height: number;
}

export function computeCanvasBackingSize(
  displayWidthCss: number,
  displayHeightCss: number,
  renderScale: number,
): CanvasBackingSize {
  const width = Math.max(1, Math.round(displayWidthCss * renderScale));
  const height = Math.max(1, Math.round(displayHeightCss * renderScale));
  return { width, height };
}

export interface RenderResolution {
  renderScale: number;
  movingRenderScale: number | null;
  pixelRatio: number;
}

export function canvasPixelsPerCssPixel({ renderScale, movingRenderScale, pixelRatio }: RenderResolution, cameraStill: boolean): number {
  const scale = cameraStill || movingRenderScale === null ? renderScale : Math.min(renderScale, movingRenderScale);
  return scale * pixelRatio;
}
