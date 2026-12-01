/**
 * Imports medium-to-deep foundation shades from The Pudding's "foundation-names"
 * dataset (MIT, https://github.com/the-pudding/data/tree/master/foundation-names,
 * file allShades.csv, Sephora/Ulta US swatches scraped January 2021).
 *
 * The source `hex` is the most prevalent colour in each retailer swatch image, not a
 * measurement. See data/product_database_notes.md for provenance and limits.
 *
 * Usage:
 *   npx tsx scripts/import-pudding-foundations.ts /path/to/allShades.csv > /tmp/new_rows.csv
 * Rows already present in data/product_database.csv (same brand + product_name) are skipped,
 * so re-running prints only what is missing. A per-product report goes to stderr.
 */
import fs from "node:fs";
import path from "node:path";
import { hexToLab } from "../src/lib/beauty/bradfordCat";

interface ProductMapping {
  sourceBrand: string;
  sourceProduct: string;
  brand: string;
  namePrefix: string;
  textureType: string;
  texture: "matte" | "satin" | "glossy";
  finish: string;
}

// Only lines whose brand is already in the catalog (sold in Vietnam).
const PRODUCTS: ProductMapping[] = [
  { sourceBrand: "Maybelline", sourceProduct: "Fit Me Matte + Poreless Liquid Foundation", brand: "Maybelline", namePrefix: "Fit Me Matte", textureType: "Liquid Matte", texture: "matte", finish: "true_matte" },
  { sourceBrand: "Estée Lauder", sourceProduct: "Double Wear Stay-in-Place Makeup", brand: "Estee Lauder", namePrefix: "Double Wear Liquid", textureType: "Liquid Matte", texture: "matte", finish: "true_matte" },
  { sourceBrand: "NARS", sourceProduct: "Natural Radiant Longwear Foundation", brand: "NARS", namePrefix: "Natural Radiant Longwear", textureType: "Liquid Satin", texture: "satin", finish: "soft_satin" },
  { sourceBrand: "Yves Saint Laurent", sourceProduct: "All Hours Longwear Natural Matte Foundation", brand: "YSL", namePrefix: "All Hours Liquid Foundation", textureType: "Liquid Matte", texture: "matte", finish: "true_matte" },
  { sourceBrand: "Dior", sourceProduct: "Dior Forever Skin Glow Foundation", brand: "Dior", namePrefix: "Forever Skin Glow", textureType: "Liquid Glow", texture: "glossy", finish: "dewy_glow" },
  { sourceBrand: "Armani Beauty", sourceProduct: "Luminous Silk Perfect Glow Flawless Oil-Free Foundation", brand: "Armani", namePrefix: "Luminous Silk", textureType: "Liquid Glow", texture: "glossy", finish: "dewy_glow" },
  { sourceBrand: "Shiseido", sourceProduct: "Synchro Skin Self-Refreshing Foundation SPF 30", brand: "Shiseido", namePrefix: "Synchro Skin Self-Refreshing", textureType: "Liquid Satin", texture: "satin", finish: "soft_satin" },
  { sourceBrand: "L'Oréal", sourceProduct: "Infallible Fresh Wear 24HR Foundation", brand: "L'Oreal", namePrefix: "Infallible Fresh Wear Liquid", textureType: "Liquid Matte", texture: "matte", finish: "true_matte" },
];

/** The catalog already covers "Very Light" (ITA > 55°); import everything darker. */
const MAX_ITA_DEG = 55;

export interface ProductQualityStats {
  /** Spearman rho between on-page swatch position and CIELAB L*. Retailers list light → deep, so expect close to -1. */
  pageOrderVsLightnessRho: number;
  /** Distinct shades after exact-duplicate rows are removed. */
  uniqueShades: number;
  /** Shade codes that appear with two different hex values. */
  conflictingCodes: number;
  /** Shades that share an identical hex with a different shade (likely a mis-served swatch image). */
  sharedHexShades: number;
}

export interface QualityDecision {
  include: boolean;
  reason: string;
}

/**
 * Decides whether a whole product line is trustworthy enough to import.
 * Per-shade problems (duplicate rows, conflicting codes, shared hex) are already dropped
 * before this runs; this gate is about whether the remaining swatches as a set are usable.
 */
export function passesQualityGate(stats: ProductQualityStats): QualityDecision {
  if (stats.uniqueShades < 10) return { include: false, reason: `only ${stats.uniqueShades} shades, too few to check ordering` };
  if (!(stats.pageOrderVsLightnessRho <= -0.9)) {
    return { include: false, reason: `rho ${stats.pageOrderVsLightnessRho.toFixed(2)} > -0.90, swatch depth does not follow shade order` };
  }
  if (stats.conflictingCodes > 3) return { include: false, reason: `${stats.conflictingCodes} conflicting shade codes` };
  return { include: true, reason: `rho ${stats.pageOrderVsLightnessRho.toFixed(2)} <= -0.90` };
}

