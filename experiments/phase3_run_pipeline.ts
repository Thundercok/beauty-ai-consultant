/**
 * Phase 3 runner: photos -> data/templates/phase3_pipeline_outputs.csv rows (protocol §7.1, §7.2).
 *
 * For each capture in the manifest:
 *   1. Decode the submitted image (EXIF orientation, embedded ICC -> sRGB) with phase3_image_tool.py.
 *   2. Sample the 24 chart patches at full resolution, then mask the chart (fill with the median
 *      colour of a ring around it) so no estimator can use it as a white reference.
 *   3. Resize to the app's analysis width (imageElementToBuffer: max 420 px wide).
 *   4. Reference input: fit a 3x3 matrix from linear camera RGB of the patches to the chart's
 *      reference XYZ (D65) and apply it to the masked, resized image.
 *   5. Find landmarks on each input as the app does: enhancePortraitForLandmarks, then the app's
 *      face_landmarker.task with the app's options (in Python), then canonicalizeLandmarks.
 *   6. Run runPortraitAnalysisPipeline for every pipeline arm on the masked input and with
 *      wbMethod "none" on the reference input, apply the app's validity gate, and rank products
 *      with the protocol §2 matchProducts calls.
 *
 * Usage (from the repo root):
 *   npx tsx experiments/phase3_run_pipeline.ts \
 *     --manifest data/private/phase3/manifest.csv \
 *     --charts data/private/phase3/chart_annotations.csv \
 *     --chart-reference data/private/phase3/chart_reference.csv
 *
 * Input formats: data/templates/exp04_capture_manifest.csv (session_id, capture_id, participant_id,
 * submitted_image_path, illuminant_condition, white_balance_locked are used; image paths are relative
 * to the manifest), data/templates/phase3_chart_annotations.csv, data/templates/phase3_chart_reference.csv.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { assessAnalysisValidity, type FaceDetectionOutcome } from "../src/lib/beauty/analysisValidity";
import {
  XYZ_TO_SRGB_MATRIX,
  adaptXyzBradford,
  labToRgb,
  labToXyz,
  linearChannelToSrgb,
  mat3Mul,
  mat3Vec,
  rgbToHex,
  srgbChannelToLinear,
  xyzToLab,
} from "../src/lib/beauty/bradfordCat";
import { enhancePortraitForLandmarks } from "../src/lib/beauty/imageEnhancement";
import { canonicalizeLandmarks } from "../src/lib/beauty/neuralLandmarks";
import { detectInitialFaceBox, runPortraitAnalysisPipeline } from "../src/lib/beauty/portraitPipeline";
import { parseProductCatalogCsv } from "../src/lib/beauty/productCatalog";
import { ciede2000, matchProducts } from "../src/lib/beauty/productMatcher";
import type { CatalogProduct, ConsultationReport, IlluminantName, WhiteBalanceMethod } from "../src/lib/beauty/types";

type Vec3 = [number, number, number];
type Point = [number, number];
type Mat3 = number[][];

// ---- Fixed study settings (protocol §7.1) ----------------------------------------------------
export const PIPELINE_ARMS: WhiteBalanceMethod[] = ["none", "planckian_sog", "planckian_grey_edge"];
const OCCASION = "daily" as const;
const TEXTURE = "combination" as const;
const CATALOG_ILLUMINANT: IlluminantName = "D65";
/** imageElementToBuffer in src/App.tsx. */
const APP_MAX_WIDTH = 420;
const APP_MIN_SIDE = 64;

// ---- Chart geometry --------------------------------------------------------------------------
// Patches sit on a 6x4 grid, numbered 1..24 row by row with patch 1 at the top left when the chart
// is upright. Annotators click the centres of patches 1, 6, 24 and 19; a homography maps grid
// coordinates (column, row) to image pixels, so the chart may be tilted or seen in perspective.
export const CHART_COLUMNS = 6;
export const CHART_ROWS = 4;
const CORNER_PATCHES = { p1: [0, 0], p6: [5, 0], p24: [5, 3], p19: [0, 3] } as const;
/** Half the side of the square sampled in each patch, in patch pitches (patch ~0.9 pitch wide). */
const PATCH_SAMPLE_HALF = 0.25;
const PATCH_SAMPLES_PER_AXIS = 11;
/** The mask covers the patch grid plus this many pitches on every side (chart border and frame). */
export const MASK_MARGIN = 0.6;
/** Ring beyond the mask whose median colour fills it. */
const FILL_RING = 0.6;
/** A patch with any sampled channel at or above / at or below these values is left out of the fit. */
const CLIP_HIGH = 254;
const CLIP_LOW = 2;
/** The reference is not built when fewer patches than this are usable. */
export const MIN_FIT_PATCHES = 12;

