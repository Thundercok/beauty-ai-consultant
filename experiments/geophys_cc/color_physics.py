"""Differentiable color-science primitives matching src/lib/beauty/bradfordCat.ts.

Provides both NumPy (for local testing / data prep) and PyTorch (for Colab/Kaggle
differentiable training) implementations of:
  - sRGB <-> linear RGB
  - Linear RGB -> CIE XYZ -> CIE L*a*b* (D65)
  - Differentiable CIEDE2000 (Delta E 2000)
  - Planckian / daylight illuminant parameterization (CCT + Duv tint)
  - Differentiable Bradford chromatic adaptation (CAT)
  - Spatially varying residual physics correction (Bradford CAT + residual gamma)
"""

from __future__ import annotations

import math
from typing import Tuple

import numpy as np

try:
    import torch
    import torch.nn.functional as F

    HAS_TORCH = True
except ImportError:  # pragma: no cover - local env without torch
    torch = None  # type: ignore
    F = None  # type: ignore
    HAS_TORCH = False

# Exact constants matching src/lib/beauty/bradfordCat.ts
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


# ---------------------------------------------------------------------------
# NumPy implementations (used for simulator & local verification)
# ---------------------------------------------------------------------------


def srgb_to_linear_np(srgb: np.ndarray) -> np.ndarray:
    """Convert sRGB in [0, 1] to linear RGB in [0, 1]."""
    c = np.clip(srgb.astype(np.float32), 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def linear_to_srgb_np(lin: np.ndarray) -> np.ndarray:
    """Convert linear RGB in [0, 1] to sRGB in [0, 1]."""
    c = np.clip(lin.astype(np.float32), 0.0, 1.0)
    return np.where(
        c <= 0.0031308, 12.92 * c, 1.055 * np.power(np.maximum(c, 1e-8), 1.0 / 2.4) - 0.055
    )


def planckian_xy_np(cct_kelvin: float) -> Tuple[float, float]:
    """CIE Planckian / daylight blended locus matching colorConstancy.ts."""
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
    """Return luma-normalized linear RGB for an illuminant with CCT and green/magenta tint."""
    x, y = planckian_xy_np(cct_kelvin)
    # Apply small orthogonal tint shift (green + / magenta -) in chromaticity
    y = float(np.clip(y + tint_duv, 0.15, 0.55))
    xyz = np.array([x / y, 1.0, (1.0 - x - y) / y], dtype=np.float32)
    rgb = np.maximum(XYZ_TO_SRGB_MATRIX @ xyz, 1e-4)
    luma = 0.2126729 * rgb[0] + 0.7151522 * rgb[1] + 0.0721750 * rgb[2]
    return (rgb / max(luma, 1e-8)).astype(np.float32)


def linear_rgb_to_lab_np(rgb_lin: np.ndarray) -> np.ndarray:
    """Convert linear RGB (..., 3) to CIE L*a*b* (D65)."""
    xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, np.clip(rgb_lin, 0.0, 2.0))
    scaled = xyz / D65_WHITEPOINT
    delta = 6.0 / 29.0
    delta3 = delta**3
    f = np.where(
        scaled > delta3,
        np.cbrt(np.maximum(scaled, 1e-12)),
        scaled / (3.0 * delta**2) + 4.0 / 29.0,
    )
    L = 116.0 * f[..., 1] - 16.0
    a = 500.0 * (f[..., 0] - f[..., 1])
    b = 200.0 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], axis=-1).astype(np.float32)


