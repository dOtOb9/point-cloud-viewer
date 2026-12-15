import { describe, expect, it } from "vitest";
import { parseNotNegative, parsePositive, parseWholeAtLeast, roundedText } from "./number-input";

describe("roundedText", () => {
  it("keeps 3 decimals unless told otherwise, without trailing zeros", () => {
    expect(roundedText(1.23456)).toBe("1.235");
    expect(roundedText(1.23456, 2)).toBe("1.23");
    expect(roundedText(5)).toBe("5");
    expect(roundedText(-0.5)).toBe("-0.5");
  });
});

describe("number parsers", () => {
  it("all reject empty, blank, non-numeric and infinite text", () => {
    for (const text of ["", "  ", "abc", "1m", "Infinity"]) {
      expect(parsePositive(text)).toBeNull();
      expect(parseNotNegative(text)).toBeNull();
      expect(parseWholeAtLeast(text, 1)).toBeNull();
    }
  });

  it("parsePositive rejects 0, parseNotNegative accepts it", () => {
    expect(parsePositive("0")).toBeNull();
    expect(parsePositive("-1")).toBeNull();
    expect(parsePositive(" 0.25 ")).toBe(0.25);
    expect(parseNotNegative("0")).toBe(0);
    expect(parseNotNegative("-0.1")).toBeNull();
  });

  it("parseWholeAtLeast rejects fractions and values below the minimum", () => {
    expect(parseWholeAtLeast("3", 1)).toBe(3);
    expect(parseWholeAtLeast("1.5", 1)).toBeNull();
    expect(parseWholeAtLeast("0", 1)).toBeNull();
  });
});
