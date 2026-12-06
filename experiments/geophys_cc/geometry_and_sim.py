"""3D face normal map extraction (MediaPipe) and multi-illuminant post-ISP simulator.

Generates paired multi-light portrait views (img_A, img_B) of the same person with:
  - 3D surface normal map (nx, ny, nz) from MediaPipe 478 landmarks (or analytic fallback)
  - Skin mask & lip mask for region-accurate D65 L*a*b* ground truth
  - Four distinct lighting/ISP regimes evaluated separately:
      1. clean_d65          (zero-overcorrection check)
      2. uniform_indoor     (single CCT 2700K-8000K + LED tint + partial phone Auto-WB)
      3. mixed_directional  (two opposing directional lights modulated by 3D normals)
      4. harsh_isp          (mixed light + nonlinear S-curve tone mapping + exposure drift)
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw

from color_physics import (
    apply_bradford_wb_np,
    illuminant_linear_rgb_np,
    linear_rgb_to_lab_np,
    linear_to_srgb_np,
    srgb_to_linear_np,
)

# MediaPipe 468/478 landmark indices matching src/lib/beauty/neuralLandmarks.ts
FACE_OVAL_IDX = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
]
OUTER_LIP_IDX = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LEFT_EYE_IDX = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
RIGHT_EYE_IDX = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]


@dataclass
class FaceGeometry:
    """Per-portrait geometric masks and 3D surface normal map."""

    normals: np.ndarray  # (H, W, 3) float32 in [-1, 1], unit-length on face, [0,0,1] outside
    skin_mask: np.ndarray  # (H, W) float32 in {0, 1}
    lip_mask: np.ndarray  # (H, W) float32 in {0, 1}
    used_mediapipe: bool


def _polygon_mask(points_xy: np.ndarray, h: int, w: int) -> np.ndarray:
    img = Image.new("L", (w, h), 0)
    pts = [(float(x), float(y)) for x, y in points_xy]
    if len(pts) >= 3:
        ImageDraw.Draw(img).polygon(pts, fill=255)
    return (np.asarray(img, dtype=np.float32) > 127.0).astype(np.float32)


def _analytic_face_geometry(h: int, w: int) -> FaceGeometry:
    """Smooth ellipsoid fallback normal map and face/lip masks for centered portraits."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = w * 0.5, h * 0.48
    rx, ry = w * 0.27, h * 0.34

    nx = (xx - cx) / max(rx, 1.0)
    ny = (yy - cy) / max(ry, 1.0)
    r2 = nx**2 + ny**2
    inside = r2 <= 1.0

    nz = np.sqrt(np.clip(1.0 - r2, 0.05, 1.0))
    normals = np.stack([nx, ny, nz], axis=-1)
    norms = np.linalg.norm(normals, axis=-1, keepdims=True) + 1e-6
    normals = np.where(inside[..., None], normals / norms, np.array([0.0, 0.0, 1.0], dtype=np.float32))

    # Approximate lip ellipse in lower third of face
    lip_r2 = ((xx - cx) / max(w * 0.09, 1.0)) ** 2 + ((yy - (cy + ry * 0.48)) / max(h * 0.045, 1.0)) ** 2
    lip_mask = (lip_r2 <= 1.0).astype(np.float32)

    # Approximate eye cutouts
    eye_y = cy - ry * 0.18
    eye_l = ((xx - (cx - rx * 0.42)) / max(w * 0.07, 1.0)) ** 2 + ((yy - eye_y) / max(h * 0.04, 1.0)) ** 2 <= 1.0
    eye_r = ((xx - (cx + rx * 0.42)) / max(w * 0.07, 1.0)) ** 2 + ((yy - eye_y) / max(h * 0.04, 1.0)) ** 2 <= 1.0

    skin_mask = (inside & (lip_mask < 0.5) & (~eye_l) & (~eye_r)).astype(np.float32)
    return FaceGeometry(normals=normals.astype(np.float32), skin_mask=skin_mask, lip_mask=lip_mask, used_mediapipe=False)


