import { describe, expect, it } from "vitest";
import { NODE_POINT_STRIDE } from "../datasource/node-format";
import { buildPointQuadIndices, CORNERS_PER_POINT, pointBlocksOf, POINTS_PER_BLOCK } from "./point-quads";
import pointsWgsl from "./shaders/points.wgsl?raw";

function cornersDrawnPerPoint(pointCount: number): Map<number, number[]> {
  const indices = buildPointQuadIndices();
  const drawn = new Map<number, number[]>();
  for (const { indexCount, baseVertex } of pointBlocksOf(pointCount)) {
    for (let i = 0; i < indexCount; i++) {
      const vertex = baseVertex + indices[i];
      const point = Math.floor(vertex / CORNERS_PER_POINT);
      const corners = drawn.get(point) ?? [];
      corners.push(vertex % CORNERS_PER_POINT);
      drawn.set(point, corners);
    }
  }
  return drawn;
}

describe("point quads", () => {
  it.each([0, 1, POINTS_PER_BLOCK - 1, POINTS_PER_BLOCK, POINTS_PER_BLOCK + 1, 2 * POINTS_PER_BLOCK + 7])(
    "draws each of %i points once as two triangles that cover the square",
    (pointCount) => {
      const drawn = cornersDrawnPerPoint(pointCount);
      expect(drawn.size).toBe(pointCount);
      const wrong = [...drawn].filter(([point, corners]) => point >= pointCount || corners.join() !== "0,1,3,0,3,2");
      expect(wrong).toEqual([]);
    },
  );

  it("points.wgsl reads as many words per point as the node format holds", () => {
    const words = Number(pointsWgsl.match(/const WORDS_PER_POINT = (\d+)u;/)?.[1]);
    expect(words * 4).toBe(NODE_POINT_STRIDE);
  });

  it("points.wgsl splits a vertex index into the point and one of its corners", () => {
    expect(pointsWgsl).toContain(`const CORNERS_PER_POINT = ${CORNERS_PER_POINT}u;`);
  });
});
