import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  createColorTransformPrng,
  sampleDeterministicLabPerturbation,
} from "./bradfordCat";
import { canonicalizeLandmarks } from "./neuralLandmarks";
import { detectInitialFaceBox, runPortraitAnalysisPipeline } from "./portraitPipeline";
import {
  DEFAULT_PIPELINE_SEED,
  canonicalFloat,
  createSeededPrng,
  hashRgbaInput,
  normalizeSeed,
} from "./seededPrng";

function buildSyntheticPortraitRgba(width: number, height: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cx = width * 0.5;
  const cy = height * 0.45;
  const rx = width * 0.24;
  const ry = height * 0.3;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) {
        // Warm-neutral skin tone inside oval
        const shade = 1 - 0.08 * (dx * dx + dy * dy);
        rgba[idx] = Math.round(212 * shade);
        rgba[idx + 1] = Math.round(166 * shade);
        rgba[idx + 2] = Math.round(142 * shade);
        rgba[idx + 3] = 255;
      } else {
        // Neutral light gray studio backdrop with subtle texture
        const v = 200 + ((x + y) % 7);
        rgba[idx] = v;
        rgba[idx + 1] = v;
        rgba[idx + 2] = v;
        rgba[idx + 3] = 255;
      }
    }
  }
  return rgba;
}

test("createSeededPrng generates identical sequences for matching integer and string seeds", () => {
  const a = createSeededPrng(123456);
  const b = createSeededPrng(123456);
  const seqA = Array.from({ length: 32 }, () => a.next());
  const seqB = Array.from({ length: 32 }, () => b.next());

  assert.deepEqual(seqA, seqB);
  assert.equal(a.getDrawCount(), 32);
  for (const val of seqA) {
    assert.ok(val >= 0 && val < 1, `Expected [0,1), got ${val}`);
  }

  const s1 = createSeededPrng("beauty-ai-debug-seed");
  const s2 = createSeededPrng("beauty-ai-debug-seed");
  const s3 = createSeededPrng("beauty-ai-other-seed");
  assert.deepEqual(
    Array.from({ length: 16 }, () => s1.next()),
    Array.from({ length: 16 }, () => s2.next())
  );
  assert.notDeepEqual(
    Array.from({ length: 16 }, () => createSeededPrng("beauty-ai-debug-seed").next()),
    Array.from({ length: 16 }, () => s3.next())
  );
  assert.equal(normalizeSeed(Number.NaN), DEFAULT_PIPELINE_SEED);
});

test("seeded PRNG fork, shuffle, sampleIndices, and nextGaussian are strictly deterministic", () => {
  const rootA = createSeededPrng("pipeline-root");
  const rootB = createSeededPrng("pipeline-root");

  const colorA = rootA.fork("color_transform");
  const colorB = rootB.fork("color_transform");
  const lmA = rootA.fork("landmarks");

  // Forking does not advance parent stream
  assert.equal(rootA.getDrawCount(), 0);
  assert.equal(colorA.next(), colorB.next());
  assert.notEqual(colorA.next(), lmA.next());

  const items = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.deepEqual(createSeededPrng(42).shuffle(items), createSeededPrng(42).shuffle(items));
  assert.deepEqual(items, [1, 2, 3, 4, 5, 6, 7, 8]); // non-mutating

  const sample1 = createSeededPrng(99).sampleIndices(500, 25);
  const sample2 = createSeededPrng(99).sampleIndices(500, 25);
  assert.deepEqual(sample1, sample2);
  assert.equal(sample1.length, 25);
  assert.equal(new Set(sample1).size, 25);
  for (let i = 1; i < sample1.length; i++) {
    assert.ok(sample1[i] > sample1[i - 1], "sampleIndices must be strictly ascending");
  }

  assert.equal(
    createSeededPrng(77).nextGaussian(50, 2),
    createSeededPrng(77).nextGaussian(50, 2)
  );
});

