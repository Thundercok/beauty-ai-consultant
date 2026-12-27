import test from "node:test";
import assert from "node:assert/strict";
import { summariseHeldAnswers } from "./heldAnswers";
import { buildShiftedReports, judgeShadeStability } from "./shadeStability";
import { scoreCandidateForPortrait } from "./prePurchaseChecker";
import { makeSyntheticReport } from "./testFixtures";
import type { CatalogProduct, ConsultationReport } from "./types";

const HEXES = ["#B56A78", "#8E392C", "#C98A8F", "#A63D4F", "#D9877A", "#7A2E3A", "#E0A0A8", "#9B4A5C"];
const CATALOG: CatalogProduct[] = [
  ...HEXES.map((hex, i) => ({
    id: i + 1,
    brand: "B",
    product_name: `P${i}`,
    shade_name: `S${i}`,
    product_type: "lipstick",
    hex_color: hex,
    texture_type: i % 2 ? "Velvet Tint" : "Juicy Tint",
    texture: (i % 2 ? "matte" : "glossy") as CatalogProduct["texture"],
    undertone: i % 2 ? "Warm" : "Cool",
    best_seasons: "Soft Summer",
  })),
  {
    id: 99,
    brand: "B",
    product_name: "Blush",
    shade_name: "B1",
    product_type: "blush",
    hex_color: "#E58E8E",
    texture_type: "Powder",
    texture: "matte",
    undertone: "Warm",
    best_seasons: "Soft Summer",
  },
];

function untrusted(report: ConsultationReport): ConsultationReport {
  return {
    ...report,
    whiteBalance: {
      ...report.whiteBalance,
      brightness: { ...report.whiteBalance.brightness!, exposureGainClamped: true },
    },
  };
}

const REPORTS = [
  makeSyntheticReport({}),
  makeSyntheticReport({ skinLab: [72, 8, 12] }),
  makeSyntheticReport({ skinLab: [55, 14, 20], brightnessUncertaintyL: 3 }),
  makeSyntheticReport({ skinLab: [60, 12, 16], brightnessUncertaintyL: 5 }),
];

test("tone level only claims what all 11 copies agree on", () => {
  for (const report of REPORTS) {
    const all = [report, ...buildShiftedReports(report).map((c) => c.report)];
    const tone = summariseHeldAnswers(report, CATALOG).tone;
    const res = all.map((r) => r.season.resolution);
    if (tone.level === "season") {
      assert.ok(all.every((r) => r.season.season === report.season.season && r.season.resolution.level === "season"));
      assert.equal(tone.season, report.season.season);
    } else if (tone.level === "family") {
      assert.ok(res.every((x) => x.level !== "undertone" && x.level !== "neutral" && x.family === res[0].family));
      assert.equal(tone.family, res[0].family);
    } else if (tone.level === "undertone") {
      assert.ok(res.every((x) => x.level !== "neutral" && x.warm === res[0].warm));
      assert.equal(tone.undertone, res[0].warm ? "warm" : "cool");
    } else if (tone.level === "neutral") {
      assert.ok(res.every((x) => x.level === "neutral"));
    } else {
      assert.equal(tone.level, "none");
    }
  }
});

test("tone steps down to a coarser level, never up, when the copies disagree", () => {
  const rank = { season: 3, family: 2, undertone: 1, neutral: 1, none: 0 } as const;
  // a big brightness error cannot give a finer answer than a small one
  const small = makeSyntheticReport({ skinLab: [60, 12, 16], brightnessUncertaintyL: 1 });
  const big = makeSyntheticReport({ skinLab: [60, 12, 16], brightnessUncertaintyL: 6 });
  assert.ok(
    rank[summariseHeldAnswers(big, CATALOG).tone.level] <=
      rank[summariseHeldAnswers(small, CATALOG).tone.level]
  );
});

