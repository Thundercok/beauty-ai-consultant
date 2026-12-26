import test from "node:test";
import assert from "node:assert/strict";
import { computeAnalysisConfidence } from "./analysisConfidence";
import { ciede2000 } from "./productMatcher";
import { computeLightingDiversity } from "./multiLightFusion";
import { mergePhotoPool, POOL_GIVE_UP_AFTER, POOL_SAME_LIGHT_DIVERSITY } from "./photoPool";
import { makeSyntheticReport } from "./testFixtures";
import type { ConsultationReport } from "./types";

const OPTS = { occasion: "daily", texture: "combination" } as const;

function clamped(r: ConsultationReport): ConsultationReport {
  return {
    ...r,
    whiteBalance: {
      ...r.whiteBalance,
      brightness: {
        ...r.whiteBalance.brightness!,
        exposureGain: 4.6,
        logExposureGain: Math.log(4.6),
        exposureGainClamped: true,
        exposureGainClampSide: "dark",
        unrecoveredLogGain: 0.2,
      },
    },
  };
}

/** Same skin but captured in a clearly different light (warmer lamp, brighter exposure, other side). */
const OTHER_LIGHT = {
  illuminantLinear: [1.14, 1.0, 0.82] as [number, number, number],
  exposureGain: 1.45,
  sideShadowAsymmetry: 0.3,
};

/** Four clearly different lights, for tests that need several independent photos. */
const LIGHTS = [
  {},
  OTHER_LIGHT,
  { illuminantLinear: [0.86, 1.0, 1.15] as [number, number, number], exposureGain: 0.8, sideShadowAsymmetry: 0.12 },
  { illuminantLinear: [1.25, 1.0, 0.7] as [number, number, number], exposureGain: 2.0, sideShadowAsymmetry: 0.2 },
];

const lab = (r: ConsultationReport): [number, number, number] => [
  r.skinMetrics.L_star,
  r.skinMetrics.a_star,
  r.skinMetrics.b_star,
];

test("a photo is unusable without real skin, full mesh, recovered brightness, low uncertainty or with a severe cast", () => {
  const good = makeSyntheticReport({ skinLab: [65, 11, 14] });
  const noSkin = makeSyntheticReport({ skinLab: [65, 11, 14] });
  noSkin.skinEvidence = { ...noSkin.skinEvidence, usedRegionFallback: true };
  const noMesh = makeSyntheticReport({ skinLab: [65, 11, 14], landmarkSource: "fallback_box" });
  const dark = clamped(makeSyntheticReport({ skinLab: [65, 11, 14], exposureGain: 4.6 }));
  const unsure = makeSyntheticReport({ skinLab: [65, 11, 14], brightnessUncertaintyL: 6 });
  const cast = makeSyntheticReport({ skinLab: [65, 11, 14], offLocusDeg: 9.5 });

  const pool = mergePhotoPool([good, noSkin, noMesh, dark, unsure, cast], OPTS);
  assert.deepEqual(
    pool.photos.map((p) => p.used),
    [true, false, false, false, false, false]
  );
  assert.equal(pool.photos.length, 6, "unusable photos stay in the list");
  assert.equal(pool.photos[0].reasonVi, null);
  for (const p of pool.photos.slice(1)) {
    assert.ok(p.reasonVi && p.reasonVi.length > 10, "plain Vietnamese reason");
  }
});

test("one-sided shadow alone does not make a photo unusable", () => {
  const shadow = makeSyntheticReport({ sideShadowAsymmetry: 0.34, lightingCondition: "side_lit", brightnessUncertaintyL: 3 });
  const pool = mergePhotoPool([shadow], OPTS);
  assert.equal(pool.photos[0].used, true);
});

test("unusable photos are never mixed into the colour", () => {
  const good = makeSyntheticReport({ skinLab: [65, 11, 14], lipLab: [52, 20, 9] });
  const bad = clamped(makeSyntheticReport({ skinLab: [50, 16, 20], lipLab: [40, 28, 14], exposureGain: 4.6 }));
  const pool = mergePhotoPool([bad, good], OPTS);
  assert.deepEqual(lab(pool.merged!), lab(good));
  assert.deepEqual(pool.merged!.lipMetrics.lipBaseLab, good.lipMetrics.lipBaseLab);
});

