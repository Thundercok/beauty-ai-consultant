import { rgbToLab } from "./bradfordCat";
import {
  applyBradfordWhiteBalance,
  estimateNonskinIlluminant,
  illuminantLocusLinearRgb,
  normalizeIlluminantLuma,
} from "./colorConstancy";
import { ciede2000 } from "./productMatcher";

export type SyntheticWhiteBalanceMethod = "uncorrected" | "oracle" | "shades_of_gray" | "grey_edge";

export type SyntheticStressCondition = "clean" | "underexposed" | "overexposed" | "noisy" | "highlight_clipped";

export interface SyntheticBenchmarkRow {
  cctKelvin: number;
  condition: SyntheticStressCondition;
  method: SyntheticWhiteBalanceMethod;
  deltaE00: number;
  recoveredLab: [number, number, number];
  estimatedIlluminant?: [number, number, number];
}

export interface SyntheticBenchmarkResult {
  benchmark: "synthetic-illuminant-recovery";
  version: number;
  seed: number;
  dimensions: { width: number; height: number };
  scope: "synthetic-algorithm-regression-only";
  rows: SyntheticBenchmarkRow[];
}

function encodeLinear(value: number): number {
  const bounded = Math.max(0, Math.min(1, value));
  const encoded = bounded <= 0.0031308
    ? 12.92 * bounded
    : 1.055 * bounded ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

function createSyntheticScene(cctKelvin: number, seed: number) {
  const width = 128;
  const height = 128;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const faceMask = new Uint8Array(width * height);
  const d65 = illuminantLocusLinearRgb(6504);
  const lamp = illuminantLocusLinearRgb(cctKelvin);
  const gain = normalizeIlluminantLuma([
    lamp[0] / Math.max(d65[0], 1e-6),
    lamp[1] / Math.max(d65[1], 1e-6),
    lamp[2] / Math.max(d65[2], 1e-6),
  ]);
  const referenceLinear: [number, number, number] = [0.38, 0.205, 0.135];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const pixel = index * 4;
      const inFace = x >= 40 && x < 88 && y >= 40 && y < 88;
      let reflectance: [number, number, number];

      if (inFace) {
        faceMask[index] = 1;
        const variation = (((x * 17 + y * 31 + seed) % 9) - 4) * 0.001;
        reflectance = [
          referenceLinear[0] + variation,
          referenceLinear[1] + variation * 0.65,
          referenceLinear[2] + variation * 0.4,
        ];
      } else {
        // Neutral stepped patches provide both low-frequency regions and edges.
        const tile = (Math.floor(x / 8) * 3 + Math.floor(y / 8) * 5 + seed) % 7;
        const level = [0.12, 0.18, 0.25, 0.33, 0.42, 0.52, 0.62][tile];
        reflectance = [level, level, level];
      }

      rgba[pixel] = encodeLinear(reflectance[0] * gain[0]);
      rgba[pixel + 1] = encodeLinear(reflectance[1] * gain[1]);
      rgba[pixel + 2] = encodeLinear(reflectance[2] * gain[2]);
      rgba[pixel + 3] = 255;
    }
  }

  return { rgba, faceMask, width, height, referenceLinear, gain };
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function applyStressCondition(
  source: Uint8ClampedArray,
  condition: SyntheticStressCondition,
  seed: number
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(source);
  const random = createRandom(seed);
  for (let i = 0; i < output.length; i += 4) {
    for (let channel = 0; channel < 3; channel++) {
      let value = output[i + channel];
      if (condition === "underexposed") value *= 0.65;
      if (condition === "overexposed") value *= 1.35;
      if (condition === "highlight_clipped") value *= 2.4;
      if (condition === "noisy") {
        // Deterministic uniform approximation to sensor/read noise in encoded RGB.
        value += (random() + random() + random() + random() - 2) * 6;
      }
      output[i + channel] = Math.max(0, Math.min(255, Math.round(value)));
    }
  }
  return output;
}

