import type { ConversionOutcome } from "../api/conversion-dto";
import * as opfs from "./opfs";

type InsufficientSpaceWeb = Extract<ConversionOutcome, { kind: "insufficientSpaceWeb" }>;

export async function checkInsufficientSpace(
  files: File[],
  pointCountEstimator: (file: File) => Promise<number | null>,
): Promise<InsufficientSpaceWeb | null> {
  await opfs.ensurePersistentStorage(navigator.storage);

  const pointCounts = await Promise.all(files.map(pointCountEstimator));
  const allKnown = pointCounts.every((c): c is number => c !== null);
  const requiredBytes = allKnown
    ? opfs.requiredBytesForPointCount(pointCounts.reduce((sum, c) => sum + c, 0))
    : opfs.requiredScratchBytes(files.reduce((sum, f) => sum + f.size, 0));
  const estimate = await opfs.estimateQuota();
  if (opfs.hasEnoughQuota(estimate, requiredBytes)) return null;

  const breakdown = await opfs.getOpfsUsageBreakdown();
  const persisted = await opfs.isPersisted();
  return {
    kind: "insufficientSpaceWeb",
    requiredBytes,
    quotaBytes: estimate.quota,
    usageBytes: estimate.usage,
    persisted,
    reclaimableBytes: breakdown.cachedConversionsTotalBytes + breakdown.staleScratchTotalBytes,
  };
}