class MediaPipeGeometryExtractor:
    """Extracts 3D surface normals + skin/lip masks using MediaPipe Face Landmarker."""

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self._landmarker = None
        default_path = Path(__file__).resolve().parents[2] / "public" / "mediapipe" / "face_landmarker.task"
        path = model_path or default_path
        if path.exists():
            try:
                import mediapipe as mp
                from mediapipe.tasks import python as mp_python
                from mediapipe.tasks.python import vision as mp_vision

                options = mp_vision.FaceLandmarkerOptions(
                    base_options=mp_python.BaseOptions(model_asset_path=str(path)),
                    num_faces=1,
                    output_face_blendshapes=False,
                    output_facial_transformation_matrixes=False,
                )
                self._landmarker = mp_vision.FaceLandmarker.create_from_options(options)
                self._mp = mp
            except Exception:
                self._landmarker = None

    def extract(self, img_rgb_u8: np.ndarray) -> FaceGeometry:
        h, w = img_rgb_u8.shape[:2]
        if self._landmarker is None:
            return _analytic_face_geometry(h, w)

        try:
            mp_img = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=np.ascontiguousarray(img_rgb_u8))
            res = self._landmarker.detect(mp_img)
            if not res.face_landmarks:
                return _analytic_face_geometry(h, w)

            lms = res.face_landmarks[0]
            pts = np.array([[lm.x * w, lm.y * h, lm.z * w] for lm in lms], dtype=np.float32)

            face_mask = _polygon_mask(pts[FACE_OVAL_IDX, :2], h, w)
            lip_mask = _polygon_mask(pts[OUTER_LIP_IDX, :2], h, w)
            eye_l = _polygon_mask(pts[LEFT_EYE_IDX, :2], h, w)
            eye_r = _polygon_mask(pts[RIGHT_EYE_IDX, :2], h, w)
            skin_mask = np.clip(face_mask - lip_mask - eye_l - eye_r, 0.0, 1.0)

            # Build smooth 3D surface normals from landmark bounding ellipsoid + nose-bridge depth tilt
            xs, ys = pts[FACE_OVAL_IDX, 0], pts[FACE_OVAL_IDX, 1]
            cx, cy = float(np.mean(xs)), float(np.mean(ys))
            rx = max(float(np.max(xs) - np.min(xs)) * 0.52, 8.0)
            ry = max(float(np.max(ys) - np.min(ys)) * 0.52, 8.0)

            # Estimate head yaw/pitch from landmark 3D coordinates (left/right cheek & forehead/chin)
            left_cheek = pts[234]
            right_cheek = pts[454]
            forehead = pts[10]
            chin = pts[152]
            yaw_bias = float(np.clip((right_cheek[2] - left_cheek[2]) / (2.0 * rx), -0.45, 0.45))
            pitch_bias = float(np.clip((chin[2] - forehead[2]) / (2.0 * ry), -0.35, 0.35))

            yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
            nx = np.clip((xx - cx) / rx + yaw_bias, -1.0, 1.0)
            ny = np.clip((yy - cy) / ry + pitch_bias, -1.0, 1.0)
            r2 = np.clip(nx**2 + ny**2, 0.0, 0.96)
            nz = np.sqrt(1.0 - r2)
            normals = np.stack([nx, ny, nz], axis=-1)
            normals /= np.linalg.norm(normals, axis=-1, keepdims=True) + 1e-6
            normals = np.where(face_mask[..., None] > 0.5, normals, np.array([0.0, 0.0, 1.0], dtype=np.float32))

            if skin_mask.sum() < 50 or lip_mask.sum() < 10:
                return _analytic_face_geometry(h, w)
            return FaceGeometry(normals=normals.astype(np.float32), skin_mask=skin_mask, lip_mask=lip_mask, used_mediapipe=True)
        except Exception:
            return _analytic_face_geometry(h, w)


# ---------------------------------------------------------------------------
# Physically-grounded multi-illuminant + post-ISP simulator
# ---------------------------------------------------------------------------


