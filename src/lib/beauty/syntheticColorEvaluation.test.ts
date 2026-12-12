import assert from "node:assert/strict";
import testFn from "node:test";
import type { SyntheticBenchmarkResult } from "./syntheticColorBenchmark";
import {
  renderSyntheticEvaluationMarkdown,
  summarizeSyntheticBenchmark,
} from "./syntheticColorEvaluation";

function fixture(): SyntheticBenchmarkResult {
  const rows: SyntheticBenchmarkResult["rows"] = [];
  const cases = [
    { cctKelvin: 3000, condition: "clean" as const, baseline: 10, oracle: 1, sog: 8, grey: 12 },
    { cctKelvin: 6504, condition: "clean" as const, baseline: 4, oracle: 1, sog: 4, grey: 3 },
    { cctKelvin: 3000, condition: "noisy" as const, baseline: 6, oracle: 2, sog: 7, grey: 5 },
  ];
  for (const item of cases) {
    rows.push(
      { cctKelvin: item.cctKelvin, condition: item.condition, method: "uncorrected", deltaE00: item.baseline, recoveredLab: [50, 0, 0] },
      { cctKelvin: item.cctKelvin, condition: item.condition, method: "oracle", deltaE00: item.oracle, recoveredLab: [50, 0, 0] },
      { cctKelvin: item.cctKelvin, condition: item.condition, method: "shades_of_gray", deltaE00: item.sog, recoveredLab: [50, 0, 0] },
      { cctKelvin: item.cctKelvin, condition: item.condition, method: "grey_edge", deltaE00: item.grey, recoveredLab: [50, 0, 0] },
    );
  }
  return {
    benchmark: "synthetic-illuminant-recovery",
    version: 2,
    seed: 42,
    dimensions: { width: 128, height: 128 },
    scope: "synthetic-algorithm-regression-only",
    rows,
  };
}

testFn("evaluation computes nearest-rank statistics and paired wins/ties/worse cases", () => {
  const report = summarizeSyntheticBenchmark(fixture());
  const sog = report.overall.find((row) => row.method === "shades_of_gray")!;
  assert.equal(sog.samples, 3);
  assert.equal(sog.meanDeltaE00, 19 / 3);
  assert.equal(sog.medianDeltaE00, 7);
  assert.equal(sog.p90DeltaE00, 8);
  assert.equal(sog.wins, 1);
  assert.equal(sog.ties, 1);
  assert.equal(sog.worse, 1);
  assert.equal(sog.winRate, 1 / 3);

  const grey = report.overall.find((row) => row.method === "grey_edge")!;
  assert.equal(grey.wins, 2);
  assert.equal(grey.worse, 1);
});

testFn("evaluation renders overall and per-condition Markdown tables", () => {
  const markdown = renderSyntheticEvaluationMarkdown(summarizeSyntheticBenchmark(fixture()));
  assert.match(markdown, /## Overall/);
  assert.match(markdown, /## By stress condition/);
  assert.match(markdown, /Win rate vs baseline/);
  assert.match(markdown, /real-world skin-tone accuracy/);
});

testFn("evaluation rejects duplicate rows and missing paired baselines", () => {
  const duplicate = fixture();
  duplicate.rows.push({ ...duplicate.rows[0] });
  assert.throws(() => summarizeSyntheticBenchmark(duplicate), /Duplicate benchmark row/);

  const missing = fixture();
  missing.rows = missing.rows.filter((row) =>
    !(row.cctKelvin === 3000 && row.condition === "clean" && row.method === "uncorrected")
  );
  assert.throws(() => summarizeSyntheticBenchmark(missing), /Missing uncorrected baseline/);
});