// ---- Small linear algebra --------------------------------------------------------------------
function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) throw new Error("singular system");
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

function invert3(m: Mat3): Mat3 {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-12) throw new Error("singular 3x3 matrix");
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
}

/** Homography H with H * [u, v, 1] ~ [x, y, 1] from four point pairs. */
export function homographyFrom4(src: Point[], dst: Point[]): Mat3 {
  const a: number[][] = [];
  const b: number[] = [];
  for (let k = 0; k < 4; k++) {
    const [u, v] = src[k];
    const [x, y] = dst[k];
    a.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    a.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }
  const h = solveLinear(a, b);
  return [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1],
  ];
}

function applyH(h: Mat3, [u, v]: Point): Point {
  const w = h[2][0] * u + h[2][1] * v + h[2][2];
  return [(h[0][0] * u + h[0][1] * v + h[0][2]) / w, (h[1][0] * u + h[1][1] * v + h[1][2]) / w];
}

// ---- Image operations ------------------------------------------------------------------------
export interface RgbaImage {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

const LINEAR_LUT = Float64Array.from({ length: 256 }, (_, i) => srgbChannelToLinear(i));

export interface PatchSample {
  linearRgb: Vec3;
  clipped: boolean;
}

/** Mean linear RGB of the central square of every patch, in patch order 1..24. */
export function samplePatches(img: RgbaImage, gridToImage: Mat3): PatchSample[] {
  const out: PatchSample[] = [];
  for (let row = 0; row < CHART_ROWS; row++) {
    for (let col = 0; col < CHART_COLUMNS; col++) {
      const sum: Vec3 = [0, 0, 0];
      let clipped = false;
      let n = 0;
      for (let i = 0; i < PATCH_SAMPLES_PER_AXIS; i++) {
        for (let j = 0; j < PATCH_SAMPLES_PER_AXIS; j++) {
          const t = (k: number) => -PATCH_SAMPLE_HALF + (2 * PATCH_SAMPLE_HALF * k) / (PATCH_SAMPLES_PER_AXIS - 1);
          const [x, y] = applyH(gridToImage, [col + t(i), row + t(j)]);
          const px = Math.round(x);
          const py = Math.round(y);
          if (px < 0 || py < 0 || px >= img.width || py >= img.height) {
            throw new Error(`chart patch ${row * CHART_COLUMNS + col + 1} lies outside the image`);
          }
          const idx = (py * img.width + px) * 4;
          for (let c = 0; c < 3; c++) {
            const v = img.rgba[idx + c];
            if (v >= CLIP_HIGH || v <= CLIP_LOW) clipped = true;
            sum[c] += LINEAR_LUT[v];
          }
          n++;
        }
      }
      out.push({ linearRgb: [sum[0] / n, sum[1] / n, sum[2] / n], clipped });
    }
  }
  return out;
}

/** True when pixel (x, y) falls inside the grid rectangle expanded by `margin` pitches. */
function insideChart(imageToGrid: Mat3, x: number, y: number, margin: number): boolean {
  const [u, v] = applyH(imageToGrid, [x, y]);
  return u >= -0.5 - margin && u <= CHART_COLUMNS - 0.5 + margin && v >= -0.5 - margin && v <= CHART_ROWS - 0.5 + margin;
}

function chartBounds(gridToImage: Mat3, margin: number, img: RgbaImage): [number, number, number, number] {
  const lo = -0.5 - margin;
  const corners: Point[] = [
    [lo, lo],
    [CHART_COLUMNS - 0.5 + margin, lo],
    [CHART_COLUMNS - 0.5 + margin, CHART_ROWS - 0.5 + margin],
    [lo, CHART_ROWS - 0.5 + margin],
  ].map((p) => applyH(gridToImage, p as Point));
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  return [
    Math.max(0, Math.floor(Math.min(...xs))),
    Math.max(0, Math.floor(Math.min(...ys))),
    Math.min(img.width - 1, Math.ceil(Math.max(...xs))),
    Math.min(img.height - 1, Math.ceil(Math.max(...ys))),
  ];
}

/** Copy of `img` with the chart filled by the per-channel median of a ring around it. */
export function maskChart(img: RgbaImage, gridToImage: Mat3): { masked: RgbaImage; maskedPixels: number } {
  const imageToGrid = invert3(gridToImage);
  const ring: number[][] = [[], [], []];
  const [rx0, ry0, rx1, ry1] = chartBounds(gridToImage, MASK_MARGIN + FILL_RING, img);
  for (let y = ry0; y <= ry1; y++) {
    for (let x = rx0; x <= rx1; x++) {
      if (insideChart(imageToGrid, x, y, MASK_MARGIN + FILL_RING) && !insideChart(imageToGrid, x, y, MASK_MARGIN)) {
        const idx = (y * img.width + x) * 4;
        for (let c = 0; c < 3; c++) ring[c].push(img.rgba[idx + c]);
      }
    }
  }
  if (ring[0].length === 0) throw new Error("no pixels around the chart to take a fill colour from");
  const fill = ring.map((values) => {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  });
  const rgba = new Uint8ClampedArray(img.rgba);
  let maskedPixels = 0;
  const [x0, y0, x1, y1] = chartBounds(gridToImage, MASK_MARGIN, img);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!insideChart(imageToGrid, x, y, MASK_MARGIN)) continue;
      const idx = (y * img.width + x) * 4;
      rgba[idx] = fill[0];
      rgba[idx + 1] = fill[1];
      rgba[idx + 2] = fill[2];
      maskedPixels++;
    }
  }
  return { masked: { rgba, width: img.width, height: img.height }, maskedPixels };
}

