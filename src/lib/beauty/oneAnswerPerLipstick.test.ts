import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseProductCatalogCsv } from "./productCatalog";
import { answerShadeAlone, evaluatePrePurchaseShade, tierBadgeVi } from "./prePurchaseChecker";
import { summariseHeldAnswers } from "./heldAnswers";
import { applySkinShadePick, SKIN_SHADES } from "./skinShadePick";
import { makeSyntheticReport } from "./testFixtures";
import type { CatalogProduct, ConsultationReport } from "./types";

const CATALOG = parseProductCatalogCsv(
  fs.readFileSync(path.resolve(process.cwd(), "data/product_database.csv"), "utf8")
);
const LIPSTICKS = CATALOG.filter((p) => p.product_type.trim().toLowerCase() === "lipstick");

const trusted = makeSyntheticReport({});
const untrusted: ConsultationReport = {
  ...trusted,
  whiteBalance: {
    ...trusted.whiteBalance,
    brightness: { ...trusted.whiteBalance.brightness!, exposureGainClamped: true },
  },
};
const picked = applySkinShadePick(makeSyntheticReport({ skinLab: [60, 12, 16] }), SKIN_SHADES[3].id);

function heldBadge(p: CatalogProduct, report: ConsultationReport): string {
  const h = summariseHeldAnswers(report, [p]);
  if (h.lipsticks.length) return tierBadgeVi(h.lipsticks[0].tier);
  if (h.likely.length) return "Khả năng hợp";
  if (h.unlikely.length) return "Khả năng không hợp";
  assert.equal(h.unclearCount, 1);
  return "Chưa rõ";
}

test("held answers, checker and the shared function give one badge per lipstick", () => {
  assert.ok(LIPSTICKS.length > 0);
  for (const [name, report] of [["trusted", trusted], ["untrusted", untrusted], ["picked", picked]] as const) {
    for (const p of LIPSTICKS) {
      const alone = answerShadeAlone(
        {
          id: p.id, brand: p.brand, name: p.product_name, shade: p.shade_name,
          productType: p.product_type, hex: p.hex_color, textureType: p.texture_type, undertone: p.undertone,
        },
        report
      );
      const checker = evaluatePrePurchaseShade({ mode: "catalog", product: p, report, catalog: CATALOG });
      assert.equal(checker.verdictBadgeVi, alone.badgeVi, `${name} checker ${p.id}`);
      assert.equal(heldBadge(p, report), alone.badgeVi, `${name} held ${p.id}`);
    }
  }
});
