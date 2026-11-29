import assert from "node:assert/strict";
import test from "node:test";
import {
  FIXED_SUITE_SEED,
  buildDevDiagnosticsSnapshot,
  buildLightingBiasChartData,
  buildPrngPreviewState,
  diffSeededSuiteRuns,
  isDevConsoleShortcut,
  summarizeSeededSuiteRun,
  type SeededSuitePresetOutcome,
} from "./devConsoleState";
import { DEFAULT_PIPELINE_SEED, normalizeSeed, toHex32 } from "./seededPrng";

test("isDevConsoleShortcut matches Ctrl+Shift+D, Cmd+Shift+D, Alt+Shift+D, and Ctrl+` but ignores inputs", () => {
  assert.equal(
    isDevConsoleShortcut({ key: "D", code: "KeyD", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }),
    true
  );
  assert.equal(
    isDevConsoleShortcut({ key: "d", code: "KeyD", ctrlKey: false, metaKey: true, shiftKey: true, altKey: false }),
    true
  );
  assert.equal(
    isDevConsoleShortcut({ key: "D", code: "KeyD", ctrlKey: false, metaKey: false, shiftKey: true, altKey: true }),
    true
  );
  assert.equal(
    isDevConsoleShortcut({ key: "`", code: "Backquote", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }),
    true
  );
  // Plain key or inside input element must not trigger
  assert.equal(
    isDevConsoleShortcut({ key: "d", code: "KeyD", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }),
    false
  );
  assert.equal(
    isDevConsoleShortcut({
      key: "D",
      code: "KeyD",
      ctrlKey: true,
      metaKey: false,
      shiftKey: true,
      altKey: false,
      targetTagName: "INPUT",
    }),
    false
  );
});

test("buildPrngPreviewState returns deterministic forked streams for default, explicit, and report seeds", () => {
  const defaultState = buildPrngPreviewState(null, null);
  assert.equal(defaultState.seedSource, "default");
  assert.equal(defaultState.activeSeed, DEFAULT_PIPELINE_SEED);
  assert.equal(defaultState.activeSeedHex, toHex32(DEFAULT_PIPELINE_SEED));
  assert.equal(defaultState.streams.length, 4);

  const explicitA = buildPrngPreviewState("debug-seed-99", null);
  const explicitB = buildPrngPreviewState("debug-seed-99", null);
  assert.equal(explicitA.seedSource, "explicit");
  assert.equal(explicitA.activeSeed, normalizeSeed("debug-seed-99"));
  assert.deepEqual(explicitA.streams, explicitB.streams);

  const reportState = buildPrngPreviewState(null, {
    prngAlgorithm: "mulberry32",
    seed: 123456789,
    seedSource: "content_hash",
    inputHash: "075bcd15",
    outputHash: "deadbeef",
    randomDraws: 0,
  });
  assert.equal(reportState.seedSource, "content_hash");
  assert.equal(reportState.inputHash, "075bcd15");
  assert.equal(reportState.outputHash, "deadbeef");
});

test("buildDevDiagnosticsSnapshot serializes active parameters cleanly without a report", () => {
  const snap = buildDevDiagnosticsSnapshot(
    "42",
    {
      wbMethod: "planckian_grey_edge",
      catalogIlluminant: "D65",
      occasion: "daily",
      texture: "combination",
      landmarkStatus: "fallback",
      faceDetection: "pending",
      imageWidth: null,
      imageHeight: null,
      sourceLabel: null,
      faceBox: {
        centerX: 0.5,
        centerY: 0.44,
        faceWidth: 0.42,
        faceHeight: 0.54,
        jawRatio: 0.8,
        foreheadRatio: 1.0,
        lipCenterY: 0.59,
        lipWidth: 0.16,
      },
    },
    null
  );
  assert.equal(snap.measurements, null);
  assert.equal(snap.prng.seedSource, "explicit");
  assert.equal(snap.pipelineParams.wbMethod, "planckian_grey_edge");
});

