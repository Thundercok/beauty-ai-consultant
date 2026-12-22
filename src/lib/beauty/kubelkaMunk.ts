import { linearChannelToSrgb, srgbChannelToLinear } from "./bradfordCat";
import type { ProductTexture } from "./types";

export interface TextureKsConfig {
  scattering: number;
  thickness: number;
  kmType: string;
}

export interface LipFinishOptics {
  /** Saunderson front-surface Fresnel specular reflectance fraction k1 (0.01..0.09). */
  k1: number;
  /** Saunderson internal diffuse Fresnel reflection fraction k2 (0.35..0.60). */
  k2: number;
  /** Anatomical moist highlight intensity on lower-lip pillow & cupid's bow (0..1). */
  specularGloss: number;
  /** Specular lobe tightness exponent (higher = sharper glass-like catchlight). */
  specularPower: number;
  /** Micro-crease luminance preservation factor (matte preserves fine creases; gloss smooths slightly). */
  creaseRetention: number;
  /** Edge softness multiplier for lip vermilion border blending. */
  edgeSoftness: number;
}

export const TEXTURE_KS_MAP: Record<string, TextureKsConfig> = {
  "Juicy Tint": { scattering: 0.45, thickness: 0.55, kmType: "translucent" },
  "Dewy Balm": { scattering: 0.6, thickness: 0.72, kmType: "sheer" },
  "Lip Clay / Mud": { scattering: 1.3, thickness: 1.6, kmType: "opaque" },
  "Blur Water Tint": { scattering: 0.78, thickness: 0.92, kmType: "satin" },
  "Matte Lipstick": { scattering: 1.1, thickness: 1.25, kmType: "opaque" },
  "Velvet Tint": { scattering: 0.95, thickness: 1.05, kmType: "satin" },
  "Mirror Gloss": { scattering: 0.42, thickness: 0.5, kmType: "translucent" },
  "Water Stain": { scattering: 0.5, thickness: 0.65, kmType: "translucent" },
};

export const LIP_FINISH_OPTICS_MAP: Record<string, LipFinishOptics> = {
  "Mirror Gloss": {
    k1: 0.055,
    k2: 0.56,
    specularGloss: 0.95,
    specularPower: 6.0,
    creaseRetention: 0.62,
    edgeSoftness: 1.0,
  },
  "Juicy Tint": {
    k1: 0.048,
    k2: 0.52,
    specularGloss: 0.78,
    specularPower: 4.8,
    creaseRetention: 0.68,
    edgeSoftness: 1.04,
  },
  "Dewy Balm": {
    k1: 0.042,
    k2: 0.48,
    specularGloss: 0.58,
    specularPower: 3.4,
    creaseRetention: 0.74,
    edgeSoftness: 1.08,
  },
  "Water Stain": {
    k1: 0.036,
    k2: 0.46,
    specularGloss: 0.46,
    specularPower: 3.6,
    creaseRetention: 0.78,
    edgeSoftness: 1.08,
  },
  "Blur Water Tint": {
    k1: 0.028,
    k2: 0.44,
    specularGloss: 0.22,
    specularPower: 2.6,
    creaseRetention: 0.84,
    edgeSoftness: 1.14,
  },
  "Velvet Tint": {
    k1: 0.022,
    k2: 0.42,
    specularGloss: 0.14,
    specularPower: 2.2,
    creaseRetention: 0.9,
    edgeSoftness: 1.16,
  },
  "Matte Lipstick": {
    k1: 0.016,
    k2: 0.39,
    specularGloss: 0.06,
    specularPower: 2.0,
    creaseRetention: 0.96,
    edgeSoftness: 1.04,
  },
  "Lip Clay / Mud": {
    k1: 0.014,
    k2: 0.38,
    specularGloss: 0.04,
    specularPower: 2.0,
    creaseRetention: 0.94,
    edgeSoftness: 1.2,
  },
};

