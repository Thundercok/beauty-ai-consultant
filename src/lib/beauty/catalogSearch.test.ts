import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { foldVietnamese, matchesSearchQuery, productSearchFields } from "./catalogSearch";
import { parseProductCatalogCsv } from "./productCatalog";

const catalog = parseProductCatalogCsv(
  fs.readFileSync(path.join(process.cwd(), "data", "product_database.csv"), "utf-8")
);

const asSearchable = (p: (typeof catalog)[number]) =>
  productSearchFields({
    brand: p.brand,
    name: p.product_name,
    shade: p.shade_name,
    productType: p.product_type,
    texture: p.texture_type,
    textureCategory: p.texture,
    finish: p.finish,
  });

test("folding removes Vietnamese marks, maps đ, and treats NFD input like NFC", () => {
  assert.equal(foldVietnamese("Son Lì  Đỏ"), "son li do");
  assert.equal(foldVietnamese("son lì".normalize("NFD")), foldVietnamese("son lì".normalize("NFC")));
});

test("the catalog search placeholder example 'son lì' finds matte lipsticks", () => {
  const hits = catalog.filter((p) => matchesSearchQuery(asSearchable(p), "son lì"));
  assert.ok(hits.length > 0, "placeholder example must return results");
  for (const p of hits) {
    assert.equal(p.product_type, "lipstick");
    // "lì" typed with its mark means matte or semi-matte, not every "Lip…" name
    assert.ok(p.texture === "matte" || p.texture === "satin", `${p.product_name} is ${p.texture}`);
  }
  // the old check (whole lower-cased query as one substring of an English field) found none
  const oldHits = catalog.filter((p) =>
    [p.brand, p.product_name, p.shade_name, p.texture ?? "", p.finish ?? ""].some((f) =>
      f.toLowerCase().includes("son lì")
    )
  );
  assert.equal(oldHits.length, 0);
});

test("typing without diacritics still finds the marked words, words in any order", () => {
  const withMarks = catalog.filter((p) => matchesSearchQuery(asSearchable(p), "má hồng"));
  const without = catalog.filter((p) => matchesSearchQuery(asSearchable(p), "ma hong"));
  assert.ok(withMarks.length > 0);
  for (const p of withMarks) assert.ok(without.includes(p));
  assert.ok(matchesSearchQuery(["Lì nhung mịn"], "li nhung"));
  assert.ok(matchesSearchQuery(["Lì nhung mịn".normalize("NFD")], "lì"));
  const romand = catalog.filter((p) => matchesSearchQuery(asSearchable(p), "romand"));
  assert.ok(romand.length > 0);
  const firstShade = romand[0].shade_name.split(" ")[0];
  assert.ok(
    catalog.some((p) => matchesSearchQuery(asSearchable(p), `${firstShade} romand`)),
    "brand and shade code in either order"
  );
});

test("an empty or blank query matches everything; a nonsense query matches nothing", () => {
  assert.equal(matchesSearchQuery(["Romand"], ""), true);
  assert.equal(matchesSearchQuery(["Romand"], "   "), true);
  assert.equal(catalog.filter((p) => matchesSearchQuery(asSearchable(p), "zzqxv")).length, 0);
});