function parseCsv(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch === '"' && raw[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && raw[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function csvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function ranks(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  for (let k = 0; k < order.length; ) {
    let j = k;
    while (j + 1 < order.length && order[j + 1][0] === order[k][0]) j++;
    for (let m = k; m <= j; m++) out[order[m][1]] = (k + j) / 2;
    k = j + 1;
  }
  return out;
}

function spearman(x: number[], y: number[]): number {
  const rx = ranks(x);
  const ry = ranks(y);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const mx = mean(rx);
  const my = mean(ry);
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < rx.length; i++) {
    num += (rx[i] - mx) * (ry[i] - my);
    dx += (rx[i] - mx) ** 2;
    dy += (ry[i] - my) ** 2;
  }
  return num / Math.sqrt(dx * dy);
}

/** Brand shade codes first (C/N/W letters), then the retailer description's undertone words. */
function inferUndertone(code: string, description: string): "Cool" | "Neutral" | "Warm" | "" {
  const letter = code.toUpperCase().match(/(?:\d|^[LMD])([CNW])/)?.[1];
  if (letter === "C") return "Cool";
  if (letter === "N") return "Neutral";
  if (letter === "W") return "Warm";
  const d = description.toLowerCase();
  if (/\bneutral\b|\bolive\b/.test(d)) return "Neutral";
  const cool = /\bcool\b|\bpink\b|\brosy?\b/.test(d);
  const warm = /\bwarm\b|\bgolden\b|\byellow\b|\bpeach\b/.test(d);
  if (cool && !warm) return "Cool";
  if (warm && !cool) return "Warm";
  return "";
}

const clean = (v: string) => (v === "NA" ? "" : v.trim());

function main(): void {
  const sourcePath = process.argv[2];
  if (!sourcePath) throw new Error("usage: tsx scripts/import-pudding-foundations.ts <allShades.csv>");
  const [header, ...body] = parseCsv(fs.readFileSync(sourcePath, "utf8"));
  const col = (name: string) => {
    const idx = header.indexOf(name);
    if (idx < 0) throw new Error(`source column missing: ${name}`);
    return idx;
  };
  const [cBrand, cProduct, cDesc, cName, cSpecific, cHex] = ["brand", "product", "description", "name", "specific", "hex"].map(col);

  const catalogPath = path.resolve(process.cwd(), "data/product_database.csv");
  const existing = new Set(parseCsv(fs.readFileSync(catalogPath, "utf8")).slice(1).map((r) => `${r[1]}|${r[0]}`));

  const out: string[] = [];
  for (const p of PRODUCTS) {
    const rows = body.filter((r) => r[cBrand] === p.sourceBrand && r[cProduct] === p.sourceProduct);
    const seen = new Map<string, string[]>();
    for (const r of rows) {
      const key = `${clean(r[cSpecific])}|${clean(r[cName])}|${r[cHex].toUpperCase()}`;
      if (!seen.has(key)) seen.set(key, r);
    }
    const unique = [...seen.values()];
    const codeOf = (r: string[]) => clean(r[cSpecific]) || clean(r[cName]);
    const codeCounts = new Map<string, number>();
    const hexCounts = new Map<string, number>();
    for (const r of unique) {
      codeCounts.set(codeOf(r), (codeCounts.get(codeOf(r)) ?? 0) + 1);
      hexCounts.set(r[cHex].toUpperCase(), (hexCounts.get(r[cHex].toUpperCase()) ?? 0) + 1);
    }
    const labs = unique.map((r) => hexToLab(r[cHex]));
    const stats: ProductQualityStats = {
      pageOrderVsLightnessRho: spearman(unique.map((_, i) => i), labs.map((l) => l[0])),
      uniqueShades: unique.length,
      conflictingCodes: [...codeCounts.values()].filter((n) => n > 1).length,
      sharedHexShades: unique.filter((r) => (hexCounts.get(r[cHex].toUpperCase()) ?? 0) > 1).length,
    };
    const decision = passesQualityGate(stats);
    let added = 0;
    if (decision.include) {
      unique.forEach((r, i) => {
        const [L, , b] = labs[i];
        const ita = (Math.atan2(L - 50, b) * 180) / Math.PI;
        const code = codeOf(r);
        const productName = `${p.namePrefix} ${code}`;
        if (ita > MAX_ITA_DEG) return;
        if ((codeCounts.get(code) ?? 0) > 1 || (hexCounts.get(r[cHex].toUpperCase()) ?? 0) > 1) return;
        if (existing.has(`${p.brand}|${productName}`)) return;
        const shadeName = [clean(r[cSpecific]), clean(r[cName])].filter(Boolean).join(" ");
        const description = r[cDesc].replace(/\s+selected\s*$/, "");
        out.push([productName, p.brand, "foundation", p.textureType, p.texture, p.finish, r[cHex].toUpperCase(), shadeName, inferUndertone(code, description), ""].map(csvField).join(","));
        added++;
      });
    }
    process.stderr.write(
      `${p.brand} ${p.namePrefix}: rho=${stats.pageOrderVsLightnessRho.toFixed(2)} unique=${stats.uniqueShades} conflicts=${stats.conflictingCodes} sharedHex=${stats.sharedHexShades} -> ${decision.include ? "INCLUDE" : "SKIP"} (${decision.reason}), ${added} rows\n`,
    );
  }
  process.stdout.write(out.join("\n") + (out.length ? "\n" : ""));
}

main();