def compute_masked_mean_lab(rgb_lin: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Compute trimmed mean linear RGB over mask, then convert to D65 CIE L*a*b*."""
    m = mask > 0.5
    if m.sum() < 5:
        mean_rgb = rgb_lin.reshape(-1, 3).mean(axis=0)
    else:
        pix = rgb_lin[m]
        # Exclude clipped highlights (>0.96) and crushed shadows (<0.03) if enough pixels remain
        valid = (pix.max(axis=-1) < 0.96) & (pix.min(axis=-1) > 0.03)
        if valid.sum() >= 10:
            pix = pix[valid]
        mean_rgb = np.median(pix, axis=0)
    return linear_rgb_to_lab_np(mean_rgb)


def simulate_post_isp_relight(
    canonical_srgb: np.ndarray,
    geom: FaceGeometry,
    rng: np.random.Generator,
    regime: str = "random",
) -> Tuple[np.ndarray, Dict[str, float]]:
    """Relight a canonical D65 portrait under realistic indoor/mixed light + phone ISP.

    Args:
        canonical_srgb: (H, W, 3) float32 in [0, 1].
        geom: FaceGeometry with 3D normals and masks.
        rng: NumPy random generator.
        regime: One of {"clean_d65", "uniform_indoor", "mixed_directional", "harsh_isp", "random"}.

    Returns:
        (obs_srgb, meta): Observed post-ISP sRGB in [0, 1] and metadata dict.
    """
    if regime == "random":
        regime = str(rng.choice(["clean_d65", "uniform_indoor", "mixed_directional", "harsh_isp"], p=[0.15, 0.30, 0.35, 0.20]))

    lin = srgb_to_linear_np(canonical_srgb)
    h, w = lin.shape[:2]

    if regime == "clean_d65":
        # Tiny sensor noise only — tests zero-overcorrection on good daylight photos
        noise = rng.normal(0.0, 0.004, size=lin.shape).astype(np.float32)
        obs = np.clip(linear_to_srgb_np(lin + noise), 0.0, 1.0)
        return obs.astype(np.float32), {"regime_id": 0.0, "cct1": 6500.0, "cct2": 6500.0, "awb_alpha": 1.0}

    # Sample primary illuminant
    cct1 = float(rng.uniform(2600.0, 8200.0))
    tint1 = float(rng.uniform(-0.015, 0.020))  # LEDs often have slight green/magenta Duv
    ill1 = illuminant_linear_rgb_np(cct1, tint1)

    if regime == "uniform_indoor":
        ill_field = np.broadcast_to(ill1[None, None, :], (h, w, 3)).copy()
        cct2 = cct1
    else:
        # Mixed directional lighting: two contrasting lights (e.g., warm room lamp + cool window)
        cct2 = float(rng.uniform(2600.0, 8200.0))
        while abs(cct2 - cct1) < 1200.0:
            cct2 = float(rng.uniform(2600.0, 8200.0))
        tint2 = float(rng.uniform(-0.015, 0.020))
        ill2 = illuminant_linear_rgb_np(cct2, tint2)

        # Light directions in camera coordinates (one left/upper-left, one right/upper-right)
        side = 1.0 if rng.random() > 0.5 else -1.0
        l1 = np.array([side * rng.uniform(0.55, 0.90), rng.uniform(-0.4, 0.2), rng.uniform(0.35, 0.75)], dtype=np.float32)
        l2 = np.array([-side * rng.uniform(0.55, 0.90), rng.uniform(-0.4, 0.2), rng.uniform(0.35, 0.75)], dtype=np.float32)
        l1 /= np.linalg.norm(l1)
        l2 /= np.linalg.norm(l2)

        # Directional weights from 3D face normals + smooth spatial gradient for background
        w1_n = np.clip(np.sum(geom.normals * l1[None, None, :], axis=-1), 0.08, 1.0)
        w2_n = np.clip(np.sum(geom.normals * l2[None, None, :], axis=-1), 0.08, 1.0)
        xx = np.linspace(-1.0, 1.0, w, dtype=np.float32)[None, :]
        grad = np.clip(0.5 + 0.45 * side * xx, 0.1, 0.9)
        face_w = np.clip(geom.skin_mask + geom.lip_mask, 0.0, 1.0)
        mix = face_w * (w1_n / (w1_n + w2_n + 1e-6)) + (1.0 - face_w) * grad

        ill_field = mix[..., None] * ill1[None, None, :] + (1.0 - mix[..., None]) * ill2[None, None, :]

    # Exposure / brightness shift
    exposure = float(rng.uniform(0.72, 1.25))
    relit_lin = lin * ill_field * exposure

    # Simulate partial smartphone Auto-WB (phones partially correct the global cast, leaving residual!)
    awb_alpha = float(rng.uniform(0.0, 0.75))
    if awb_alpha > 0.01:
        mean_ill = ill_field.reshape(-1, 3).mean(axis=0)
        # Phone AWB estimates a slightly noisy global whitepoint and applies partial Bradford
        awb_est = (1.0 - awb_alpha) * np.ones(3, dtype=np.float32) + awb_alpha * mean_ill
        awb_est *= rng.uniform(0.95, 1.05, size=3).astype(np.float32)
        relit_lin = apply_bradford_wb_np(relit_lin, awb_est)

    # Simulate nonlinear phone ISP tone curve (gamma drift + gentle S-curve in harsh_isp)
    gamma_drift = float(rng.uniform(-0.14, 0.14) if regime != "harsh_isp" else rng.uniform(-0.24, 0.24))
    relit_lin = np.power(np.clip(relit_lin, 1e-5, 1.0), 1.0 + gamma_drift)

    # Convert to sRGB + sensor noise + 8-bit quantization
    obs_srgb = linear_to_srgb_np(relit_lin)
    if regime == "harsh_isp":
        # Mild contrast S-curve typical of phone portrait mode
        contrast = float(rng.uniform(0.05, 0.15))
        obs_srgb = np.clip(obs_srgb + contrast * obs_srgb * (1.0 - obs_srgb) * (obs_srgb - 0.5) * 4.0, 0.0, 1.0)

    noise_sd = float(rng.uniform(0.003, 0.014))
    obs_srgb = np.clip(obs_srgb + rng.normal(0.0, noise_sd, size=obs_srgb.shape), 0.0, 1.0)
    obs_srgb = np.round(obs_srgb * 255.0) / 255.0

    regime_map = {"clean_d65": 0.0, "uniform_indoor": 1.0, "mixed_directional": 2.0, "harsh_isp": 3.0}
    return obs_srgb.astype(np.float32), {
        "regime_id": regime_map[regime],
        "cct1": cct1,
        "cct2": cct2,
        "awb_alpha": awb_alpha,
    }


# ---------------------------------------------------------------------------
# Non-learned baseline: Grey-Edge + Planckian projection (matching shipped app)
# ---------------------------------------------------------------------------


def grey_edge_planckian_wb_np(obs_srgb: np.ndarray, face_mask: np.ndarray, p: float = 3.5) -> np.ndarray:
    """Estimate non-skin Grey-Edge illuminant, project to Planckian locus, apply Bradford WB."""
    lin = srgb_to_linear_np(obs_srgb)
    # Spatial gradient magnitude per channel
    gx = np.abs(np.diff(lin, axis=1, prepend=lin[:, :1, :]))
    gy = np.abs(np.diff(lin, axis=0, prepend=lin[:1, :, :]))
    grad = np.sqrt(gx**2 + gy**2 + 1e-10)

    nonskin = (face_mask < 0.5) & (lin.max(axis=-1) < 0.95) & (lin.min(axis=-1) > 0.03)
    if nonskin.sum() < 50:
        nonskin = (lin.max(axis=-1) < 0.95) & (lin.min(axis=-1) > 0.03)
    if nonskin.sum() < 10:
        return lin

    vals = grad[nonskin]
    raw_ill = np.power(np.mean(np.power(vals, p), axis=0) + 1e-12, 1.0 / p)
    luma = 0.2126729 * raw_ill[0] + 0.7151522 * raw_ill[1] + 0.0721750 * raw_ill[2]
    raw_ill = raw_ill / max(float(luma), 1e-8)
    raw_unit = raw_ill / (np.linalg.norm(raw_ill) + 1e-12)

    # Project onto Planckian/daylight locus (2500K - 9000K)
    best_dot = -1e9
    best_ill = np.ones(3, dtype=np.float32)
    for mired in np.linspace(1e6 / 9000.0, 1e6 / 2500.0, 131):
        cand = illuminant_linear_rgb_np(float(1e6 / mired))
        dot = float(np.dot(cand / (np.linalg.norm(cand) + 1e-12), raw_unit))
        if dot > best_dot:
            best_dot = dot
            best_ill = cand

    return apply_bradford_wb_np(lin, best_ill)
