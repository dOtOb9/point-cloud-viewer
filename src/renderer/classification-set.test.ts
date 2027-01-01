import { describe, expect, it } from "vitest";
import { NODE_POINT_STRIDE, type ParsedNode } from "../datasource/api/node-format";
import { classesIn, classSetOf, classSetWords, hasClass, listableClasses, NO_CLASSES, withClass, type ClassSet } from "./classification-set";

function nodeOfClasses(classes: readonly number[]): ParsedNode {
  const bytes = new Uint8Array(classes.length * NODE_POINT_STRIDE);
  classes.forEach((code, point) => {
    const at = point * NODE_POINT_STRIDE;
    bytes.fill(0xff, at, at + NODE_POINT_STRIDE);
    bytes[at + 18] = code;
  });
  return { pointCount: classes.length, origin: [0, 0, 0], flags: 0, hasColor: false, pointsBytes: bytes };
}

function setOf(...codes: number[]): ClassSet {
  return codes.reduce((set, code) => withClass(set, code, true), NO_CLASSES);
}

describe("class set", () => {
  it("collects only the classification byte of every point of a node", () => {
    expect(classesIn(classSetOf(nodeOfClasses([6, 2, 2, 255, 0])))).toEqual([0, 2, 6, 255]);
    expect(classSetOf(nodeOfClasses([]))).toBe(NO_CLASSES);
  });

  it("adds and removes one class without touching the others", () => {
    const set = setOf(2, 6);
    expect(classesIn(withClass(set, 2, false))).toEqual([6]);
    expect(withClass(set, 9, false)).toBe(set);
    expect(hasClass(set, 6)).toBe(true);
    expect(hasClass(set, 5)).toBe(false);
  });

  it.each([
    ["nothing", [], []],
    ["one class", [6], []],
    ["never classified and unclassified", [0, 1], []],
    ["ground and unclassified", [1, 2], [1, 2]],
    ["ground and building", [2, 6], [2, 6]],
    ["unclassified and a user class", [1, 200], [1, 200]],
  ])("lists the classes of %s as %j -> %j", (_name, found, listed) => {
    expect(listableClasses(setOf(...found))).toEqual(listed);
  });

  it("puts class c in bit c % 32 of word c / 32, the way points.wgsl reads it", () => {
    const words = classSetWords(setOf(0, 31, 32, 127, 128, 255));
    expect([...words]).toEqual([0x80000001, 0x00000001, 0, 0x80000000, 0x00000001, 0, 0, 0x80000000]);
  });
});