test("usable photos merge in CIELAB weighted by 1 / uncertainty squared (skin and lips)", () => {
  const a = makeSyntheticReport({ skinLab: [60, 10, 12], lipLab: [50, 20, 8], brightnessUncertaintyL: 1.5 });
  const b = makeSyntheticReport({ skinLab: [64, 12, 14], lipLab: [54, 22, 10], brightnessUncertaintyL: 3, ...OTHER_LIGHT });
  const pool = mergePhotoPool([a, b], OPTS);
  // weights 1/4 : 1/16 = 0.8 : 0.2
  const m = pool.merged!;
  assert.ok(Math.abs(m.skinMetrics.L_star - (0.8 * 60 + 0.2 * 64)) < 0.1);
  assert.ok(Math.abs(m.skinMetrics.a_star - (0.8 * 10 + 0.2 * 12)) < 0.1);
  assert.ok(Math.abs(m.skinMetrics.b_star - (0.8 * 12 + 0.2 * 14)) < 0.1);
  assert.ok(Math.abs(m.lipMetrics.lipBaseLab[0] - (0.8 * 50 + 0.2 * 54)) < 0.1);
  assert.ok(Math.abs(m.lipMetrics.lipBaseLab[2] - (0.8 * 8 + 0.2 * 10)) < 0.1);
  assert.equal(pool.mergedCount, 2);
});

test("with 3 or more photos, one far from the median colour is left out", () => {
  const a = makeSyntheticReport({ skinLab: [64, 11, 14], ...LIGHTS[0] });
  const b = makeSyntheticReport({ skinLab: [65, 11.5, 14.5], ...LIGHTS[1] });
  const c = makeSyntheticReport({ skinLab: [64.5, 11.2, 14.2], ...LIGHTS[2] });
  const far = makeSyntheticReport({ skinLab: [50, 18, 24], ...LIGHTS[3] });
  const pool = mergePhotoPool([a, b, far, c], OPTS);
  assert.equal(pool.photos[2].used, false);
  assert.ok(pool.photos[2].reasonVi);
  assert.equal(pool.mergedCount, 3);
  assert.ok(ciede2000(lab(pool.merged!), lab(b)) < 2, "merged colour ignores the outlier");
});

test("an outlier is only left out while at least 2 photos remain", () => {
  const photos = [50, 62, 74].map((L, i) => makeSyntheticReport({ skinLab: [L, 11, 14], ...LIGHTS[i] }));
  const pool = mergePhotoPool(photos, OPTS);
  assert.ok(pool.mergedCount >= 2);
  assert.equal(pool.state, "need_more");
});

test("state is good when 2 usable photos are each within 4 dE00 of the merged colour", () => {
  const a = makeSyntheticReport({ skinLab: [64, 11, 14], sideShadowAsymmetry: 0.3, brightnessUncertaintyL: 3 });
  const b = makeSyntheticReport({ skinLab: [65.5, 11.5, 14.8], brightnessUncertaintyL: 3, ...OTHER_LIGHT });
  assert.equal(computeAnalysisConfidence(a).isCertain, false, "neither is certain alone");
  const pool = mergePhotoPool([a, b], OPTS);
  assert.equal(pool.state, "good");
  assert.equal(computeAnalysisConfidence(pool.merged!).isCertain, true);
});

test("a single photo certain by itself is good; a disagreeing usable photo makes it need_more", () => {
  const good = makeSyntheticReport({ skinLab: [65, 11, 14] });
  assert.equal(computeAnalysisConfidence(good).isCertain, true);
  assert.equal(mergePhotoPool([good], OPTS).state, "good");

  const dark = clamped(makeSyntheticReport({ skinLab: [50, 16, 20], exposureGain: 4.6 }));
  assert.equal(mergePhotoPool([good, dark], OPTS).state, "good", "unusable photo cannot disagree");

  const other = makeSyntheticReport({ skinLab: [56, 14, 19], brightnessUncertaintyL: 3, sideShadowAsymmetry: 0.3 });
  const pool = mergePhotoPool([good, other], OPTS);
  assert.equal(pool.state, "need_more");
  assert.equal(computeAnalysisConfidence(pool.merged!).isCertain, false);
});

test("a single photo that is usable but not certain is need_more", () => {
  const shaded = makeSyntheticReport({ sideShadowAsymmetry: 0.32, brightnessUncertaintyL: 3 });
  assert.equal(computeAnalysisConfidence(shaded).isCertain, false);
  assert.equal(mergePhotoPool([shaded], OPTS).state, "need_more");
});

