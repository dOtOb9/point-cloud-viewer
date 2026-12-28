import { describe, expect, it } from "vitest";
import { lookAt, multiply, orthographicMatrix, perspective } from "./mat4";
import { centredSquare, squareAroundCloud } from "./thumbnail";

const fromAbove = multiply(orthographicMatrix(100, 2, -1000, 1000), lookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]));

describe("the part of the screen in the thumbnail", () => {
  it("is close around a cloud that is small on the screen", () => {
    const part = squareAroundCloud(fromAbove, { boundsMin: [40, -20, 0], boundsMax: [80, 20, 5] }, 800, 400);
    expect(part.side).toBeCloseTo(88, 6);
    expect(part.x + part.side / 2).toBeCloseTo(520, 6);
    expect(part.y + part.side / 2).toBeCloseTo(200, 6);
  });

  it("stays inside the screen when the cloud is larger than the screen", () => {
    const part = squareAroundCloud(fromAbove, { boundsMin: [-999, -999, 0], boundsMax: [999, 999, 5] }, 800, 400);
    expect(part).toEqual({ x: 200, y: 0, side: 400 });
  });

  it("is the middle of the screen when the camera is inside the cloud", () => {
    const inside = multiply(perspective(1, 2, 0.01, 1000), lookAt([0, 0, 1], [0, 5, 1], [0, 0, 1]));
    expect(squareAroundCloud(inside, { boundsMin: [-50, -50, 0], boundsMax: [50, 50, 5] }, 800, 400)).toEqual(centredSquare(800, 400));
  });
});
