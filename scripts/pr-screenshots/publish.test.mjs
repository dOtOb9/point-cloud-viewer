import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { SECTION_START } from "./description.mjs";
import { publish, pullRequestApi, settingsFrom } from "./publish.mjs";

const HEAD = "a".repeat(40);
const COMMIT = "c".repeat(40);
const picture = {
  parts: [{ path: "src/ui/status/Notice.tsx", stories: [{ name: "失敗", light: "n-light.png", dark: "n-dark.png" }] }],
  withoutStory: [],
};
const nothing = { parts: [], withoutStory: [] };

function fakePullRequest(body, headSha = HEAD) {
  const state = { body, headSha };
  return { state, read: async () => ({ ...state }), saveBody: vi.fn(async (next) => void (state.body = next)) };
}

function run(manifest, pullRequest, push = vi.fn(async () => COMMIT)) {
  return publish({ manifest, repository: "owner/repo", number: "7", headSha: HEAD, pullRequest, push });
}

describe("publishing the screenshots", () => {
  it("pushes the images and points the description at that commit", async () => {
    const pullRequest = fakePullRequest("説明");
    const push = vi.fn(async () => COMMIT);
    await run(picture, pullRequest, push);
    expect(push).toHaveBeenCalledWith({ images: ["n-light.png", "n-dark.png"], directory: "pr-7", message: `PR #7 ${HEAD}` });
    expect(pullRequest.state.body).toContain(`https://raw.githubusercontent.com/owner/repo/${COMMIT}/pr-7/n-light.png`);
  });

  it("keeps what a person wrote while the images were being pushed", async () => {
    const pullRequest = fakePullRequest("前の説明");
    await run(picture, pullRequest, async () => {
      pullRequest.state.body = "人が直した説明";
      return COMMIT;
    });
    expect(pullRequest.state.body.startsWith("人が直した説明\n\n")).toBe(true);
  });

  it("does not touch the description or the branch when there is nothing to show", async () => {
    const pullRequest = fakePullRequest("説明");
    const push = vi.fn();
    await run(nothing, pullRequest, push);
    expect(push).not.toHaveBeenCalled();
    expect(pullRequest.saveBody).not.toHaveBeenCalled();
  });

  it("removes the old section when there is nothing to show any more", async () => {
    const pullRequest = fakePullRequest("説明");
    await run(picture, pullRequest);
    expect(pullRequest.state.body).toContain(SECTION_START);
    await run(nothing, pullRequest);
    expect(pullRequest.state.body).toBe("説明");
  });

  it("writes nothing for an old commit", async () => {
    const pullRequest = fakePullRequest("説明", "b".repeat(40));
    const push = vi.fn();
    await run(picture, pullRequest, push);
    expect(push).not.toHaveBeenCalled();
    expect(pullRequest.saveBody).not.toHaveBeenCalled();
  });

  it("does not write the description when a newer commit arrives during the push of the images", async () => {
    const pullRequest = fakePullRequest("説明");
    await run(picture, pullRequest, async () => {
      pullRequest.state.headSha = "b".repeat(40);
      return COMMIT;
    });
    expect(pullRequest.saveBody).not.toHaveBeenCalled();
  });
});

describe("the GitHub API of the pull request", () => {
  const apiWith = (fetch) => pullRequestApi({ repository: "owner/repo", number: "7", token: "t", fetch });

  it("reads an empty description as an empty text", async () => {
    const fetch = vi.fn(async () => Response.json({ body: null, head: { sha: HEAD } }));
    expect(await apiWith(fetch).read()).toEqual({ body: "", headSha: HEAD });
  });

  it("sends only the description when saving", async () => {
    const fetch = vi.fn(async () => Response.json({}));
    await apiWith(fetch).saveBody("新しい\r\n説明");
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/owner/repo/pulls/7");
    expect(options.method).toBe("PATCH");
    expect(JSON.parse(options.body)).toEqual({ body: "新しい\r\n説明" });
  });

  it("fails with the answer of GitHub", async () => {
    const fetch = async () => new Response("no permission", { status: 403 });
    await expect(apiWith(fetch).read()).rejects.toThrow("403: no permission");
  });
});

describe("the settings of the job", () => {
  const good = { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "owner/repo.js", PR_NUMBER: "7", HEAD_SHA: HEAD };

  it("are read from the environment", () => {
    expect(settingsFrom(good)).toEqual({ token: "t", repository: "owner/repo.js", number: "7", headSha: HEAD });
  });

  it.each([
    ["GITHUB_TOKEN", undefined],
    ["GITHUB_REPOSITORY", "owner/repo/pulls"],
    ["PR_NUMBER", "../7"],
    ["HEAD_SHA", "main"],
  ])("are refused when %s is %s", (name, value) => {
    expect(() => settingsFrom({ ...good, [name]: value })).toThrow(name);
  });
});

describe("the publish command", () => {
  const run = (...args) =>
    spawnSync(process.execPath, [fileURLToPath(new URL("./publish.mjs", import.meta.url)), ...args], { encoding: "utf8", env: { PATH: process.env.PATH } });

  it("ends with a failure when the folder or a setting is missing", () => {
    const withoutFolder = run();
    expect(withoutFolder.status).toBe(1);
    expect(withoutFolder.stderr).toMatch(/^usage:/);
    const withoutSettings = run("received-screenshots");
    expect(withoutSettings.status).toBe(1);
    expect(withoutSettings.stderr).toContain("GITHUB_TOKEN is missing");
  });
});
