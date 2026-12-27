import test from "node:test";
import assert from "node:assert/strict";
import { SKIN_SHADES, applySkinShadePick } from "./skinShadePick";
import { computeAnalysisConfidence } from "./analysisConfidence";
import { buildShiftedReports, isBrightnessUntrusted } from "./shadeStability";
import { makeSyntheticReport } from "./testFixtures";

test("9 swatches, even in L* from 86 to 30, natural hue and chroma", () => {
  assert.equal(SKIN_SHADES.length, 9);
  assert.equal(new Set(SKIN_SHADES.map((s) => s.id)).size, 9);
  assert.equal(SKIN_SHADES[0].lab[0], 86);
  assert.equal(SKIN_SHADES[8].lab[0], 30);
  for (let i = 1; i < 9; i++) {
    assert.ok(Math.abs(SKIN_SHADES[i - 1].lab[0] - SKIN_SHADES[i].lab[0] - 7) < 1e-9);
  }
  for (const s of SKIN_SHADES) {
    assert.ok(s.lab[1] >= 8 && s.lab[1] <= 14, `a* ${s.lab[1]}`);
    assert.ok(s.lab[2] >= 14 && s.lab[2] <= 22, `b* ${s.lab[2]}`);
    assert.match(s.hex, /^#[0-9a-f]{6}$/i);
  }
});

test("a pick sets the skin L* and scales skin and lip Lab together", () => {
  const report = makeSyntheticReport({ skinLab: [65, 11, 14], lipLab: [52, 20, 9] });
  const pick = SKIN_SHADES[2];
  const out = applySkinShadePick(report, pick.id);
  const k = (pick.lab[0] + 16) / (65 + 16);
  assert.ok(Math.abs(out.skinMetrics.L_star - pick.lab[0]) < 1e-9);
  assert.ok(Math.abs(out.skinMetrics.a_star - 11 * k) < 1e-9);
  assert.ok(Math.abs(out.skinMetrics.b_star - 14 * k) < 1e-9);
  const lip = out.lipMetrics.lipBaseLab;
  assert.ok(Math.abs(lip[0] - ((52 + 16) * k - 16)) < 1e-9);
  assert.ok(Math.abs(lip[1] - 20 * k) < 1e-9);
  assert.ok(Math.abs(lip[2] - 9 * k) < 1e-9);
  assert.notEqual(out.lipMetrics.lipBaseHex, report.lipMetrics.lipBaseHex);
  // original untouched
  assert.equal(report.skinMetrics.L_star, 65);
});

test("ITA, season and blended targets are rebuilt from the picked colour", () => {
  const report = makeSyntheticReport({});
  const out = applySkinShadePick(report, SKIN_SHADES[8].id);
  assert.notEqual(out.skinMetrics.ITA_deg, report.skinMetrics.ITA_deg);
  assert.ok(out.skinMetrics.ITA_deg < 28);
  const sum = Object.values(out.season.probabilities).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6);
  assert.notDeepEqual(out.blendedTargets, report.blendedTargets);
});

test("brightness diagnostics: sigma 3, not clamped, from the user", () => {
  const report = makeSyntheticReport({ brightnessUncertaintyL: 7, exposureGain: 1.8 });
  const out = applySkinShadePick(report, SKIN_SHADES[4].id);
  const b = out.whiteBalance.brightness!;
  assert.equal(b.brightnessUncertaintyL, 3);
  assert.equal(b.exposureGainClamped, false);
  assert.equal(b.brightnessFromUser, true);
  assert.equal(out.season.brightnessUncertaintyL, 3);
  assert.equal(isBrightnessUntrusted(out), false);
  // the shifted copies move L* by 2 sigma = 6
  const dLs = new Set(buildShiftedReports(out).map((c) => Math.abs(c.shift.dL)));
  assert.deepEqual([...dLs].sort((a, b) => a - b), [0, 6]);
});

test("a pick on a report without brightness diagnostics still works", () => {
  const report = makeSyntheticReport({});
  const bare = { ...report, whiteBalance: { ...report.whiteBalance, brightness: undefined } };
  const out = applySkinShadePick(bare, SKIN_SHADES[1].id);
  assert.equal(out.whiteBalance.brightness?.brightnessFromUser, true);
  assert.equal(out.whiteBalance.brightness?.brightnessUncertaintyL, 3);
});

test("an unknown id changes nothing", () => {
  const report = makeSyntheticReport({});
  assert.equal(applySkinShadePick(report, "nope"), report);
});

test("a picked brightness is never certain, even on an otherwise perfect photo", () => {
  const report = makeSyntheticReport({ brightnessUncertaintyL: 1.5, whitePaperDetected: true });
  assert.equal(computeAnalysisConfidence(report).isCertain, true);
  const out = applySkinShadePick(report, SKIN_SHADES[3].id);
  const c = computeAnalysisConfidence(out);
  assert.equal(c.isCertain, false);
  assert.ok(c.score < c.threshold);
});

test("a pick also overrides a photo pool that says good", () => {
  const report = makeSyntheticReport({ brightnessUncertaintyL: 1.5, whitePaperDetected: true });
  const withPool = { ...report, pool: { state: "good" } } as unknown as typeof report;
  assert.equal(computeAnalysisConfidence(withPool).isCertain, true);
  const out = applySkinShadePick(withPool, SKIN_SHADES[3].id);
  assert.equal(computeAnalysisConfidence(out).isCertain, false);
});
