import test from "node:test";
import assert from "node:assert/strict";
import {
  catalogToMatchedProduct,
  evaluatePrePurchaseShade,
  findClosestCatalogShades,
  sampleSwatchColorFromRgba,
  searchCheckerCatalog,
} from "./prePurchaseChecker";
import type { CatalogProduct, ConsultationReport } from "./types";

const MOCK_CATALOG: CatalogProduct[] = [
  {
    id: 1,
    brand: "Romand",
    product_name: "Juicy Lasting Tint",
    shade_name: "25 Bare Grape",
    product_type: "lipstick",
    hex_color: "#B56A78",
    texture_type: "Juicy Tint",
    texture: "glossy",
    undertone: "Cool",
    best_seasons: "Soft Summer, Light Summer",
  },
  {
    id: 2,
    brand: "Black Rouge",
    product_name: "Air Fit Velvet Tint",
    shade_name: "A12 Dashed Brown",
    product_type: "lipstick",
    hex_color: "#8E392C",
    texture_type: "Velvet Tint",
    texture: "matte",
    undertone: "Warm",
    best_seasons: "Deep Autumn, Warm Autumn",
  },
  {
    id: 3,
    brand: "3CE",
    product_name: "Velvet Lip Tint",
    shade_name: "Taupe",
    product_type: "lipstick",
    hex_color: "#8F3D31",
    texture_type: "Velvet Tint",
    texture: "matte",
    undertone: "Warm",
    best_seasons: "Deep Autumn",
  },
  {
    id: 4,
    brand: "Peripera",
    product_name: "Ink Mood Glowy Tint",
    shade_name: "03 Rose In Mind",
    product_type: "lipstick",
    hex_color: "#B65F70",
    texture_type: "Juicy Tint",
    texture: "glossy",
    undertone: "Cool",
    best_seasons: "Cool Summer, Soft Summer",
  },
  {
    id: 5,
    brand: "Merzy",
    product_name: "The First Velvet Tint",
    shade_name: "V6 Firenze Negroni",
    product_type: "lipstick",
    hex_color: "#A82E26",
    texture_type: "Velvet Tint",
    texture: "matte",
    undertone: "Warm",
    best_seasons: "Warm Autumn",
  },
  {
    id: 6,
    brand: "Romand",
    product_name: "Better Than Cheek",
    shade_name: "W02 Strawberry Milk",
    product_type: "blush",
    hex_color: "#E5B4C2",
    texture_type: "Powder Matte",
    texture: "matte",
    undertone: "Cool",
    best_seasons: "Light Summer",
  },
  {
    id: 7,
    brand: "Colorkey",
    product_name: "Soft Velvet Lip",
    shade_name: "R608 Caramel Brick",
    product_type: "lipstick",
    hex_color: "#D97542",
    texture_type: "Velvet Tint",
    texture: "matte",
    undertone: "Warm",
    best_seasons: "Warm Spring",
  },
  {
    id: 8,
    brand: "Hince",
    product_name: "Mood Enhancer Water Liquid Glow",
    shade_name: "W006 Refined",
    product_type: "lipstick",
    hex_color: "#A95B6E",
    texture_type: "Juicy Tint",
    texture: "glossy",
    undertone: "Cool",
    best_seasons: "Soft Summer",
  },
  {
    id: 9,
    brand: "Laneige",
    product_name: "Neo Cushion Matte",
    shade_name: "21C Cool Beige",
    product_type: "foundation",
    hex_color: "#F3DFCE",
    texture_type: "Cushion Semi-Matte",
    texture: "satin",
    undertone: "Cool",
    best_seasons: "Light Summer",
  },
];

/** A realistic brightness block, as every real report has. */
function makeBrightness(overrides: Record<string, unknown> = {}) {
  return {
    exposureGain: 1.05,
    logExposureGain: Math.log(1.05),
    scleraLuma: 0.8,
    scleraPixelCount: 220,
    scleraWeight: 1.6,
    backgroundLuma: 0.6,
    backgroundCellCount: 24,
    backgroundWeight: 1.0,
    whitePaper: { detected: false, side: null, luma: null, confidence: 0, clipped: false },
    brightnessUncertaintyL: 2.1,
    exposureGainClamped: false,
    exposureGainClampSide: null,
    unrecoveredLogGain: 0,
    uncertaintyLevel: "low",
    showWhitePaperRetakeTip: false,
    retakeTipVi: null,
    ...overrides,
  };
}

