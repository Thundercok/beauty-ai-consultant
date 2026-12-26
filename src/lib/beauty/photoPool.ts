import {
  computeAnalysisConfidence,
  hasSevereMixedCast,
  MODERATE_UNCERTAINTY_L,
} from "./analysisConfidence";
import { classifySeason, resolveGlowupProfile } from "./faceAnalysis";
import { WHITE_PAPER_RETAKE_TIP_VI } from "./lightingEngine";
import {
  buildFusedLipMetrics,
  buildFusedSkinMetrics,
  computeLightingDiversity,
  scorePortraitVisualQuality,
} from "./multiLightFusion";
import { blendTargetColorsLab, ciede2000 } from "./productMatcher";
import type {
  ConsultationReport,
  OccasionType,
  PhotoPoolEntry,
  PhotoPoolState,
  SkinTextureType,
} from "./types";

/** After this many photos without "good" the app says it cannot judge. No limit is forced. */
export const POOL_GIVE_UP_AFTER = 6;
/** A photo with brightness uncertainty at or above this L* value is not used (shared limit). */
export const POOL_MAX_UNCERTAINTY_L = MODERATE_UNCERTAINTY_L;
/** With 3 or more photos, photos farther than this from the median colour are left out. */
export const POOL_OUTLIER_DE00 = 6;
/** Two photos whose light differs by less than this (0-1 diversity) count as one vote. */
export const POOL_SAME_LIGHT_DIVERSITY = 0.15;
/** Photos within this distance of the merged colour agree with it. */
export const POOL_AGREE_DE00 = 4;

type Lab = [number, number, number];

export interface PoolPhotoStatus extends PhotoPoolEntry {
  /** Brightness uncertainty (L*) of this photo. */
  uncertaintyL: number;
}

export interface PhotoPoolResult {
  state: PhotoPoolState;
  /** Merged report with `pool` set; null only for an empty pool. */
  merged: ConsultationReport | null;
  /**
   * Index (in the order photos were added) of the photo the merged report and picture are
   * built on; draw that photo's face box, landmarks and image. Null only for an empty pool.
   */
  baseIndex: number | null;
  photos: PoolPhotoStatus[];
  mergedCount: number;
  /** One concrete tip for the next photo (null when state is good). */
  nextTipVi: string | null;
  /** True after POOL_GIVE_UP_AFTER photos without "good". */
  cannotJudge: boolean;
  giveUpVi: string | null;
}

export interface PhotoPoolOptions {
  occasion: OccasionType;
  texture: SkinTextureType;
}

type Problem = "dark" | "shadow" | "cast" | "disagree" | "same_light";

const labOf = (r: ConsultationReport): Lab => [
  r.skinMetrics.L_star,
  r.skinMetrics.a_star,
  r.skinMetrics.b_star,
];

const uncertaintyOf = (r: ConsultationReport): number =>
  r.whiteBalance.brightness?.brightnessUncertaintyL ?? r.season.brightnessUncertaintyL ?? 3.5;

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Why a photo cannot be used, or null when it can. One-sided shadow alone never blocks. */
function unusableReason(r: ConsultationReport): { problem: Problem; reasonVi: string } | null {
  if (r.skinEvidence.usedRegionFallback) {
    return { problem: "cast", reasonVi: "Không đo được vùng da thật trong ảnh này." };
  }
  if (!(r.landmarkSource === "mediapipe_468" && r.landmarkCount >= 468)) {
    return { problem: "cast", reasonVi: "Chưa nhận đủ lưới điểm trên khuôn mặt." };
  }
  if (r.whiteBalance.brightness?.exposureGainClamped === true) {
    return {
      problem: "dark",
      reasonVi: "Ảnh quá tối hoặc quá sáng nên chưa khôi phục được độ sáng thật của da.",
    };
  }
  const sigma = uncertaintyOf(r);
  if (sigma >= POOL_MAX_UNCERTAINTY_L) {
    return {
      problem: "dark",
      reasonVi: `Độ sáng của da còn lệch quá nhiều (±${sigma.toFixed(1)}).`,
    };
  }
  if (hasSevereMixedCast(r)) {
    return { problem: "cast", reasonVi: "Ánh sáng ám nhiều màu lẫn nhau nên màu da bị lệch." };
  }
  return null;
}