def ciede2000_np(lab1: np.ndarray, lab2: np.ndarray) -> np.ndarray:
    """Exact CIEDE2000 color difference between arrays of shape (..., 3)."""
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]

    C1 = np.sqrt(a1**2 + b1**2 + 1e-12)
    C2 = np.sqrt(a2**2 + b2**2 + 1e-12)
    C_bar = 0.5 * (C1 + C2)
    C_bar7 = C_bar**7
    G = 0.5 * (1.0 - np.sqrt(C_bar7 / (C_bar7 + 25.0**7)))

    a1p = (1.0 + G) * a1
    a2p = (1.0 + G) * a2
    C1p = np.sqrt(a1p**2 + b1**2 + 1e-12)
    C2p = np.sqrt(a2p**2 + b2**2 + 1e-12)

    h1p = np.degrees(np.arctan2(b1, a1p)) % 360.0
    h2p = np.degrees(np.arctan2(b2, a2p)) % 360.0

    dLp = L2 - L1
    dCp = C2p - C1p

    dhp_raw = h2p - h1p
    dhp = np.where(
        C1p * C2p < 1e-8,
        0.0,
        np.where(
            np.abs(dhp_raw) <= 180.0,
            dhp_raw,
            np.where(dhp_raw > 180.0, dhp_raw - 360.0, dhp_raw + 360.0),
        ),
    )
    dHp = 2.0 * np.sqrt(np.maximum(C1p * C2p, 0.0)) * np.sin(np.radians(dhp / 2.0))

    L_bar_p = 0.5 * (L1 + L2)
    C_bar_p = 0.5 * (C1p + C2p)
    h_sum = h1p + h2p
    h_bar_p = np.where(
        C1p * C2p < 1e-8,
        h_sum,
        np.where(
            np.abs(h1p - h2p) <= 180.0,
            0.5 * h_sum,
            np.where(h_sum < 360.0, 0.5 * (h_sum + 360.0), 0.5 * (h_sum - 360.0)),
        ),
    )

    T = (
        1.0
        - 0.17 * np.cos(np.radians(h_bar_p - 30.0))
        + 0.24 * np.cos(np.radians(2.0 * h_bar_p))
        + 0.32 * np.cos(np.radians(3.0 * h_bar_p + 6.0))
        - 0.20 * np.cos(np.radians(4.0 * h_bar_p - 63.0))
    )
    d_theta = 30.0 * np.exp(-(((h_bar_p - 275.0) / 25.0) ** 2))
    C_bar_p7 = C_bar_p**7
    RC = 2.0 * np.sqrt(C_bar_p7 / (C_bar_p7 + 25.0**7))
    L_term = (L_bar_p - 50.0) ** 2
    SL = 1.0 + (0.015 * L_term) / np.sqrt(20.0 + L_term)
    SC = 1.0 + 0.045 * C_bar_p
    SH = 1.0 + 0.015 * C_bar_p * T
    RT = -np.sin(np.radians(2.0 * d_theta)) * RC

    return np.sqrt(
        np.maximum(
            (dLp / SL) ** 2
            + (dCp / SC) ** 2
            + (dHp / SH) ** 2
            + RT * (dCp / SC) * (dHp / SH),
            0.0,
        )
    )


def apply_bradford_wb_np(rgb_lin: np.ndarray, src_illum_rgb: np.ndarray) -> np.ndarray:
    """Apply Bradford CAT from src_illum_rgb (linear sRGB) to D65 on rgb_lin (..., 3)."""
    src_xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, src_illum_rgb)
    src_lms = np.einsum("ij,...j->...i", BRADFORD_MATRIX, src_xyz)
    dst_lms = BRADFORD_MATRIX @ D65_WHITEPOINT
    scale = dst_lms / np.maximum(src_lms, 1e-5)

    xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, rgb_lin)
    lms = np.einsum("ij,...j->...i", BRADFORD_MATRIX, xyz)
    lms_adapted = lms * scale
    xyz_adapted = np.einsum("ij,...j->...i", BRADFORD_INV_MATRIX, lms_adapted)
    out_rgb = np.einsum("ij,...j->...i", XYZ_TO_SRGB_MATRIX, xyz_adapted)
    return np.clip(out_rgb, 0.0, 1.5).astype(np.float32)


# ---------------------------------------------------------------------------
# Differentiable PyTorch implementations (for Colab/Kaggle training)
# ---------------------------------------------------------------------------


def _require_torch() -> None:
    if not HAS_TORCH:
        raise RuntimeError("PyTorch is required for differentiable training functions.")


