import type { CatalogProduct, ProductFinishType, ProductTexture } from "./types";

export const PRODUCT_TEXTURES: readonly ProductTexture[] = ["matte", "satin", "glossy"] as const;

export const PRODUCT_FINISH_TYPES: readonly ProductFinishType[] = [
  "velvet_matte",
  "blur_matte",
  "true_matte",
  "powder_matte",
  "soft_satin",
  "cream_satin",
  "luminous_satin",
  "sheer_balm",
  "shimmer_pearl",
  "juicy_tint",
  "mirror_gloss",
  "dewy_glow",
  "water_stain",
  "natural",
] as const;

/** Color-makeup product categories for which explicit texture & finish metadata are required. */
export const EXTENDED_SCHEMA_PRODUCT_TYPES = new Set(["lipstick", "blush", "eyeshadow"]);

const VALID_TEXTURE_SET = new Set<string>(PRODUCT_TEXTURES);
const VALID_FINISH_SET = new Set<string>(PRODUCT_FINISH_TYPES);

const TEXTURE_ALIAS_MAP: Record<string, ProductTexture> = {
  matte: "matte",
  "true matte": "matte",
  "soft matte": "matte",
  "blur matte": "matte",
  "velvet matte": "matte",
  velvet: "matte",
  clay: "matte",
  mud: "matte",
  powder: "matte",
  "lì": "matte",
  satin: "satin",
  "semi-matte": "satin",
  "semi matte": "satin",
  semimatte: "satin",
  creamy: "satin",
  cream: "satin",
  luminous: "satin",
  shimmer: "satin",
  pearl: "satin",
  baked: "satin",
  sheer: "satin",
  "bán lì": "satin",
  glossy: "glossy",
  gloss: "glossy",
  dewy: "glossy",
  juicy: "glossy",
  glow: "glossy",
  glowy: "glossy",
  watery: "glossy",
  mirror: "glossy",
  vinyl: "glossy",
  "bóng": "glossy",
};

const FINISH_ALIAS_MAP: Record<string, ProductFinishType> = {
  velvet_matte: "velvet_matte",
  "velvet matte": "velvet_matte",
  velvet: "velvet_matte",
  blur_matte: "blur_matte",
  "blur matte": "blur_matte",
  "soft matte": "blur_matte",
  blurring: "blur_matte",
  "lip clay": "blur_matte",
  true_matte: "true_matte",
  "true matte": "true_matte",
  matte: "true_matte",
  powder_matte: "powder_matte",
  "powder matte": "powder_matte",
  soft_satin: "soft_satin",
  "soft satin": "soft_satin",
  satin: "soft_satin",
  "semi matte": "soft_satin",
  "semi-matte": "soft_satin",
  cream_satin: "cream_satin",
  "cream satin": "cream_satin",
  creamy: "cream_satin",
  luminous_satin: "luminous_satin",
  "luminous satin": "luminous_satin",
  luminous: "luminous_satin",
  sheer_balm: "sheer_balm",
  "sheer balm": "sheer_balm",
  balm: "sheer_balm",
  shimmer_pearl: "shimmer_pearl",
  "shimmer pearl": "shimmer_pearl",
  shimmer: "shimmer_pearl",
  pearl: "shimmer_pearl",
  juicy_tint: "juicy_tint",
  "juicy tint": "juicy_tint",
  "glowy tint": "juicy_tint",
  mirror_gloss: "mirror_gloss",
  "mirror gloss": "mirror_gloss",
  glossy: "mirror_gloss",
  gloss: "mirror_gloss",
  dewy_glow: "dewy_glow",
  "dewy glow": "dewy_glow",
  dewy: "dewy_glow",
  glow: "dewy_glow",
  water_stain: "water_stain",
  "water stain": "water_stain",
  natural: "natural",
};

export interface ProductCatalogParseWarning {
  rowNumber: number;
  code: "INVALID_TEXTURE" | "INVALID_FINISH" | "INFERRED_EXTENDED_FIELDS" | "MALFORMED_ROW";
  message: string;
}

export interface ProductCatalogParseResult {
  products: CatalogProduct[];
  schemaVersion: "extended" | "legacy";
  warnings: ProductCatalogParseWarning[];
}

export function normalizeProductTexture(raw: string | null | undefined): ProductTexture | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (!cleaned) return null;
  if (VALID_TEXTURE_SET.has(cleaned)) return cleaned as ProductTexture;
  return TEXTURE_ALIAS_MAP[cleaned] ?? null;
}

export function normalizeProductFinish(raw: string | null | undefined): ProductFinishType | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  const snake = trimmed.replace(/[\s-]+/g, "_").replace(/_+/g, "_");
  if (VALID_FINISH_SET.has(snake)) return snake as ProductFinishType;
  const spaced = trimmed.replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  return FINISH_ALIAS_MAP[snake] ?? FINISH_ALIAS_MAP[spaced] ?? null;
}