// Tips in a fixed ladder so each next photo gets a tip that was not given for the ones before.
const TIP_LADDER: Array<{ id: Problem; tipVi: string }> = [
  { id: "dark", tipVi: "Chụp lại gần cửa sổ, để ánh sáng ban ngày chiếu thẳng vào mặt." },
  { id: "shadow", tipVi: "Hãy xoay mặt về phía nguồn sáng để hai bên má sáng đều nhau." },
  { id: "cast", tipVi: "Thử chụp ở một phòng khác, chỉ bật một loại đèn hoặc dùng ánh sáng cửa sổ." },
  {
    id: "same_light",
    tipVi:
      "Hãy đổi chỗ chụp, ví dụ ra gần cửa sổ hoặc sang phòng khác: ảnh này có ánh sáng giống ảnh trước nên chưa giúp xác nhận thêm.",
  },
  {
    id: "disagree",
    tipVi: "Ra chỗ có ánh sáng ban ngày hoặc cầm một tờ giấy trắng cạnh mặt khi chụp.",
  },
];

function problemOfPhoto(r: ConsultationReport, isSameLight: boolean): Problem {
  const bad = unusableReason(r);
  if (bad) return bad.problem;
  if (isSameLight) return "same_light";
  if ((r.whiteBalance.sideShadowAsymmetry ?? 0) >= 0.2) return "shadow";
  if (!computeAnalysisConfidence(r).isCertain) return "dark";
  return "disagree";
}

function nextTip(reports: ConsultationReport[], sameLight: Set<number>): string {
  const problems = reports.map((r, i) => problemOfPhoto(r, sameLight.has(i)));
  const tried = new Set(problems.slice(0, -1));
  const start = Math.max(
    0,
    TIP_LADDER.findIndex((t) => t.id === problems[problems.length - 1])
  );
  for (let k = 0; k < TIP_LADDER.length; k += 1) {
    const rung = TIP_LADDER[(start + k) % TIP_LADDER.length];
    if (!tried.has(rung.id)) return rung.tipVi;
  }
  return TIP_LADDER[TIP_LADDER.length - 1].tipVi;
}

export const POOL_GIVE_UP_VI =
  "Ứng dụng chưa thể đánh giá màu da của bạn từ những ảnh này. Chụp dưới ánh sáng ban ngày hoặc cầm một tờ giấy trắng cạnh mặt sẽ giúp ích. Bạn vẫn có thể xem các phần khác mà không cần kết luận.";

/**
 * Merge every photo the user adds into one report.
 * Unusable photos stay in the list and are never mixed in. Usable photos are averaged in
 * CIELAB (skin and lips) weighted by 1 / brightnessUncertaintyL^2; with 3 or more, photos
 * more than 6 dE00 from the median colour are left out while at least 2 remain.
 */