test("two dark photos never become certain", () => {
  const a = clamped(makeSyntheticReport({ skinLab: [60, 11, 14], exposureGain: 4.6, brightnessUncertaintyL: 2.1 }));
  const b = clamped(makeSyntheticReport({ skinLab: [61, 11.5, 14.5], exposureGain: 4.6, brightnessUncertaintyL: 2.1 }));
  const pool = mergePhotoPool([a, b], OPTS);
  assert.equal(pool.state, "need_more");
  assert.equal(pool.mergedCount, 0);
  assert.equal(computeAnalysisConfidence(pool.merged!).isCertain, false);
});

test("the certainty gate follows the pool state", () => {
  const good = makeSyntheticReport({ skinLab: [65, 11, 14] });
  const g = mergePhotoPool([good], OPTS);
  assert.equal(computeAnalysisConfidence(g.merged!).isCertain, g.state === "good");
  const n = mergePhotoPool([makeSyntheticReport({ sideShadowAsymmetry: 0.32, brightnessUncertaintyL: 3 })], OPTS);
  assert.equal(computeAnalysisConfidence(n.merged!).isCertain, false);
  assert.ok(computeAnalysisConfidence(n.merged!).score < 75);
});

test("need_more gives a tip, good gives none, and the tip changes as photos stay dark", () => {
  const dark1 = clamped(makeSyntheticReport({ exposureGain: 4.6 }));
  const dark2 = clamped(makeSyntheticReport({ exposureGain: 4.6, skinLab: [61, 11, 14] }));
  const t1 = mergePhotoPool([dark1], OPTS).nextTipVi;
  const t2 = mergePhotoPool([dark1, dark2], OPTS).nextTipVi;
  assert.ok(t1 && t2);
  assert.notEqual(t1, t2);
  assert.ok(t1!.includes("cửa sổ"));
  assert.equal(mergePhotoPool([makeSyntheticReport({})], OPTS).nextTipVi, null);

  const shadow = makeSyntheticReport({ sideShadowAsymmetry: 0.32, brightnessUncertaintyL: 3 });
  assert.ok(mergePhotoPool([shadow], OPTS).nextTipVi!.includes("xoay"));
});

test("after 6 photos without good the pool says it cannot judge and suggests daylight or white paper", () => {
  const darks = Array.from({ length: POOL_GIVE_UP_AFTER }, (_, i) =>
    clamped(makeSyntheticReport({ skinLab: [60 + i * 0.2, 11, 14], exposureGain: 4.6 }))
  );
  const five = mergePhotoPool(darks.slice(0, POOL_GIVE_UP_AFTER - 1), OPTS);
  assert.equal(five.cannotJudge, false);
  assert.equal(five.giveUpVi, null);
  const six = mergePhotoPool(darks, OPTS);
  assert.equal(six.state, "need_more");
  assert.equal(six.cannotJudge, true);
  assert.ok(six.giveUpVi!.includes("giấy trắng"));
  assert.ok(six.giveUpVi!.includes("ánh sáng ban ngày"));
  // no limit is forced: a 7th good photo is still accepted and can reach good
  const seven = mergePhotoPool([...darks, makeSyntheticReport({})], OPTS);
  assert.equal(seven.state, "good");
  assert.equal(seven.cannotJudge, false);
});

test("an empty pool has no merged report", () => {
  const pool = mergePhotoPool([], OPTS);
  assert.equal(pool.merged, null);
  assert.equal(pool.state, "need_more");
});

// ---- Same light counts as one vote ----

const shaded = (extra: Parameters<typeof makeSyntheticReport>[0] = {}) =>
  makeSyntheticReport({ skinLab: [64, 11, 14], sideShadowAsymmetry: 0.3, brightnessUncertaintyL: 3, ...extra });

test("the test lights really are different from each other (shared diversity measure)", () => {
  for (let i = 0; i < LIGHTS.length; i += 1) {
    for (let j = i + 1; j < LIGHTS.length; j += 1) {
      const d = computeLightingDiversity(
        makeSyntheticReport(LIGHTS[i]),
        makeSyntheticReport(LIGHTS[j])
      );
      assert.ok(d >= POOL_SAME_LIGHT_DIVERSITY, `lights ${i} and ${j}: ${d}`);
    }
  }
  const same = computeLightingDiversity(makeSyntheticReport({}), makeSyntheticReport({ skinLab: [60, 9, 12] }));
  assert.equal(same, 0);
});

test("two photos in the same light do not confirm each other, even when they agree", () => {
  const a = shaded();
  const b = shaded({ skinLab: [64.5, 11.2, 14.3] });
  const pool = mergePhotoPool([a, b], OPTS);
  assert.equal(pool.state, "need_more");
  assert.equal(pool.mergedCount, 1, "one vote");
  assert.equal(pool.photos[1].used, false);
  assert.ok(pool.photos[1].reasonVi && pool.photos[1].reasonVi.includes("giống ảnh 1"));
  assert.ok(pool.nextTipVi!.includes("đổi chỗ"), "tip after a same-light pair is to change the place");
});

