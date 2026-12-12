import { hexToLab } from "./bradfordCat";
import { ciede2000 } from "./productMatcher";
import type { MatchedProduct } from "./types";
import type { BlushPlacementId, EyelinerStyleId } from "./virtualMakeup";

export type QuickTryOnIntensityId = "sheer" | "natural" | "full";
export type TryOnProductCategory = "lipstick" | "blush" | "eyeshadow";

export interface QuickTryOnIntensityPreset {
  id: QuickTryOnIntensityId;
  label: string;
  lipThickness: number;
  blushIntensity: number;
  eyeshadowIntensity: number;
}

export const QUICK_TRYON_INTENSITIES: readonly QuickTryOnIntensityPreset[] = [
  {
    id: "sheer",
    label: "Nhẹ · Lòng môi",
    lipThickness: 0.45,
    blushIntensity: 0.16,
    eyeshadowIntensity: 0.18,
  },
  {
    id: "natural",
    label: "Vừa · Tự nhiên",
    lipThickness: 0.95,
    blushIntensity: 0.26,
    eyeshadowIntensity: 0.3,
  },
  {
    id: "full",
    label: "Đậm · Rõ màu",
    lipThickness: 1.65,
    blushIntensity: 0.36,
    eyeshadowIntensity: 0.44,
  },
] as const;

export type FullFacePresetId = "bare_glow" | "school_fresh" | "hangout_chic" | "party_glam";

export interface FullFaceLookPreset {
  id: FullFacePresetId;
  label: string;
  subtitleVi: string;
  lipEnabled: boolean;
  blushEnabled: boolean;
  eyeshadowEnabled: boolean;
  blushPlacement: BlushPlacementId;
  eyelinerStyle: EyelinerStyleId;
  lipThickness: number;
  blushIntensity: number;
  eyeshadowIntensity: number;
}

export const FULL_FACE_LOOK_PRESETS: readonly FullFaceLookPreset[] = [
  {
    id: "bare_glow",
    label: "Mặt mộc nhẹ",
    subtitleVi: "Chỉ son lòng môi mỏng",
    lipEnabled: true,
    blushEnabled: false,
    eyeshadowEnabled: false,
    blushPlacement: "apple",
    eyelinerStyle: "none",
    lipThickness: 0.48,
    blushIntensity: 0.15,
    eyeshadowIntensity: 0.18,
  },
  {
    id: "school_fresh",
    label: "Đi học trong trẻo",
    subtitleVi: "Son dịu + má bầu má + kẻ sát mi",
    lipEnabled: true,
    blushEnabled: true,
    eyeshadowEnabled: false,
    blushPlacement: "apple",
    eyelinerStyle: "natural",
    lipThickness: 0.78,
    blushIntensity: 0.21,
    eyeshadowIntensity: 0.22,
  },
  {
    id: "hangout_chic",
    label: "Đi chơi tươi tắn",
    subtitleVi: "Má say nắng + kẻ mắt cụp cún",
    lipEnabled: true,
    blushEnabled: true,
    eyeshadowEnabled: true,
    blushPlacement: "sunkissed",
    eyelinerStyle: "puppy",
    lipThickness: 1.05,
    blushIntensity: 0.28,
    eyeshadowIntensity: 0.32,
  },
  {
    id: "party_glam",
    label: "Đi tiệc cuốn hút",
    subtitleVi: "Má kéo thái dương + kẻ đuôi mèo",
    lipEnabled: true,
    blushEnabled: true,
    eyeshadowEnabled: true,
    blushPlacement: "temple_drape",
    eyelinerStyle: "winged",
    lipThickness: 1.65,
    blushIntensity: 0.35,
    eyeshadowIntensity: 0.44,
  },
] as const;

export function canQuickTryOnProduct(productType: string): productType is TryOnProductCategory {
  return (
    productType === "lipstick" ||
    productType === "blush" ||
    productType === "eyeshadow"
  );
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