def srgb_to_linear_torch(srgb: "torch.Tensor") -> "torch.Tensor":
    _require_torch()
    c = torch.clamp(srgb, 0.0, 1.0)
    # Smooth clamp for stable gradients near 0
    return torch.where(
        c <= 0.04045,
        c / 12.92,
        torch.pow(torch.clamp((c + 0.055) / 1.055, min=1e-6), 2.4),
    )


def linear_rgb_to_lab_torch(rgb_lin: "torch.Tensor") -> "torch.Tensor":
    """Differentiable linear RGB (..., 3) -> CIE L*a*b* (D65)."""
    _require_torch()
    device, dtype = rgb_lin.device, rgb_lin.dtype
    M = torch.tensor(SRGB_TO_XYZ_MATRIX, device=device, dtype=dtype)
    wp = torch.tensor(D65_WHITEPOINT, device=device, dtype=dtype)

    xyz = torch.matmul(torch.clamp(rgb_lin, min=0.0), M.t())
    scaled = xyz / wp
    delta = 6.0 / 29.0
    delta3 = delta**3
    f = torch.where(
        scaled > delta3,
        torch.pow(torch.clamp(scaled, min=1e-6), 1.0 / 3.0),
        scaled / (3.0 * delta**2) + 4.0 / 29.0,
    )
    L = 116.0 * f[..., 1] - 16.0
    a = 500.0 * (f[..., 0] - f[..., 1])
    b = 200.0 * (f[..., 1] - f[..., 2])
    return torch.stack([L, a, b], dim=-1)


def ciede2000_torch(lab1: "torch.Tensor", lab2: "torch.Tensor", eps: float = 1e-6) -> "torch.Tensor":
    """Differentiable CIEDE2000 between tensors of shape (..., 3)."""
    _require_torch()
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]

    C1 = torch.sqrt(a1**2 + b1**2 + eps)
    C2 = torch.sqrt(a2**2 + b2**2 + eps)
    C_bar = 0.5 * (C1 + C2)
    C_bar7 = C_bar**7
    G = 0.5 * (1.0 - torch.sqrt(C_bar7 / (C_bar7 + 25.0**7 + eps)))

    a1p = (1.0 + G) * a1
    a2p = (1.0 + G) * a2
    C1p = torch.sqrt(a1p**2 + b1**2 + eps)
    C2p = torch.sqrt(a2p**2 + b2**2 + eps)

    rad2deg = 180.0 / math.pi
    deg2rad = math.pi / 180.0

    h1p = torch.remainder(torch.atan2(b1, a1p + eps) * rad2deg, 360.0)
    h2p = torch.remainder(torch.atan2(b2, a2p + eps) * rad2deg, 360.0)

    dLp = L2 - L1
    dCp = C2p - C1p

    dhp_raw = h2p - h1p
    dhp = torch.where(
        torch.abs(dhp_raw) <= 180.0,
        dhp_raw,
        torch.where(dhp_raw > 180.0, dhp_raw - 360.0, dhp_raw + 360.0),
    )
    dHp = 2.0 * torch.sqrt(torch.clamp(C1p * C2p, min=eps)) * torch.sin(0.5 * dhp * deg2rad)

    L_bar_p = 0.5 * (L1 + L2)
    C_bar_p = 0.5 * (C1p + C2p)
    h_sum = h1p + h2p
    h_bar_p = torch.where(
        torch.abs(h1p - h2p) <= 180.0,
        0.5 * h_sum,
        torch.where(h_sum < 360.0, 0.5 * (h_sum + 360.0), 0.5 * (h_sum - 360.0)),
    )

    T = (
        1.0
        - 0.17 * torch.cos((h_bar_p - 30.0) * deg2rad)
        + 0.24 * torch.cos((2.0 * h_bar_p) * deg2rad)
        + 0.32 * torch.cos((3.0 * h_bar_p + 6.0) * deg2rad)
        - 0.20 * torch.cos((4.0 * h_bar_p - 63.0) * deg2rad)
    )
    d_theta = 30.0 * torch.exp(-(((h_bar_p - 275.0) / 25.0) ** 2))
    C_bar_p7 = C_bar_p**7
    RC = 2.0 * torch.sqrt(C_bar_p7 / (C_bar_p7 + 25.0**7 + eps))
    L_term = (L_bar_p - 50.0) ** 2
    SL = 1.0 + (0.015 * L_term) / torch.sqrt(20.0 + L_term)
    SC = 1.0 + 0.045 * C_bar_p
    SH = 1.0 + 0.015 * C_bar_p * T
    RT = -torch.sin((2.0 * d_theta) * deg2rad) * RC

    val = (
        (dLp / SL) ** 2
        + (dCp / SC) ** 2
        + (dHp / SH) ** 2
        + RT * (dCp / SC) * (dHp / SH)
    )
    return torch.sqrt(torch.clamp(val, min=eps))


