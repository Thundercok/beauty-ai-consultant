/**
 * Deterministic Seeded PRNG & Content Hashing utilities for the Beauty AI pipeline.
 *
 * Uses Mulberry32 (32-bit state, full period 2^32, fast & zero-dependency) paired with
 * FNV-1a 32-bit hashing for string seeds, isolated stage forks, and RGBA input/output
 * fingerprinting. Never calls `Math.random()`.
 */

export const DEFAULT_PIPELINE_SEED = 0x5f3759df;

export interface SeededPrng {
  /** Normalized unsigned 32-bit integer seed. */
  readonly seed: number;
  /** Deterministic uniform float in [0, 1) — drop-in replacement for Math.random(). */
  next(): number;
  /** Deterministic uniform float in [min, max). */
  nextRange(min: number, max: number): number;
  /** Deterministic integer in [minInclusive, maxExclusive). */
  nextInt(minInclusive: number, maxExclusive: number): number;
  /** Deterministic standard normal / Gaussian draw via Box–Muller transform. */
  nextGaussian(mean?: number, stdDev?: number): number;
  /** Non-mutating deterministic Fisher–Yates shuffle. */
  shuffle<T>(items: readonly T[]): T[];
  /** Deterministic ascending unique index sample of size <= populationSize. */
  sampleIndices(populationSize: number, sampleCount: number): number[];
  /** Spawn an isolated child PRNG for a pipeline stage without consuming parent state. */
  fork(namespace: string): SeededPrng;
  /** Number of raw PRNG draws consumed from this instance (for debugging/auditing). */
  getDrawCount(): number;
}

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** Deterministic 32-bit FNV-1a hash over a UTF-16 string. */
export function fnv1a32(input: string, initialHash = FNV_OFFSET_BASIS): number {
  let hash = initialHash >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministic 32-bit FNV-1a hash over raw byte buffers. */
export function hashBytesFnv1a32(
  bytes: Uint8Array | Uint8ClampedArray,
  initialHash = FNV_OFFSET_BASIS
): number {
  let hash = initialHash >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

/** Format an unsigned 32-bit integer as a fixed 8-character lowercase hex digest. */
export function toHex32(value: number): string {
  return (value >>> 0).toString(16).padStart(8, "0");
}

/**
 * Normalize an integer or string seed into an unsigned 32-bit integer.
 * Non-finite numbers fall back to `DEFAULT_PIPELINE_SEED`.
 */
export function normalizeSeed(seed: number | string = DEFAULT_PIPELINE_SEED): number {
  if (typeof seed === "string") {
    return fnv1a32(seed);
  }
  if (!Number.isFinite(seed)) {
    return DEFAULT_PIPELINE_SEED;
  }
  // Mix float/integer bit representation cleanly into uint32
  if (Number.isInteger(seed)) {
    return seed >>> 0;
  }
  return fnv1a32(String(seed));
}

/**
 * Compute a deterministic fingerprint and uint32 seed from an RGBA image buffer + dimensions.
 */
export function hashRgbaInput(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): { seed: number; hex: string } {
  const dimHash = fnv1a32(`${width}x${height}:${rgba.length}`);
  const seed = hashBytesFnv1a32(rgba, dimHash);
  return { seed, hex: toHex32(seed) };
}

/**
 * Normalize floating-point values to avoid `-0` discrepancies and optionally quantize
 * to a fixed number of decimal places for reproducible downstream comparisons.
 */
export function canonicalFloat(value: number, decimals?: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded =
    typeof decimals === "number" && decimals >= 0
      ? Number(value.toFixed(decimals))
      : value;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Create a deterministic Mulberry32 seeded PRNG.
 */
export function createSeededPrng(seed: number | string = DEFAULT_PIPELINE_SEED): SeededPrng {
  const normalized = normalizeSeed(seed);
  let state = normalized;
  let drawCount = 0;

  const next = (): number => {
    drawCount += 1;
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const nextRange = (min: number, max: number): number => {
    if (max <= min) return min;
    return min + next() * (max - min);
  };

  const nextInt = (minInclusive: number, maxExclusive: number): number => {
    const lo = Math.ceil(minInclusive);
    const hi = Math.floor(maxExclusive);
    if (hi <= lo) return lo;
    return lo + Math.floor(next() * (hi - lo));
  };

  const nextGaussian = (mean = 0, stdDev = 1): number => {
    const u1 = Math.max(1e-12, next());
    const u2 = next();
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + z0 * stdDev;
  };

  const shuffle = <T>(items: readonly T[]): T[] => {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = nextInt(0, i + 1);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  };

  const sampleIndices = (populationSize: number, sampleCount: number): number[] => {
    const pop = Math.max(0, Math.floor(populationSize));
    const k = Math.min(pop, Math.max(0, Math.floor(sampleCount)));
    if (k === 0) return [];
    if (k === pop) {
      return Array.from({ length: pop }, (_, idx) => idx);
    }
    // Reservoir sampling (Algorithm R) using strictly seeded draws
    const reservoir = new Array<number>(k);
    for (let i = 0; i < k; i++) {
      reservoir[i] = i;
    }
    for (let i = k; i < pop; i++) {
      const j = nextInt(0, i + 1);
      if (j < k) {
        reservoir[j] = i;
      }
    }
    reservoir.sort((a, b) => a - b);
    return reservoir;
  };

  const fork = (namespace: string): SeededPrng => {
    const childSeed = fnv1a32(namespace, normalized ^ 0x9e3779b9);
    return createSeededPrng(childSeed);
  };

  return {
    seed: normalized,
    next,
    nextRange,
    nextInt,
    nextGaussian,
    shuffle,
    sampleIndices,
    fork,
    getDrawCount: () => drawCount,
  };
}