function makeCoolSummerReport(): ConsultationReport {
  return {
    skinMetrics: {
      L_star: 66.5,
      a_star: 13, // central in Soft/Cool Summer, so a* +-3 does not cross a season border
      b_star: 12.1,
      ITA_deg: 53.2,
      ITA_category: "Light",
      Melanin_index: 0.28,
      Hemoglobin_index: 0.34,
      sampleCount: 4200,
      method: "hsv_verified_skin",
    },
    lipMetrics: {
      lipBaseHex: "#B57880",
      lipBaseLab: [58, 22, 6],
      lipBorderL: 52,
      lipDarknessIndex: 0.18,
      hasDarkLipBorder: false,
      coverageRequirement: "Light to Medium",
      recommendedTexture: "Juicy Tint",
    },
    season: {
      season: "Soft Summer",
      secondarySeason: "Cool Summer",
      undertone: "Cool (Pink/Blue)",
      warmProbability: 0.24,
      confidence: 0.84,
      isBorderline: false,
      skinHueDeg: 49,
      skinChroma: 15.8,
      resolution: {
        level: "season",
        family: "Summer",
        familyProbability: 0.88,
        warm: false,
      },
      probabilities: {
        "Light Spring": 0.02,
        "Warm Spring": 0.01,
        "Bright Spring": 0.01,
        "Light Summer": 0.21,
        "Cool Summer": 0.28,
        "Soft Summer": 0.39,
        "Soft Autumn": 0.04,
        "Warm Autumn": 0.01,
        "Deep Autumn": 0.01,
        "Bright Winter": 0.01,
        "Cool Winter": 0.01,
        "Deep Winter": 0.0,
      },
    },
    blendedTargets: {
      lip: "#B36374",
      blush: "#E0AEBE",
      eyeshadow: "#9E848E",
    },
    whiteBalance: {
      method: "adaptive",
      estimatedCctK: 5800,
      offLocusDeg: 1.2,
      illuminantLinear: [1, 1, 1],
      brightness: makeBrightness(),
    },
    faceShape: {
      primary: "Oval",
      secondary: "Heart",
      probabilities: {
        Oval: 0.62,
        Heart: 0.14,
        Round: 0.08,
        Square: 0.06,
        Oblong: 0.06,
        Diamond: 0.04,
      },
      ratios: {
        r1: 1.38,
        r2: 0.78,
        r3: 1.08,
      },
    },
    landmarkSource: "mediapipe",
    landmarkCount: 478,
  } as unknown as ConsultationReport;
}

test("searchCheckerCatalog matches brand, shade code, and category without diacritics", () => {
  const byShade = searchCheckerCatalog(MOCK_CATALOG, "romand 25");
  assert.equal(byShade.length, 1);
  assert.equal(byShade[0].id, 1);

  const byCode = searchCheckerCatalog(MOCK_CATALOG, "a12");
  assert.equal(byCode[0].brand, "Black Rouge");

  const blushes = searchCheckerCatalog(MOCK_CATALOG, "", "blush");
  assert.equal(blushes.length, 1);
  assert.equal(blushes[0].product_type, "blush");

  const foundationSearch = searchCheckerCatalog(MOCK_CATALOG, "Laneige");
  assert.equal(foundationSearch.length, 0, "Foundation products must never appear in shade checker search");
  const allEligible = searchCheckerCatalog(MOCK_CATALOG, "");
  assert.ok(
    allEligible.every((item) => item.product_type !== "foundation"),
    "Default checker list must exclude foundation items"
  );
});

