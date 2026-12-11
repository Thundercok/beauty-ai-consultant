import assert from "node:assert/strict";
import test from "node:test";
import { rgbToLab } from "./bradfordCat";
import {
  analyzeNaturalHairColor,
  assessHairColorHarmony,
  classifyHairLab,
  detectHairColorFromReport,
} from "./hairColorAnalysis";
import { buildHonestDiagnosis } from "./honestDiagnosis";
import { detectInitialFaceBox, runPortraitAnalysisPipeline } from "./portraitPipeline";
import { analyzeVnFacialFeaturesFromReport } from "./vnFeatureAnalysis";

function buildPortraitWithHairColor(
  skinRgb: [number, number, number],
  hairRgb: [number, number, number],
  bgRgb: [number, number, number] = [232, 214, 184]
) {
  const width = 120;
  const height = 144;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const rx = width * 0.23;
  const ry = height * 0.28;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const inFace = dx * dx + dy * dy <= 1;

      // Hair crown above forehead + side curtains flanking left/right temples & cheeks
      const hdx = (x - cx) / (rx * 1.48);
      const hdy = (y - (cy - ry * 0.08)) / (ry * 1.38);
      const inHairShell = hdx * hdx + hdy * hdy <= 1 && y <= cy + ry * 1.15;

      let rgb: [number, number, number] = bgRgb;
      if (inFace) {
        rgb = skinRgb;
      } else if (inHairShell) {
        rgb = hairRgb;
      }

      rgba[idx] = rgb[0];
      rgba[idx + 1] = rgb[1];
      rgba[idx + 2] = rgb[2];
      rgba[idx + 3] = 255;
    }
  }

  const box = detectInitialFaceBox(rgba, width, height);
  return runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "planckian_grey_edge",
    occasion: "daily",
    texture: "combination",
    seed: "hair-color-test",
  });
}

test("classifyHairLab distinguishes jet black, dark espresso, copper orange, bleached blonde, and cool ash", () => {
  assert.equal(classifyHairLab(rgbToLab([24, 22, 24])).family, "natural_black");
  assert.equal(classifyHairLab(rgbToLab([82, 62, 50])).family, "dark_espresso");
  assert.equal(classifyHairLab(rgbToLab([168, 92, 46])).family, "copper_orange");
  assert.equal(classifyHairLab(rgbToLab([216, 188, 124])).family, "blonde_bleached");
  assert.equal(classifyHairLab(rgbToLab([108, 104, 102])).family, "cool_ash_brown");
  assert.equal(classifyHairLab(rgbToLab([122, 46, 56])).family, "burgundy_red");
});

test("detectHairColorFromReport measures real natural black hair without forehead or warm background leakage", () => {
  // Neutral/fair skin + jet-black hair + warm cafe background
  const report = buildPortraitWithHairColor([212, 174, 152], [22, 22, 24], [198, 146, 86]);
  const detected = detectHairColorFromReport(report);

  assert.equal(detected.detected, true);
  assert.ok(
    detected.family === "natural_black" || detected.family === "dark_espresso",
    `Expected dark natural hair, got ${detected.family} (${detected.labelVi}, L*=${detected.lab[0].toFixed(1)})`
  );
  assert.equal(assessHairColorHarmony(detected, report.season).status, "harmonious");
});

test("buildHonestDiagnosis does not claim black-haired portraits currently have bright orange-blonde hair", () => {
  const report = buildPortraitWithHairColor([212, 174, 152], [22, 22, 24], [198, 146, 86]);
  const features = analyzeVnFacialFeaturesFromReport(report);
  const bundle = buildHonestDiagnosis(report, features);

  const styleCard = [...bundle.topIssues, ...bundle.extraNotes].find(
    (item) => item.id === "style_hair_outfit_clash"
  );
  assert.ok(styleCard, "Expected style_hair_outfit_clash issue card");
  assert.ok(
    styleCard.detectedCueVi.includes("Đen tự nhiên") || styleCard.detectedCueVi.includes("Đen nâu trầm"),
    `Expected detectedCueVi to reflect real black hair, got: "${styleCard.detectedCueVi}"`
  );
  assert.ok(
    styleCard.calloutLeadVi.startsWith("Đừng nhuộm"),
    `Expected honest warning framing ("Đừng nhuộm ..."), got: "${styleCard.calloutLeadVi}"`
  );
});

