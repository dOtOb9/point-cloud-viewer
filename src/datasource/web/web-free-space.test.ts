import { beforeEach, expect, it, vi } from "vitest";
import * as opfs from "./opfs";
import { checkInsufficientSpace } from "./web-free-space";

vi.mock("./opfs", () => ({
  ensurePersistentStorage: vi.fn(async () => {}),
  requiredBytesForPointCount: (points: number) => points * 10,
  requiredScratchBytes: (bytes: number) => bytes * 1000,
  estimateQuota: vi.fn(async () => ({ quota: 0, usage: 7 })),
  hasEnoughQuota: (estimate: { quota: number }, requiredBytes: number) => estimate.quota >= requiredBytes,
  getOpfsUsageBreakdown: async () => ({ cachedConversionsTotalBytes: 3, staleScratchTotalBytes: 4 }),
  isPersisted: async () => true,
}));

const THREE_BYTES = new File(["abc"], "a.las");
const TWO_BYTES = new File(["de"], "b.las");

beforeEach(() => {
  vi.stubGlobal("navigator", { storage: {} });
});

it("adds up the points of all files when every count is known", async () => {
  const pointsOf = async (file: File) => (file === THREE_BYTES ? 5 : 6);
  expect(await checkInsufficientSpace([THREE_BYTES, TWO_BYTES], pointsOf)).toEqual({
    kind: "insufficientSpaceWeb",
    requiredBytes: 110,
    quotaBytes: 0,
    usageBytes: 7,
    persisted: true,
    reclaimableBytes: 7,
  });
});

it("falls back to the file sizes when one count is unknown", async () => {
  const pointsOf = async (file: File) => (file === THREE_BYTES ? 5 : null);
  expect(await checkInsufficientSpace([THREE_BYTES, TWO_BYTES], pointsOf)).toMatchObject({ requiredBytes: 5000 });
});

it("returns null when the space is enough", async () => {
  vi.mocked(opfs.estimateQuota).mockResolvedValueOnce({ quota: 50, usage: 0 } as never);
  expect(await checkInsufficientSpace([THREE_BYTES], async () => 5)).toBeNull();
});