/**
 * Infers canonical `texture` ("matte" | "satin" | "glossy") and `finish` type from
 * legacy `texture_type`, `product_type`, `product_name`, and `shade_name` metadata.
 * Used as a fallback when importing legacy 8-column CSVs or rows omitting explicit fields.
 */
export function inferTextureAndFinish(input: {
  product_type: string;
  texture_type: string;
  product_name?: string;
  shade_name?: string;
}): { texture: ProductTexture; finish: ProductFinishType } {
  const type = (input.product_type ?? "").trim().toLowerCase();
  const texType = (input.texture_type ?? "").trim().toLowerCase();
  const combinedText = `${input.product_name ?? ""} ${input.shade_name ?? ""} ${texType}`.toLowerCase();

  if (type === "lipstick") {
    if (
      texType.includes("mirror gloss") ||
      texType.includes("gloss") ||
      /3d voluming|drop glow|glazed rouge|vinyl ink|watery.*gloss/.test(combinedText)
    ) {
      return { texture: "glossy", finish: "mirror_gloss" };
    }
    if (
      texType.includes("juicy tint") ||
      /juicy|glowy tint|fruity glam|raw glow|lolli glow|crystal glam|dewyful|watery dew|l'eau|water bare/.test(
        combinedText
      )
    ) {
      return { texture: "glossy", finish: "juicy_tint" };
    }
    if (texType.includes("dewy balm") || /melting balm|lip glow|balm|sheer tinted/.test(combinedText)) {
      if (/melting balm|glasting/.test(combinedText)) {
        return { texture: "glossy", finish: "dewy_glow" };
      }
      return { texture: "satin", finish: "sheer_balm" };
    }
    if (texType.includes("water stain") || texType.includes("blur water")) {
      return { texture: "satin", finish: "water_stain" };
    }
    if (
      texType.includes("clay") ||
      texType.includes("mud") ||
      /pudding pot|souffle|blur fudge|blurring|hazy lip/.test(combinedText)
    ) {
      return { texture: "matte", finish: "blur_matte" };
    }
    if (
      texType.includes("velvet") ||
      /velvet|powder kiss|cashmere|mellow tint/.test(combinedText)
    ) {
      return { texture: "matte", finish: "velvet_matte" };
    }
    if (texType.includes("matte")) {
      return { texture: "matte", finish: "true_matte" };
    }
    return { texture: "satin", finish: "soft_satin" };
  }

  if (type === "blush") {
    if (/pudding pot|blur/.test(combinedText)) {
      return { texture: "matte", finish: "blur_matte" };
    }
    if (/radiance balm|syrupy|dewy|glow/.test(combinedText)) {
      return { texture: "glossy", finish: "dewy_glow" };
    }
    if (
      texType.includes("baked") ||
      /luminous|orgasm|ngọc trai|shimmer|pearl/.test(combinedText)
    ) {
      return { texture: "satin", finish: "luminous_satin" };
    }
    if (texType.includes("cream") || texType.includes("liquid")) {
      return { texture: "satin", finish: "cream_satin" };
    }
    if (texType.includes("powder")) {
      return { texture: "matte", finish: "powder_matte" };
    }
    return { texture: "satin", finish: "soft_satin" };
  }

  if (type === "eyeshadow") {
    const isVietnameseMatte = /(?:^|[\s·,/-])lì(?:$|[\s·,/-])/.test(combinedText);
    if (
      texType.includes("satin") ||
      /nhũ|shimmer|glitter|pearl|berry smoothie|little angel/.test(combinedText)
    ) {
      return { texture: "satin", finish: "shimmer_pearl" };
    }
    if (texType.includes("multi palette") && !isVietnameseMatte && !combinedText.includes("matte")) {
      return { texture: "satin", finish: "soft_satin" };
    }
    if (texType.includes("matte") || isVietnameseMatte) {
      return { texture: "matte", finish: "powder_matte" };
    }
    return { texture: "satin", finish: "soft_satin" };
  }

  if (type === "foundation") {
    if (texType.includes("semi-matte") || texType.includes("semi matte")) {
      return { texture: "satin", finish: "soft_satin" };
    }
    if (texType.includes("velvet")) {
      return { texture: "matte", finish: "velvet_matte" };
    }
    if (texType.includes("matte")) {
      return { texture: "matte", finish: "true_matte" };
    }
    if (texType.includes("glow") || texType.includes("dewy")) {
      return { texture: "glossy", finish: "dewy_glow" };
    }
    return { texture: "satin", finish: "soft_satin" };
  }

  if (type === "highlighter") {
    return { texture: "satin", finish: "shimmer_pearl" };
  }

  if (type === "powder" || type === "contour") {
    return { texture: "matte", finish: "powder_matte" };
  }

  if (type === "concealer") {
    return { texture: "satin", finish: "cream_satin" };
  }

  if (type === "setting_spray") {
    if (/glow|serum|dewy/.test(combinedText)) {
      return { texture: "glossy", finish: "dewy_glow" };
    }
    if (/matte|kiềm dầu/.test(combinedText)) {
      return { texture: "matte", finish: "true_matte" };
    }
    return { texture: "satin", finish: "natural" };
  }

  if (type === "eyebrow" || type === "eyeliner" || type === "mascara") {
    return { texture: "matte", finish: "natural" };
  }

  return { texture: "satin", finish: "natural" };
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

