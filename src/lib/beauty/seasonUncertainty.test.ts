import assert from "node:assert/strict";
import test from "node:test";
import { hexToLab } from "./bradfordCat";
import {
  SEASON_GAUSSIAN_PROTOTYPES,
  classifySeason,
  seasonFamily,
  seasonSigmaForLight,
} from "./faceAnalysis";
import type { SeasonClassification } from "./types";
import { blendTargetColorsLab, ciede2000 } from "./productMatcher";

type Lab = [number, number, number];

/**
 * Skin L*a*b* the pipeline measured on two bundled portraits after re-lighting them to
 * 2700K, 3500K, 4000K and 5000K, then the untouched photo (last row). Exposure was metered on
 * the face, like a phone camera does. Two cast models: per-channel RGB gain and Bradford.
 */
const RELIT: Record<string, { cct: number[]; lab: Lab[] }> = {
  "sample/rgb": {
    cct: [2700, 3500, 4000, 5000, 6504],
    lab: [
      [52.47, 24.62, 22.46],
      [55.27, 18.11, 15],
      [57.27, 16.5, 14.46],
      [62.79, 13.03, 16.38],
      [66.47, 12.34, 15.71],
    ],
  },
  "sample/bradford": {
    cct: [2700, 3500, 4000, 5000, 6504],
    lab: [
      [52.54, 18.25, 28.75],
      [55.9, 13.54, 18],
      [58.02, 12.82, 15.73],
      [63.07, 11.39, 16.82],
      [66.47, 12.34, 15.71],
    ],
  },
  "tan/rgb": {
    cct: [2700, 3500, 4000, 5000, 6504],
    lab: [
      [50.16, 23.64, 16.97],
      [51.9, 22, 22.87],
      [52.36, 20.78, 23.14],
      [53.26, 17.57, 21.79],
      [54.24, 15.59, 19.92],
    ],
  },
  "tan/bradford": {
    cct: [2700, 3500, 4000, 5000, 6504],
    lab: [
      [49.81, 18.11, 24.45],
      [51.84, 17.83, 25.31],
      [52.36, 17.67, 24.76],
      [53.33, 16.08, 22.78],
      [54.24, 15.59, 19.92],
    ],
  },
};

function targets(lab: Lab, cct?: number): Lab[] {
  const season = classifySeason(lab[0], lab[1], lab[2], cct);
  return Object.values(blendTargetColorsLab(season.probabilities)).map(hexToLab);
}

const worstSlot = (a: Lab[], b: Lab[]) => Math.max(...a.map((v, k) => ciede2000(v, b[k])));

test("season likelihoods widen as the light moves away from daylight", () => {
  const daylight = seasonSigmaForLight(6504);
  const office = seasonSigmaForLight(4000);
  const tungsten = seasonSigmaForLight(2700);
  for (let k = 0; k < 3; k++) {
    assert.ok(daylight[k] < office[k] && office[k] < tungsten[k], `feature ${k}`);
  }
  // Unknown light keeps only the residual-error floor.
  assert.deepEqual(seasonSigmaForLight(null), seasonSigmaForLight(6504));
});

test("lighting-aware posteriors keep product targets closer to the daylight result", () => {
  let fixedError = 0;
  let awareError = 0;
  let n = 0;
  for (const { cct, lab } of Object.values(RELIT)) {
    const fixedDaylight = targets(lab[4]);
    const awareDaylight = targets(lab[4], cct[4]);
    for (let i = 0; i < 4; i++) {
      fixedError += worstSlot(targets(lab[i]), fixedDaylight);
      awareError += worstSlot(targets(lab[i], cct[i]), awareDaylight);
      n++;
    }
  }
  fixedError /= n;
  awareError /= n;
  // Measured: about 9.4 ΔE00 with fixed widths and 6.3 with lighting-aware ones.
  assert.ok(
    awareError < fixedError * 0.85,
    `aware ${awareError.toFixed(2)} vs fixed ${fixedError.toFixed(2)}`
  );
});

test("daylight photos keep their personalised targets", () => {
  for (const { lab } of Object.values(RELIT)) {
    const before = targets(lab[4]);
    const after = targets(lab[4], 6504);
    assert.ok(
      worstSlot(before, after) < 1.5,
      `daylight target moved ${worstSlot(before, after).toFixed(2)}`
    );
  }
});

/** Does a claim made under a lamp say something the daylight photo of the same face does not? */
function contradicts(lamp: SeasonClassification, daylight: SeasonClassification): boolean {
  const r = lamp.resolution;
  if (r.level === "season") return lamp.season !== daylight.season;
  if (r.level === "family") return r.family !== seasonFamily(daylight.season);
  if (r.level === "undertone") return r.warm !== daylight.warmProbability >= 0.5;
  return false;
}

test("the verdict only goes as far as the photo supports", () => {
  let alwaysSeasonWrong = 0;
  let resolvedWrong = 0;
  for (const { cct, lab } of Object.values(RELIT)) {
    const daylight = classifySeason(lab[4][0], lab[4][1], lab[4][2], cct[4]);
    for (let i = 0; i < 4; i++) {
      const lamp = classifySeason(lab[i][0], lab[i][1], lab[i][2], cct[i]);
      if (lamp.season !== daylight.season) alwaysSeasonWrong++;
      if (contradicts(lamp, daylight)) resolvedWrong++;
    }
  }
  // Naming one of 12 seasons every time disagreed with daylight on 12 of these 16 photos.
  assert.ok(alwaysSeasonWrong >= 10, `always-season disagreed ${alwaysSeasonWrong}/16`);
  assert.ok(resolvedWrong <= 2, `resolved verdict contradicted daylight ${resolvedWrong}/16`);
});

test("a clear colour is still named", () => {
  const [L, h, C] = SEASON_GAUSSIAN_PROTOTYPES["Deep Winter"];
  const rad = (h * Math.PI) / 180;
  const result = classifySeason(L, C * Math.cos(rad), C * Math.sin(rad), 6504);
  assert.equal(result.resolution.level, "season");
  assert.equal(result.season, "Deep Winter");
  assert.equal(result.isBorderline, false);
});

test("skin between warm and cool is called neutral, not forced into a season", () => {
  // The bundled sample portrait in daylight: hue sits on the warm/cool boundary.
  const result = classifySeason(66.47, 12.34, 15.71, 6504);
  assert.equal(result.resolution.level, "neutral");
  assert.equal(result.isBorderline, true);
});
