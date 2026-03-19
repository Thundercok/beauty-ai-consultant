import assert from "node:assert/strict";
import test from "node:test";
import { hexToLab } from "./bradfordCat";
import {
  calibrateTargetsForVnBeautyIdeal,
  detectInitialFaceBox,
  runPortraitAnalysisPipeline,
  transformSkinLabToVnBeautyIdeal,
} from "./portraitPipeline";
import { isValidHexColor } from "./recommendationIntegrity";

test("transformSkinLabToVnBeautyIdeal lifts L*, reduces sallow b*, and boosts fresh chroma cleanly", () => {
  // Typical Vietnamese medium-warm skin with noticeable sallow yellow cast
  const mediumWarm = transformSkinLabToVnBeautyIdeal([61.5, 10.4, 21.8]);

  assert.equal(mediumWarm.profileId, "vn_luminous_fresh_v1");
  assert.ok(mediumWarm.deltaL > 2.0 && mediumWarm.deltaL <= 4.6, `Expected natural +L* lift, got ${mediumWarm.deltaL}`);
  assert.ok(mediumWarm.deltaB < -1.0, `Expected de-yellowing -b* shift, got ${mediumWarm.deltaB}`);
  assert.ok(mediumWarm.adjustedLab[2] >= 15.0, `Warm undertone floor must prevent ashy/grey skin, got b*=${mediumWarm.adjustedLab[2]}`);
  assert.ok(mediumWarm.deltaA > 0.5, `Expected subtle rosy +a* freshness lift, got ${mediumWarm.deltaA}`);
  assert.ok(mediumWarm.adjustedChroma >= mediumWarm.rawChroma, `Expected maintained/higher saturation C*ab, got ${mediumWarm.rawChroma} -> ${mediumWarm.adjustedChroma}`);
  assert.ok(mediumWarm.sallownessAfter < mediumWarm.sallownessBefore);
  assert.ok(mediumWarm.sallowReductionPct > 10);
  assert.equal(isValidHexColor(mediumWarm.rawHex), true);
  assert.equal(isValidHexColor(mediumWarm.adjustedHex), true);
  assert.ok(mediumWarm.adjustedItaDeg > mediumWarm.rawItaDeg);
});

test("transformSkinLabToVnBeautyIdeal applies highlight-safe shoulder compression on very fair skin", () => {
  const veryFair = transformSkinLabToVnBeautyIdeal([84.0, 7.5, 11.2]);
  const deeperWarm = transformSkinLabToVnBeautyIdeal([52.0, 12.2, 23.0]);

  assert.ok(veryFair.adjustedLab[0] <= 90.0, `Fair skin must not clip above L*=90, got ${veryFair.adjustedLab[0]}`);
  assert.ok(
    veryFair.deltaL < deeperWarm.deltaL,
    `Shoulder compression should lift fair skin (${veryFair.deltaL}) less than deeper/duller skin (${deeperWarm.deltaL})`
  );
  // Cool/low-b* fair skin should not turn blue/purple
  assert.ok(veryFair.adjustedLab[2] >= 8.5, `Expected natural b* floor, got ${veryFair.adjustedLab[2]}`);
  assert.equal(isValidHexColor(veryFair.adjustedHex), true);
  assert.equal(isValidHexColor(deeperWarm.adjustedHex), true);
});

test("calibrateTargetsForVnBeautyIdeal brightens and refreshes makeup targets deterministically", () => {
  const vnTransform = transformSkinLabToVnBeautyIdeal([62.0, 10.0, 21.0]);
  const rawTargets = {
    lip: "#B85252",
    blush: "#D98B94",
    eyeshadow: "#B89570",
  };
  const calibratedA = calibrateTargetsForVnBeautyIdeal(rawTargets, vnTransform);
  const calibratedB = calibrateTargetsForVnBeautyIdeal(rawTargets, vnTransform);

  assert.deepEqual(calibratedA, calibratedB);
  assert.equal(isValidHexColor(calibratedA.lip), true);
  assert.equal(isValidHexColor(calibratedA.blush), true);
  assert.equal(isValidHexColor(calibratedA.eyeshadow), true);

  const [rawLipL] = hexToLab(rawTargets.lip);
  const [calLipL] = hexToLab(calibratedA.lip);
  const [rawBlushL] = hexToLab(rawTargets.blush);
  const [calBlushL] = hexToLab(calibratedA.blush);
  assert.ok(calLipL >= rawLipL, "Calibrated lip target should be at least as luminous as raw target");
  assert.ok(calBlushL >= rawBlushL, "Calibrated blush target should be at least as luminous as raw target");
});

test("runPortraitAnalysisPipeline attaches deterministic vnBeautyTransform to skinMetrics", () => {
  const width = 96;
  const height = 112;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = (x - width * 0.5) / (width * 0.25);
      const dy = (y - height * 0.45) / (height * 0.3);
      if (dx * dx + dy * dy <= 1) {
        rgba[idx] = 206;
        rgba[idx + 1] = 162;
        rgba[idx + 2] = 128;
        rgba[idx + 3] = 255;
      } else {
        rgba[idx] = 210;
        rgba[idx + 1] = 210;
        rgba[idx + 2] = 210;
        rgba[idx + 3] = 255;
      }
    }
  }

  const box = detectInitialFaceBox(rgba, width, height);
  const report1 = runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "planckian_grey_edge",
    occasion: "daily",
    texture: "combination",
    seed: "vn-color-test",
  });
  const report2 = runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "planckian_grey_edge",
    occasion: "daily",
    texture: "combination",
    seed: "vn-color-test",
  });

  assert.ok(report1.skinMetrics.vnBeautyTransform);
  assert.deepEqual(report1.skinMetrics.vnBeautyTransform, report2.skinMetrics.vnBeautyTransform);
  assert.ok(report1.skinMetrics.vnBeautyTransform.deltaL > 0);
  assert.ok(report1.skinMetrics.vnBeautyTransform.deltaB < 0);
});