/**
 * Parses data/product_database.csv with support for both the extended schema
 * (including canonical `texture` ["matte" | "satin" | "glossy"] and `finish` columns)
 * and legacy 8-column CSVs, returning detailed import diagnostics.
 */
export function parseProductCatalogCsvWithDiagnostics(raw: string): ProductCatalogParseResult {
  const cleanedRaw = raw.replace(/^\uFEFF/, "");
  const lines = cleanedRaw.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    return { products: [], schemaVersion: "legacy", warnings: [] };
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const hasTextureCol = headers.includes("texture");
  const hasFinishCol = headers.includes("finish");
  const schemaVersion: "extended" | "legacy" = hasTextureCol || hasFinishCol ? "extended" : "legacy";

  const rows: CatalogProduct[] = [];
  const warnings: ProductCatalogParseWarning[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i]);
    // Skip clearly truncated lines, but allow trailing optional columns to be omitted
    const requiredMinCols = Math.min(headers.length, 4);
    if (values.length < requiredMinCols) {
      warnings.push({
        rowNumber: i + 1,
        code: "MALFORMED_ROW",
        message: `Row ${i + 1} has only ${values.length} columns (expected ${headers.length}).`,
      });
      continue;
    }

    const record: Record<string, string> = {};
    headers.forEach((h, idx) => {
      record[h] = (values[idx] ?? "").trim();
    });

    const productType = record.product_type ?? "";
    const textureType = record.texture_type ?? "";
    const inferred = inferTextureAndFinish({
      product_type: productType,
      texture_type: textureType,
      product_name: record.product_name,
      shade_name: record.shade_name,
    });

    const rawTexture = record.texture ?? "";
    const rawFinish = record.finish ?? "";

    let texture: ProductTexture | undefined;
    if (rawTexture) {
      const normalized = normalizeProductTexture(rawTexture);
      if (normalized) {
        texture = normalized;
      } else {
        warnings.push({
          rowNumber: i + 1,
          code: "INVALID_TEXTURE",
          message: `Row ${i + 1} (${record.product_name || "unknown"}): unrecognized texture "${rawTexture}".`,
        });
      }
    } else {
      texture = inferred.texture;
      if (schemaVersion === "extended" && EXTENDED_SCHEMA_PRODUCT_TYPES.has(productType.toLowerCase())) {
        warnings.push({
          rowNumber: i + 1,
          code: "INFERRED_EXTENDED_FIELDS",
          message: `Row ${i + 1} (${record.product_name || "unknown"}): missing explicit texture; inferred "${inferred.texture}".`,
        });
      }
    }

    let finish: ProductFinishType | undefined;
    if (rawFinish) {
      const normalized = normalizeProductFinish(rawFinish);
      if (normalized) {
        finish = normalized;
      } else {
        warnings.push({
          rowNumber: i + 1,
          code: "INVALID_FINISH",
          message: `Row ${i + 1} (${record.product_name || "unknown"}): unrecognized finish "${rawFinish}".`,
        });
      }
    } else {
      finish = inferred.finish;
      if (schemaVersion === "extended" && EXTENDED_SCHEMA_PRODUCT_TYPES.has(productType.toLowerCase())) {
        warnings.push({
          rowNumber: i + 1,
          code: "INFERRED_EXTENDED_FIELDS",
          message: `Row ${i + 1} (${record.product_name || "unknown"}): missing explicit finish; inferred "${inferred.finish}".`,
        });
      }
    }

    rows.push({
      id: i,
      product_name: record.product_name ?? "",
      brand: record.brand ?? "",
      product_type: productType,
      texture_type: textureType,
      texture,
      finish,
      hex_color: record.hex_color ?? "",
      shade_name: record.shade_name ?? "",
      undertone: record.undertone ?? "",
      best_seasons: record.best_seasons ?? "",
    });
  }

  return { products: rows, schemaVersion, warnings };
}

/**
 * Parses data/product_database.csv. Shared by the dev server's /api/products and the browser
 * build, which bundles the CSV so the app runs from static hosting with no server.
 */
export function parseProductCatalogCsv(raw: string): CatalogProduct[] {
  return parseProductCatalogCsvWithDiagnostics(raw).products;
}