function tiersOf(p: CatalogProduct, report: ConsultationReport): string[] {
  const all = [report, ...buildShiftedReports(report).map((c) => c.report)];
  return all.map(
    (r) =>
      scoreCandidateForPortrait(
        {
          id: p.id,
          brand: p.brand,
          name: p.product_name,
          shade: p.shade_name,
          productType: p.product_type,
          hex: p.hex_color,
          textureType: p.texture_type,
          undertone: p.undertone,
        },
        r
      ).verdictTier
  );
}

test("lists follow the answer rule on all 11 colours, counts add up, blush ignored", () => {
  for (const report of [...REPORTS, untrusted(makeSyntheticReport({}))]) {
    const out = summariseHeldAnswers(report, CATALOG);
    assert.equal(
      out.firmBuy.length + out.likely.length + out.unlikely.length + out.unclearCount,
      HEXES.length
    );
    for (const item of [...out.firmBuy, ...out.likely, ...out.unlikely]) {
      assert.equal(item.product.product_type, "lipstick");
    }
    for (const item of out.firmBuy) {
      assert.ok(tiersOf(item.product, report).every((t) => t === "buy"));
      assert.equal(item.firmTier, "buy");
    }
    for (const item of out.likely) {
      const t = tiersOf(item.product, report);
      assert.ok(t.includes("buy") && !t.includes("skip"));
      assert.equal(item.firmTier, null);
    }
    for (const item of out.unlikely) {
      const t = tiersOf(item.product, report);
      const allSame = t.every((x) => x === t[0]);
      if (allSame) assert.equal(item.firmTier, t[0], "a firm consider or skip is marked");
      else {
        assert.equal(item.firmTier, null);
        assert.ok(!t.includes("buy"));
      }
    }
    // firm answers (what `lipsticks` always held) are the marked ones plus firm buys
    assert.equal(out.lipsticks.length, out.heldCount);
    assert.equal(out.heldCount, out.firmBuy.length + out.unlikely.filter((u) => u.firmTier !== null).length);
  }
});

test("lists are sorted by score, high first", () => {
  const out = summariseHeldAnswers(makeSyntheticReport({}), CATALOG);
  for (const list of [out.firmBuy, out.likely, out.unlikely]) {
    for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].score >= list[i].score);
  }
});

test("a photo with untrusted brightness never gives a firm buy", () => {
  for (const report of [
    untrusted(makeSyntheticReport({})),
    makeSyntheticReport({ brightnessUncertaintyL: 3.6 }),
    makeSyntheticReport({ brightnessUncertaintyL: 6 }),
  ]) {
    const out = summariseHeldAnswers(report, CATALOG);
    assert.equal(out.firmBuy.length, 0);
    assert.ok(out.lipsticks.every((l) => l.tier !== "buy"));
    assert.equal(
      out.firmBuy.length + out.likely.length + out.unlikely.length + out.unclearCount,
      HEXES.length
    );
  }
});

test("shared rule: untrusted buy is unclear, consider and skip may hold, trusted buy holds", () => {
  const bad = untrusted(makeSyntheticReport({}));
  const buy = judgeShadeStability(bad, () => "buy");
  assert.equal(buy.holds, false);
  assert.ok(buy.reasonVi && buy.reasonVi.length < 120);
  assert.equal(judgeShadeStability(bad, () => "consider").holds, true);
  assert.equal(judgeShadeStability(bad, () => "skip").holds, true);
  assert.equal(judgeShadeStability(makeSyntheticReport({}), () => "buy").holds, true);
  assert.equal(
    judgeShadeStability(makeSyntheticReport({ brightnessUncertaintyL: 3.6 }), () => "buy").holds,
    false
  );
});

test("no lipsticks in the catalogue gives empty list and zero counts", () => {
  const out = summariseHeldAnswers(makeSyntheticReport({}), CATALOG.filter((p) => p.product_type !== "lipstick"));
  assert.deepEqual(
    [out.lipsticks.length, out.heldCount, out.unclearCount, out.firmBuy.length, out.likely.length, out.unlikely.length],
    [0, 0, 0, 0, 0, 0]
  );
});
