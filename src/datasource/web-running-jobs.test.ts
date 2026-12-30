import { describe, expect, it } from "vitest";
import {
  createRunningJobs,
  failAllJobs,
  receiveJobAnswer,
  releaseJob,
  startConversionJob,
  startRasterExportJob,
  startSectionLineJob,
  startToolJob,
  type RunningJobs,
} from "./web-running-jobs";

const START_JOB = {
  conversion: (jobs: RunningJobs, id: number) => startConversionJob(jobs, id, () => {}),
  tool: (jobs: RunningJobs, id: number) => startToolJob(jobs, id),
  sectionLine: (jobs: RunningJobs, id: number) => startSectionLineJob(jobs, id),
  rasterExport: (jobs: RunningJobs, id: number) => startRasterExportJob(jobs, id),
};

const JOBS_THAT_REJECT = ["tool", "sectionLine", "rasterExport"] as const;

describe("the active job", () => {
  it.each(["conversion", "tool", "sectionLine", "rasterExport"] as const)("is the %s that was started", (kind) => {
    const jobs = createRunningJobs();

    void START_JOB[kind](jobs, 5);

    expect(jobs.activeId).toBe(5);
  });

  it("is cleared only by releasing that job", () => {
    const jobs = createRunningJobs();
    void startToolJob(jobs, 5);

    releaseJob(jobs, 4);
    expect(jobs.activeId).toBe(5);

    releaseJob(jobs, 5);
    expect(jobs.activeId).toBeNull();
  });
});

describe("a failure answer", () => {
  it.each(JOBS_THAT_REJECT)("rejects the waiting %s with the message", async (kind) => {
    const jobs = createRunningJobs();
    const waiting = START_JOB[kind](jobs, 5);

    receiveJobAnswer(jobs, { type: "error", id: 5, ok: false, message: "boom" });

    await expect(waiting).rejects.toThrow("boom");
  });

  it("ends the waiting conversion as failed", async () => {
    const jobs = createRunningJobs();
    const waiting = START_JOB.conversion(jobs, 5);

    receiveJobAnswer(jobs, { type: "error", id: 5, ok: false, message: "boom" });

    expect(await waiting).toEqual({ kind: "failed", message: "boom", cancelled: false });
  });
});

describe("failAllJobs", () => {
  it.each(JOBS_THAT_REJECT)("rejects the waiting %s and leaves no active job", async (kind) => {
    const jobs = createRunningJobs();
    const waiting = START_JOB[kind](jobs, 5);

    failAllJobs(jobs, "the Worker crashed");

    await expect(waiting).rejects.toThrow("the Worker crashed");
    expect(jobs.activeId).toBeNull();
  });

  it("ends the waiting conversion as failed and leaves no active job", async () => {
    const jobs = createRunningJobs();
    const waiting = START_JOB.conversion(jobs, 5);

    failAllJobs(jobs, "the Worker crashed");

    expect(await waiting).toEqual({ kind: "failed", message: "the Worker crashed", cancelled: false });
    expect(jobs.activeId).toBeNull();
  });
});
