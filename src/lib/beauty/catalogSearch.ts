import {
  PRODUCT_FINISH_VI_LABELS,
  PRODUCT_TEXTURE_VI_LABELS,
  PRODUCT_TYPE_VI_LABELS,
  TEXTURE_VI_LABELS,
} from "./viLabels";
import type { ProductFinishType, ProductTexture } from "./types";

/**
 * Lower-case, strip Vietnamese tone/vowel marks and map đ→d, so "son lì", "son li",
 * "SON LÌ" and the decomposed (NFD) form some Vietnamese keyboards emit all compare equal.
 */
export function foldVietnamese(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function lowerNfc(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * True when every word of the query appears somewhere in the fields (any order).
 * A word typed with Vietnamese marks must match those marks ("lì" finds "Lì nhung", not
 * "Lipstick"); a word typed without marks matches with or without them ("li" finds both).
 * An empty query matches everything.
 */
export function matchesSearchQuery(
  fields: ReadonlyArray<string | null | undefined>,
  query: string
): boolean {
  const tokens = lowerNfc(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return true;
  const joined = fields.filter(Boolean).join(" ");
  const exact = lowerNfc(joined);
  const folded = foldVietnamese(joined);
  return tokens.every((token) => {
    const tokenFolded = foldVietnamese(token);
    return tokenFolded === token ? folded.includes(token) : exact.includes(token);
  });
}

export interface SearchableProductFields {
  brand: string;
  name: string;
  shade: string;
  productType?: string;
  /** Catalog texture_type, e.g. "Matte Lipstick". */
  texture?: string;
  textureCategory?: ProductTexture;
  finish?: ProductFinishType;
}

/** The English catalog fields plus the Vietnamese labels the UI shows for them. */
export function productSearchFields(p: SearchableProductFields): string[] {
  return [
    p.brand,
    p.name,
    p.shade,
    p.productType,
    p.productType ? PRODUCT_TYPE_VI_LABELS[p.productType] : undefined,
    p.texture,
    p.texture ? TEXTURE_VI_LABELS[p.texture] : undefined,
    p.textureCategory,
    p.textureCategory ? PRODUCT_TEXTURE_VI_LABELS[p.textureCategory] : undefined,
    p.finish,
    p.finish ? PRODUCT_FINISH_VI_LABELS[p.finish] : undefined,
  ].filter((v): v is string => typeof v === "string" && v.length > 0);
}
