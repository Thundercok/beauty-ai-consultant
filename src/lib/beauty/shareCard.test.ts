import test from "node:test";
import assert from "node:assert/strict";
import { SHARE_CARD_DIMENSIONS, buildShareCardSpec } from "./shareCard";
import type { ConsultationReport, SeasonName } from "./types";

function makeMinimalReport(season: SeasonName): ConsultationReport {
  return {
    whiteBalance: {
      method: "planckian_grey_edge",
      estimatedCctK: 5800,
      offLocusDeg: 1.2,
      illuminantLinear: [1, 1, 1],
    },
    faceShape: {
      primary: "Oval",
      secondary: "Heart",
      probabilities: { Oval: 0.7, Round: 0.1, Square: 0.05, Heart: 0.1, Oblong: 0.03, Diamond: 0.02 },
      ratios: { r1: 1.35, r2: 0.8, r3: 1.0 },
    },
    skinMetrics: {
      ITA_deg: 46,
      ITA_category: "Light",
      L_star: 71,
      a_star: 9.5,
      b_star: 17.2,
      Melanin_index: 0.28,
      Hemoglobin_index: 0.19,
      sampleCount: 4000,
      method: "mediapipe_hull",
    },
    lipMetrics: {
      lipBaseLab: [56, 18, 12],
      lipBaseHex: "#B5736C",
      lipBorderL: 52,
      lipDarknessIndex: 0.25,
      hasDarkLipBorder: false,
      coverageRequirement: "medium",
      recommendedTexture: "Juicy Tint",
    },
    chromophores: {
      validPixels: 4000,
      melaninSpatialStd: 0.03,
      hemoglobinSpatialStd: 0.02,
      melaninDelta: new Float32Array(1),
      hemoglobinDelta: new Float32Array(1),
      shadingDelta: new Float32Array(1),
      validMask: new Uint8Array(1),
      width: 1,
      height: 1,
    },
    season: {
      season,
      secondarySeason: "Warm Autumn",
      confidence: 0.85,
      isBorderline: false,
      warmProbability: 0.78,
      probabilities: {
        "Light Spring": 0.04,
        "Warm Spring": 0.05,
        "Bright Spring": 0.02,
        "Light Summer": 0.02,
        "Cool Summer": 0.01,
        "Soft Summer": 0.04,
        "Warm Autumn": 0.14,
        "Soft Autumn": 0.62,
        "Deep Autumn": 0.03,
        "Bright Winter": 0.01,
        "Cool Winter": 0.01,
        "Deep Winter": 0.01,
      },
      undertone: "Warm (Golden)",
      skinHueDeg: 61,
      skinChroma: 19.6,
      resolution: { level: "season", family: "Autumn", familyProbability: 0.79, warm: true },
    },
    blendedTargets: { lip: "#B8665E", blush: "#D99A8E", eyeshadow: "#9D8173" },
    advice: {
      contour: "",
      blush: "",
      lip: "",
      eyes: "",
      avoid: [],
      targetColors: { lip: "#B8665E", blush: "#D99A8E", eyeshadow: "#9D8173" },
      executionParameters: { intensity: "", textureStyle: "", eyeDepth: "", prep: "", setting: "" },
    },
    landmarkSource: "mediapipe_468",
    landmarkCount: 468,
    skinEvidence: { verifiedSkinPixels: 4000, faceRegionPixels: 5000, usedRegionFallback: false },
    neuralLandmarks: null,
    skinMask: new Uint8Array(1),
    faceHullMask: new Uint8Array(1),
    correctedRgba: new Uint8ClampedArray(4),
    originalRgba: new Uint8ClampedArray(4),
    width: 1,
    height: 1,
  };
}

