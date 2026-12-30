import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

describe("Tailwind class detection", () => {
  it("is limited to src, so that class names written in documents do not reach the app", () => {
    expect(read("../src/index.css")).toContain('@import "tailwindcss" source("./");');
  });

  it("can skip index.html, which is outside src, because it names no class", () => {
    expect(read("../index.html")).not.toMatch(/\sclass=/);
  });
});