test("sampleSwatchColorFromRgba extracts median pigment and rejects specular white glare", () => {
  const W = 40;
  const H = 40;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      // Uniform rosy swatch [180, 90, 110] with a bright specular glare stripe right near center
      const isGlare = x >= 19 && x <= 21 && y >= 18 && y <= 22;
      rgba[o] = isGlare ? 252 : 180;
      rgba[o + 1] = isGlare ? 251 : 90;
      rgba[o + 2] = isGlare ? 250 : 110;
      rgba[o + 3] = 255;
    }
  }

  const sampled = sampleSwatchColorFromRgba(rgba, W, H, 0.5, 0.5, 6);
  assert.ok(sampled);
  assert.equal(sampled.rgb[0], 180);
  assert.equal(sampled.rgb[1], 90);
  assert.equal(sampled.rgb[2], 110);
  assert.ok(sampled.glareRejectedCount >= 9, "Should reject glossy white specular highlights");
});

test("evaluatePrePurchaseShade gives Buy for matching cool lipstick and Skip/Consider + safer dupes for clashing warm orange", () => {
  const report = makeCoolSummerReport();

  const goodVerdict = evaluatePrePurchaseShade({
    mode: "catalog",
    product: MOCK_CATALOG[0], // Romand 25 Bare Grape (Cool soft rose)
    report,
    catalog: MOCK_CATALOG,
  });
  assert.equal(goodVerdict.hasPortrait, true);
  assert.equal(goodVerdict.verdictTier, "buy");
  assert.equal(goodVerdict.verdictBadgeVi, "Hợp màu");
  assert.ok(goodVerdict.renderedHex.startsWith("#"));

  const clashVerdict = evaluatePrePurchaseShade({
    mode: "catalog",
    product: MOCK_CATALOG[6], // Colorkey R608 Caramel Brick (Bright warm orange-brick)
    report,
    catalog: MOCK_CATALOG,
  });
  assert.ok(
    clashVerdict.verdictTier === "skip" || clashVerdict.verdictTier === "consider",
    `Expected skip/consider for clashing warm caramel on Cool Summer, got ${clashVerdict.verdictTier}`
  );
  assert.ok(clashVerdict.saferAlternatives.length >= 1, "Should suggest safer catalog alternatives");
  assert.ok(
    clashVerdict.saferAlternatives.every((alt) => alt.score > (clashVerdict.score ?? 0)),
    "Every suggested safer alternative must score higher than the clashing shade"
  );
  assert.ok(
    !clashVerdict.tipVi.includes("thanh trượt") && !clashVerdict.tipVi.includes("4 màu đầu"),
    `Verdict tipVi must stay tailored to ShadeCheckerView, got: ${clashVerdict.tipVi}`
  );
});

test("evaluatePrePurchaseShade works in photo-swatch mode both before and after adding a portrait", () => {
  const noPortrait = evaluatePrePurchaseShade({
    mode: "swatch",
    swatchHex: "#B56A78",
    category: "lipstick",
    texture: "glossy",
    report: null,
    catalog: MOCK_CATALOG,
  });
  assert.equal(noPortrait.hasPortrait, false);
  assert.equal(noPortrait.verdictTier, null);
  assert.ok(noPortrait.undertoneSummaryVi.length > 10);
  assert.equal(noPortrait.closestCatalogMatches[0].product.id, 1);

  const withPortrait = evaluatePrePurchaseShade({
    mode: "swatch",
    swatchHex: "#B56A78",
    category: "lipstick",
    texture: "glossy",
    report: makeCoolSummerReport(),
    catalog: MOCK_CATALOG,
  });
  assert.equal(withPortrait.hasPortrait, true);
  assert.equal(withPortrait.verdictTier, "buy");
  assert.equal(withPortrait.closestCatalogMatches[0].product.id, 1);
});

function makeDimReport(overrides: Record<string, unknown> = {}): ConsultationReport {
  const base = makeCoolSummerReport();
  return {
    ...base,
    whiteBalance: {
      ...base.whiteBalance,
      brightness: makeBrightness({
        exposureGain: 4.6,
        logExposureGain: Math.log(4.6),
        exposureGainClamped: true,
        exposureGainClampSide: "dark",
        unrecoveredLogGain: 0.2,
        ...overrides,
      }),
    },
  } as ConsultationReport;
}