/** Output size of the app's imageElementToBuffer. */
export function appBufferSize(width: number, height: number): [number, number] {
  const scale = width > APP_MAX_WIDTH ? APP_MAX_WIDTH / width : 1;
  return [Math.max(APP_MIN_SIDE, Math.round(width * scale)), Math.max(APP_MIN_SIDE, Math.round(height * scale))];
}

/**
 * Area-average resize on 8-bit sRGB values, which is what a browser's high-quality canvas
 * downscale approximates. Exact browser resampling is not specified, so values can differ by a
 * few code values at edges; flat regions such as skin are unaffected.
 */
export function resizeArea(img: RgbaImage, dw: number, dh: number): RgbaImage {
  const { width: sw, height: sh, rgba: src } = img;
  if (sw === dw && sh === dh) return { rgba: new Uint8ClampedArray(src), width: sw, height: sh };
  const weights = (s: number, d: number) =>
    Array.from({ length: d }, (_, o) => {
      const start = (o * s) / d;
      const end = ((o + 1) * s) / d;
      const taps: Array<[number, number]> = [];
      for (let i = Math.floor(start); i < Math.min(s, Math.ceil(end)); i++) {
        const w = Math.min(end, i + 1) - Math.max(start, i);
        if (w > 0) taps.push([i, w / (end - start)]);
      }
      return taps;
    });
  const wx = weights(sw, dw);
  const wy = weights(sh, dh);
  const tmp = new Float64Array(sh * dw * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < dw; x++) {
      for (const [sx, w] of wx[x]) {
        const s = (y * sw + sx) * 4;
        const t = (y * dw + x) * 4;
        for (let c = 0; c < 4; c++) tmp[t + c] += src[s + c] * w;
      }
    }
  }
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const acc = [0, 0, 0, 0];
      for (const [sy, w] of wy[y]) {
        const s = (sy * dw + x) * 4;
        for (let c = 0; c < 4; c++) acc[c] += tmp[s + c] * w;
      }
      const t = (y * dw + x) * 4;
      for (let c = 0; c < 4; c++) out[t + c] = Math.round(acc[c]);
    }
  }
  return { rgba: out, width: dw, height: dh };
}