def apply_residual_physics_correction_torch(
    img_srgb: "torch.Tensor",
    illum_log_gains: "torch.Tensor",
    delta_gamma: "torch.Tensor",
) -> "torch.Tensor":
    """Apply bounded, spatially varying Bradford CAT + residual ISP gamma correction.

    Args:
        img_srgb: (B, 3, H, W) input sRGB image in [0, 1].
        illum_log_gains: (B, 3, H, W) predicted log-illuminant residual relative to D65.
            Zero tensor -> exact identity (D65, no white balance shift).
            Bounded via tanh inside the caller so corrections remain physically plausible.
        delta_gamma: (B, 1, 1, 1) or (B, 1, H, W) residual tone-curve exponent in [-0.35, 0.35].
            Zero -> exact sRGB standard decoding.

    Returns:
        (B, 3, H, W) corrected linear RGB image in D65 space.
    """
    _require_torch()
    device, dtype = img_srgb.device, img_srgb.dtype

    # 1. Decode sRGB -> linear with mild learnable residual ISP gamma
    lin = srgb_to_linear_torch(img_srgb)
    gamma = torch.clamp(1.0 + delta_gamma, 0.65, 1.35)
    lin = torch.pow(torch.clamp(lin, min=1e-5), gamma)

    # 2. Convert predicted residual log-illuminant to luma-normalized linear RGB illuminant
    # When illum_log_gains == 0, illum_rgb == [1, 1, 1] (D65 whitepoint)
    illum_rgb = torch.exp(torch.clamp(illum_log_gains, -0.75, 0.75))
    luma = (
        0.2126729 * illum_rgb[:, 0:1]
        + 0.7151522 * illum_rgb[:, 1:2]
        + 0.0721750 * illum_rgb[:, 2:3]
    )
    illum_rgb = illum_rgb / torch.clamp(luma, min=1e-5)

    # 3. Differentiable per-pixel Bradford CAT: src_illum -> D65
    M_s2x = torch.tensor(SRGB_TO_XYZ_MATRIX, device=device, dtype=dtype)
    M_x2s = torch.tensor(XYZ_TO_SRGB_MATRIX, device=device, dtype=dtype)
    M_b = torch.tensor(BRADFORD_MATRIX, device=device, dtype=dtype)
    M_bi = torch.tensor(BRADFORD_INV_MATRIX, device=device, dtype=dtype)
    wp_d65 = torch.tensor(D65_WHITEPOINT, device=device, dtype=dtype)

    # (B, H, W, 3)
    lin_hwc = lin.permute(0, 2, 3, 1)
    ill_hwc = illum_rgb.permute(0, 2, 3, 1)

    src_xyz = torch.matmul(ill_hwc, M_s2x.t())
    src_lms = torch.matmul(src_xyz, M_b.t())
    dst_lms = torch.matmul(wp_d65, M_b.t())  # (3,)
    scale = dst_lms / torch.clamp(src_lms, min=1e-4)

    xyz = torch.matmul(lin_hwc, M_s2x.t())
    lms = torch.matmul(xyz, M_b.t())
    lms_adapted = lms * scale
    xyz_adapted = torch.matmul(lms_adapted, M_bi.t())
    out_lin_hwc = torch.clamp(torch.matmul(xyz_adapted, M_x2s.t()), 0.0, 1.5)
    return out_lin_hwc.permute(0, 3, 1, 2)
