"""Kaggle GPU Benchmark v4: Pure Luma-Preserving Bradford CAT Ablation.

Directly tests the v2/v3 Lightness-Collapse Hypothesis:
  - Removing delta_exposure improved v2 over v3 by blocking lightness collapse.
  - Does removing delta_gamma too (Pure Luma-Preserving Bradford CAT) eliminate
    Clean-D65 drift (2.49 -> <1.0) and reveal the true gain of 3D normals +
    spatially-varying illuminant estimation on mixed directional lighting?

Models benchmarked on the exact same held-out CelebA-HQ 256x256 split:
  1. baseline_no_wb
  2. baseline_grey_edge_planckian
  3. v2_geophys_with_gamma   (v2 champion: Spatial Bradford + delta_gamma)
  4. v4_pure_global          (Global Pure Bradford, zero gamma/exposure)
  5. v4_pure_nogeo           (Spatial Pure Bradford, RGB only, zero gamma/exposure)
  6. v4_pure_geophys         (Ours v4: Spatial Pure Bradford + 3D Normals)
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Tuple

try:
    import mediapipe  # noqa: F401
except ImportError:
    print("Installing mediapipe...", flush=True)
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "mediapipe"])

import numpy as np
from PIL import Image, ImageDraw
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset
from torchvision.models import MobileNet_V3_Small_Weights, mobilenet_v3_small

# ---------------------------------------------------------------------------
# Color Physics (exact match to src/lib/beauty/bradfordCat.ts)
# ---------------------------------------------------------------------------

D65_WHITEPOINT = np.array([0.95047, 1.0, 1.08883], dtype=np.float32)

BRADFORD_MATRIX = np.array(
    [
        [0.8951, 0.2664, -0.1614],
        [-0.7502, 1.7135, 0.0367],
        [0.0389, -0.0685, 1.0296],
    ],
    dtype=np.float32,
)

BRADFORD_INV_MATRIX = np.array(
    [
        [0.9869929, -0.1470543, 0.1599627],
        [0.4323053, 0.5183603, 0.0492912],
        [-0.0085287, 0.0400428, 0.9684867],
    ],
    dtype=np.float32,
)

SRGB_TO_XYZ_MATRIX = np.array(
    [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ],
    dtype=np.float32,
)

XYZ_TO_SRGB_MATRIX = np.array(
    [
        [3.2404542, -1.5371385, -0.4985314],
        [-0.9692660, 1.8760108, 0.0415560],
        [0.0556434, -0.2040259, 1.0572252],
    ],
    dtype=np.float32,
)


def srgb_to_linear_np(srgb: np.ndarray) -> np.ndarray:
    c = np.clip(srgb.astype(np.float32), 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def linear_to_srgb_np(lin: np.ndarray) -> np.ndarray:
    c = np.clip(lin.astype(np.float32), 0.0, 1.0)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(np.maximum(c, 1e-8), 1.0 / 2.4) - 0.055)


def planckian_xy_np(cct_kelvin: float) -> Tuple[float, float]:
    t = float(np.clip(cct_kelvin, 2200.0, 10000.0))

    def _planck(k: float) -> Tuple[float, float]:
        if k <= 4000.0:
            x = -0.2661239e9 / k**3 - 0.2343589e6 / k**2 + 0.8776956e3 / k + 0.17991
        else:
            x = -3.0258469e9 / k**3 + 2.1070379e6 / k**2 + 0.2226347e3 / k + 0.24039
        if k <= 2222.0:
            y = -1.1063814 * x**3 - 1.3481102 * x**2 + 2.18555832 * x - 0.20219683
        elif k <= 4000.0:
            y = -0.9549476 * x**3 - 1.37418593 * x**2 + 2.09137015 * x - 0.16748867
        else:
            y = 3.081758 * x**3 - 5.8733867 * x**2 + 3.75112997 * x - 0.37001483
        return x, y

    def _daylight(k: float) -> Tuple[float, float]:
        if k <= 7000.0:
            x = -4.607e9 / k**3 + 2.9678e6 / k**2 + 0.09911e3 / k + 0.244063
        else:
            x = -2.0064e9 / k**3 + 1.9018e6 / k**2 + 0.24748e3 / k + 0.23704
        y = -3.0 * x**2 + 2.87 * x - 0.275
        return x, y

    if t <= 4000.0:
        return _planck(t)
    if t >= 5000.0:
        return _daylight(t)
    alpha = (t - 4000.0) / 1000.0
    xp, yp = _planck(t)
    xd, yd = _daylight(t)
    return (1.0 - alpha) * xp + alpha * xd, (1.0 - alpha) * yp + alpha * yd


def illuminant_linear_rgb_np(cct_kelvin: float, tint_duv: float = 0.0) -> np.ndarray:
    x, y = planckian_xy_np(cct_kelvin)
    y = float(np.clip(y + tint_duv, 0.15, 0.55))
    xyz = np.array([x / y, 1.0, (1.0 - x - y) / y], dtype=np.float32)
    rgb = np.maximum(XYZ_TO_SRGB_MATRIX @ xyz, 1e-4)
    luma = 0.2126729 * rgb[0] + 0.7151522 * rgb[1] + 0.0721750 * rgb[2]
    return (rgb / max(luma, 1e-8)).astype(np.float32)


def linear_rgb_to_lab_np(rgb_lin: np.ndarray) -> np.ndarray:
    xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, np.clip(rgb_lin, 0.0, 2.0))
    scaled = xyz / D65_WHITEPOINT
    delta = 6.0 / 29.0
    delta3 = delta**3
    f = np.where(scaled > delta3, np.cbrt(np.maximum(scaled, 1e-12)), scaled / (3.0 * delta**2) + 4.0 / 29.0)
    return np.stack([116.0 * f[..., 1] - 16.0, 500.0 * (f[..., 0] - f[..., 1]), 200.0 * (f[..., 1] - f[..., 2])], axis=-1).astype(np.float32)


def ciede2000_np(lab1: np.ndarray, lab2: np.ndarray) -> np.ndarray:
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]
    C1 = np.sqrt(a1**2 + b1**2 + 1e-12)
    C2 = np.sqrt(a2**2 + b2**2 + 1e-12)
    C_bar = 0.5 * (C1 + C2)
    C_bar7 = C_bar**7
    G = 0.5 * (1.0 - np.sqrt(C_bar7 / (C_bar7 + 25.0**7)))
    a1p, a2p = (1.0 + G) * a1, (1.0 + G) * a2
    C1p = np.sqrt(a1p**2 + b1**2 + 1e-12)
    C2p = np.sqrt(a2p**2 + b2**2 + 1e-12)
    h1p = np.degrees(np.arctan2(b1, a1p)) % 360.0
    h2p = np.degrees(np.arctan2(b2, a2p)) % 360.0
    dLp, dCp = L2 - L1, C2p - C1p
    dhp_raw = h2p - h1p
    dhp = np.where(C1p * C2p < 1e-8, 0.0, np.where(np.abs(dhp_raw) <= 180.0, dhp_raw, np.where(dhp_raw > 180.0, dhp_raw - 360.0, dhp_raw + 360.0)))
    dHp = 2.0 * np.sqrt(np.maximum(C1p * C2p, 0.0)) * np.sin(np.radians(dhp / 2.0))
    L_bar_p, C_bar_p = 0.5 * (L1 + L2), 0.5 * (C1p + C2p)
    h_sum = h1p + h2p
    h_bar_p = np.where(C1p * C2p < 1e-8, h_sum, np.where(np.abs(h1p - h2p) <= 180.0, 0.5 * h_sum, np.where(h_sum < 360.0, 0.5 * (h_sum + 360.0), 0.5 * (h_sum - 360.0))))
    T = 1.0 - 0.17 * np.cos(np.radians(h_bar_p - 30.0)) + 0.24 * np.cos(np.radians(2.0 * h_bar_p)) + 0.32 * np.cos(np.radians(3.0 * h_bar_p + 6.0)) - 0.20 * np.cos(np.radians(4.0 * h_bar_p - 63.0))
    d_theta = 30.0 * np.exp(-(((h_bar_p - 275.0) / 25.0) ** 2))
    C_bar_p7 = C_bar_p**7
    RC = 2.0 * np.sqrt(C_bar_p7 / (C_bar_p7 + 25.0**7))
    L_term = (L_bar_p - 50.0) ** 2
    SL = 1.0 + (0.015 * L_term) / np.sqrt(20.0 + L_term)
    SC = 1.0 + 0.045 * C_bar_p
    SH = 1.0 + 0.015 * C_bar_p * T
    RT = -np.sin(np.radians(2.0 * d_theta)) * RC
    return np.sqrt(np.maximum((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH), 0.0))


def chroma_ab_err_np(lab1: np.ndarray, lab2: np.ndarray) -> np.ndarray:
    """Pure chromaticity (undertone a*, b*) Euclidean error, decoupled from brightness L*."""
    return np.sqrt((lab1[..., 1] - lab2[..., 1]) ** 2 + (lab1[..., 2] - lab2[..., 2]) ** 2)


def apply_bradford_wb_np(rgb_lin: np.ndarray, src_illum_rgb: np.ndarray) -> np.ndarray:
    src_xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, src_illum_rgb)
    src_lms = np.einsum("ij,...j->...i", BRADFORD_MATRIX, src_xyz)
    dst_lms = BRADFORD_MATRIX @ D65_WHITEPOINT
    scale = dst_lms / np.maximum(src_lms, 1e-5)
    xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, rgb_lin)
    lms = np.einsum("ij,...j->...i", BRADFORD_MATRIX, xyz)
    xyz_adapted = np.einsum("ij,...j->...i", BRADFORD_INV_MATRIX, lms * scale)
    return np.clip(np.einsum("ij,...j->...i", XYZ_TO_SRGB_MATRIX, xyz_adapted), 0.0, 1.5).astype(np.float32)


def srgb_to_linear_torch(srgb: torch.Tensor) -> torch.Tensor:
    c = torch.clamp(srgb, 0.0, 1.0)
    return torch.where(c <= 0.04045, c / 12.92, torch.pow(torch.clamp((c + 0.055) / 1.055, min=1e-6), 2.4))


def linear_rgb_to_lab_torch(rgb_lin: torch.Tensor) -> torch.Tensor:
    device, dtype = rgb_lin.device, rgb_lin.dtype
    M = torch.tensor(SRGB_TO_XYZ_MATRIX, device=device, dtype=dtype)
    wp = torch.tensor(D65_WHITEPOINT, device=device, dtype=dtype)
    xyz = torch.matmul(torch.clamp(rgb_lin, min=0.0), M.t())
    scaled = xyz / wp
    delta = 6.0 / 29.0
    delta3 = delta**3
    f = torch.where(scaled > delta3, torch.pow(torch.clamp(scaled, min=1e-6), 1.0 / 3.0), scaled / (3.0 * delta**2) + 4.0 / 29.0)
    return torch.stack([116.0 * f[..., 1] - 16.0, 500.0 * (f[..., 0] - f[..., 1]), 200.0 * (f[..., 1] - f[..., 2])], dim=-1)


def ciede2000_torch(lab1: torch.Tensor, lab2: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]
    C1 = torch.sqrt(a1**2 + b1**2 + eps)
    C2 = torch.sqrt(a2**2 + b2**2 + eps)
    C_bar = 0.5 * (C1 + C2)
    C_bar7 = C_bar**7
    G = 0.5 * (1.0 - torch.sqrt(C_bar7 / (C_bar7 + 25.0**7 + eps)))
    a1p, a2p = (1.0 + G) * a1, (1.0 + G) * a2
    C1p = torch.sqrt(a1p**2 + b1**2 + eps)
    C2p = torch.sqrt(a2p**2 + b2**2 + eps)
    rad2deg, deg2rad = 180.0 / math.pi, math.pi / 180.0
    h1p = torch.remainder(torch.atan2(b1, a1p + eps) * rad2deg, 360.0)
    h2p = torch.remainder(torch.atan2(b2, a2p + eps) * rad2deg, 360.0)
    dLp, dCp = L2 - L1, C2p - C1p
    dhp_raw = h2p - h1p
    dhp = torch.where(torch.abs(dhp_raw) <= 180.0, dhp_raw, torch.where(dhp_raw > 180.0, dhp_raw - 360.0, dhp_raw + 360.0))
    dHp = 2.0 * torch.sqrt(torch.clamp(C1p * C2p, min=eps)) * torch.sin(0.5 * dhp * deg2rad)
    L_bar_p, C_bar_p = 0.5 * (L1 + L2), 0.5 * (C1p + C2p)
    h_sum = h1p + h2p
    h_bar_p = torch.where(torch.abs(h1p - h2p) <= 180.0, 0.5 * h_sum, torch.where(h_sum < 360.0, 0.5 * (h_sum + 360.0), 0.5 * (h_sum - 360.0)))
    T = 1.0 - 0.17 * torch.cos((h_bar_p - 30.0) * deg2rad) + 0.24 * torch.cos((2.0 * h_bar_p) * deg2rad) + 0.32 * torch.cos((3.0 * h_bar_p + 6.0) * deg2rad) - 0.20 * torch.cos((4.0 * h_bar_p - 63.0) * deg2rad)
    d_theta = 30.0 * torch.exp(-(((h_bar_p - 275.0) / 25.0) ** 2))
    C_bar_p7 = C_bar_p**7
    RC = 2.0 * torch.sqrt(C_bar_p7 / (C_bar_p7 + 25.0**7 + eps))
    L_term = (L_bar_p - 50.0) ** 2
    SL = 1.0 + (0.015 * L_term) / torch.sqrt(20.0 + L_term)
    SC = 1.0 + 0.045 * C_bar_p
    SH = 1.0 + 0.015 * C_bar_p * T
    RT = -torch.sin((2.0 * d_theta) * deg2rad) * RC
    val = (dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH)
    return torch.sqrt(torch.clamp(val, min=eps))


def apply_bradford_physics_torch(
    img_srgb: torch.Tensor,
    illum_log_gains: torch.Tensor,
    delta_gamma: torch.Tensor | None = None,
) -> torch.Tensor:
    device, dtype = img_srgb.device, img_srgb.dtype
    lin = srgb_to_linear_torch(img_srgb)
    if delta_gamma is not None:
        gamma = torch.clamp(1.0 + delta_gamma, 0.65, 1.35)
        lin = torch.pow(torch.clamp(lin, min=1e-5), gamma)

    # Strictly luma-normalized illuminant -> preserves pixel luminance Y (blocks lightness collapse!)
    illum_rgb = torch.exp(torch.clamp(illum_log_gains, -0.75, 0.75))
    luma = 0.2126729 * illum_rgb[:, 0:1] + 0.7151522 * illum_rgb[:, 1:2] + 0.0721750 * illum_rgb[:, 2:3]
    illum_rgb = illum_rgb / torch.clamp(luma, min=1e-5)

    M_s2x = torch.tensor(SRGB_TO_XYZ_MATRIX, device=device, dtype=dtype)
    M_x2s = torch.tensor(XYZ_TO_SRGB_MATRIX, device=device, dtype=dtype)
    M_b = torch.tensor(BRADFORD_MATRIX, device=device, dtype=dtype)
    M_bi = torch.tensor(BRADFORD_INV_MATRIX, device=device, dtype=dtype)
    wp_d65 = torch.tensor(D65_WHITEPOINT, device=device, dtype=dtype)

    lin_hwc = lin.permute(0, 2, 3, 1)
    ill_hwc = illum_rgb.permute(0, 2, 3, 1)
    src_xyz = torch.matmul(ill_hwc, M_s2x.t())
    src_lms = torch.matmul(src_xyz, M_b.t())
    dst_lms = torch.matmul(wp_d65, M_b.t())
    scale = dst_lms / torch.clamp(src_lms, min=1e-4)

    xyz = torch.matmul(lin_hwc, M_s2x.t())
    lms = torch.matmul(xyz, M_b.t())
    xyz_adapted = torch.matmul(lms * scale, M_bi.t())
    return torch.clamp(torch.matmul(xyz_adapted, M_x2s.t()), 0.0, 1.5).permute(0, 3, 1, 2)


# ---------------------------------------------------------------------------
# Geometry & Simulator
# ---------------------------------------------------------------------------

FACE_OVAL_IDX = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
OUTER_LIP_IDX = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LEFT_EYE_IDX = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
RIGHT_EYE_IDX = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]


@dataclass
class FaceGeometry:
    normals: np.ndarray
    skin_mask: np.ndarray
    lip_mask: np.ndarray
    left_skin_mask: np.ndarray
    right_skin_mask: np.ndarray
    used_mediapipe: bool


def _polygon_mask(points_xy: np.ndarray, h: int, w: int) -> np.ndarray:
    img = Image.new("L", (w, h), 0)
    pts = [(float(x), float(y)) for x, y in points_xy]
    if len(pts) >= 3:
        ImageDraw.Draw(img).polygon(pts, fill=255)
    return (np.asarray(img, dtype=np.float32) > 127.0).astype(np.float32)


def _split_lr_masks(skin_mask: np.ndarray, cx: float) -> Tuple[np.ndarray, np.ndarray]:
    h, w = skin_mask.shape
    xx = np.arange(w, dtype=np.float32)[None, :]
    left = (skin_mask > 0.5) & (xx < cx)
    right = (skin_mask > 0.5) & (xx >= cx)
    return left.astype(np.float32), right.astype(np.float32)


def _analytic_face_geometry(h: int, w: int) -> FaceGeometry:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy, rx, ry = w * 0.5, h * 0.48, w * 0.27, h * 0.34
    nx, ny = (xx - cx) / max(rx, 1.0), (yy - cy) / max(ry, 1.0)
    r2 = nx**2 + ny**2
    inside = r2 <= 1.0
    nz = np.sqrt(np.clip(1.0 - r2, 0.05, 1.0))
    normals = np.stack([nx, ny, nz], axis=-1)
    normals /= np.linalg.norm(normals, axis=-1, keepdims=True) + 1e-6
    normals = np.where(inside[..., None], normals, np.array([0.0, 0.0, 1.0], dtype=np.float32))
    lip_mask = (((xx - cx) / max(w * 0.09, 1.0)) ** 2 + ((yy - (cy + ry * 0.48)) / max(h * 0.045, 1.0)) ** 2 <= 1.0).astype(np.float32)
    eye_y = cy - ry * 0.18
    eye_l = ((xx - (cx - rx * 0.42)) / max(w * 0.07, 1.0)) ** 2 + ((yy - eye_y) / max(h * 0.04, 1.0)) ** 2 <= 1.0
    eye_r = ((xx - (cx + rx * 0.42)) / max(w * 0.07, 1.0)) ** 2 + ((yy - eye_y) / max(h * 0.04, 1.0)) ** 2 <= 1.0
    skin_mask = (inside & (lip_mask < 0.5) & (~eye_l) & (~eye_r)).astype(np.float32)
    left_m, right_m = _split_lr_masks(skin_mask, cx)
    return FaceGeometry(normals.astype(np.float32), skin_mask, lip_mask, left_m, right_m, False)


class MediaPipeGeometryExtractor:
    def __init__(self, model_path: Path) -> None:
        self._landmarker = None
        if not model_path.exists():
            urllib.request.urlretrieve(
                "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
                str(model_path),
            )
        try:
            import mediapipe as mp
            from mediapipe.tasks import python as mp_python
            from mediapipe.tasks.python import vision as mp_vision

            options = mp_vision.FaceLandmarkerOptions(base_options=mp_python.BaseOptions(model_asset_path=str(model_path)), num_faces=1)
            self._landmarker = mp_vision.FaceLandmarker.create_from_options(options)
            self._mp = mp
        except Exception as exc:
            print(f"MediaPipe fallback: {exc}", flush=True)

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
            xs, ys = pts[FACE_OVAL_IDX, 0], pts[FACE_OVAL_IDX, 1]
            cx, cy = float(np.mean(xs)), float(np.mean(ys))
            rx, ry = max(float(np.max(xs) - np.min(xs)) * 0.52, 8.0), max(float(np.max(ys) - np.min(ys)) * 0.52, 8.0)
            yaw_bias = float(np.clip((pts[454, 2] - pts[234, 2]) / (2.0 * rx), -0.45, 0.45))
            pitch_bias = float(np.clip((pts[152, 2] - pts[10, 2]) / (2.0 * ry), -0.35, 0.35))
            yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
            nx = np.clip((xx - cx) / rx + yaw_bias, -1.0, 1.0)
            ny = np.clip((yy - cy) / ry + pitch_bias, -1.0, 1.0)
            nz = np.sqrt(1.0 - np.clip(nx**2 + ny**2, 0.0, 0.96))
            normals = np.stack([nx, ny, nz], axis=-1)
            normals /= np.linalg.norm(normals, axis=-1, keepdims=True) + 1e-6
            normals = np.where(face_mask[..., None] > 0.5, normals, np.array([0.0, 0.0, 1.0], dtype=np.float32))
            if skin_mask.sum() < 50 or lip_mask.sum() < 10:
                return _analytic_face_geometry(h, w)
            left_m, right_m = _split_lr_masks(skin_mask, cx)
            return FaceGeometry(normals.astype(np.float32), skin_mask, lip_mask, left_m, right_m, True)
        except Exception:
            return _analytic_face_geometry(h, w)


def compute_masked_mean_lab(rgb_lin: np.ndarray, mask: np.ndarray) -> np.ndarray:
    m = mask > 0.5
    if m.sum() < 5:
        mean_rgb = rgb_lin.reshape(-1, 3).mean(axis=0)
    else:
        pix = rgb_lin[m]
        valid = (pix.max(axis=-1) < 0.96) & (pix.min(axis=-1) > 0.03)
        if valid.sum() >= 10:
            pix = pix[valid]
        mean_rgb = np.median(pix, axis=0)
    return linear_rgb_to_lab_np(mean_rgb)


def simulate_post_isp_relight(
    canonical_srgb: np.ndarray, geom: FaceGeometry, rng: np.random.Generator, regime: str = "random"
) -> Tuple[np.ndarray, Dict[str, float]]:
    if regime == "random":
        regime = str(rng.choice(["clean_d65", "uniform_indoor", "mixed_directional", "harsh_isp"], p=[0.15, 0.30, 0.35, 0.20]))
    lin = srgb_to_linear_np(canonical_srgb)
    h, w = lin.shape[:2]
    if regime == "clean_d65":
        obs = np.clip(linear_to_srgb_np(lin + rng.normal(0.0, 0.004, size=lin.shape).astype(np.float32)), 0.0, 1.0)
        return obs.astype(np.float32), {"regime_id": 0.0}

    cct1, tint1 = float(rng.uniform(2600.0, 8200.0)), float(rng.uniform(-0.015, 0.020))
    ill1 = illuminant_linear_rgb_np(cct1, tint1)
    if regime == "uniform_indoor":
        ill_field = np.broadcast_to(ill1[None, None, :], (h, w, 3)).copy()
    else:
        cct2 = float(rng.uniform(2600.0, 8200.0))
        while abs(cct2 - cct1) < 1200.0:
            cct2 = float(rng.uniform(2600.0, 8200.0))
        ill2 = illuminant_linear_rgb_np(cct2, float(rng.uniform(-0.015, 0.020)))
        side = 1.0 if rng.random() > 0.5 else -1.0
        l1 = np.array([side * rng.uniform(0.55, 0.90), rng.uniform(-0.4, 0.2), rng.uniform(0.35, 0.75)], dtype=np.float32)
        l2 = np.array([-side * rng.uniform(0.55, 0.90), rng.uniform(-0.4, 0.2), rng.uniform(0.35, 0.75)], dtype=np.float32)
        l1 /= np.linalg.norm(l1)
        l2 /= np.linalg.norm(l2)
        w1_n = np.clip(np.sum(geom.normals * l1[None, None, :], axis=-1), 0.08, 1.0)
        w2_n = np.clip(np.sum(geom.normals * l2[None, None, :], axis=-1), 0.08, 1.0)
        grad = np.clip(0.5 + 0.45 * side * np.linspace(-1.0, 1.0, w, dtype=np.float32)[None, :], 0.1, 0.9)
        face_w = np.clip(geom.skin_mask + geom.lip_mask, 0.0, 1.0)
        mix = face_w * (w1_n / (w1_n + w2_n + 1e-6)) + (1.0 - face_w) * grad
        ill_field = mix[..., None] * ill1[None, None, :] + (1.0 - mix[..., None]) * ill2[None, None, :]

    relit_lin = lin * ill_field * float(rng.uniform(0.72, 1.25))
    awb_alpha = float(rng.uniform(0.0, 0.75))
    if awb_alpha > 0.01:
        mean_ill = ill_field.reshape(-1, 3).mean(axis=0)
        awb_est = ((1.0 - awb_alpha) * np.ones(3, dtype=np.float32) + awb_alpha * mean_ill) * rng.uniform(0.95, 1.05, size=3).astype(np.float32)
        relit_lin = apply_bradford_wb_np(relit_lin, awb_est)

    gamma_drift = float(rng.uniform(-0.14, 0.14) if regime != "harsh_isp" else rng.uniform(-0.24, 0.24))
    obs_srgb = linear_to_srgb_np(np.power(np.clip(relit_lin, 1e-5, 1.0), 1.0 + gamma_drift))
    if regime == "harsh_isp":
        c = float(rng.uniform(0.05, 0.15))
        obs_srgb = np.clip(obs_srgb + c * obs_srgb * (1.0 - obs_srgb) * (obs_srgb - 0.5) * 4.0, 0.0, 1.0)
    obs_srgb = np.round(np.clip(obs_srgb + rng.normal(0.0, float(rng.uniform(0.003, 0.014)), size=obs_srgb.shape), 0.0, 1.0) * 255.0) / 255.0
    regime_map = {"clean_d65": 0.0, "uniform_indoor": 1.0, "mixed_directional": 2.0, "harsh_isp": 3.0}
    return obs_srgb.astype(np.float32), {"regime_id": regime_map[regime]}


def grey_edge_planckian_wb_np(obs_srgb: np.ndarray, face_mask: np.ndarray, p: float = 3.5) -> np.ndarray:
    lin = srgb_to_linear_np(obs_srgb)
    gx = np.abs(np.diff(lin, axis=1, prepend=lin[:, :1, :]))
    gy = np.abs(np.diff(lin, axis=0, prepend=lin[:1, :, :]))
    grad = np.sqrt(gx**2 + gy**2 + 1e-10)
    nonskin = (face_mask < 0.5) & (lin.max(axis=-1) < 0.95) & (lin.min(axis=-1) > 0.03)
    if nonskin.sum() < 50:
        nonskin = (lin.max(axis=-1) < 0.95) & (lin.min(axis=-1) > 0.03)
    if nonskin.sum() < 10:
        return lin
    raw_ill = np.power(np.mean(np.power(grad[nonskin], p), axis=0) + 1e-12, 1.0 / p)
    luma = 0.2126729 * raw_ill[0] + 0.7151522 * raw_ill[1] + 0.0721750 * raw_ill[2]
    raw_unit = raw_ill / max(float(luma), 1e-8)
    raw_unit /= np.linalg.norm(raw_unit) + 1e-12
    best_dot, best_ill = -1e9, np.ones(3, dtype=np.float32)
    for mired in np.linspace(1e6 / 9000.0, 1e6 / 2500.0, 131):
        cand = illuminant_linear_rgb_np(float(1e6 / mired))
        dot = float(np.dot(cand / (np.linalg.norm(cand) + 1e-12), raw_unit))
        if dot > best_dot:
            best_dot, best_ill = dot, cand
    return apply_bradford_wb_np(lin, best_ill)


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------


def _masked_mean_lab(lin_rgb: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
    valid = ((lin_rgb.max(dim=1, keepdim=True).values < 0.96) & (lin_rgb.min(dim=1, keepdim=True).values > 0.02)).float()
    w = mask * valid
    w = torch.where(w.sum(dim=(2, 3), keepdim=True) > 10.0, w, mask)
    mean_rgb = (lin_rgb * w).sum(dim=(2, 3)) / torch.clamp(w.sum(dim=(2, 3)), min=1.0)
    return linear_rgb_to_lab_torch(mean_rgb)


def _build_mobilenet_encoder(in_channels: int) -> nn.Sequential:
    features = mobilenet_v3_small(weights=MobileNet_V3_Small_Weights.DEFAULT).features
    if in_channels != 3:
        old: nn.Conv2d = features[0][0]
        new = nn.Conv2d(in_channels, old.out_channels, old.kernel_size, old.stride, old.padding, bias=old.bias is not None)
        with torch.no_grad():
            new.weight[:, :3] = old.weight
            new.weight[:, 3:].zero_()
        features[0][0] = new
    return features


class GeoPhysNetV4(nn.Module):
    def __init__(self, use_normals: bool = True, spatial_physics: bool = True, use_gamma: bool = False) -> None:
        super().__init__()
        self.use_normals = use_normals
        self.spatial_physics = spatial_physics
        self.use_gamma = use_gamma
        self.encoder = _build_mobilenet_encoder(6 if use_normals else 3)

        if spatial_physics:
            self.spatial_head = nn.Sequential(
                nn.Conv2d(576, 128, 3, padding=1), nn.GroupNorm(8, 128), nn.SiLU(inplace=True),
                nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False),
                nn.Conv2d(128, 64, 3, padding=1), nn.GroupNorm(8, 64), nn.SiLU(inplace=True),
                nn.Conv2d(64, 3, 1),
            )
            nn.init.zeros_(self.spatial_head[-1].weight)
            nn.init.zeros_(self.spatial_head[-1].bias)
        else:
            self.global_ill_head = nn.Sequential(nn.Linear(576, 128), nn.SiLU(inplace=True), nn.Linear(128, 3))
            nn.init.zeros_(self.global_ill_head[-1].weight)
            nn.init.zeros_(self.global_ill_head[-1].bias)

        if use_gamma:
            self.gamma_head = nn.Sequential(nn.Linear(576, 64), nn.SiLU(inplace=True), nn.Linear(64, 1))
            nn.init.zeros_(self.gamma_head[-1].weight)
            nn.init.zeros_(self.gamma_head[-1].bias)

    def forward(self, img_srgb, normals, skin_mask, lip_mask, left_mask, right_mask):
        mean = torch.tensor([0.485, 0.456, 0.406], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        std = torch.tensor([0.229, 0.224, 0.225], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        x_rgb = (img_srgb - mean) / std
        feat = self.encoder(torch.cat([x_rgb, normals], dim=1) if self.use_normals else x_rgb)
        pooled = feat.mean(dim=(2, 3))

        delta_gamma = 0.30 * torch.tanh(self.gamma_head(pooled)).view(-1, 1, 1, 1) if self.use_gamma else None

        if self.spatial_physics:
            ig = F.interpolate(0.65 * torch.tanh(self.spatial_head(feat)), size=img_srgb.shape[-2:], mode="bilinear", align_corners=False)
        else:
            ig = (0.65 * torch.tanh(self.global_ill_head(pooled)).view(-1, 3, 1, 1)).expand(-1, -1, img_srgb.shape[-2], img_srgb.shape[-1])

        corrected_lin = apply_bradford_physics_torch(img_srgb, ig, delta_gamma)
        return {
            "skin_lab": _masked_mean_lab(corrected_lin, skin_mask),
            "lip_lab": _masked_mean_lab(corrected_lin, lip_mask),
            "left_lab": _masked_mean_lab(corrected_lin, left_mask),
            "right_lab": _masked_mean_lab(corrected_lin, right_mask),
            "illum_log_gains": ig,
            "delta_gamma": delta_gamma,
        }


def build_model(name: str) -> nn.Module:
    return {
        "v2_geophys_with_gamma": lambda: GeoPhysNetV4(use_normals=True, spatial_physics=True, use_gamma=True),
        "v4_pure_global": lambda: GeoPhysNetV4(use_normals=True, spatial_physics=False, use_gamma=False),
        "v4_pure_nogeo": lambda: GeoPhysNetV4(use_normals=False, spatial_physics=True, use_gamma=False),
        "v4_pure_geophys": lambda: GeoPhysNetV4(use_normals=True, spatial_physics=True, use_gamma=False),
    }[name]()


def compute_loss(oa, ob, gt_skin, gt_lip, gt_left, gt_right, is_d65_a):
    # Whole-skin + lip + left/right hemisphere chromatic fidelity (supervises spatial mixed-light!)
    fid = (
        0.5 * (ciede2000_torch(oa["skin_lab"], gt_skin).mean() + ciede2000_torch(ob["skin_lab"], gt_skin).mean())
        + 0.25 * (ciede2000_torch(oa["lip_lab"], gt_lip).mean() + ciede2000_torch(ob["lip_lab"], gt_lip).mean())
        + 0.25 * (
            ciede2000_torch(oa["left_lab"], gt_left).mean()
            + ciede2000_torch(oa["right_lab"], gt_right).mean()
            + ciede2000_torch(ob["left_lab"], gt_left).mean()
            + ciede2000_torch(ob["right_lab"], gt_right).mean()
        ) * 0.5
    )
    cons = (
        ciede2000_torch(oa["skin_lab"], ob["skin_lab"]).mean()
        + 0.5 * ciede2000_torch(oa["lip_lab"], ob["lip_lab"]).mean()
        + 0.25 * (ciede2000_torch(oa["left_lab"], ob["left_lab"]).mean() + ciede2000_torch(oa["right_lab"], ob["right_lab"]).mean())
    )
    reg = torch.tensor(0.0, device=gt_skin.device)
    if is_d65_a.any():
        m = is_d65_a.view(-1, 1, 1, 1).float()
        reg = reg + 0.50 * (m * (oa["illum_log_gains"] ** 2)).sum() / torch.clamp(m.sum() * oa["illum_log_gains"][0].numel(), min=1.0)
        if oa["delta_gamma"] is not None:
            reg = reg + 0.50 * (m * (oa["delta_gamma"] ** 2)).sum() / torch.clamp(m.sum(), min=1.0)
    ig = oa["illum_log_gains"]
    reg = reg + 0.05 * ((ig[:, :, :, 1:] - ig[:, :, :, :-1]).abs().mean() + (ig[:, :, 1:, :] - ig[:, :, :-1, :]).abs().mean())
    return fid + 0.5 * cons + reg


@dataclass
class CachedSample:
    img_u8: np.ndarray
    geom: FaceGeometry
    gt_skin_lab: np.ndarray
    gt_lip_lab: np.ndarray
    gt_left_lab: np.ndarray
    gt_right_lab: np.ndarray


class CachedPortraitDataset(Dataset):
    def __init__(self, samples: List[CachedSample], deterministic: bool, seed: int, fixed_regime: str = "random") -> None:
        self.samples, self.deterministic, self.seed, self.fixed_regime = samples, deterministic, seed, fixed_regime

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int):
        s = self.samples[idx]
        canonical = s.img_u8.astype(np.float32) / 255.0
        rng = np.random.default_rng(self.seed + idx * 9973) if self.deterministic else np.random.default_rng()
        reg_b = "mixed_directional" if self.fixed_regime == "clean_d65" else self.fixed_regime
        obs_a, meta_a = simulate_post_isp_relight(canonical, s.geom, rng, regime=self.fixed_regime)
        obs_b, _ = simulate_post_isp_relight(canonical, s.geom, rng, regime=reg_b)
        return {
            "img_a": torch.from_numpy(obs_a.transpose(2, 0, 1)),
            "img_b": torch.from_numpy(obs_b.transpose(2, 0, 1)),
            "normals": torch.from_numpy(s.geom.normals.transpose(2, 0, 1)),
            "skin_mask": torch.from_numpy(s.geom.skin_mask[None, ...]),
            "lip_mask": torch.from_numpy(s.geom.lip_mask[None, ...]),
            "left_mask": torch.from_numpy(s.geom.left_skin_mask[None, ...]),
            "right_mask": torch.from_numpy(s.geom.right_skin_mask[None, ...]),
            "gt_skin_lab": torch.from_numpy(s.gt_skin_lab),
            "gt_lip_lab": torch.from_numpy(s.gt_lip_lab),
            "gt_left_lab": torch.from_numpy(s.gt_left_lab),
            "gt_right_lab": torch.from_numpy(s.gt_right_lab),
            "is_clean_d65_a": torch.tensor(meta_a["regime_id"] == 0.0, dtype=torch.bool),
        }


def main() -> None:
    t_start = time.time()
    SEED, IMG_SIZE, MAX_IMAGES, EPOCHS, BATCH_SIZE, LR = 42, 224, 2000, 15, 32, 3e-4
    REGIMES = ["clean_d65", "uniform_indoor", "mixed_directional", "harsh_isp"]

    data_root = Path("/kaggle/input")
    paths = sorted(p for p in data_root.rglob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png"})
    print(f"Discovered {len(paths)} images under {data_root}", flush=True)
    if len(paths) < 20:
        raise RuntimeError(f"Expected portraits under /kaggle/input, found {len(paths)}")

    rng = np.random.default_rng(SEED)
    selected_paths = [paths[i] for i in rng.permutation(len(paths))[:MAX_IMAGES]]

    extractor = MediaPipeGeometryExtractor(Path("/kaggle/working/face_landmarker.task"))
    cached: List[CachedSample] = []
    mp_ok = 0
    t0 = time.time()
    for p in selected_paths:
        arr = np.asarray(Image.open(p).convert("RGB").resize((IMG_SIZE, IMG_SIZE), Image.BICUBIC), dtype=np.uint8)
        geom = extractor.extract(arr)
        if geom.used_mediapipe:
            mp_ok += 1
        lin = srgb_to_linear_np(arr.astype(np.float32) / 255.0)
        cached.append(
            CachedSample(
                img_u8=arr,
                geom=geom,
                gt_skin_lab=compute_masked_mean_lab(lin, geom.skin_mask),
                gt_lip_lab=compute_masked_mean_lab(lin, geom.lip_mask),
                gt_left_lab=compute_masked_mean_lab(lin, geom.left_skin_mask),
                gt_right_lab=compute_masked_mean_lab(lin, geom.right_skin_mask),
            )
        )
    print(f"Pre-cached {len(cached)} portraits in {time.time()-t0:.1f}s (MediaPipe detected: {mp_ok}/{len(cached)})", flush=True)

    split = int(0.8 * len(cached))
    train_samples, val_samples = cached[:split], cached[split:]

    # 1. Non-learned baselines
    results: Dict[str, Dict[str, float]] = {}
    for method in ["baseline_no_wb", "baseline_grey_edge_planckian"]:
        skin_all, chroma_all, lip_all, cons_all, mixed_lr_all = [], [], [], [], []
        by_reg = {r: [] for r in REGIMES}
        d65_L_err = []
        for r_idx, reg in enumerate(REGIMES):
            ds = CachedPortraitDataset(val_samples, True, SEED + 1000 * r_idx, fixed_regime=reg)
            for i in range(len(ds)):
                it = ds[i]
                img_a, img_b = it["img_a"].numpy().transpose(1, 2, 0), it["img_b"].numpy().transpose(1, 2, 0)
                sm, lm = it["skin_mask"].numpy()[0], it["lip_mask"].numpy()[0]
                l_m, r_m = it["left_mask"].numpy()[0], it["right_mask"].numpy()[0]
                fm = np.clip(sm + lm, 0.0, 1.0)
                gt_s, gt_l = it["gt_skin_lab"].numpy(), it["gt_lip_lab"].numpy()
                gt_left, gt_right = it["gt_left_lab"].numpy(), it["gt_right_lab"].numpy()
                la, lb = (srgb_to_linear_np(img_a), srgb_to_linear_np(img_b)) if method == "baseline_no_wb" else (grey_edge_planckian_wb_np(img_a, fm), grey_edge_planckian_wb_np(img_b, fm))
                ps_a, pl_a, ps_b = compute_masked_mean_lab(la, sm), compute_masked_mean_lab(la, lm), compute_masked_mean_lab(lb, sm)
                de_s = float(ciede2000_np(ps_a, gt_s))
                by_reg[reg].append(de_s); skin_all.append(de_s)
                chroma_all.append(float(chroma_ab_err_np(ps_a, gt_s)))
                lip_all.append(float(ciede2000_np(pl_a, gt_l)))
                cons_all.append(float(ciede2000_np(ps_a, ps_b)))
                if reg == "clean_d65":
                    d65_L_err.append(abs(float(ps_a[0] - gt_s[0])))
                if reg == "mixed_directional":
                    p_left, p_right = compute_masked_mean_lab(la, l_m), compute_masked_mean_lab(la, r_m)
                    mixed_lr_all.append(0.5 * (float(chroma_ab_err_np(p_left, gt_left)) + float(chroma_ab_err_np(p_right, gt_right))))
        results[method] = {
            "skin_de00_mean": float(np.mean(skin_all)),
            "chroma_ab_mean": float(np.mean(chroma_all)),
            "lip_de00_mean": float(np.mean(lip_all)),
            "cross_light_cons_de00": float(np.mean(cons_all)),
            "d65_L_collapse": float(np.mean(d65_L_err)),
            "mixed_lr_chroma": float(np.mean(mixed_lr_all)),
            **{f"skin_de00_{r}": float(np.mean(by_reg[r])) for r in REGIMES},
        }
        print(f"Evaluated {method}: skin={results[method]['skin_de00_mean']:.2f} | chroma_ab={results[method]['chroma_ab_mean']:.2f}", flush=True)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Training v4 models on {device}...", flush=True)

    for model_name in ["v2_geophys_with_gamma", "v4_pure_global", "v4_pure_nogeo", "v4_pure_geophys"]:
        torch.manual_seed(SEED); np.random.seed(SEED)
        model = build_model(model_name).to(device)
        n_params = sum(p.numel() for p in model.parameters() if p.requires_grad)
        loader = DataLoader(CachedPortraitDataset(train_samples, False, SEED), batch_size=BATCH_SIZE, shuffle=True, num_workers=2, pin_memory=True)
        opt = torch.optim.AdamW(model.parameters(), lr=LR, weight_decay=1e-4)
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=EPOCHS)

        tm = time.time()
        for ep in range(1, EPOCHS + 1):
            model.train(); ep_l = []
            for b in loader:
                oa = model(b["img_a"].to(device), b["normals"].to(device), b["skin_mask"].to(device), b["lip_mask"].to(device), b["left_mask"].to(device), b["right_mask"].to(device))
                ob = model(b["img_b"].to(device), b["normals"].to(device), b["skin_mask"].to(device), b["lip_mask"].to(device), b["left_mask"].to(device), b["right_mask"].to(device))
                loss = compute_loss(
                    oa, ob,
                    b["gt_skin_lab"].to(device), b["gt_lip_lab"].to(device),
                    b["gt_left_lab"].to(device), b["gt_right_lab"].to(device),
                    b["is_clean_d65_a"].to(device),
                )
                opt.zero_grad(set_to_none=True); loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0); opt.step()
                ep_l.append(float(loss.item()))
            sched.step()
            if ep in {1, 5, 10, EPOCHS}:
                print(f"  [{model_name}] ep {ep:02d}/{EPOCHS} | loss={np.mean(ep_l):.3f} | {time.time()-tm:.1f}s", flush=True)

        model.eval()
        skin_all, chroma_all, lip_all, cons_all, mixed_lr_all, d65_L_err = [], [], [], [], [], []
        by_reg = {r: [] for r in REGIMES}
        with torch.no_grad():
            for r_idx, reg in enumerate(REGIMES):
                vl = DataLoader(CachedPortraitDataset(val_samples, True, SEED + 1000 * r_idx, fixed_regime=reg), batch_size=BATCH_SIZE, num_workers=2)
                for b in vl:
                    oa = model(b["img_a"].to(device), b["normals"].to(device), b["skin_mask"].to(device), b["lip_mask"].to(device), b["left_mask"].to(device), b["right_mask"].to(device))
                    ob = model(b["img_b"].to(device), b["normals"].to(device), b["skin_mask"].to(device), b["lip_mask"].to(device), b["left_mask"].to(device), b["right_mask"].to(device))
                    ps_a, pl_a, ps_b = oa["skin_lab"].cpu().numpy(), oa["lip_lab"].cpu().numpy(), ob["skin_lab"].cpu().numpy()
                    gt_s, gt_l = b["gt_skin_lab"].numpy(), b["gt_lip_lab"].numpy()
                    de_s = ciede2000_np(ps_a, gt_s)
                    by_reg[reg].extend(de_s.tolist()); skin_all.extend(de_s.tolist())
                    chroma_all.extend(chroma_ab_err_np(ps_a, gt_s).tolist())
                    lip_all.extend(ciede2000_np(pl_a, gt_l).tolist())
                    cons_all.extend(ciede2000_np(ps_a, ps_b).tolist())
                    if reg == "clean_d65":
                        d65_L_err.extend(np.abs(ps_a[:, 0] - gt_s[:, 0]).tolist())
                    if reg == "mixed_directional":
                        plf, prt = oa["left_lab"].cpu().numpy(), oa["right_lab"].cpu().numpy()
                        mixed_lr_all.extend((0.5 * (chroma_ab_err_np(plf, b["gt_left_lab"].numpy()) + chroma_ab_err_np(prt, b["gt_right_lab"].numpy()))).tolist())

        results[model_name] = {
            "params": n_params,
            "skin_de00_mean": float(np.mean(skin_all)),
            "chroma_ab_mean": float(np.mean(chroma_all)),
            "lip_de00_mean": float(np.mean(lip_all)),
            "cross_light_cons_de00": float(np.mean(cons_all)),
            "d65_L_collapse": float(np.mean(d65_L_err)),
            "mixed_lr_chroma": float(np.mean(mixed_lr_all)),
            **{f"skin_de00_{r}": float(np.mean(by_reg[r])) for r in REGIMES},
        }
        torch.save(model.state_dict(), f"/kaggle/working/{model_name}.pt")

    print("\n" + "=" * 118)
    print(f"{'Model':<26} | {'Skin':>5} | {'Chroma':>6} | {'Lip':>5} | {'Cons':>5} | {'D65':>5} | {'D65_L':>5} | {'Mixed':>5} | {'MixLR':>5} | {'Harsh':>5}")
    print("-" * 118)
    for name, m in results.items():
        print(
            f"{name:<26} | {m['skin_de00_mean']:>5.2f} | {m['chroma_ab_mean']:>6.2f} | {m['lip_de00_mean']:>5.2f} | "
            f"{m['cross_light_cons_de00']:>5.2f} | {m['skin_de00_clean_d65']:>5.2f} | {m['d65_L_collapse']:>5.2f} | "
            f"{m['skin_de00_mixed_directional']:>5.2f} | {m['mixed_lr_chroma']:>5.2f} | {m['skin_de00_harsh_isp']:>5.2f}"
        )
    print("=" * 118)
    Path("/kaggle/working/summary.json").write_text(json.dumps(results, indent=2))
    print(f"Total elapsed: {time.time()-t_start:.1f}s", flush=True)


if __name__ == "__main__":
    main()