test("detectHairColorFromReport and buildHonestDiagnosis flag genuinely clashing dyed copper-orange hair on cool skin", () => {
  const report = buildPortraitWithHairColor([216, 180, 188], [176, 94, 44], [224, 224, 228]);
  // Ensure hairMask includes the dyed side-hair curtains explicitly for controlled verification
  const hairMask = new Uint8Array(report.width * report.height);
  for (let i = 0; i < hairMask.length; i++) {
    if (report.faceHullMask[i] || report.foreheadMask?.[i] || report.skinMask[i]) continue;
    const o = i * 4;
    const r = report.originalRgba[o];
    const g = report.originalRgba[o + 1];
    const b = report.originalRgba[o + 2];
    if (r > 130 && g < 130 && b < 80) {
      hairMask[i] = 1;
    }
  }
  const patchedReport = {
    ...report,
    hairMask,
    season: {
      ...report.season,
      undertone: "Cool (Pink/Blue)" as const,
    },
  };

  const detected = detectHairColorFromReport(patchedReport);
  assert.equal(detected.detected, true);
  assert.equal(detected.family, "copper_orange");
  assert.equal(assessHairColorHarmony(detected, patchedReport.season).status, "clashing");

  const bundle = buildHonestDiagnosis(
    patchedReport,
    analyzeVnFacialFeaturesFromReport(patchedReport)
  );
  const styleCard = [...bundle.topIssues, ...bundle.extraNotes].find(
    (item) => item.id === "style_hair_outfit_clash"
  );
  assert.ok(styleCard);
  assert.ok(
    styleCard.detectedCueVi.includes("Nâu cam đồng"),
    `Expected copper_orange cue, got: "${styleCard.detectedCueVi}"`
  );
  assert.ok(
    styleCard.calloutLeadVi.includes("nâu cam đồng"),
    `Expected calloutLeadVi to call out current copper-orange hair, got: "${styleCard.calloutLeadVi}"`
  );
});

test("runPortraitAnalysisPipeline attaches deterministic hairMetrics onto ConsultationReport", () => {
  const report = buildPortraitWithHairColor([212, 174, 152], [24, 22, 24], [198, 146, 86]);
  assert.ok(report.hairMetrics, "Expected report.hairMetrics to be populated by portrait pipeline");
  assert.equal(report.hairMetrics.detected, true);
  assert.equal(report.hairMetrics.family, "natural_black");
  assert.ok(report.hairMetrics.lab[0] < 24, `Expected natural black L* < 24, got ${report.hairMetrics.lab[0]}`);
});

test("analyzeNaturalHairColor rejects bright specular lamp glare on jet-black hair without shifting to brown/orange", () => {
  const width = 64;
  const height = 64;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const hairMask = new Uint8Array(width * height);

  // Fill 65% jet-black hair core + 35% bright overhead lamp specular glare across top crown
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;
      hairMask[idx] = 1;
      const isSpecularGlare = y < Math.floor(height * 0.35);
      if (isSpecularGlare) {
        rgba[o] = 138;
        rgba[o + 1] = 138;
        rgba[o + 2] = 142;
      } else {
        rgba[o] = 24;
        rgba[o + 1] = 22;
        rgba[o + 2] = 24;
      }
      rgba[o + 3] = 255;
    }
  }

  const metrics = analyzeNaturalHairColor({ rgba, width, height, hairMask });
  assert.equal(metrics.detected, true);
  assert.equal(
    metrics.family,
    "natural_black",
    `Expected natural_black despite 35% specular glare, got ${metrics.family} (L*=${metrics.lab[0].toFixed(1)}, b*=${metrics.lab[2].toFixed(1)})`
  );
  assert.ok(metrics.lab[0] < 20, `Expected non-glare core L* < 20, got ${metrics.lab[0].toFixed(1)}`);
  assert.ok(
    (metrics.highlightL ?? 0) > metrics.lab[0] + 20,
    `Expected highlightL (${metrics.highlightL}) to capture real environmental sheen range`
  );
});