export function mergePhotoPool(
  reports: ConsultationReport[],
  options: PhotoPoolOptions
): PhotoPoolResult {
  if (reports.length === 0) {
    return {
      state: "need_more",
      merged: null,
      baseIndex: null,
      photos: [],
      mergedCount: 0,
      nextTipVi: null,
      cannotJudge: false,
      giveUpVi: null,
    };
  }

  const reasons = reports.map(unusableReason);
  const usableIdx = reports.map((_, i) => i).filter((i) => !reasons[i]);
  const reasonByIndex = new Map<number, string>();
  reasons.forEach((r, i) => {
    if (r) reasonByIndex.set(i, r.reasonVi);
  });

  // Photos in nearly the same light are one vote: the one with the lowest brightness
  // uncertainty (earliest on a tie) stands for the group, the others are not mixed in.
  const voters: number[] = [];
  const sameLight = new Set<number>();
  for (const i of [...usableIdx].sort(
    (a, b) => uncertaintyOf(reports[a]) - uncertaintyOf(reports[b]) || a - b
  )) {
    const twin = voters.find(
      (v) => computeLightingDiversity(reports[v], reports[i]) < POOL_SAME_LIGHT_DIVERSITY
    );
    if (twin === undefined) {
      voters.push(i);
    } else {
      sameLight.add(i);
      reasonByIndex.set(i, `Ánh sáng giống ảnh ${twin + 1} nên chỉ tính một lần.`);
    }
  }
  voters.sort((a, b) => a - b);

  // Outlier removal against the median colour (3 or more voting photos).
  let mixed = [...voters];
  if (voters.length >= 3) {
    const labs = voters.map((i) => labOf(reports[i]));
    const med: Lab = [
      median(labs.map((l) => l[0])),
      median(labs.map((l) => l[1])),
      median(labs.map((l) => l[2])),
    ];
    const near = voters.filter((i) => ciede2000(labOf(reports[i]), med) <= POOL_OUTLIER_DE00);
    if (near.length >= 2) {
      for (const i of voters) {
        if (!near.includes(i)) {
          reasonByIndex.set(i, "Màu da lệch hẳn so với các ảnh còn lại nên chưa đưa vào.");
        }
      }
      mixed = near;
    }
  }

  let merged: ConsultationReport = reports[0];
  let mergedLab: Lab | null = null;
  let baseIndex = 0;
  if (mixed.length >= 1) {
    const bestIdx = [...mixed].sort(
      (a, b) => scorePortraitVisualQuality(reports[b]) - scorePortraitVisualQuality(reports[a])
    )[0];
    const base = reports[bestIdx];
    baseIndex = bestIdx;
    if (mixed.length === 1) {
      merged = base;
      mergedLab = labOf(base);
    } else {
      const w = mixed.map((i) => 1 / Math.max(0.5, uncertaintyOf(reports[i])) ** 2);
      const total = w.reduce((s, x) => s + x, 0);
      const avg = (pick: (r: ConsultationReport) => number): number =>
        mixed.reduce((s, idx, k) => s + pick(reports[idx]) * w[k], 0) / total;
      const L = avg((r) => r.skinMetrics.L_star);
      const a = avg((r) => r.skinMetrics.a_star);
      const b = avg((r) => r.skinMetrics.b_star);
      mergedLab = [L, a, b];
      const invVar = mixed.reduce(
        (s, idx) => s + 1 / Math.max(1.44, uncertaintyOf(reports[idx]) ** 2),
        0
      );
      const sigma = Number(Math.max(1.15, Math.sqrt(1 / invVar)).toFixed(2));
      const cct = Number(avg((r) => r.whiteBalance.estimatedCctK ?? 5800).toFixed(1));
      const skinMetrics = buildFusedSkinMetrics(
        L,
        a,
        b,
        avg((r) => r.skinMetrics.Melanin_index),
        avg((r) => r.skinMetrics.Hemoglobin_index),
        Math.max(...mixed.map((i) => reports[i].skinMetrics.sampleCount))
      );
      const lipLab: Lab = [
        Number(avg((r) => r.lipMetrics.lipBaseLab[0]).toFixed(2)),
        Number(avg((r) => r.lipMetrics.lipBaseLab[1]).toFixed(2)),
        Number(avg((r) => r.lipMetrics.lipBaseLab[2]).toFixed(2)),
      ];
      const lipMetrics = buildFusedLipMetrics(
        lipLab,
        Number(avg((r) => r.lipMetrics.lipBorderL).toFixed(2))
      );
      const showTip = sigma >= 6;
      const season = classifySeason(L, a, b, cct, {
        brightnessUncertaintyL: sigma,
        showWhitePaperRetakeTip: showTip,
        retakeTipVi: showTip ? WHITE_PAPER_RETAKE_TIP_VI : null,
      });
      const baseBrightness = base.whiteBalance.brightness;
      merged = {
        ...base,
        skinMetrics,
        lipMetrics,
        season,
        blendedTargets: blendTargetColorsLab(season.probabilities),
        advice: resolveGlowupProfile(
          base.faceShape.primary,
          season.season,
          options.occasion,
          options.texture
        ),
        whiteBalance: {
          ...base.whiteBalance,
          estimatedCctK: cct,
          brightness: baseBrightness
            ? {
                ...baseBrightness,
                brightnessUncertaintyL: sigma,
                uncertaintyLevel: sigma >= 6 ? "high" : sigma >= MODERATE_UNCERTAINTY_L ? "moderate" : "low",
                skinDepthRange: season.skinDepthRange,
              }
            : undefined,
        },
      };
    }
  }

  // Good: >=2 mixed photos agree with the merged colour, or one usable photo is certain
  // alone and no other usable photo (even a left-out outlier) disagrees with it.
  let state: PhotoPoolState = "need_more";
  if (mergedLab) {
    const agreeing = mixed.filter(
      (i) => ciede2000(labOf(reports[i]), mergedLab as Lab) <= POOL_AGREE_DE00
    );
    if (agreeing.length >= 2) {
      state = "good";
    } else {
      state = usableIdx.some(
        (c) =>
          computeAnalysisConfidence(reports[c]).isCertain &&
          usableIdx.every(
            (i) => i === c || ciede2000(labOf(reports[i]), labOf(reports[c])) <= POOL_AGREE_DE00
          )
      )
        ? "good"
        : "need_more";
    }
  }

  const photos: PoolPhotoStatus[] = reports.map((r, index) => ({
    index,
    used: mixed.includes(index),
    reasonVi: mixed.includes(index) ? null : (reasonByIndex.get(index) ?? null),
    uncertaintyL: Number(uncertaintyOf(r).toFixed(2)),
  }));

  const cannotJudge = state === "need_more" && reports.length >= POOL_GIVE_UP_AFTER;
  return {
    state,
    baseIndex,
    merged: {
      ...merged,
      pool: {
        state,
        photoCount: reports.length,
        mergedCount: mixed.length,
        photos: photos.map(({ index, used, reasonVi }) => ({ index, used, reasonVi })),
      },
    },
    photos,
    mergedCount: mixed.length,
    nextTipVi: state === "good" ? null : nextTip(reports, sameLight),
    cannotJudge,
    giveUpVi: cannotJudge ? POOL_GIVE_UP_VI : null,
  };
}