test("a photo that is not certain gives a firm verdict or a soft answer, never a score without a firm verdict", () => {
  const dim = makeDimReport();
  const seen = new Set<string>();
  for (const product of MOCK_CATALOG) {
    const verdict = evaluatePrePurchaseShade({ mode: "catalog", product, report: dim, catalog: MOCK_CATALOG });
    assert.equal(verdict.withheld ?? null, null, "not certain no longer hides everything");
    const kind = verdict.answer ?? "none";
    seen.add(kind);
    if (kind === "unclear") {
      assert.ok(verdict.unclear);
      assert.equal(verdict.verdictTier, null);
      assert.equal(verdict.score, null);
      assert.equal(verdict.verdictBadgeVi, "Chưa rõ");
      assert.ok(verdict.unclear.reasonVi.length > 0 && verdict.unclear.reasonVi.length < 120);
      assert.equal(verdict.checkedMatchedProduct?.deltaE ?? null, null);
    } else if (kind === "likely" || kind === "unlikely") {
      assert.equal(verdict.unclear ?? null, null, "unclear is only for a real unclear");
      assert.equal(verdict.verdictTier, null);
      assert.equal(verdict.score, null);
      assert.equal(verdict.verdictBadgeVi, kind === "likely" ? "Khả năng hợp" : "Khả năng không hợp");
      assert.ok(verdict.headlineVi.length > 0 && verdict.reasonVi.length > 0);
      assert.ok(/ước tính/i.test(verdict.headlineVi + " " + verdict.reasonVi), "says it is an estimate");
      assert.ok(!/nên mua|nên né|cân nhắc/i.test(verdict.headlineVi + " " + verdict.reasonVi), "no buying advice");
      assert.equal(verdict.checkedMatchedProduct?.deltaE ?? null, null);
    } else {
      assert.equal(kind, "firm");
      assert.equal(verdict.unclear ?? null, null);
      assert.ok(verdict.verdictTier !== null && verdict.score !== null);
    }
    assert.ok(verdict.undertoneSummaryVi.length > 0, "shade description still shown");
    const peers = MOCK_CATALOG.filter((p) => p.product_type === product.product_type && p.id !== product.id);
    if (peers.length > 0) {
      assert.ok(verdict.closestCatalogMatches.length > 0, "closest catalog colours still shown");
    }
  }
  assert.ok(seen.has("likely") || seen.has("unlikely"), `a clamped-exposure photo gives a soft answer, saw ${[...seen]}`);
});

test("a trusted photo never gives likely or unlikely for a shade that is firm", () => {
  const v = evaluatePrePurchaseShade({
    mode: "catalog",
    product: MOCK_CATALOG[0],
    report: makeCoolSummerReport(),
    catalog: MOCK_CATALOG,
  });
  assert.equal(v.answer, "firm");
  assert.ok(v.verdictTier !== null && v.score !== null);
});

test("suggested shades are firm buy or likely, firm first", () => {
  const dim = makeDimReport();
  let checked = 0;
  for (const product of MOCK_CATALOG) {
    const v = evaluatePrePurchaseShade({ mode: "catalog", product, report: dim, catalog: MOCK_CATALOG });
    let seenLikely = false;
    for (const alt of v.saferAlternatives) {
      const own = evaluatePrePurchaseShade({
        mode: "catalog",
        product: MOCK_CATALOG.find((c) => c.id === alt.product.id)!,
        report: dim,
        catalog: MOCK_CATALOG,
      });
      checked++;
      if (own.answer === "firm") {
        assert.equal(own.verdictTier, "buy", `alternative ${alt.product.id} must be a firm buy`);
        assert.equal(seenLikely, false, "firm before likely");
      } else {
        assert.equal(own.answer, "likely", `alternative ${alt.product.id} must be likely`);
        seenLikely = true;
      }
    }
  }
  assert.ok(checked > 0, "at least one alternative was checked");
});

