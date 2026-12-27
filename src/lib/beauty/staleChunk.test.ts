import test from "node:test";
import assert from "node:assert/strict";
import {
  STALE_CHUNK_RELOAD_KEY,
  isStaleChunkError,
  shouldReloadForStaleChunk,
} from "./staleChunk";

test("recognises each browser's failed lazy-chunk import and nothing else", () => {
  for (const msg of [
    "Failed to fetch dynamically imported module: https://x.github.io/beauty-ai-consultant/assets/LipTryOnView-Cdl6Oe46.js",
    "error loading dynamically imported module: https://x/assets/ProInsightsView-a.js",
    "Importing a module script failed.",
    "Unable to preload CSS for /assets/index-B-IvgYd3.css",
  ]) {
    assert.equal(isStaleChunkError(new TypeError(msg)), true, msg);
  }
  assert.equal(isStaleChunkError(new Error("Cannot read properties of undefined")), false);
  assert.equal(isStaleChunkError(null), false);
});

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    map: m,
  };
}

test("reloads once, then not again within the window (no reload loop on a truly missing chunk)", () => {
  const s = memoryStorage();
  assert.equal(shouldReloadForStaleChunk(s, 1_000_000), true);
  assert.equal(s.map.get(STALE_CHUNK_RELOAD_KEY), "1000000");
  assert.equal(shouldReloadForStaleChunk(s, 1_030_000), false);
  assert.equal(shouldReloadForStaleChunk(s, 1_070_001), true);
});

test("no storage or throwing storage (private mode) never reloads", () => {
  assert.equal(shouldReloadForStaleChunk(null, 1), false);
  const throwing = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => undefined,
  };
  assert.equal(shouldReloadForStaleChunk(throwing, 1), false);
});
