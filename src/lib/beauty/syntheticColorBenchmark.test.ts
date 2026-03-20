import assert from "node:assert/strict";
import testFn from "node:test";
import { runSyntheticColorBenchmark } from "./syntheticColorBenchmark";

testFn("synthetic color benchmark is deterministic and reports every method", () => {
  const first = runSyntheticColorBenchmark([3000, 6504], 42);
  const second = runSyntheticColorBenchmark([3000, 6504], 42);

  assert.deepEqual(first, second);
  assert.equal(first.scope, "synthetic-algorithm-regression-only");
  assert.equal(first.rows.length, 40);
  assert.deepEqual(
    [...new Set(first.rows.map((row) => row.method))].sort(),
    ["grey_edge", "oracle", "shades_of_gray", "uncorrected"]
  );
  assert.deepEqual(
    [...new Set(first.rows.map((row) => row.condition))].sort(),
    ["clean", "highlight_clipped", "noisy", "overexposed", "underexposed"]
  );
  for (const row of first.rows) {
    assert.ok(Number.isFinite(row.deltaE00));
    assert.ok(row.deltaE00 >= 0);
    assert.ok(row.recoveredLab.every(Number.isFinite));
  }
});

testFn("synthetic color benchmark rejects invalid CCT ranges and empty inputs", () => {
  assert.throws(() => runSyntheticColorBenchmark([], 42), /cctValues/);
  assert.throws(() => runSyntheticColorBenchmark([1000], 42), /cctValues/);
  assert.throws(() => runSyntheticColorBenchmark([6504], 1.5), /seed/);
});
