import assert from "node:assert/strict";
import test from "node:test";
import { buildHonestDiagnosis } from "./honestDiagnosis";
import { detectInitialFaceBox, runPortraitAnalysisPipeline } from "./portraitPipeline";
import { analyzeVnFacialFeaturesFromReport } from "./vnFeatureAnalysis";

function buildSyntheticPortrait(r: number, g: number, b: number) {
  const width = 96;
  const height = 112;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = (x - width * 0.5) / (width * 0.25);
      const dy = (y - height * 0.45) / (height * 0.3);
      if (dx * dx + dy * dy <= 1) {
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = 255;
      } else {
        rgba[idx] = 220;
        rgba[idx + 1] = 212;
        rgba[idx + 2] = 200;
        rgba[idx + 3] = 255;
      }
    }
  }
  const box = detectInitialFaceBox(rgba, width, height);
  return runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "planckian_grey_edge",
    occasion: "daily",
    texture: "combination",
    seed: "honest-diagnosis-test",
  });
}

test("buildHonestDiagnosis caps upfront issues to 3 diverse domains and pairs every issue with a concrete fix", () => {
  const report = buildSyntheticPortrait(212, 168, 134);
  const features = analyzeVnFacialFeaturesFromReport(report);

  const bundleA = buildHonestDiagnosis(report, features);
  const bundleB = buildHonestDiagnosis(report, features);

  // Strictly deterministic
  assert.deepEqual(bundleA, bundleB);

  // Hard anti-overwhelm cap of 3 primary issues
  assert.equal(bundleA.topIssues.length, 3);
  assert.deepEqual(
    bundleA.topIssues.map((i) => i.rank),
    [1, 2, 3]
  );

  // Domain diversity: top 3 issues should cover 3 distinct domains
  const uniqueDomains = new Set(bundleA.topIssues.map((i) => i.domain));
  assert.equal(uniqueDomains.size, 3);

  // Secondary notes capped cleanly at <= 2
  assert.ok(bundleA.extraNotes.length <= 2);

  // Every issue has concise, natural Vietnamese critique + paired fix, zero lab jargon
  const forbiddenJargon = /\b(Delta\s*E|ΔE|ITA°|L\*a\*b\*|CIELAB|CCT|Duv)\b/i;
  assert.ok(bundleA.headlineVi.length <= 48, `Headline too wordy: ${bundleA.headlineVi}`);
  assert.ok(bundleA.fixHeadlineVi.length <= 54, `Fix headline too wordy: ${bundleA.fixHeadlineVi}`);
  for (const item of [...bundleA.topIssues, ...bundleA.extraNotes]) {
    assert.ok(item.roastTitleVi.trim().length > 8 && item.roastTitleVi.length <= 68);
    assert.ok(item.whyItHurtsVi.trim().length > 10 && item.whyItHurtsVi.length <= 100);
    assert.ok(item.fixTitleVi.trim().length > 8 && item.fixTitleVi.length <= 68);
    assert.ok(item.howToFixVi.trim().length > 10 && item.howToFixVi.length <= 105);
    assert.ok(item.fixAction.labelVi.trim().length > 4 && item.fixAction.labelVi.length <= 32);
    assert.equal(forbiddenJargon.test(item.roastTitleVi), false);
    assert.equal(forbiddenJargon.test(item.whyItHurtsVi), false);
    assert.equal(forbiddenJargon.test(item.fixTitleVi), false);
    assert.equal(forbiddenJargon.test(item.howToFixVi), false);
  }
  assert.equal(forbiddenJargon.test(bundleA.headlineVi), false);
  assert.equal(forbiddenJargon.test(bundleA.shareTeaserVi), false);
});

test("buildHonestDiagnosis adapts critique across warm vs cool complexion portraits", () => {
  const warmReport = buildSyntheticPortrait(208, 162, 122);
  const coolReport = buildSyntheticPortrait(214, 178, 184);

  const warmBundle = buildHonestDiagnosis(
    warmReport,
    analyzeVnFacialFeaturesFromReport(warmReport)
  );
  const coolBundle = buildHonestDiagnosis(
    coolReport,
    analyzeVnFacialFeaturesFromReport(coolReport)
  );

  assert.equal(warmBundle.topIssues.length, 3);
  assert.equal(coolBundle.topIssues.length, 3);
  assert.ok(warmBundle.shareTeaserVi.length > 10);
  assert.ok(coolBundle.shareFixTeaserVi.length > 10);

  for (const item of [...warmBundle.topIssues, ...coolBundle.topIssues]) {
    assert.ok(item.spotLabelVi.trim().length >= 3);
    assert.ok(item.detectedCueVi.trim().length >= 6);
    assert.ok(item.calloutLeadVi.trim().length >= 6);
    assert.ok(item.calloutHighlightVi.trim().length >= 6);
    assert.ok(item.spotlightZone.length >= 4);
  }
});

test("buildFaceSpotlightMap produces valid anatomical spotlight regions for every zone", async () => {
  const { buildFaceSpotlightMap } = await import("./faceSpotlight");
  const report = buildSyntheticPortrait(210, 166, 132);
  const box = detectInitialFaceBox(report.originalRgba, report.width, report.height);
  const map = buildFaceSpotlightMap({
    width: report.width,
    height: report.height,
    neuralLandmarks: report.neuralLandmarks,
    box,
    faceShape: report.faceShape.primary,
  });

  const zones = Object.values(map.regions);
  assert.equal(zones.length, 7);
  for (const region of zones) {
    assert.ok(region.ellipses.length >= 1);
    for (const el of region.ellipses) {
      assert.ok(Number.isFinite(el.cx) && Number.isFinite(el.cy));
      assert.ok(el.rx > 0 && el.ry > 0);
    }
    assert.ok(Number.isFinite(region.pin.x) && Number.isFinite(region.pin.y));
  }

  // hair_frame must flank the left & right side hair curtains (never circle the forehead center)
  const hair = map.regions.hair_frame;
  const nose = map.regions.nose;
  assert.equal(hair.ellipses.length, 2);
  assert.ok(hair.ellipses[0].cx < nose.ellipses[0].cx, "Left hair contour should sit left of face center");
  assert.ok(hair.ellipses[1].cx > nose.ellipses[0].cx, "Right hair contour should sit right of face center");

  const { computeSmartFaceViewport } = await import("./faceSpotlight");
  const vp = computeSmartFaceViewport({
    imgW: 640,
    imgH: 480,
    frameW: 360,
    frameH: 220,
    neuralLandmarks: null,
    box: {
      centerX: 0.5,
      centerY: 0.68,
      faceWidth: 0.34,
      faceHeight: 0.48,
      lipCenterY: 0.82,
      lipWidth: 0.14,
      jawRatio: 0.78,
      foreheadRatio: 0.82,
    },
  });
  assert.ok(vp !== null);
  assert.ok(vp.scale > 0);
  // Lips at y=0.82*480=393.6 must stay cleanly inside the 220px container height
  const lipScreenY = 0.82 * 480 * vp.scale + vp.offsetY;
  assert.ok(lipScreenY > 0 && lipScreenY < 220, `Lips clipped at screenY=${lipScreenY}`);
});

