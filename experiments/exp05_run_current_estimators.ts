import { readFile, writeFile } from "node:fs/promises";
import {
  applyBradfordWhiteBalance,
  estimateNonskinIlluminant,
  projectToPlanckianLocus,
} from "../src/lib/beauty/colorConstancy";

type Scene = { source_srgb_8bit: number[][]; target_srgb_8bit: number[][]; oracle_illuminant_linear: [number, number, number] };
type Inputs = { tile_size: number; scenes: Record<string, Scene> };

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  throw new Error("Usage: exp05_run_current_estimators.ts <scene.json> <result.json>");
}

const input = JSON.parse(await readFile(inputPath, "utf8")) as Inputs;

function buildPatchChart(colors: number[][], tileSize: number): { rgba: Uint8ClampedArray; width: number; height: number } {
  const columns = 6;
  const rows = Math.ceil(colors.length / columns);
  const width = columns * tileSize;
  const height = rows * tileSize;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = colors[Math.floor(y / tileSize) * columns + Math.floor(x / tileSize)];
      const i = (y * width + x) * 4;
      rgba[i] = color[0];
      rgba[i + 1] = color[1];
      rgba[i + 2] = color[2];
      rgba[i + 3] = 255;
    }
  }
  return { rgba, width, height };
}

function samplePatchColors(rgba: Uint8ClampedArray, width: number, colors: number[][], tileSize: number): number[][] {
  return colors.map((_, patch) => {
    const x = (patch % 6) * tileSize + Math.floor(tileSize / 2);
    const y = Math.floor(patch / 6) * tileSize + Math.floor(tileSize / 2);
    const i = (y * width + x) * 4;
    return [rgba[i], rgba[i + 1], rgba[i + 2]];
  });
}

const results: Record<string, unknown> = {};
for (const [light, scene] of Object.entries(input.scenes)) {
  const chart = buildPatchChart(scene.source_srgb_8bit, input.tile_size);
  const exclusionMask = new Uint8Array(chart.width * chart.height); // all chart pixels are eligible non-skin evidence
  const noWb = new Uint8ClampedArray(chart.rgba);
  const methods = ["none", "sog", "grey_edge"] as const;
  const lightResults: Record<string, unknown> = {};
  for (const method of methods) {
    if (method === "none") {
      const corrected = new Uint8ClampedArray(noWb);
      lightResults[method] = {
        estimated_linear: [1, 1, 1],
        projected_linear: [1, 1, 1],
        cct_kelvin: null,
        off_locus_deg: null,
        corrected_srgb_8bit: scene.source_srgb_8bit,
        corrected_patch_colors: samplePatchColors(corrected, chart.width, scene.source_srgb_8bit, input.tile_size),
      };
      continue;
    }
    const estimate = estimateNonskinIlluminant(chart.rgba, chart.width, chart.height, exclusionMask, method, 3.5);
    const projected = projectToPlanckianLocus(estimate);
    const corrected = applyBradfordWhiteBalance(chart.rgba, projected.illuminantLinear);
    const rawCorrected = applyBradfordWhiteBalance(chart.rgba, estimate);
    lightResults[method] = {
      estimated_linear: estimate,
      projected_linear: projected.illuminantLinear,
      cct_kelvin: projected.cctKelvin,
      off_locus_deg: projected.offLocusDeg,
      corrected_patch_colors: samplePatchColors(corrected, chart.width, scene.source_srgb_8bit, input.tile_size),
      raw_corrected_patch_colors: samplePatchColors(rawCorrected, chart.width, scene.source_srgb_8bit, input.tile_size),
    };
  }
  const oracleCorrected = applyBradfordWhiteBalance(chart.rgba, scene.oracle_illuminant_linear);
  lightResults.oracle_known_whitepoint = {
    estimated_linear: scene.oracle_illuminant_linear,
    projected_linear: scene.oracle_illuminant_linear,
    cct_kelvin: null,
    off_locus_deg: null,
    corrected_patch_colors: samplePatchColors(oracleCorrected, chart.width, scene.source_srgb_8bit, input.tile_size),
  };
  results[light] = lightResults;
}

await writeFile(outputPath, JSON.stringify({ scenes: results }, null, 2) + "\n");
console.log(JSON.stringify({ output: outputPath, light_count: Object.keys(results).length }));