// ---- Chart colour correction (protocol §7.2) -------------------------------------------------
export interface ChartFit {
  /** Linear camera RGB -> XYZ (D65), fitted by least squares. */
  rgbToXyz: Mat3;
  usedPatches: number;
  meanDeltaE00: number;
  maxDeltaE00: number;
}

export function fitChartMatrix(samples: PatchSample[], referenceXyzD65: Vec3[]): ChartFit | null {
  const used = samples.map((s, i) => ({ s, xyz: referenceXyzD65[i] })).filter(({ s }) => !s.clipped);
  if (used.length < MIN_FIT_PATCHES) return null;
  // Normal equations: (A^T A) m_k = A^T b_k for each output channel k.
  const ata = [0, 1, 2].map((i) => [0, 1, 2].map((j) => used.reduce((acc, { s }) => acc + s.linearRgb[i] * s.linearRgb[j], 0)));
  const rows = [0, 1, 2].map((k) =>
    solveLinear(
      ata,
      [0, 1, 2].map((i) => used.reduce((acc, { s, xyz }) => acc + s.linearRgb[i] * xyz[k], 0))
    )
  );
  const errors = used.map(({ s, xyz }) => ciede2000(xyzToLab(xyz, "D65"), xyzToLab(mat3Vec(rows, s.linearRgb), "D65")));
  return {
    rgbToXyz: rows,
    usedPatches: used.length,
    meanDeltaE00: errors.reduce((a, b) => a + b, 0) / errors.length,
    maxDeltaE00: Math.max(...errors),
  };
}

/** Apply XYZ->sRGB * fit to every pixel (linear light), clamp, and re-encode. */
export function applyChartCorrection(img: RgbaImage, fit: ChartFit): RgbaImage {
  const k = mat3Mul(XYZ_TO_SRGB_MATRIX, fit.rgbToXyz);
  const out = new Uint8ClampedArray(img.rgba.length);
  for (let i = 0; i < img.rgba.length; i += 4) {
    const lin: Vec3 = [LINEAR_LUT[img.rgba[i]], LINEAR_LUT[img.rgba[i + 1]], LINEAR_LUT[img.rgba[i + 2]]];
    const corrected = mat3Vec(k, lin);
    out[i] = Math.round(linearChannelToSrgb(corrected[0]));
    out[i + 1] = Math.round(linearChannelToSrgb(corrected[1]));
    out[i + 2] = Math.round(linearChannelToSrgb(corrected[2]));
    out[i + 3] = img.rgba[i + 3];
  }
  return { rgba: out, width: img.width, height: img.height };
}

