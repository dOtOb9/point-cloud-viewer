import { describe, expect, it } from "vitest";
import type { DrawFrameOptions } from "./draw-options";
import { cursorDirection, pickPointAt, type LastFrame } from "./last-frame";
import { multiply } from "./mat4";
import { OrbitCamera } from "./orbit-camera";
import { buildProjection } from "./projection";

const canvas = { width: 400, height: 400 };
const camera = new OrbitCamera([0, 0, 0], 100);

function orthographicFrameOf(aspect: number): LastFrame {
  const projection = buildProjection("orthographic", 1, camera.distance, 10);
  const view = camera.viewMatrix();
  return { view, viewProj: multiply(projection.matrix, view), projection, aspect, drawOptions: {} as DrawFrameOptions };
}

describe("the aspect kept with the last frame", () => {
  it("sets how far sideways the cursor points in an orthographic view, whatever the canvas shape", () => {
    const square = cursorDirection(orthographicFrameOf(1), camera, canvas, 300, 200)!;
    const wide = cursorDirection(orthographicFrameOf(2), camera, canvas, 300, 200)!;
    expect(Math.hypot(...wide)).toBeCloseTo(2 * Math.hypot(...square), 10);
  });

  it("sets the projection of the window that is drawn again to refine a picked point", async () => {
    const redrawnWith = async (aspect: number, depth = 0.5) => {
      const asked: number[][] = [];
      await pickPointAt(orthographicFrameOf(aspect), canvas, 250, 200, 1, {
        readDrawn: () => Promise.resolve(new Float32Array(9).fill(depth)),
        redraw: (viewProj) => {
          asked.push([...viewProj]);
          return Promise.resolve(null);
        },
      });
      return asked[0];
    };
    expect(await redrawnWith(2)).not.toEqual(await redrawnWith(1));
    expect((await redrawnWith(1, 0.3)).every(Number.isFinite)).toBe(true);
  });
});
