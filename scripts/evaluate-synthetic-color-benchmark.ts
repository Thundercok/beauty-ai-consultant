import { readFile } from "node:fs/promises";
import type { SyntheticBenchmarkResult } from "../src/lib/beauty/syntheticColorBenchmark";
import {
  renderSyntheticEvaluationMarkdown,
  summarizeSyntheticBenchmark,
} from "../src/lib/beauty/syntheticColorEvaluation";

async function readInput(): Promise<string> {
  const path = process.argv[2];
  if (path) return readFile(path, "utf8");
  let input = "";
  for await (const chunk of process.stdin) input += chunk.toString();
  return input;
}

try {
  const raw = await readInput();
  if (!raw.trim()) {
    throw new Error("No benchmark JSON provided. Pass a file path or pipe JSON on stdin.");
  }
  const benchmark = JSON.parse(raw) as SyntheticBenchmarkResult;
  const report = summarizeSyntheticBenchmark(benchmark);
  process.stdout.write(renderSyntheticEvaluationMarkdown(report));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Synthetic benchmark evaluation failed: ${message}\n`);
  process.exitCode = 1;
}
