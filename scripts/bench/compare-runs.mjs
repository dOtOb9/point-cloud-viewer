import { fileURLToPath } from "node:url";

export const MIN_RUNS = 3;

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function spreadPercent(values) {
  return ((Math.max(...values) - Math.min(...values)) / median(values)) * 100;
}

export function compareRuns(baseline, candidate, maxIncreasePercent) {
  const reasons = [];
  if (baseline.length < MIN_RUNS || candidate.length < MIN_RUNS) {
    reasons.push(`each side needs at least ${MIN_RUNS} runs (baseline ${baseline.length}, candidate ${candidate.length})`);
  }
  const baselineSpread = baseline.length > 0 ? spreadPercent(baseline) : NaN;
  const candidateSpread = candidate.length > 0 ? spreadPercent(candidate) : NaN;
  for (const [name, spread] of [["baseline", baselineSpread], ["candidate", candidateSpread]]) {
    if (!(Number(spread) <= maxIncreasePercent)) {
      reasons.push(`${name} runs spread ${Number(spread).toFixed(1)}%, more than the ${maxIncreasePercent}% being judged`);
    }
  }
  const increasePercent =
    baseline.length > 0 && candidate.length > 0 ? ((median(candidate) - median(baseline)) / median(baseline)) * 100 : NaN;
  const verdict = reasons.length > 0 ? "undecidable" : increasePercent <= maxIncreasePercent ? "within" : "exceeds";
  return { verdict, increasePercent, baselineSpread, candidateSpread, reasons };
}

function numbersOf(text) {
  return text.split(",").map((v) => Number(v.trim())).filter((v) => Number.isFinite(v));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [baseline, candidate, limit] = process.argv.slice(2);
  if (!baseline || !candidate || !limit) {
    console.error("usage: node scripts/bench/compare-runs.mjs <baseline s,s,s> <candidate s,s,s> <max increase %>");
    console.error("Prints within / exceeds only when each side has 3+ runs whose spread (max-min over median) is within the limit;");
    console.error("otherwise prints undecidable with the reasons. Copy the verdict line into the task sheet as it is.");
    process.exit(2);
  }
  const result = compareRuns(numbersOf(baseline), numbersOf(candidate), Number(limit));
  console.log(`verdict: ${result.verdict}`);
  console.log(`increase of the median: ${result.increasePercent.toFixed(1)}%`);
  console.log(`spread: baseline ${result.baselineSpread.toFixed(1)}%, candidate ${result.candidateSpread.toFixed(1)}%`);
  for (const reason of result.reasons) console.log(`undecidable because ${reason}`);
  process.exit(result.verdict === "exceeds" ? 1 : 0);
}