// ---- CSV -------------------------------------------------------------------------------------
export function parseCsv(text: string): Array<Record<string, string>> {
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  const nonEmpty = records.filter((r) => r.some((v) => v.trim() !== ""));
  if (nonEmpty.length === 0) return [];
  const [header, ...body] = nonEmpty;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

function csvField(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const OUTPUT_COLUMNS = readFileSync(
  path.join(path.dirname(new URL(import.meta.url).pathname), "../data/templates/phase3_pipeline_outputs.csv"),
  "utf8"
)
  .split(/\r?\n/)[0]
  .split(",");

// ---- Inputs ----------------------------------------------------------------------------------
interface Capture {
  captureId: string;
  participantId: string;
  light: string;
  wbArm: "auto" | "locked";
  imagePath: string;
}

function required(row: Record<string, string>, key: string, where: string): string {
  const v = row[key];
  if (v === undefined || v === "") throw new Error(`${where}: missing ${key}`);
  return v;
}

function parseWbLocked(raw: string, where: string): "auto" | "locked" {
  const v = raw.toLowerCase();
  if (["true", "1", "yes", "y"].includes(v)) return "locked";
  if (["false", "0", "no", "n"].includes(v)) return "auto";
  throw new Error(`${where}: white_balance_locked must be true/false, got "${raw}"`);
}

export function loadManifest(manifestPath: string): Capture[] {
  const dir = path.dirname(manifestPath);
  const seen = new Set<string>();
  return parseCsv(readFileSync(manifestPath, "utf8")).map((row, i) => {
    const where = `${manifestPath} row ${i + 2}`;
    const captureId = required(row, "capture_id", where);
    if (seen.has(captureId)) throw new Error(`${where}: duplicate capture_id ${captureId}`);
    seen.add(captureId);
    const img = required(row, "submitted_image_path", where);
    return {
      captureId,
      participantId: required(row, "participant_id", where),
      light: required(row, "illuminant_condition", where),
      wbArm: parseWbLocked(required(row, "white_balance_locked", where), where),
      imagePath: path.isAbsolute(img) ? img : path.join(dir, img),
    };
  });
}

export function loadChartAnnotations(file: string): Map<string, Point[]> {
  const out = new Map<string, Point[]>();
  for (const [i, row] of parseCsv(readFileSync(file, "utf8")).entries()) {
    const where = `${file} row ${i + 2}`;
    const id = required(row, "capture_id", where);
    const pts = (Object.keys(CORNER_PATCHES) as Array<keyof typeof CORNER_PATCHES>).map((name) => {
      const x = Number(required(row, `${name}_x`, where));
      const y = Number(required(row, `${name}_y`, where));
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`${where}: ${name} is not a number`);
      return [x, y] as Point;
    });
    out.set(id, pts);
  }
  return out;
}

export function loadChartReference(file: string): Vec3[] {
  const rows = parseCsv(readFileSync(file, "utf8"));
  const n = CHART_COLUMNS * CHART_ROWS;
  if (rows.length !== n) throw new Error(`${file}: expected ${n} patches, got ${rows.length}`);
  return rows.map((row, i) => {
    const where = `${file} row ${i + 2}`;
    if (Number(required(row, "patch", where)) !== i + 1) throw new Error(`${where}: patches must be listed 1..${n} in order`);
    const lab = (["L", "a", "b"] as const).map((k) => Number(required(row, k, where))) as Vec3;
    const illuminant = required(row, "illuminant", where).toUpperCase();
    if (illuminant !== "D50" && illuminant !== "D65") throw new Error(`${where}: illuminant must be D50 or D65`);
    const xyz = labToXyz(lab, illuminant);
    return illuminant === "D50" ? adaptXyzBradford(xyz, "D50", "D65") : xyz;
  });
}

// ---- Python helper ---------------------------------------------------------------------------
function runPython(python: string, workDir: string, command: string, jobs: unknown[], extra: string[] = []): any[] {
  const jobsPath = path.join(workDir, `${command}_jobs.json`);
  const outPath = path.join(workDir, `${command}_result.json`);
  writeFileSync(jobsPath, JSON.stringify(jobs));
  const script = path.join(path.dirname(new URL(import.meta.url).pathname), "phase3_image_tool.py");
  const res = spawnSync(python, ["-I", script, command, "--jobs", jobsPath, "--out", outPath, ...extra], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(`phase3_image_tool.py ${command} failed (${res.status}):\n${res.stderr}`);
  }
  return JSON.parse(readFileSync(outPath, "utf8"));
}

// ---- Pipeline --------------------------------------------------------------------------------
interface Detection {
  outcome: FaceDetectionOutcome;
  landmarks: Array<[number, number, number]> | null;
}

/** Same mapping from MediaPipe output to outcome as App.tsx processLoadedBuffer. */
export function toDetection(result: { face_count: number; landmarks: number[][] | null }, width: number, height: number): Detection {
  if (result.face_count > 1) return { outcome: "multiple_faces", landmarks: null };
  if (result.landmarks && result.landmarks.length >= 468) {
    return {
      outcome: "found",
      landmarks: canonicalizeLandmarks(result.landmarks.map(([x, y, z]) => [x * width, y * height, z * width])),
    };
  }
  return { outcome: "not_found", landmarks: null };
}

interface ArmResult {
  report: ConsultationReport;
  detection: Detection;
  rejected: boolean;
  validity: string;
}

function runArm(img: RgbaImage, detection: Detection, wbMethod: WhiteBalanceMethod): ArmResult {
  const box = detectInitialFaceBox(img.rgba, img.width, img.height);
  const report = runPortraitAnalysisPipeline(img.rgba, img.width, img.height, box, {
    wbMethod,
    occasion: OCCASION,
    texture: TEXTURE,
    neuralLandmarks: detection.landmarks,
  });
  const v = assessAnalysisValidity({ faceDetection: detection.outcome, skinEvidence: report.skinEvidence });
  return { report, detection, rejected: v.status === "reject", validity: v.reason ? `${v.status}:${v.reason}` : v.status };
}

const productKey = (p: { brand: string; name: string }) => `${p.brand}::${p.name}`;

export function top3(report: ConsultationReport, products: CatalogProduct[], productType: "lipstick" | "blush" | "foundation"): string {
  const skin = report.skinMetrics;
  const target =
    productType === "lipstick"
      ? report.blendedTargets.lip
      : productType === "blush"
        ? report.blendedTargets.blush
        : rgbToHex(labToRgb([skin.L_star, skin.a_star, skin.b_star]));
  return matchProducts(target, products, {
    productType,
    lipBaseLab: productType === "lipstick" ? report.lipMetrics.lipBaseLab : undefined,
    topK: 3,
    catalogIlluminant: CATALOG_ILLUMINANT,
  })
    .map(productKey)
    .join("|");
}

const r4 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "" : Number(v.toFixed(4)));