test("shade checker gives no verdict for reject or when no real skin was measured, and does not hide on warn", () => {
  const report = makeCoolSummerReport();
  const args = { mode: "catalog" as const, product: MOCK_CATALOG[0], report, catalog: MOCK_CATALOG };

  const rejected = evaluatePrePurchaseShade({
    ...args,
    analysisValidity: { status: "reject", reason: "few_skin_pixels", message: "Vùng da quá nhỏ" },
  });
  assert.equal(rejected.verdictTier, null);
  assert.equal(rejected.score, null);
  assert.equal(rejected.saferAlternatives.length, 0);
  assert.equal(rejected.withheld!.blockingReason, "validity");
  assert.ok(rejected.withheld!.reasonVi.includes("Vùng da quá nhỏ"));

  const noSkin = evaluatePrePurchaseShade({
    ...args,
    report: {
      ...report,
      skinEvidence: { ...(report.skinEvidence ?? {}), usedRegionFallback: true },
    } as ConsultationReport,
  });
  assert.equal(noSkin.verdictTier, null);
  assert.equal(noSkin.score, null);
  assert.equal(noSkin.withheld!.blockingReason, "no_skin");

  for (const status of ["warn", "ok"] as const) {
    const v = evaluatePrePurchaseShade({
      ...args,
      analysisValidity:
        status === "warn"
          ? { status, reason: "few_skin_pixels", message: "Vùng da hơi nhỏ" }
          : { status, reason: null, message: null },
    });
    assert.equal(v.verdictTier, "buy", `${status} must not hide the verdict`);
    assert.equal(v.withheld ?? null, null);
    assert.equal(v.unclear ?? null, null);
    assert.equal(v.answer, "firm");
  }
});

test("sampleSwatchColorFromRgba returns null when it read no pixels", () => {
  const W = 10;
  const H = 10;
  const transparent = new Uint8ClampedArray(W * H * 4);
  assert.equal(sampleSwatchColorFromRgba(transparent, W, H, 0.5, 0.5, 6), null);
  assert.equal(sampleSwatchColorFromRgba(new Uint8ClampedArray(0), 0, 0, 0.5, 0.5, 6), null);
});

test("catalogToMatchedProduct takes the tier from dE00, never from the score", () => {
  const product = MOCK_CATALOG[0];
  assert.equal(catalogToMatchedProduct(product, 99, 20).matchTier, "Distant Shade");
  assert.equal(catalogToMatchedProduct(product, 10, 0.4).matchTier, "Exact Match");
  assert.equal(catalogToMatchedProduct(product, 90, null).matchTier, null);
  assert.equal(catalogToMatchedProduct(product, null, null).matchTier, null);
});

test("similarityPct has no 40% floor", () => {
  const far = findClosestCatalogShades("#00FF00", MOCK_CATALOG, "lipstick", null, 3);
  assert.ok(far.length > 0);
  assert.ok(far.some((m) => m.similarityPct < 40), "a far colour may read below 40%");
});

test("verdict wording gives no buying order or promise, and badges are colour words", () => {
  const report = makeCoolSummerReport();
  const badges = new Set<string>();
  for (const product of MOCK_CATALOG) {
    const v = evaluatePrePurchaseShade({ mode: "catalog", product, report, catalog: MOCK_CATALOG });
    const text = [v.headlineVi, v.reasonVi, v.tipVi, v.verdictBadgeVi, ...v.saferAlternatives.map((a) => a.whySaferVi)].join(" ");
    assert.ok(!/yên tâm|chốt đơn|an toàn để mua|nên mua|nên né|phí tiền|tiết kiệm tiền|đặt mua/i.test(text), text);
    assert.ok(!/răng|tôn da trắng|nhiều nền da/i.test(text + v.bestForVi + v.avoidIfVi), "no claim without evidence");
    if (v.answer === "firm") badges.add(v.verdictBadgeVi);
  }
  for (const b of badges) assert.ok(["Hợp màu", "Tạm hợp", "Lệch màu"].includes(b), b);
});