test("summarizeSeededSuiteRun produces order-independent suite digest and diffSeededSuiteRuns detects drift", () => {
  assert.equal(FIXED_SUITE_SEED, "12345");
  const rowA: SeededSuitePresetOutcome = {
    presetId: "cafe_warm",
    label: "Quán cà phê tối",
    subtitle: "Đèn vàng",
    status: "ok",
    seed: normalizeSeed("12345"),
    inputHash: "11111111",
    outputHash: "aaaaaaaa",
    estimatedCctK: 3200,
    offLocusDeg: 1.2,
    signedDuv: 0.0012,
    duvTint: "neutral",
    duvCorrectionApplied: false,
    sideShadowAsymmetry: 0.12,
    shadowSideFiltered: false,
    lightingCondition: "warm_indoor",
    skinLab: [60, 14, 18],
    itaDeg: 29,
    season: "Warm Autumn",
    resolutionLevel: "undertone",
    undertone: "Warm (Golden)",
    faceShape: "Oval",
    landmarkSource: "mediapipe_468",
    landmarkCount: 478,
    verifiedSkinPixels: 18000,
    targetLipHex: "#B85C70",
    durationMs: 40,
  };
  const rowB: SeededSuitePresetOutcome = {
    ...rowA,
    presetId: "office_cool",
    label: "Đèn văn phòng",
    inputHash: "22222222",
    outputHash: "bbbbbbbb",
    estimatedCctK: 6800,
    signedDuv: 0.0074,
    duvTint: "green",
    duvCorrectionApplied: true,
    lightingCondition: "cool_fluorescent",
  };

  const s1 = summarizeSeededSuiteRun([rowA, rowB], FIXED_SUITE_SEED, "planckian_grey_edge");
  const s2 = summarizeSeededSuiteRun([rowB, rowA], FIXED_SUITE_SEED, "planckian_grey_edge");
  assert.equal(s1.suiteHash, s2.suiteHash);
  assert.equal(s1.passedPresets, 2);

  const sameDiff = diffSeededSuiteRuns(s1, s2);
  assert.equal(sameDiff.comparable, true);
  assert.equal(sameDiff.identical, true);
  assert.deepEqual(sameDiff.changedPresetIds, []);

  const drifted = summarizeSeededSuiteRun(
    [rowA, { ...rowB, outputHash: "cccccccc" }],
    FIXED_SUITE_SEED,
    "planckian_grey_edge"
  );
  const driftDiff = diffSeededSuiteRuns(s1, drifted);
  assert.equal(driftDiff.identical, false);
  assert.deepEqual(driftDiff.changedPresetIds, ["office_cool"]);
});

test("buildLightingBiasChartData detects green/magenta skew, warm/cool CCT drift, and ANSI ±0.006 compliance", () => {
  const empty = buildLightingBiasChartData([]);
  assert.equal(empty.summary.count, 0);
  assert.equal(empty.summary.tintBiasStatus, "none");

  const greenSkew = buildLightingBiasChartData([
    {
      id: "cafe_warm",
      label: "cafe_warm",
      estimatedCctK: 3400,
      signedDuv: 0.0025,
      offLocusDeg: 1.0,
      duvTint: "green",
      duvCorrectionApplied: true,
      lightingCondition: "warm_indoor",
    },
    {
      id: "office_cool",
      label: "office_cool",
      estimatedCctK: 5200,
      signedDuv: 0.0095,
      offLocusDeg: 3.1,
      duvTint: "green",
      duvCorrectionApplied: true,
      lightingCondition: "cool_fluorescent",
    },
  ]);

  assert.equal(greenSkew.summary.count, 2);
  assert.equal(greenSkew.summary.tintBiasStatus, "green_bias");
  assert.equal(greenSkew.summary.cctBiasStatus, "warm_drift");
  assert.equal(greenSkew.summary.meanCctK, 4300);
  assert.equal(greenSkew.summary.meanSignedDuv, 0.006);
  assert.equal(greenSkew.summary.ansiInBandCount, 1);
  assert.ok(greenSkew.points.every((p) => p.xNorm >= 0 && p.xNorm <= 1 && p.yNorm >= 0 && p.yNorm <= 1));

  const magentaSkew = buildLightingBiasChartData([
    {
      id: "led_pink",
      label: "led_pink",
      estimatedCctK: 6600,
      signedDuv: -0.0082,
      offLocusDeg: 2.8,
      duvTint: "magenta",
      duvCorrectionApplied: true,
      lightingCondition: "daylight",
    },
  ]);
  assert.equal(magentaSkew.summary.tintBiasStatus, "magenta_bias");
  assert.equal(magentaSkew.summary.cctBiasStatus, "neutral_d65");
  assert.equal(magentaSkew.summary.ansiInBandCount, 0);
});
