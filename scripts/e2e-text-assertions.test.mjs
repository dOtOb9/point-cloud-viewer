// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const E2E_DIR = fileURLToPath(new URL("../e2e/", import.meta.url));

const TEXT_ASSERTION = /expect\(\s*(\w+)\s*\)\s*\.\s*(not\s*\.\s*)?(toHaveText|toContainText)\s*\(([^()]*)\)/g;
const INNER_TEXT_CAPTURE = /(?:const|let)\s+(\w+)\s*=\s*await\s+[\w.]+\s*\.\s*innerText\s*\(\s*\)/g;

function squeeze(text) {
  return text.replace(/\s+/g, " ").trim();
}

function textAssertionsOf(source) {
  return [...source.matchAll(TEXT_ASSERTION)].map((match) => ({
    locator: match[1],
    negated: match[2] !== undefined,
    matcher: match[3],
    args: squeeze(match[4]).replace(/,$/, ""),
    line: source.slice(0, match.index).split("\n").length,
  }));
}

function negativeTextAssertionsWithoutPositiveTwin(source) {
  const assertions = textAssertionsOf(source);
  const sameCheck = (a, b) => a.locator === b.locator && a.matcher === b.matcher && a.args === b.args;
  return assertions.filter((negative) => negative.negated && !assertions.some((positive) => !positive.negated && sameCheck(positive, negative)));
}

function innerTextComparedByTextContent(source) {
  const captured = new Set([...source.matchAll(INNER_TEXT_CAPTURE)].map((match) => match[1]));
  return textAssertionsOf(source).filter((assertion) => {
    const expected = assertion.args.split(",")[0].trim();
    return captured.has(expected) && !/useInnerText\s*:\s*true/.test(assertion.args);
  });
}

function e2eSpecFiles() {
  return readdirSync(E2E_DIR)
    .filter((name) => name.endsWith(".spec.ts"))
    .map((name) => ({ name, source: readFileSync(join(E2E_DIR, name), "utf8").replace(/\r\n/g, "\n") }));
}

const CM_F14_R1_FORM = `
    const statusBefore = await viewStatus.innerText();
    await topPreset.click();
    await expect(viewStatus).not.toHaveText(statusBefore);
`;

const CM_F14_R2_FORM = `
    const statusBefore = await viewStatus.innerText();
    await expect(viewStatus).toHaveText(statusBefore, { useInnerText: true });
    await expect(viewStatus).not.toContainText("上");
    await topPreset.click();
    await expect(viewStatus).not.toHaveText(statusBefore, { useInnerText: true });
    await expect(viewStatus).toContainText("上");
`;

const NO_POSITIVE_TWIN_HINT =
  "A negative text assertion needs a positive twin (same locator, matcher and arguments) that runs in the same spec, so the comparison is known to work. " +
  "To check that some text is absent where no positive twin can exist, write expect(locator.filter({ hasText: \"…\" })).toHaveCount(0) instead.";

const ABSENCE_WITHOUT_TWIN = `
    await expect(log).not.toContainText("panicked at");
`;

const ABSENCE_AS_COUNT = `
    await expect(page.getByTestId("log-line").filter({ hasText: "panicked at" })).toHaveCount(0);
`;

describe("text assertions in the e2e specs", () => {
  it("finds the spec files", () => {
    expect(e2eSpecFiles().map((file) => file.name)).toContain("web-appearance-viewpoint.spec.ts");
  });

  it.each(e2eSpecFiles().map((file) => [file.name, file.source]))(
    "%s: every negative text assertion has a positive twin with the same locator, matcher and arguments",
    (_name, source) => {
      expect(negativeTextAssertionsWithoutPositiveTwin(source), NO_POSITIVE_TWIN_HINT).toEqual([]);
    },
  );

  it.each(e2eSpecFiles().map((file) => [file.name, file.source]))(
    "%s: a value taken with innerText() is compared with useInnerText: true",
    (_name, source) => {
      expect(innerTextComparedByTextContent(source)).toEqual([]);
    },
  );

  it("rejects the CM-F14 R1 form: a not.toHaveText that never ran as a positive check, on a value taken with innerText()", () => {
    expect(negativeTextAssertionsWithoutPositiveTwin(CM_F14_R1_FORM).map((a) => a.line)).toEqual([4]);
    expect(innerTextComparedByTextContent(CM_F14_R1_FORM).map((a) => a.line)).toEqual([4]);
  });

  it("accepts the CM-F14 R2 form: each negative check has a positive twin, and innerText is compared as innerText", () => {
    expect(negativeTextAssertionsWithoutPositiveTwin(CM_F14_R2_FORM)).toEqual([]);
    expect(innerTextComparedByTextContent(CM_F14_R2_FORM)).toEqual([]);
  });

  it("rejects a check of absence written as a negative text assertion, and accepts it written as toHaveCount(0)", () => {
    expect(negativeTextAssertionsWithoutPositiveTwin(ABSENCE_WITHOUT_TWIN)).toHaveLength(1);
    expect(textAssertionsOf(ABSENCE_AS_COUNT)).toEqual([]);
    expect(NO_POSITIVE_TWIN_HINT).toContain("toHaveCount(0)");
  });

  it("rejects a positive twin whose options differ, because then the twin checks another comparison", () => {
    const source = `
      await expect(status).toHaveText(before);
      await expect(status).not.toHaveText(before, { useInnerText: true });
    `;
    expect(negativeTextAssertionsWithoutPositiveTwin(source)).toHaveLength(1);
  });

  it("reads assertions written over several lines", () => {
    const source = `
      await expect(status)
        .not.toContainText(
          "x",
        );
    `;
    expect(negativeTextAssertionsWithoutPositiveTwin(source)).toHaveLength(1);
  });
});
