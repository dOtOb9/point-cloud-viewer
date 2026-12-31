import { NODE_POINT_STRIDE, type ParsedNode } from "../datasource/api/node-format";

export type ClassSet = bigint;

export const NO_CLASSES: ClassSet = 0n;
export const CLASS_CODE_COUNT = 256;
export const CLASS_SET_WORDS = CLASS_CODE_COUNT / 32;
export const ALL_CLASSES: ClassSet = (1n << BigInt(CLASS_CODE_COUNT)) - 1n;

const CLASSIFICATION_BYTE = 18;
const NEVER_CLASSIFIED_OR_UNCLASSIFIED: ClassSet = 0b11n;

export function classSetOf(node: ParsedNode): ClassSet {
  const present = new Uint8Array(CLASS_CODE_COUNT);
  for (let at = CLASSIFICATION_BYTE; at < node.pointsBytes.byteLength; at += NODE_POINT_STRIDE) present[node.pointsBytes[at]] = 1;
  return present.reduceRight<ClassSet>((set, isPresent) => (set << 1n) | BigInt(isPresent), NO_CLASSES);
}

export function hasClass(set: ClassSet, code: number): boolean {
  return ((set >> BigInt(code)) & 1n) === 1n;
}

export function withClass(set: ClassSet, code: number, present: boolean): ClassSet {
  const bit = 1n << BigInt(code);
  return present ? set | bit : set & ~bit;
}

export function classesIn(set: ClassSet): number[] {
  const codes: number[] = [];
  for (let code = 0; code < CLASS_CODE_COUNT; code++) if (hasClass(set, code)) codes.push(code);
  return codes;
}

export function listableClasses(found: ClassSet): number[] {
  const codes = classesIn(found);
  const onlyUnclassified = (found & ~NEVER_CLASSIFIED_OR_UNCLASSIFIED) === NO_CLASSES;
  return codes.length < 2 || onlyUnclassified ? [] : codes;
}

export function classSetWords(set: ClassSet): Uint32Array {
  return Uint32Array.from({ length: CLASS_SET_WORDS }, (_, word) => Number(BigInt.asUintN(32, set >> BigInt(word * 32))));
}
