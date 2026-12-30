import { describe, expect, it } from "vitest";
import { OrbitCamera } from "./orbit-camera";
import { INERTIA_MAX_SPEED_PX_PER_SEC, INERTIA_MAX_STEP_MS, INERTIA_TAU_MS, VelocityTracker } from "./animation";

function run(camera: OrbitCamera, totalMs: number, fps: number): void {
  const dt = 1000 / fps;
  const frames = Math.round(totalMs / dt);
  for (let i = 0; i < frames; i++) camera.update(dt);
}

describe("AN-2 慣性", () => {
  it("減速して、やがて止まる", () => {
    const cam = new OrbitCamera([0, 0, 0], 100);
    cam.startRotateInertia(3, 0);
    expect(cam.isAnimating()).toBe(true);
    let prevStep = Infinity;
    for (let i = 0; i < 5; i++) {
      const before = cam.yaw;
      run(cam, 100, 60);
      const step = cam.yaw - before;
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(prevStep);
      prevStep = step;
    }
    run(cam, 10_000, 60);
    expect(cam.isAnimating()).toBe(false);
    const stopped = cam.yaw;
    run(cam, 1000, 60);
    expect(cam.yaw).toBe(stopped);
  });

  it("turns no further in one long frame than in the longest allowed step", () => {
    const yawAfter = (dtMs: number) => {
      const cam = new OrbitCamera([0, 0, 0], 100);
      const before = cam.yaw;
      cam.startRotateInertia(15, 0);
      cam.update(dtMs);
      return cam.yaw - before;
    };
    expect(yawAfter(1000)).toBeCloseTo(yawAfter(INERTIA_MAX_STEP_MS), 10);
    expect(yawAfter(1000)).toBeLessThan(Math.PI / 4);
  });

  it("パンの慣性も止まる", () => {
    const cam = new OrbitCamera([0, 0, 0], 100);
    cam.startPanInertia(500, 0);
    const start = [...cam.target];
    run(cam, 10_000, 60);
    expect(cam.isAnimating()).toBe(false);
    expect(Math.hypot(cam.target[0] - start[0], cam.target[1] - start[1], cam.target[2] - start[2])).toBeGreaterThan(0);
  });

  it("新しい操作(cancelInertia)で即座に止まる", () => {
    const cam = new OrbitCamera([0, 0, 0], 100);
    cam.startRotateInertia(3, 1);
    run(cam, 50, 60);
    cam.cancelInertia();
    expect(cam.isAnimating()).toBe(false);
    const yaw = cam.yaw;
    run(cam, 500, 60);
    expect(cam.yaw).toBe(yaw);
  });

  it("30fpsと144fpsで同じ終状態になる（dt非依存）", () => {
    const a = new OrbitCamera([0, 0, 0], 100);
    const b = new OrbitCamera([0, 0, 0], 100);
    a.startRotateInertia(2, 0.3);
    b.startRotateInertia(2, 0.3);
    run(a, 500, 30);
    run(b, 500, 144);
    const expectYaw = 2 * (INERTIA_TAU_MS / 1000) * (1 - Math.exp(-500 / INERTIA_TAU_MS));
    expect(a.yaw).toBeCloseTo(expectYaw, 9);
    expect(b.yaw).toBeCloseTo(expectYaw, 9);
    expect(Math.abs(a.yaw - b.yaw)).toBeLessThan(1e-9);
    expect(Math.abs(a.pitch - b.pitch)).toBeLessThan(1e-9);
  });

  it("動きが無効なら慣性を始めない（今までどおり）", () => {
    const cam = new OrbitCamera([0, 0, 0], 100);
    cam.motionEnabled = false;
    cam.startRotateInertia(3, 0);
    cam.startPanInertia(500, 0);
    expect(cam.isAnimating()).toBe(false);
    run(cam, 500, 60);
    expect(cam.yaw).toBe(0);
  });
});