const CANONICAL_FINISH_OPTICS: Record<ProductTexture, LipFinishOptics> = {
  glossy: LIP_FINISH_OPTICS_MAP["Juicy Tint"],
  satin: LIP_FINISH_OPTICS_MAP["Velvet Tint"],
  matte: LIP_FINISH_OPTICS_MAP["Matte Lipstick"],
};

export const DEFAULT_LIP_FINISH_OPTICS: LipFinishOptics = {
  k1: 0.032,
  k2: 0.45,
  specularGloss: 0.28,
  specularPower: 3.0,
  creaseRetention: 0.82,
  edgeSoftness: 1.05,
};

export function resolveLipFinishOptics(
  textureType?: string,
  texture?: ProductTexture
): LipFinishOptics {
  if (textureType && LIP_FINISH_OPTICS_MAP[textureType]) {
    return LIP_FINISH_OPTICS_MAP[textureType];
  }
  if (texture && CANONICAL_FINISH_OPTICS[texture]) {
    return CANONICAL_FINISH_OPTICS[texture];
  }
  const normalized = (textureType ?? "").trim().toLowerCase();
  if (normalized.includes("gloss") || normalized.includes("juicy") || normalized.includes("glow")) {
    return LIP_FINISH_OPTICS_MAP["Juicy Tint"];
  }
  if (normalized.includes("balm") || normalized.includes("dewy") || normalized.includes("sheer")) {
    return LIP_FINISH_OPTICS_MAP["Dewy Balm"];
  }
  if (normalized.includes("clay") || normalized.includes("mud")) {
    return LIP_FINISH_OPTICS_MAP["Lip Clay / Mud"];
  }
  if (normalized.includes("matte")) {
    return LIP_FINISH_OPTICS_MAP["Matte Lipstick"];
  }
  if (normalized.includes("velvet") || normalized.includes("satin") || normalized.includes("blur")) {
    return LIP_FINISH_OPTICS_MAP["Velvet Tint"];
  }
  return DEFAULT_LIP_FINISH_OPTICS;
}

/**
 * Saunderson (1942) dielectric surface boundary correction for cosmetic films:
 *   R_ext = k1 * specularTerm + (1 - k1) * (1 - k2) * R_int / (1 - k2 * R_int)
 *
 * Accounts for both first-surface Fresnel reflection (k1) and multiple internal diffuse
 * reflections (k2) inside the translucent cosmetic medium, yielding richer dark-tone chroma
 * and physically differentiated glossy vs matte diffuse reflectance.
 */
export function applySaundersonCorrection(
  internalReflectance: number,
  k1 = 0.04,
  k2 = 0.48,
  includeSurfaceSpecular = true
): number {
  const rInt = Math.min(0.9999, Math.max(0, Number.isFinite(internalReflectance) ? internalReflectance : 0));
  const safeK1 = Math.min(0.15, Math.max(0, k1));
  const safeK2 = Math.min(0.75, Math.max(0, k2));
  const denom = Math.max(1 - safeK2 * rInt, 1e-6);
  const transmittedDiffuse = ((1 - safeK1) * (1 - safeK2) * rInt) / denom;
  const frontSpecular = includeSurfaceSpecular ? safeK1 : 0;
  return Math.min(0.9999, Math.max(0, frontSpecular + transmittedDiffuse));
}

/** Fallback Kubelka–Munk optical presets for canonical extended-schema textures. */
export const CANONICAL_TEXTURE_KS_MAP: Record<ProductTexture, TextureKsConfig> = {
  matte: { scattering: 1.08, thickness: 1.22, kmType: "opaque" },
  satin: { scattering: 0.78, thickness: 0.92, kmType: "satin" },
  glossy: { scattering: 0.46, thickness: 0.58, kmType: "translucent" },
};

export const DEFAULT_KS: TextureKsConfig = {
  scattering: 0.72,
  thickness: 0.9,
  kmType: "standard",
};