test("bradfordCat seeded color transform helpers and canonicalFloat are deterministic", () => {
  const baseLab: [number, number, number] = [62.5, 11.2, 16.8];
  const p1 = sampleDeterministicLabPerturbation(baseLab, [1.5, 0.8, 0.8], createColorTransformPrng(7));
  const p2 = sampleDeterministicLabPerturbation(baseLab, [1.5, 0.8, 0.8], createColorTransformPrng(7));
  assert.deepEqual(p1, p2);
  assert.ok(Math.abs(p1[0] - baseLab[0]) <= 1.5);
  assert.ok(Math.abs(p1[1] - baseLab[1]) <= 0.8);
  assert.ok(Math.abs(p1[2] - baseLab[2]) <= 0.8);

  assert.equal(Object.is(canonicalFloat(-0), 0), true);
  assert.equal(canonicalFloat(12.345678, 4), 12.3457);
});

test("canonicalizeLandmarks removes sub-ULP jitter and negative zero", () => {
  const noisy: Array<[number, number, number]> = [
    [100.12344, 200.56789, -0.000001],
    [100.12341, 200.56791, -0],
  ];
  const clean = canonicalizeLandmarks(noisy, 4);
  assert.deepEqual(clean[0], [100.1234, 200.5679, 0]);
  assert.deepEqual(clean[1], [100.1234, 200.5679, 0]);
  assert.equal(Object.is(clean[0][2], 0), true);
  assert.equal(Object.is(clean[1][2], 0), true);
});

test("runPortraitAnalysisPipeline produces bit-identical reports and matching determinism hashes across runs", () => {
  const width = 120;
  const height = 140;
  const rgba = buildSyntheticPortraitRgba(width, height);
  const box = detectInitialFaceBox(rgba, width, height);

  const run1 = runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "planckian_grey_edge",
    occasion: "daily",
    texture: "combination",
  });
  const run2 = runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "planckian_grey_edge",
    occasion: "daily",
    texture: "combination",
  });

  assert.ok(run1.determinism);
  assert.ok(run2.determinism);
  assert.equal(run1.determinism.prngAlgorithm, "mulberry32");
  assert.equal(run1.determinism.seedSource, "content_hash");
  assert.equal(run1.determinism.inputHash, hashRgbaInput(rgba, width, height).hex);
  assert.equal(run1.determinism.inputHash, run2.determinism.inputHash);
  assert.equal(run1.determinism.outputHash, run2.determinism.outputHash);
  assert.equal(run1.determinism.seed, run2.determinism.seed);
  assert.deepEqual(run1.skinMetrics, run2.skinMetrics);
  assert.deepEqual(run1.lipMetrics, run2.lipMetrics);
  assert.deepEqual(run1.season, run2.season);
  assert.deepEqual(run1.faceShape, run2.faceShape);
  assert.deepEqual(run1.blendedTargets, run2.blendedTargets);
  assert.deepEqual(Array.from(run1.correctedRgba), Array.from(run2.correctedRgba));

  const explicitRun = runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "planckian_grey_edge",
    occasion: "daily",
    texture: "combination",
    seed: "debug-session-01",
  });
  assert.equal(explicitRun.determinism?.seedSource, "explicit");
  assert.equal(explicitRun.determinism?.seed, normalizeSeed("debug-session-01"));
  assert.equal(explicitRun.determinism?.outputHash, run1.determinism.outputHash);
});

test("no Math.random() calls exist anywhere in src/lib/beauty production modules", () => {
  const beautyDir = path.resolve(process.cwd(), "src/lib/beauty");
  const files = fs
    .readdirSync(beautyDir)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

  const offenders: string[] = [];
  for (const file of files) {
    const content = fs.readFileSync(path.join(beautyDir, file), "utf8");
    const codeOnly = content.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    if (/\bMath\.random\s*\(/.test(codeOnly)) {
      offenders.push(file);
    }
  }
  assert.deepEqual(offenders, [], `Found unseeded Math.random() in: ${offenders.join(", ")}`);
});
