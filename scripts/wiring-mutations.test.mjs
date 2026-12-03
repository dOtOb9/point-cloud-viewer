// @vitest-environment node
import { describe, expect, it } from "vitest";
import { addedLineNumbers, mutationsOfFile, mutationsOfLine } from "./wiring-mutations.mjs";

describe("wiring-mutations", () => {
  it("finds the lines a unified diff adds, by their number in the new file", () => {
    const diff = ["--- a/x.ts", "+++ b/x.ts", "@@ -3,0 +4,2 @@", "+a();", "+b();", "@@ -10 +12 @@", "-old();", "+c();"].join("\n");

    expect(addedLineNumbers(diff)).toEqual([4, 5, 12]);
  });

  it("replaces a call that wraps its first argument (PF-1a audit R1 F-1: stillCached(this.lastDrawn, this.cache))", () => {
    const line = "    const fine = await this.gpu.renderDepthWindow(refineVP, refineSize, stillCached(this.lastDrawn, this.cache), options);";

    const texts = mutationsOfLine(line).map((m) => m.text);

    expect(texts).toContain("    const fine = await this.gpu.renderDepthWindow(refineVP, refineSize, this.lastDrawn, options);");
  });

  it("deletes a statement that calls into a new module", () => {
    const mutations = mutationsOfLine("    replaceLayerNodes(layer, hierarchy, replacements, this.cache, this.loader);");

    expect(mutations.map((m) => m.kind)).toContain("delete the statement");
  });

  it("deletes a guard that returns early", () => {
    const line = "    if (!storeLoadedNode(layer, parsed.nodeKey, this.cache, () => this.gpu.createCachedNode(key, node, colorBuffer))) return;";

    expect(mutationsOfLine(line).map((m) => m.kind)).toContain("delete the statement");
  });

  it.each([
    'import { stillCached } from "./layer-nodes";',
    'export type { LayerStats, RenderStats } from "./render-stats";',
    "  positionKey?: string;",
    "  readonly cancelled: string[] = [];",
    "  getLayerStats(layerId: string): LayerStats | null {",
    "interface Layer extends LayerNodes {",
    "  peek(key: string): CachedNode | undefined;",
    "  cancel(key: string): void;",
    "export function stillCached(nodes: readonly CachedNode[], cache: Pick<ReplacementCache, \"peek\">): CachedNode[] {",
    "",
  ])("does not mutate the declaration %s", (line) => {
    expect(mutationsOfLine(line)).toEqual([]);
  });

  it("does not delete a variable declaration or a return, which would only break the build", () => {
    expect(mutationsOfLine("    const layer = this.layers.get(layerId);").map((m) => m.kind)).not.toContain("delete the statement");
    expect(mutationsOfLine("    return layer ? layerStatsOf(layer.keyPrefix, this.lastDrawn, this.loader) : null;").map((m) => m.kind)).toEqual([
      "replace layerStatsOf(…) with its first argument",
    ]);
  });

  it("does not treat if or for as a call", () => {
    expect(mutationsOfLine("    for (const key of keys) count(key, 1);").map((m) => m.kind)).toEqual([
      "delete the statement",
      "replace count(…) with its first argument",
    ]);
  });

  it("mutates only the added lines of a file and keeps its line endings", () => {
    const text = "a();\r\nb();\r\nc();\r\n";

    const mutations = mutationsOfFile(text, [2]);

    expect(mutations).toHaveLength(1);
    expect(mutations[0].line).toBe(2);
    expect(mutations[0].mutatedText).toBe("a();\r\n\r\nc();\r\n");
  });
});