export function pigmentKsFromRgb(
  productRgb: [number, number, number],
  scattering: number
): { k: [number, number, number]; s: [number, number, number] } {
  const k: [number, number, number] = [0, 0, 0];
  const s: [number, number, number] = [scattering, scattering, scattering];
  for (let i = 0; i < 3; i++) {
    const reflectance = Math.min(0.9999, Math.max(1e-4, srgbChannelToLinear(productRgb[i])));
    const kOverS = (1 - reflectance) ** 2 / (2 * reflectance);
    k[i] = kOverS * scattering;
  }
  return { k, s };
}

/**
 * 3-channel linear-sRGB single-constant Kubelka–Munk two-flux lip-layer approximation,
 * with optional Saunderson (1942) dielectric surface correction (`applySaunderson: true`)
 * for finish-aware virtual try-on rendering.
 *
 * Scientific limitations (documented for audit transparency):
 * - Operates on 3 linear sRGB channels rather than full spectral reflectance R(λ) (400–700 nm),
 *   so metamerism and narrow-band pigment absorption differences are not captured.
 * - Assumes wavelength-independent scattering S(λ) = constant per texture class.
 * - `TEXTURE_KS_MAP` and `LIP_FINISH_OPTICS_MAP` constants are visual optical heuristics,
 *   not spectrophotometer measurements of individual commercial formulations.
 *
 * Numerical stability:
 * Uses the exact hyperbolic identity layerR = tanh(x) / (a*tanh(x) + b) and
 * layerT = b*sech(x) / (a*tanh(x) + b) to eliminate IEEE-754 Infinity/Infinity -> NaN overflow
 * for very dark pigments or high optical depth (x > 709), converging smoothly to R_inf = 1/(a+b).
 */
export function kubelkaMunkLipBlend(
  substrateRgb: [number, number, number],
  productRgb: [number, number, number],
  options?: {
    thickness?: number;
    textureType?: string;
    texture?: ProductTexture;
    scatteringOverride?: number;
    applySaunderson?: boolean;
    includeSurfaceSpecular?: boolean;
  }
): [number, number, number] {
  const config =
    TEXTURE_KS_MAP[options?.textureType ?? ""] ??
    (options?.texture ? CANONICAL_TEXTURE_KS_MAP[options.texture] : undefined) ??
    DEFAULT_KS;
  const scattering = options?.scatteringOverride ?? config.scattering;
  const thickness = options?.thickness ?? config.thickness;

  if (thickness <= 0) {
    return [...substrateRgb];
  }

  const useSaunderson = Boolean(options?.applySaunderson);
  const finishOptics = useSaunderson
    ? resolveLipFinishOptics(options?.textureType, options?.texture)
    : null;
  const includeSurfaceSpecular = options?.includeSurfaceSpecular ?? true;

  const { k, s } = pigmentKsFromRgb(productRgb, scattering);
  const out: [number, number, number] = [0, 0, 0];

  for (let i = 0; i < 3; i++) {
    const substrate = Math.min(0.9999, Math.max(1e-4, srgbChannelToLinear(substrateRgb[i])));
    const a = 1 + k[i] / s[i];
    const b = Math.sqrt(Math.max(a * a - 1, 1e-12));
    const opticalDepth = b * s[i] * thickness;
    const tanhOd = Math.tanh(opticalDepth);
    const sechOd = opticalDepth > 700 ? 0 : 1 / Math.cosh(opticalDepth);
    const denom = Math.max(a * tanhOd + b, 1e-12);
    const layerR = tanhOd / denom;
    const layerT = (b * sechOd) / denom;
    const internalReflectance =
      layerR + (layerT * layerT * substrate) / Math.max(1 - layerR * substrate, 1e-8);
    const finalReflectance = finishOptics
      ? applySaundersonCorrection(
          internalReflectance,
          finishOptics.k1,
          finishOptics.k2,
          includeSurfaceSpecular
        )
      : internalReflectance;
    out[i] = linearChannelToSrgb(finalReflectance);
  }

  return out;
}