function meanFaceLab(
  rgba: Uint8ClampedArray,
  faceMask: Uint8Array,
  width: number
): [number, number, number] {
  let count = 0;
  const sum: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < faceMask.length; i++) {
    if (!faceMask[i]) continue;
    const offset = i * 4;
    const lab = rgbToLab([rgba[offset], rgba[offset + 1], rgba[offset + 2]]);
    sum[0] += lab[0];
    sum[1] += lab[1];
    sum[2] += lab[2];
    count++;
  }
  if (count === 0 || width <= 0) throw new Error("Synthetic face mask is empty");
  return [sum[0] / count, sum[1] / count, sum[2] / count];
}

/**
 * Reproducible synthetic color-constancy benchmark.
 *
 * The scene contains a known constant-color face patch and neutral stepped background.
 * It evaluates the existing estimator and Bradford transform; it does not model camera
 * ISP behavior, skin diversity, makeup, or real-world illumination spectra.
 */
export function runSyntheticColorBenchmark(
  cctValues: number[] = [3000, 4000, 5000, 6504, 7500],
  seed = 42
): SyntheticBenchmarkResult {
  if (!Number.isInteger(seed)) throw new Error("seed must be an integer");
  if (cctValues.length === 0 || cctValues.some((value) => !Number.isFinite(value) || value < 2500 || value > 9000)) {
    throw new Error("cctValues must contain values between 2500K and 9000K");
  }

  const rows: SyntheticBenchmarkRow[] = [];
  const conditions: SyntheticStressCondition[] = [
    "clean",
    "underexposed",
    "overexposed",
    "noisy",
    "highlight_clipped",
  ];
  for (const cctKelvin of cctValues) {
    const scene = createSyntheticScene(cctKelvin, seed);
    const referenceRgb: [number, number, number] = [
      encodeLinear(scene.referenceLinear[0]),
      encodeLinear(scene.referenceLinear[1]),
      encodeLinear(scene.referenceLinear[2]),
    ];
    const referenceLab = rgbToLab(referenceRgb);

    for (const condition of conditions) {
      const input = applyStressCondition(scene.rgba, condition, seed + cctKelvin);
      const uncorrectedLab = meanFaceLab(input, scene.faceMask, scene.width);

      rows.push({
        cctKelvin,
        condition,
        method: "uncorrected",
        deltaE00: Number(ciede2000(referenceLab, uncorrectedLab).toFixed(6)),
        recoveredLab: uncorrectedLab,
      });

      const oracleCorrected = applyBradfordWhiteBalance(input, scene.gain);
      const oracleLab = meanFaceLab(oracleCorrected, scene.faceMask, scene.width);
      rows.push({
        cctKelvin,
        condition,
        method: "oracle",
        deltaE00: Number(ciede2000(referenceLab, oracleLab).toFixed(6)),
        recoveredLab: oracleLab,
        estimatedIlluminant: scene.gain,
      });

      for (const method of ["sog", "grey_edge"] as const) {
        const estimate = estimateNonskinIlluminant(
          input,
          scene.width,
          scene.height,
          scene.faceMask,
          method,
          6
        );
        const corrected = applyBradfordWhiteBalance(input, estimate);
        const recoveredLab = meanFaceLab(corrected, scene.faceMask, scene.width);
        rows.push({
          cctKelvin,
          condition,
          method: method === "sog" ? "shades_of_gray" : "grey_edge",
          deltaE00: Number(ciede2000(referenceLab, recoveredLab).toFixed(6)),
          recoveredLab,
          estimatedIlluminant: estimate,
        });
      }
    }
  }

  return {
    benchmark: "synthetic-illuminant-recovery",
    version: 2,
    seed,
    dimensions: { width: 128, height: 128 },
    scope: "synthetic-algorithm-regression-only",
    rows,
  };
}
