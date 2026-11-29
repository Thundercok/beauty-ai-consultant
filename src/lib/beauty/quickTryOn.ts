import { hexToLab } from "./bradfordCat";
import { ciede2000 } from "./productMatcher";
import type { MatchedProduct } from "./types";

export type QuickTryOnIntensityId = "sheer" | "natural" | "full";

export interface QuickTryOnIntensityPreset {
  id: QuickTryOnIntensityId;
  label: string;
  lipThickness: number;
  blushIntensity: number;
}

export const QUICK_TRYON_INTENSITIES: readonly QuickTryOnIntensityPreset[] = [
  { id: "sheer", label: "Nhẹ · Lòng môi", lipThickness: 0.45, blushIntensity: 0.16 },
  { id: "natural", label: "Vừa · Tự nhiên", lipThickness: 0.95, blushIntensity: 0.26 },
  { id: "full", label: "Đậm · Rõ màu", lipThickness: 1.65, blushIntensity: 0.36 },
] as const;

export function canQuickTryOnProduct(productType: string): productType is "lipstick" | "blush" {
  return productType === "lipstick" || productType === "blush";
}

/**
 * Selects a compact, responsive strip of related shades (same category) centered around the
 * active product so users can glide smoothly through similar & complementary tones with 1 tap.
 */
export function pickNearbyQuickShades(
  active: MatchedProduct,
  pool: readonly MatchedProduct[],
  limit = 7
): MatchedProduct[] {
  const safeLimit = Math.max(1, Math.min(12, Math.floor(limit)));
  const sameType = pool.filter((item) => item.productType === active.productType);
  const picked: MatchedProduct[] = [active];
  const seenIds = new Set<number>([active.id]);

  const activeLab = hexToLab(active.renderedHex ?? active.hex);
  const scored = sameType
    .filter((item) => !seenIds.has(item.id))
    .map((item) => ({
      item,
      dist: ciede2000(activeLab, hexToLab(item.renderedHex ?? item.hex)),
    }))
    .sort((a, b) => a.dist - b.dist);

  // Pick closest neighbors first (smooth tone comparison), skipping near-identical duplicates (<1.2 dE)
  for (const entry of scored) {
    if (picked.length >= safeLimit) break;
    if (entry.dist < 1.2 && scored.length > safeLimit) continue;
    picked.push(entry.item);
    seenIds.add(entry.item.id);
  }

  // Backfill if strict deduplication left room
  if (picked.length < safeLimit) {
    for (const entry of scored) {
      if (picked.length >= safeLimit) break;
      if (!seenIds.has(entry.item.id)) {
        picked.push(entry.item);
        seenIds.add(entry.item.id);
      }
    }
  }

  return picked;
}
