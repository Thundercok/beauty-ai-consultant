import test from "node:test";
import assert from "node:assert/strict";
import { auditOwnedMakeupProduct, summarizeMakeupBagAudits } from "./makeupBagAudit";
import type { ConsultationReport, MatchedProduct, SeasonName } from "./types";

const ZERO_PROBS: Record<SeasonName, number> = {
  "Light Spring": 0.02,
  "Warm Spring": 0.04,
  "Bright Spring": 0.02,
  "Light Summer": 0.02,
  "Cool Summer": 0.02,
  "Soft Summer": 0.02,
  "Warm Autumn": 0.72,
  "Soft Autumn": 0.04,
  "Deep Autumn": 0.04,
  "Bright Winter": 0.02,
  "Cool Winter": 0.02,
  "Deep Winter": 0.02,
};

function createMockReport(overrides?: {
  warmProbability?: number;
  season?: SeasonName;
  undertone?: "Warm (Golden)" | "Cool (Pink/Blue)" | "Neutral";
  lipTargetHex?: string;
  blushTargetHex?: string;
  eyeshadowTargetHex?: string;
  lipBaseHex?: string;
}): Pick<
  ConsultationReport,
  | "skinMetrics"
  | "lipMetrics"
  | "season"
  | "blendedTargets"
  | "whiteBalance"
  | "landmarkSource"
  | "landmarkCount"
> {
  const warmProbability = overrides?.warmProbability ?? 0.82;
  const season = overrides?.season ?? "Warm Autumn";
  const isWarm = warmProbability >= 0.5;
  return {
    skinMetrics: {
      ITA_deg: 38,
      ITA_category: "Light",
      L_star: 68,
      a_star: 12,
      b_star: isWarm ? 22 : 12,
      Melanin_index: 0.32,
      Hemoglobin_index: 0.24,
      sampleCount: 4200,
      method: "mediapipe_468",
    },
    lipMetrics: {
      lipBaseLab: [56, 20, 12],
      lipBaseHex: overrides?.lipBaseHex ?? "#B6776D",
      lipBorderL: 51,
      lipDarknessIndex: 0.22,
      hasDarkLipBorder: false,
      coverageRequirement: "medium",
      recommendedTexture: "Velvet Tint",
    },
    season: {
      season,
      secondarySeason: isWarm ? "Soft Autumn" : "Soft Summer",
      confidence: 0.84,
      isBorderline: false,
      warmProbability,
      probabilities: ZERO_PROBS,
      undertone: overrides?.undertone ?? (isWarm ? "Warm (Golden)" : "Cool (Pink/Blue)"),
      skinHueDeg: isWarm ? 61 : 45,
      skinChroma: 24,
      resolution: {
        level: "season",
        family: isWarm ? "Autumn" : "Summer",
        familyProbability: 0.84,
        warm: isWarm,
      },
    },
    blendedTargets: {
      lip: overrides?.lipTargetHex ?? "#B65341",
      blush: overrides?.blushTargetHex ?? "#D8826B",
      eyeshadow: overrides?.eyeshadowTargetHex ?? "#9E7058",
    },
    whiteBalance: {
      method: "planckian_grey_edge",
      estimatedCctK: 5800,
      offLocusDeg: 1.2,
      illuminantLinear: [1, 1, 1],
    },
    landmarkSource: "mediapipe_468",
    landmarkCount: 478,
  };
}

function createProduct(
  partial: Partial<MatchedProduct> & Pick<MatchedProduct, "id" | "productType" | "hex">
): Pick<
  MatchedProduct,
  "id" | "brand" | "name" | "shade" | "productType" | "hex" | "texture" | "undertone"
> {
  return {
    id: partial.id,
    brand: partial.brand ?? "TestBrand",
    name: partial.name ?? "TestLine",
    shade: partial.shade ?? "01",
    productType: partial.productType,
    hex: partial.hex,
    texture: partial.texture ?? "Velvet Tint",
    undertone: partial.undertone ?? "Warm",
  };
}

test("auditOwnedMakeupProduct rates a warm terracotta lipstick higher than a clashing cool neon fuchsia on Warm Autumn skin", () => {
  const warmReport = createMockReport();
  const warmMatch = createProduct({
    id: 1,
    productType: "Lipstick",
    hex: "#B54F3D",
    texture: "Velvet Tint",
    undertone: "Warm",
  });
  const coolClash = createProduct({
    id: 2,
    productType: "Lipstick",
    hex: "#D81B9A",
    texture: "Matte Lipstick",
    undertone: "Cool",
  });

  const keepAudit = auditOwnedMakeupProduct(warmMatch, warmReport);
  const clashAudit = auditOwnedMakeupProduct(coolClash, warmReport);

  assert.equal(keepAudit.verdict, "keep");
  assert.equal(clashAudit.verdict, "replace");
  assert.ok((keepAudit.score ?? 0) > (clashAudit.score ?? 0) + 25);
  assert.match(keepAudit.renderedHex, /^#[0-9A-F]{6}$/i);
  assert.ok(keepAudit.reasonVi.length > 8);
});

test("auditOwnedMakeupProduct penalizes temperature-clashing blushes and eyeshadows cleanly", () => {
  const coolReport = createMockReport({
    warmProbability: 0.16,
    season: "Cool Summer",
    undertone: "Cool (Pink/Blue)",
    blushTargetHex: "#D68AA4",
    eyeshadowTargetHex: "#967B8E",
    lipTargetHex: "#A84A68",
  });

  const coolBlush = createProduct({
    id: 10,
    productType: "Blush",
    hex: "#D488A2",
    undertone: "Cool",
  });
  const orangeBlush = createProduct({
    id: 11,
    productType: "Blush",
    hex: "#E87A24",
    undertone: "Warm",
  });

  const coolEye = createProduct({
    id: 12,
    productType: "Eyeshadow",
    hex: "#94788C",
    undertone: "Cool",
  });

  const coolBlushAudit = auditOwnedMakeupProduct(coolBlush, coolReport);
  const orangeBlushAudit = auditOwnedMakeupProduct(orangeBlush, coolReport);
  const coolEyeAudit = auditOwnedMakeupProduct(coolEye, coolReport);

  assert.equal(coolBlushAudit.verdict, "keep");
  assert.equal(orangeBlushAudit.verdict, "replace");
  assert.equal(coolEyeAudit.verdict, "keep");
});

test("summarizeMakeupBagAudits counts keep/tweak/replace buckets deterministically", () => {
  const report = createMockReport();
  const audits = [
    auditOwnedMakeupProduct(
      createProduct({ id: 101, productType: "Lipstick", hex: "#B54F3D", texture: "Velvet Tint" }),
      report
    ),
    auditOwnedMakeupProduct(
      createProduct({ id: 102, productType: "Lipstick", hex: "#D81B9A", texture: "Matte Lipstick" }),
      report
    ),
    auditOwnedMakeupProduct(
      createProduct({ id: 103, productType: "Blush", hex: "#D9836A" }),
      report
    ),
  ];

  const summaryA = summarizeMakeupBagAudits(audits);
  const summaryB = summarizeMakeupBagAudits(audits);
  assert.deepEqual(summaryA, summaryB);
  assert.equal(summaryA.totalAudited, 3);
  assert.equal(summaryA.keepCount, 2);
  assert.equal(summaryA.replaceCount, 1);
  assert.ok(summaryA.headlineVi.includes("2 món hợp da"));
});
