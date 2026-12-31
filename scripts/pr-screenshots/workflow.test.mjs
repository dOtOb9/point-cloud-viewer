import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(new URL("../../.github/workflows/pr-screenshots.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const [beforeJobs, jobs] = workflow.split("\njobs:\n");
const [captureJob, publishJob] = jobs.split("\n  publish:\n");

function permissionsOf(job) {
  return job.match(/\n {4}permissions:\n((?: {6}.+\n)+)/)[1].trim().split(/\n\s*/);
}

describe("the workflow that puts screenshots in pull requests", () => {
  it("takes the pictures with read access only", () => {
    expect(permissionsOf(captureJob)).toEqual(["contents: read"]);
    expect(captureJob).not.toContain("github.token");
    expect(captureJob).not.toContain("secrets.");
  });

  it("installs no package in the job that can write, and skips that job for forks", () => {
    expect(permissionsOf(publishJob)).toEqual(["contents: write", "pull-requests: write"]);
    expect(publishJob).not.toMatch(/\bnp[mx]\b/);
    expect(publishJob).toContain("if: github.event.pull_request.head.repo.full_name == github.repository");
  });

  it("does not run the code of forks with write access, and replaces the older run of the same pull request", () => {
    expect(beforeJobs).toMatch(/\non:\n {2}pull_request:\n/);
    expect(beforeJobs).toContain("group: pr-screenshots-${{ github.event.pull_request.number }}\n  cancel-in-progress: true");
  });

  it("puts no expression inside a shell command", () => {
    const commands = workflow.split("\n").filter((line) => /^\s*(- )?run:/.test(line));
    expect(commands.length).toBeGreaterThan(0);
    expect(commands.filter((line) => line.includes("${{") || line.trimEnd().endsWith("|"))).toEqual([]);
  });
});
