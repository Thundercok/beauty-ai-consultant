import { runSyntheticColorBenchmark } from "../src/lib/beauty/syntheticColorBenchmark";

const result = runSyntheticColorBenchmark();
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