test("the same photo added twice or many times changes nothing", () => {
  const a = shaded();
  const once = mergePhotoPool([a], OPTS);
  for (const copies of [2, 3, 7]) {
    const many = mergePhotoPool(Array.from({ length: copies }, () => a), OPTS);
    assert.equal(many.state, once.state);
    assert.deepEqual(lab(many.merged!), lab(once.merged!));
    assert.deepEqual(many.merged!.lipMetrics.lipBaseLab, once.merged!.lipMetrics.lipBaseLab);
    assert.equal(many.merged!.season.season, once.merged!.season.season);
    assert.equal(many.merged!.season.brightnessUncertaintyL, once.merged!.season.brightnessUncertaintyL);
    assert.equal(many.mergedCount, 1);
    assert.equal(computeAnalysisConfidence(many.merged!).isCertain, computeAnalysisConfidence(once.merged!).isCertain);
  }
  // also for a photo that is already certain alone
  const c = makeSyntheticReport({});
  assert.deepEqual(lab(mergePhotoPool([c, c, c], OPTS).merged!), lab(mergePhotoPool([c], OPTS).merged!));
  assert.equal(mergePhotoPool([c, c], OPTS).state, "good");
});

test("a repeated photo does not stop a later, different light from confirming", () => {
  const a = shaded();
  const pool = mergePhotoPool([a, a, shaded({ skinLab: [65.5, 11.5, 14.8], ...OTHER_LIGHT })], OPTS);
  assert.equal(pool.state, "good");
  assert.equal(pool.mergedCount, 2);
  assert.equal(pool.photos[1].used, false);
});

test("the photo with the lowest uncertainty represents a same-light group", () => {
  const rough = shaded({ brightnessUncertaintyL: 3.5, skinLab: [63, 10.5, 13.5] });
  const fine = shaded({ brightnessUncertaintyL: 3, skinLab: [64, 11, 14] });
  const pool = mergePhotoPool([rough, fine], OPTS);
  assert.equal(pool.photos[0].used, false);
  assert.equal(pool.photos[1].used, true);
  assert.deepEqual(lab(pool.merged!), lab(fine));
});

test("a same-light photo that disagrees in colour still blocks 'good'", () => {
  const good = makeSyntheticReport({ skinLab: [65, 11, 14] });
  const sameLightOff = makeSyntheticReport({ skinLab: [56, 14, 19], brightnessUncertaintyL: 3 });
  assert.equal(mergePhotoPool([good, sameLightOff], OPTS).state, "need_more");
});

// ---- Base photo index ----

test("baseIndex tells which photo the merged picture comes from", () => {
  const rough = makeSyntheticReport({ skinLab: [64, 11, 14], sideShadowAsymmetry: 0.3, brightnessUncertaintyL: 3.5 });
  const clean = makeSyntheticReport({ skinLab: [64.5, 11.2, 14.2], brightnessUncertaintyL: 2.4, ...OTHER_LIGHT, sideShadowAsymmetry: 0.03 });
  const pool = mergePhotoPool([rough, clean], OPTS);
  assert.equal(pool.baseIndex, 1);
  assert.deepEqual(pool.merged!.whiteBalance.illuminantLinear, clean.whiteBalance.illuminantLinear, "merged report is built on photo 2");
  assert.equal(mergePhotoPool([clean, rough], OPTS).baseIndex, 0);
  assert.equal(mergePhotoPool([makeSyntheticReport({})], OPTS).baseIndex, 0);
  assert.equal(mergePhotoPool([], OPTS).baseIndex, null);
});

test("with no usable photo the base is photo 1", () => {
  const a = clamped(makeSyntheticReport({ exposureGain: 4.6 }));
  const b = clamped(makeSyntheticReport({ ...OTHER_LIGHT, exposureGain: 4.6 }));
  assert.equal(mergePhotoPool([a, b], OPTS).baseIndex, 0);
});

test("the base is never a photo that was left out", () => {
  const pretty = clamped(makeSyntheticReport({ exposureGain: 4.6 }));
  const usable = shaded({ ...OTHER_LIGHT });
  const pool = mergePhotoPool([pretty, usable], OPTS);
  assert.equal(pool.baseIndex, 1);
  assert.equal(pool.photos[pool.baseIndex!].used, true);
});