describe("AN-2 なめらかなズーム", () => {
  it("目標の距離（ホイール段数ぶんの倍率の積）へ収束して止まる", () => {
    const cam = new OrbitCamera([0, 0, 0], 100);
    cam.zoomSmooth(1.1);
    cam.zoomSmooth(1.1);
    cam.zoomSmooth(1 / 1.1);
    expect(cam.isAnimating()).toBe(true);
    expect(cam.distance).toBe(100);
    run(cam, 100, 60);
    expect(cam.distance).toBeGreaterThan(100);
    expect(cam.distance).toBeLessThan(110);
    run(cam, 3000, 60);
    expect(cam.distance).toBeCloseTo(110, 6);
    expect(cam.isAnimating()).toBe(false);
  });

  it("カーソル方向つきでも収束し、targetはその方向へ動く", () => {
    const cam = new OrbitCamera([0, 0, 0], 100);
    cam.zoomSmooth(0.5, [1, 0, 0]);
    run(cam, 3000, 60);
    expect(cam.distance).toBeCloseTo(50, 6);
    expect(cam.target[0]).toBeCloseTo(50, 6);
    expect(cam.isAnimating()).toBe(false);
  });

  it("30fpsと144fpsで同じ終状態になる", () => {
    const a = new OrbitCamera([0, 0, 0], 100);
    const b = new OrbitCamera([0, 0, 0], 100);
    a.zoomSmooth(0.7, [0, 1, 0]);
    b.zoomSmooth(0.7, [0, 1, 0]);
    run(a, 500, 30);
    run(b, 500, 144);
    expect(a.distance).toBeCloseTo(b.distance, 9);
    expect(a.target[1]).toBeCloseTo(b.target[1], 9);
    run(a, 5000, 30);
    run(b, 5000, 144);
    expect(a.distance).toBeCloseTo(70, 6);
    expect(b.distance).toBeCloseTo(70, 6);
  });

  it("動きが無効なら即座に適用する", () => {
    const cam = new OrbitCamera([0, 0, 0], 100);
    cam.motionEnabled = false;
    cam.zoomSmooth(0.5);
    expect(cam.distance).toBe(50);
    expect(cam.isAnimating()).toBe(false);
  });

  it("cancelMotionで残りを捨てる", () => {
    const cam = new OrbitCamera([0, 0, 0], 100);
    cam.zoomSmooth(0.5);
    cam.cancelMotion();
    expect(cam.isAnimating()).toBe(false);
  });
});

describe("VelocityTracker", () => {
  it("直近の位置から速度を出す", () => {
    const t = new VelocityTracker();
    t.add(0, 0, 0);
    t.add(50, 25, 0);
    t.add(100, 50, 0);
    const [vx, vy] = t.velocity(110);
    expect(vx).toBeCloseTo(500, 6);
    expect(vy).toBeCloseTo(0, 6);
  });

  it("止めてから離した(最後の動きが古い)なら速度0", () => {
    const t = new VelocityTracker();
    t.add(0, 0, 0);
    t.add(50, 25, 0);
    expect(t.velocity(500)).toEqual([0, 0]);
  });

  it("サンプルが1つ以下なら速度0", () => {
    const t = new VelocityTracker();
    expect(t.velocity(0)).toEqual([0, 0]);
    t.add(0, 1, 1);
    expect(t.velocity(1)).toEqual([0, 0]);
  });

  it("gives no speed when delayed events arrive in a burst", () => {
    const t = new VelocityTracker();
    for (let i = 0; i <= 6; i++) t.add(1000 + (5 * i) / 6, 10 * i, 0);
    expect(t.velocity(1005)).toEqual([0, 0]);
  });

  it("limits the speed and keeps the direction", () => {
    const t = new VelocityTracker();
    t.add(0, 0, 0);
    t.add(20, 300, -400);
    const [vx, vy] = t.velocity(20);
    expect(Math.hypot(vx, vy)).toBeCloseTo(INERTIA_MAX_SPEED_PX_PER_SEC, 6);
    expect(vy / vx).toBeCloseTo(-4 / 3, 6);
  });

  it("keeps the speed of an ordinary quick flick", () => {
    const t = new VelocityTracker();
    t.add(0, 0, 0);
    t.add(16, 32, 0);
    expect(t.velocity(20)[0]).toBeCloseTo(2000, 6);
  });
});