test("buildShareCardSpec creates exact 9:16 and 4:5 editorial specs with style cues and zero raw lab jargon", () => {
  const report = makeMinimalReport("Soft Autumn");
  const swatches = [
    { roleLabel: "Son môi", shadeLabel: "Hồng trà sữa", hex: "#B8665E" },
    { roleLabel: "Má hồng", shadeLabel: "Đào đất dịu", hex: "#D99A8E" },
    { roleLabel: "Phấn mắt", shadeLabel: "Nâu gỗ nhẹ", hex: "#9D8173" },
  ];

  const story = buildShareCardSpec({
    report,
    aspect: "story_9_16",
    includePortrait: true,
    includeMakeup: true,
    occasion: "daily",
    swatches,
    activeLookNote: "Romand · 23 Nucadamia",
  });

  assert.equal(story.width, SHARE_CARD_DIMENSIONS.story_9_16.width);
  assert.equal(story.height, SHARE_CARD_DIMENSIONS.story_9_16.height);
  assert.equal(story.filename, "sac-tong-soft-autumn-story.png");
  assert.equal(story.swatches.length, 3);
  assert.ok(story.hairCue.length > 0);
  assert.ok(story.jewelryCue.length > 0);
  assert.match(story.skinTone.hex, /^#[0-9A-F]{6}$/i);
  assert.ok(story.skinTone.labelVi.length > 2);
  assert.ok(story.skinTone.undertoneVi.length > 2);
  assert.ok(story.skinTone.seasonVi.length > 2);
  assert.match(story.lipHighlight.hex, /^#[0-9A-F]{6}$/i);
  assert.match(story.lipHighlight.baseHex, /^#[0-9A-F]{6}$/i);
  assert.ok(story.lipHighlight.shadeLabel.length > 2);
  assert.ok(story.lipHighlight.finishVi.length > 2);
  assert.ok(story.lipHighlight.detailVi.length > 2);
  assert.equal(
    /ΔE|ITA°|L\*/.test(
      story.headline +
        story.oneLiner +
        story.skinTone.labelVi +
        story.lipHighlight.detailVi
    ),
    false
  );

  const post = buildShareCardSpec({
    report,
    aspect: "post_4_5",
    includePortrait: false,
    includeMakeup: false,
    occasion: "glam",
    swatches,
  });
  assert.equal(post.width, 1080);
  assert.equal(post.height, 1350);
  assert.equal(post.includePortrait, false);
  assert.equal(post.filename, "sac-tong-soft-autumn-post.png");
  assert.match(post.skinTone.hex, /^#[0-9A-F]{6}$/i);
  assert.match(post.lipHighlight.hex, /^#[0-9A-F]{6}$/i);

  const roastCard = buildShareCardSpec({
    report,
    aspect: "story_9_16",
    includePortrait: true,
    includeMakeup: false,
    occasion: "daily",
    swatches,
    includeRoastRecap: true,
    roastTeaser: "Điểm từng bị dìm: son hồng cánh sen làm xỉn da",
    fixTeaser: "Cách gỡ điểm: đổi sang nhóm ấm dịu",
  });
  assert.equal(roastCard.includeRoastRecap, true);
  assert.ok(roastCard.kicker.includes("GÓC NÓI THẲNG"));
  assert.ok(roastCard.oneLiner.includes("→"));
});

test("exportOrShareCanvasCard: closing the share sheet is a cancel, not a failure; download URL outlives the click", async () => {
  const { exportOrShareCanvasCard } = await import("./shareCard");
  const g = globalThis as Record<string, unknown>;
  const saved = { navigator: g.navigator, document: g.document, URL: g.URL, File: g.File };
  const canvas = { toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(["png"], { type: "image/png" })) };
  const revoked: string[] = [];
  const clicked: string[] = [];
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        canShare: () => true,
        share: async () => {
          throw Object.assign(new Error("Share canceled"), { name: "AbortError" });
        },
      },
    });
    assert.equal(await exportOrShareCanvasCard(canvas as never, "card.png", "t", "share"), "cancelled");

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { share: async () => { throw new Error("NotAllowedError"); } },
    });
    assert.equal(await exportOrShareCanvasCard(canvas as never, "card.png", "t", "share"), "failed");

    g.document = {
      createElement: () => ({ href: "", download: "", click() { clicked.push(this.href); } }),
      body: { appendChild() {}, removeChild() {} },
    };
    g.URL = Object.assign(Object.create(URL), {
      createObjectURL: () => "blob:card",
      revokeObjectURL: (u: string) => revoked.push(u),
    });
    assert.equal(await exportOrShareCanvasCard(canvas as never, "card.png", "t", "download"), "downloaded");
    assert.deepEqual(clicked, ["blob:card"]);
    assert.deepEqual(revoked, [], "revoked in the same task as the click");
    await new Promise((r) => setTimeout(r, 1100));
    assert.deepEqual(revoked, ["blob:card"]);
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: saved.navigator });
    g.document = saved.document;
    g.URL = saved.URL;
  }
});