function gitProvenance(): string {
  const head = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" });
  if (head.status !== 0) return "unknown";
  const dirty = spawnSync("git", ["status", "--porcelain", "--", "src", "data/product_database.csv", "public/mediapipe"], {
    encoding: "utf8",
  });
  return head.stdout.trim() + (dirty.stdout.trim() ? "-dirty" : "");
}

// ---- Main ------------------------------------------------------------------------------------
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      manifest: { type: "string", default: "data/private/phase3/manifest.csv" },
      charts: { type: "string", default: "data/private/phase3/chart_annotations.csv" },
      "chart-reference": { type: "string", default: "data/private/phase3/chart_reference.csv" },
      catalog: { type: "string", default: "data/product_database.csv" },
      model: { type: "string", default: "public/mediapipe/face_landmarker.task" },
      out: { type: "string", default: "data/private/phase3/outputs/phase3_pipeline_outputs.csv" },
      "work-dir": { type: "string", default: "data/private/phase3/work" },
      python: { type: "string", default: "python3" },
      "spatialphys-onnx": { type: "string", default: "" },
    },
  });
  const workDir = values["work-dir"]!;
  mkdirSync(workDir, { recursive: true });
  mkdirSync(path.dirname(values.out!), { recursive: true });

  const captures = loadManifest(values.manifest!);
  const charts = loadChartAnnotations(values.charts!);
  const referenceXyz = loadChartReference(values["chart-reference"]!);
  const catalogBytes = readFileSync(values.catalog!);
  const products = parseProductCatalogCsv(catalogBytes.toString("utf8"));
  const keys = products.map((p) => `${p.brand}::${p.product_name}`);
  if (new Set(keys).size !== keys.length) throw new Error("catalog has duplicate brand::product_name keys");
  if (keys.some((k) => k.includes("|"))) throw new Error("catalog key contains '|', the top-3 separator");
  const missingCharts = captures.filter((c) => !charts.has(c.captureId)).map((c) => c.captureId);
  if (missingCharts.length) throw new Error(`no chart annotation for: ${missingCharts.join(", ")}`);

  const appCommit = gitProvenance();
  const catalogSha = createHash("sha256").update(catalogBytes).digest("hex");
  console.error(`${captures.length} captures; app ${appCommit}; catalog ${catalogSha.slice(0, 12)}`);

  // 1. Decode every image in one Python process.
  const decoded = runPython(
    values.python!,
    workDir,
    "decode",
    captures.map((c) => ({ src: c.imagePath, out: path.join(workDir, `${c.captureId}.rgba`) }))
  );

  // 2-4. Sample, mask, resize, correct; write landmark-preprocessed frames.
  interface Prepared {
    masked: RgbaImage;
    reference: RgbaImage | null;
    fit: ChartFit | null;
    notes: string[];
    imageToGrid: Mat3;
    scale: number;
  }
  const prepared: Prepared[] = [];
  const landmarkJobs: Array<{ raw: string; width: number; height: number }> = [];
  for (const [i, c] of captures.entries()) {
    const { width, height, icc_converted } = decoded[i];
    const full: RgbaImage = { rgba: new Uint8ClampedArray(readFileSync(path.join(workDir, `${c.captureId}.rgba`))), width, height };
    const gridToImage = homographyFrom4(
      Object.values(CORNER_PATCHES).map(([u, v]) => [u, v] as Point),
      charts.get(c.captureId)!
    );
    const samples = samplePatches(full, gridToImage);
    const fit = fitChartMatrix(samples, referenceXyz);
    const { masked: maskedFull, maskedPixels } = maskChart(full, gridToImage);
    const [dw, dh] = appBufferSize(width, height);
    const masked = resizeArea(maskedFull, dw, dh);
    const reference = fit ? applyChartCorrection(masked, fit) : null;
    const notes = [
      `source=${width}x${height}`,
      `icc_to_srgb=${icc_converted ? 1 : 0}`,
      `chart_masked_px=${maskedPixels}`,
      fit
        ? `ccm_patches=${fit.usedPatches}/24;ccm_mean_de00=${fit.meanDeltaE00.toFixed(2)};ccm_max_de00=${fit.maxDeltaE00.toFixed(2)}`
        : `ccm=failed(${samples.filter((s) => !s.clipped).length} unclipped patches < ${MIN_FIT_PATCHES})`,
    ];
    prepared.push({ masked, reference, fit, notes, imageToGrid: invert3(gridToImage), scale: dw / width });
    for (const [kind, img] of [["masked", masked], ["reference", reference]] as const) {
      if (!img) continue;
      const raw = path.join(workDir, `${c.captureId}_${kind}_landmark_input.rgba`);
      writeFileSync(raw, enhancePortraitForLandmarks(img.rgba, img.width, img.height).enhancedRgba);
      landmarkJobs.push({ raw, width: img.width, height: img.height });
    }
    console.error(`prepared ${i + 1}/${captures.length} ${c.captureId}`);
  }

  // 5. Landmarks for every frame in one Python process.
  const landmarkResults = runPython(values.python!, workDir, "landmarks", landmarkJobs, ["--model", values.model!]);

  // 5b. Optional SpatialPhys-Net ONNX arm (spatially-varying pure Bradford CAT).
  const spatialPhysOnnx = values["spatialphys-onnx"]?.trim() ?? "";
  const spatialPhysImages: Array<RgbaImage | null> = prepared.map(() => null);
  if (spatialPhysOnnx) {
    const spJobs = captures.map((c, i) => {
      const rawIn = path.join(workDir, `${c.captureId}_masked_sp_in.rgba`);
      const rawOut = path.join(workDir, `${c.captureId}_masked_sp_out.rgba`);
      writeFileSync(rawIn, prepared[i].masked.rgba);
      return { raw: rawIn, out: rawOut, width: prepared[i].masked.width, height: prepared[i].masked.height };
    });
    const spJobsPath = path.join(workDir, "spatialphys_jobs.json");
    writeFileSync(spJobsPath, JSON.stringify(spJobs));
    const spTool = path.resolve(path.dirname(new URL(import.meta.url).pathname), "geophys_cc/spatialphys_onnx.py");
    const proc = spawnSync(
      values.python!,
      [spTool, "apply-batch", "--onnx", spatialPhysOnnx, "--jobs", spJobsPath],
      { encoding: "utf8" }
    );
    if (proc.status !== 0) {
      throw new Error(`spatialphys_onnx.py failed (${proc.status}): ${proc.stderr || proc.stdout}`);
    }
    for (let i = 0; i < spJobs.length; i++) {
      spatialPhysImages[i] = {
        rgba: new Uint8ClampedArray(readFileSync(spJobs[i].out)),
        width: spJobs[i].width,
        height: spJobs[i].height,
      };
    }
  }

  // 6. Pipeline arms, reference, products.
  const lines = [OUTPUT_COLUMNS.join(",")];
  let next = 0;
  for (const [i, c] of captures.entries()) {
    const p = prepared[i];
    const maskedDetection = toDetection(landmarkResults[next++], p.masked.width, p.masked.height);
    const refDetection = p.reference ? toDetection(landmarkResults[next++], p.reference.width, p.reference.height) : null;
    const notes = [...p.notes, `face=${maskedDetection.outcome}`];
    if (maskedDetection.landmarks) {
      const overlap = maskedDetection.landmarks.filter(([x, y]) =>
        insideChart(p.imageToGrid, x / p.scale, y / p.scale, MASK_MARGIN)
      ).length;
      if (overlap > 0) notes.push(`chart_mask_covers_landmarks=${overlap}`);
    }

    const ref = p.reference && refDetection ? runArm(p.reference, refDetection, "none") : null;
    const refUsable = ref && !ref.rejected ? ref : null;
    if (ref) notes.push(`ref_face=${ref.detection.outcome};ref_validity=${ref.validity}`);
    const refSkin = refUsable?.report.skinMetrics;
    const refTop3 = {
      foundation: refUsable ? top3(refUsable.report, products, "foundation") : "",
      lipstick: refUsable ? top3(refUsable.report, products, "lipstick") : "",
      blush: refUsable ? top3(refUsable.report, products, "blush") : "",
    };

    const armsToRun: Array<{ name: string; img: RgbaImage; wbMethod: WhiteBalanceMethod }> = PIPELINE_ARMS.map((arm) => ({
      name: arm,
      img: p.masked,
      wbMethod: arm,
    }));
    if (spatialPhysImages[i]) {
      armsToRun.push({ name: "spatialphys_v4", img: spatialPhysImages[i]!, wbMethod: "none" });
    }

    for (const { name: arm, img: armImg, wbMethod } of armsToRun) {
      const res = runArm(armImg, maskedDetection, wbMethod);
      const r = res.report;
      const skin = r.skinMetrics;
      const lip = r.lipMetrics.lipBaseLab;
      const topProb = Math.max(...Object.values(r.season.probabilities ?? {}).map(Number).filter(Number.isFinite));
      const show = !res.rejected; // the app withholds every product when the gate rejects
      const row: Record<string, string | number> = {
        capture_id: c.captureId,
        participant_id: c.participantId,
        illuminant_condition: c.light,
        wb_arm: c.wbArm,
        pipeline_arm: arm,
        app_commit: appCommit,
        catalog_sha256: catalogSha,
        estimated_cct_k: r4(r.whiteBalance.estimatedCctK),
        estimated_duv: r4(r.whiteBalance.signedDuv),
        valid_skin_pixel_count: r.skinEvidence.verifiedSkinPixels,
        rejected_by_validity_gate: res.rejected ? 1 : 0,
        skin_L: r4(skin.L_star),
        skin_a: r4(skin.a_star),
        skin_b: r4(skin.b_star),
        ref_skin_L: r4(refSkin?.L_star),
        ref_skin_a: r4(refSkin?.a_star),
        ref_skin_b: r4(refSkin?.b_star),
        skin_deltaE00_vs_ref: refSkin
          ? r4(ciede2000([refSkin.L_star, refSkin.a_star, refSkin.b_star], [skin.L_star, skin.a_star, skin.b_star]))
          : "",
        lip_base_L: r4(lip[0]),
        lip_base_a: r4(lip[1]),
        lip_base_b: r4(lip[2]),
        season: r.season.season,
        season_top_probability: r4(Number.isFinite(topProb) ? topProb : null),
        undertone: r.season.undertone,
        foundation_top3: show ? top3(r, products, "foundation") : "",
        foundation_ref_top3: refTop3.foundation,
        lipstick_top3: show ? top3(r, products, "lipstick") : "",
        lipstick_ref_top3: refTop3.lipstick,
        blush_top3: show ? top3(r, products, "blush") : "",
        blush_ref_top3: refTop3.blush,
        notes: [...notes, `validity=${res.validity}`].join(";"),
      };
      lines.push(OUTPUT_COLUMNS.map((col) => csvField(row[col])).join(","));
    }
  }
  writeFileSync(values.out!, lines.join("\n") + "\n");
  console.error(`wrote ${lines.length - 1} rows to ${values.out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
