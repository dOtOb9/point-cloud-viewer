import { describe, expect, it } from "vitest";
import { hiddenClassNotes } from "./class-names";
import type { ViewerLayer } from "./layers";

const layer = (hiddenClasses: bigint, foundClasses?: bigint) => ({ id: "a", name: "地形", hiddenClasses, foundClasses }) as ViewerLayer;
const bits = (...codes: number[]) => codes.reduce((set, code) => set | (1n << BigInt(code)), 0n);
const note = (names: string) => `「地形」で隠している分類（${names}）の点も、ツールの対象に含まれます`;

describe("hiddenClassNotes", () => {
  it("names the hidden classes", () => {
    expect(hiddenClassNotes([layer(bits(2, 5, 6))], ["a"])).toEqual([note("2 地表、5 高植生、6 建物")]);
  });

  it("says nothing for a layer that hides no found class, or for an unknown layer", () => {
    expect(hiddenClassNotes([layer(bits(6), bits(2))], ["a", "b"])).toEqual([]);
  });
});
