import type {
  SyntheticBenchmarkResult,
  SyntheticStressCondition,
  SyntheticWhiteBalanceMethod,
} from "./syntheticColorBenchmark";

const METHODS: SyntheticWhiteBalanceMethod[] = [
  "uncorrected",
  "oracle",
  "shades_of_gray",
  "grey_edge",
];
const CONDITIONS: SyntheticStressCondition[] = [
  "clean",
  "underexposed",
  "overexposed",
  "noisy",
  "highlight_clipped",
];

export interface SyntheticEvaluationMetric {
  method: SyntheticWhiteBalanceMethod;
  condition: SyntheticStressCondition | "all";
  samples: number;
  meanDeltaE00: number;
  medianDeltaE00: number;
  p90DeltaE00: number;
  wins: number | null;
  ties: number | null;
  worse: number | null;
  winRate: number | null;
}

export interface SyntheticEvaluationReport {
  benchmark: SyntheticBenchmarkResult["benchmark"];
  version: number;
  seed: number;
  inputRows: number;
  overall: SyntheticEvaluationMetric[];
  byCondition: SyntheticEvaluationMetric[];
}

function percentileNearestRank(values: number[], percentile: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)];
}

function metric(
  method: SyntheticWhiteBalanceMethod,
  condition: SyntheticStressCondition | "all",
  rows: Array<{ deltaE00: number; wins?: number; ties?: number; worse?: number }>
): SyntheticEvaluationMetric {
  const values = rows.map((row) => row.deltaE00);
  const wins = rows[0]?.wins;
  return {
    method,
    condition,
    samples: values.length,
    meanDeltaE00: values.reduce((sum, value) => sum + value, 0) / values.length,
    medianDeltaE00: percentileNearestRank(values, 0.5),
    p90DeltaE00: percentileNearestRank(values, 0.9),
    wins: wins === undefined ? null : wins,
    ties: rows[0]?.ties ?? null,
    worse: rows[0]?.worse ?? null,
    winRate: wins === undefined ? null : wins / values.length,
  };
}

/**
 * Aggregate each method against the uncorrected row with the same CCT and stress condition.
 * Percentiles use the nearest-rank definition; win/loss comparisons are strict.
 */
export function summarizeSyntheticBenchmark(
  input: SyntheticBenchmarkResult
): SyntheticEvaluationReport {
  if (!input || !Array.isArray(input.rows) || input.rows.length === 0) {
    throw new Error("Benchmark input must contain a non-empty rows array");
  }

  const baselineByCase = new Map<string, number>();
  const seen = new Set<string>();
  for (const row of input.rows) {
    if (!Number.isFinite(row.cctKelvin) || !Number.isFinite(row.deltaE00) || row.deltaE00 < 0) {
      throw new Error("Benchmark rows must contain finite CCT and non-negative finite ΔE00 values");
    }
    if (!METHODS.includes(row.method) || !CONDITIONS.includes(row.condition)) {
      throw new Error("Benchmark row contains an unsupported method or stress condition");
    }
    const key = `${row.cctKelvin}|${row.condition}|${row.method}`;
    if (seen.has(key)) throw new Error(`Duplicate benchmark row: ${key}`);
    seen.add(key);
    if (row.method === "uncorrected") {
      baselineByCase.set(`${row.cctKelvin}|${row.condition}`, row.deltaE00);
    }
  }

  for (const row of input.rows) {
    if (!baselineByCase.has(`${row.cctKelvin}|${row.condition}`)) {
      throw new Error(`Missing uncorrected baseline for ${row.cctKelvin}K / ${row.condition}`);
    }
  }

  const buildMetric = (
    method: SyntheticWhiteBalanceMethod,
    condition: SyntheticStressCondition | "all"
  ): SyntheticEvaluationMetric => {
    const selected = input.rows.filter((row) =>
      row.method === method && (condition === "all" || row.condition === condition)
    );
    if (selected.length === 0) {
      throw new Error(`No benchmark rows for ${method} / ${condition}`);
    }
    if (method === "uncorrected") return metric(method, condition, selected);

    const comparisons = selected.map((row) => {
      const baseline = baselineByCase.get(`${row.cctKelvin}|${row.condition}`)!;
      return {
        deltaE00: row.deltaE00,
        wins: row.deltaE00 < baseline ? 1 : 0,
        ties: row.deltaE00 === baseline ? 1 : 0,
        worse: row.deltaE00 > baseline ? 1 : 0,
      };
    });
    const wins = comparisons.reduce((sum, row) => sum + row.wins, 0);
    const ties = comparisons.reduce((sum, row) => sum + row.ties, 0);
    const worse = comparisons.reduce((sum, row) => sum + row.worse, 0);
    return {
      ...metric(method, condition, comparisons),
      wins,
      ties,
      worse,
      winRate: wins / comparisons.length,
    };
  };

  return {
    benchmark: input.benchmark,
    version: input.version,
    seed: input.seed,
    inputRows: input.rows.length,
    overall: METHODS.map((method) => buildMetric(method, "all")),
    byCondition: CONDITIONS.filter((condition) => input.rows.some((row) => row.condition === condition)).flatMap((condition) =>
      METHODS.map((method) => buildMetric(method, condition))
    ),
  };
}

function format(value: number | null, digits = 3): string {
  return value === null ? "—" : value.toFixed(digits);
}

function formatRate(value: number | null): string {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}

function tableRows(rows: SyntheticEvaluationMetric[]): string {
  return rows.map((row) =>
    `| ${row.method} | ${row.condition} | ${row.samples} | ${format(row.meanDeltaE00)} | ${format(row.medianDeltaE00)} | ${format(row.p90DeltaE00)} | ${formatRate(row.winRate)} | ${row.worse ?? "—"} |`
  ).join("\n");
}

export function renderSyntheticEvaluationMarkdown(
  report: SyntheticEvaluationReport
): string {
  const header = [
    "| Method | Condition | N | Mean ΔE00 | Median ΔE00 | P90 ΔE00 | Win rate vs baseline | Worse cases |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
  ].join("\n");
  const overall = tableRows(report.overall);
  const byCondition = tableRows(report.byCondition);
  return `# Synthetic Color Benchmark Evaluation

- Benchmark: ${report.benchmark} v${report.version}
- Seed: ${report.seed}
- Input rows: ${report.inputRows}
- Baseline: uncorrected result at the same CCT and stress condition
- Percentiles: nearest-rank (P90 is the sorted value at rank ceil(0.9 × N))
- Win rate: strict fraction of cases with lower ΔE00 than the uncorrected baseline; ties are not wins

## Overall

${header}
${overall}

## By stress condition

${header}
${byCondition}

## Interpretation

- Lower ΔE00 is better.
- "Worse cases" counts cases where a method produced a higher ΔE00 than the matching uncorrected baseline.
- Oracle is a diagnostic upper bound using the known simulated illuminant, not a deployable method.
- These statistics describe only this synthetic benchmark. They do not establish real-world skin-tone accuracy, camera robustness, or cosmetic suitability.
`;
}
