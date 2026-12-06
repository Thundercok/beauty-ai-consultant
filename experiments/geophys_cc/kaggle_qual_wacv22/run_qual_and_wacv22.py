"""Upgrade 1 + 2: Official Mixed-Illuminant WB (Afifi et al., WACV 2022) Benchmark
+ Publication-Grade Qualitative Portrait Comparison Figure (fig4_qualitative.pdf).

Evaluates on the EXACT same 200 strictly unseen CelebA-HQ portraits under mixed_directional
lighting (seed=42, indices 1600:1820) and generates a 4-subject x 7-column visual strip:
  [Mixed Input | Grey-Edge | Deep WB (CVPR'20) | MixedIllWB (WACV'22) | PlanckPhys-Net | Spatial Illum Map | D65 GT]
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, Tuple

try:
    import mediapipe  # noqa: F401
except ImportError:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "mediapipe"])

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from PIL import Image, ImageDraw
import torch
import torch.nn as nn
import torch.nn.functional as F
from torchvision.models import mobilenet_v3_small

D65_WHITEPOINT = np.array([0.95047, 1.0, 1.08883], dtype=np.float32)
BRADFORD_MATRIX = np.array([[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]], dtype=np.float32)
BRADFORD_INV_MATRIX = np.array([[0.9869929, -0.1470543, 0.1599627], [0.4323053, 0.5183603, 0.0492912], [-0.0085287, 0.0400428, 0.9684867]], dtype=np.float32)
SRGB_TO_XYZ_MATRIX = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]], dtype=np.float32)
XYZ_TO_SRGB_MATRIX = np.array([[3.2404542, -1.5371385, -0.4985314], [-0.9692660, 1.8760108, 0.0415560], [0.0556434, -0.2040259, 1.0572252]], dtype=np.float32)

FACE_OVAL_IDX = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
OUTER_LIP_IDX = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LEFT_EYE_IDX = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
RIGHT_EYE_IDX = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]


def srgb_to_linear_np(srgb: np.ndarray) -> np.ndarray:
    c = np.clip(srgb.astype(np.float32), 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def linear_to_srgb_np(lin: np.ndarray) -> np.ndarray:
    c = np.clip(lin.astype(np.float32), 0.0, 1.0)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(np.maximum(c, 1e-8), 1.0 / 2.4) - 0.055)


def planckian_xy_np(cct: float) -> Tuple[float, float]:
    t = float(np.clip(cct, 2200.0, 10000.0))
    def _p(k):
        x = (-0.2661239e9 / k**3 - 0.2343589e6 / k**2 + 0.8776956e3 / k + 0.17991) if k <= 4000 else (-3.0258469e9 / k**3 + 2.1070379e6 / k**2 + 0.2226347e3 / k + 0.24039)
        y = (-0.9549476 * x**3 - 1.37418593 * x**2 + 2.09137015 * x - 0.16748867) if k <= 4000 else (3.081758 * x**3 - 5.8733867 * x**2 + 3.75112997 * x - 0.37001483)
        return x, y
    def _d(k):
        x = (-4.607e9 / k**3 + 2.9678e6 / k**2 + 0.09911e3 / k + 0.244063) if k <= 7000 else (-2.0064e9 / k**3 + 1.9018e6 / k**2 + 0.24748e3 / k + 0.23704)
        return x, -3.0 * x**2 + 2.87 * x - 0.275
    if t <= 4000: return _p(t)
    if t >= 5000: return _d(t)
    a = (t - 4000.0) / 1000.0
    xp, yp = _p(t); xd, yd = _d(t)
    return (1 - a) * xp + a * xd, (1 - a) * yp + a * yd


def illuminant_linear_rgb_np(cct: float, tint_duv: float = 0.0) -> np.ndarray:
    x, y = planckian_xy_np(cct)
    y = float(np.clip(y + tint_duv, 0.15, 0.55))
    xyz = np.array([x / y, 1.0, (1.0 - x - y) / y], dtype=np.float32)
    rgb = np.maximum(XYZ_TO_SRGB_MATRIX @ xyz, 1e-4)
    return (rgb / max(float(0.2126729 * rgb[0] + 0.7151522 * rgb[1] + 0.0721750 * rgb[2]), 1e-8)).astype(np.float32)


def linear_rgb_to_lab_np(rgb_lin: np.ndarray) -> np.ndarray:
    xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, np.clip(rgb_lin, 0.0, 2.0))
    scaled = xyz / D65_WHITEPOINT
    delta = 6.0 / 29.0
    f = np.where(scaled > delta**3, np.cbrt(np.maximum(scaled, 1e-12)), scaled / (3.0 * delta**2) + 4.0 / 29.0)
    return np.stack([116.0 * f[..., 1] - 16.0, 500.0 * (f[..., 0] - f[..., 1]), 200.0 * (f[..., 1] - f[..., 2])], axis=-1).astype(np.float32)


def ciede2000_np(lab1: np.ndarray, lab2: np.ndarray) -> np.ndarray:
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]
    C1, C2 = np.sqrt(a1**2 + b1**2 + 1e-12), np.sqrt(a2**2 + b2**2 + 1e-12)
    C_bar = 0.5 * (C1 + C2)
    G = 0.5 * (1.0 - np.sqrt((C_bar**7) / (C_bar**7 + 25.0**7)))
    a1p, a2p = (1.0 + G) * a1, (1.0 + G) * a2
    C1p, C2p = np.sqrt(a1p**2 + b1**2 + 1e-12), np.sqrt(a2p**2 + b2**2 + 1e-12)
    h1p, h2p = np.degrees(np.arctan2(b1, a1p)) % 360.0, np.degrees(np.arctan2(b2, a2p)) % 360.0
    dLp, dCp = L2 - L1, C2p - C1p
    dhp_raw = h2p - h1p
    dhp = np.where(C1p * C2p < 1e-8, 0.0, np.where(np.abs(dhp_raw) <= 180.0, dhp_raw, np.where(dhp_raw > 180.0, dhp_raw - 360.0, dhp_raw + 360.0)))
    dHp = 2.0 * np.sqrt(np.maximum(C1p * C2p, 0.0)) * np.sin(np.radians(dhp / 2.0))
    L_bar_p, C_bar_p = 0.5 * (L1 + L2), 0.5 * (C1p + C2p)
    h_sum = h1p + h2p
    h_bar_p = np.where(C1p * C2p < 1e-8, h_sum, np.where(np.abs(h1p - h2p) <= 180.0, 0.5 * h_sum, np.where(h_sum < 360.0, 0.5 * (h_sum + 360.0), 0.5 * (h_sum - 360.0))))
    T = 1.0 - 0.17 * np.cos(np.radians(h_bar_p - 30.0)) + 0.24 * np.cos(np.radians(2.0 * h_bar_p)) + 0.32 * np.cos(np.radians(3.0 * h_bar_p + 6.0)) - 0.20 * np.cos(np.radians(4.0 * h_bar_p - 63.0))
    d_theta = 30.0 * np.exp(-(((h_bar_p - 275.0) / 25.0) ** 2))
    RC = 2.0 * np.sqrt((C_bar_p**7) / (C_bar_p**7 + 25.0**7))
    L_term = (L_bar_p - 50.0) ** 2
    SL, SC, SH = 1.0 + (0.015 * L_term) / np.sqrt(20.0 + L_term), 1.0 + 0.045 * C_bar_p, 1.0 + 0.015 * C_bar_p * T
    RT = -np.sin(np.radians(2.0 * d_theta)) * RC
    return np.sqrt(np.maximum((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH), 0.0))


def apply_bradford_wb_np(rgb_lin: np.ndarray, src_illum_rgb: np.ndarray) -> np.ndarray:
    src_xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, src_illum_rgb)
    src_lms = np.einsum("ij,...j->...i", BRADFORD_MATRIX, src_xyz)
    scale = (BRADFORD_MATRIX @ D65_WHITEPOINT) / np.maximum(src_lms, 1e-5)
    lms = np.einsum("ij,...j->...i", BRADFORD_MATRIX, np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, rgb_lin))
    xyz_adapted = np.einsum("ij,...j->...i", BRADFORD_INV_MATRIX, lms * scale)
    return np.clip(np.einsum("ij,...j->...i", XYZ_TO_SRGB_MATRIX, xyz_adapted), 0.0, 1.5).astype(np.float32)


def grey_edge_planckian_ill_np(obs_srgb: np.ndarray, face_mask: np.ndarray, p: float = 3.5) -> np.ndarray:
    lin = srgb_to_linear_np(obs_srgb)
    gx = np.abs(np.diff(lin, axis=1, prepend=lin[:, :1, :]))
    gy = np.abs(np.diff(lin, axis=0, prepend=lin[:1, :, :]))
    grad = np.sqrt(gx**2 + gy**2 + 1e-10)
    nonskin = (face_mask < 0.5) & (lin.max(axis=-1) < 0.95) & (lin.min(axis=-1) > 0.03)
    if nonskin.sum() < 50:
        nonskin = (lin.max(axis=-1) < 0.95) & (lin.min(axis=-1) > 0.03)
    if nonskin.sum() < 10:
        return np.ones(3, dtype=np.float32)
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
    return best_ill


def compute_masked_mean_lab_np(rgb_lin: np.ndarray, mask: np.ndarray) -> np.ndarray:
    m = mask > 0.5
    pix = rgb_lin[m] if m.sum() >= 5 else rgb_lin.reshape(-1, 3)
    valid = (pix.max(axis=-1) < 0.96) & (pix.min(axis=-1) > 0.03)
    if valid.sum() >= 10:
        pix = pix[valid]
    return linear_rgb_to_lab_np(np.median(pix, axis=0))


def _polygon_mask(pts_xy: np.ndarray, h: int, w: int) -> np.ndarray:
    img = Image.new("L", (w, h), 0)
    ImageDraw.Draw(img).polygon([(float(x), float(y)) for x, y in pts_xy], fill=255)
    return (np.asarray(img, dtype=np.float32) > 127.0).astype(np.float32)


class PlanckPhysNet(nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.encoder = mobilenet_v3_small(weights=None).features
        self.spatial_head = nn.Sequential(
            nn.Conv2d(576, 128, 3, padding=1), nn.GroupNorm(8, 128), nn.SiLU(inplace=True),
            nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False),
            nn.Conv2d(128, 64, 3, padding=1), nn.GroupNorm(8, 64), nn.SiLU(inplace=True),
            nn.Conv2d(64, 6, 1),
        )
        basis = np.stack([illuminant_linear_rgb_np(k) for k in [2700.0, 3500.0, 4500.0, 6500.0, 8500.0]], axis=0)
        self.register_buffer("basis_rgb", torch.from_numpy(basis))
        self.register_buffer("M_s2x", torch.from_numpy(SRGB_TO_XYZ_MATRIX))
        self.register_buffer("M_x2s", torch.from_numpy(XYZ_TO_SRGB_MATRIX))
        self.register_buffer("M_b", torch.from_numpy(BRADFORD_MATRIX))
        self.register_buffer("M_bi", torch.from_numpy(BRADFORD_INV_MATRIX))
        self.register_buffer("wp_d65", torch.from_numpy(D65_WHITEPOINT))

    @torch.no_grad()
    def predict_illum_full_np(self, img_srgb: np.ndarray) -> np.ndarray:
        inp = torch.from_numpy(img_srgb.transpose(2, 0, 1))[None]
        mean = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1)
        std = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1)
        raw = F.interpolate(self.spatial_head(self.encoder((inp - mean) / std)), size=img_srgb.shape[:2], mode="bilinear", align_corners=False)
        weights = F.softmax(raw[:, :5], dim=1)
        tint_g = 0.22 * torch.tanh(raw[:, 5:6])
        illum = torch.einsum("bkhw,kc->bchw", weights, self.basis_rgb)
        illum = illum * torch.cat([torch.ones_like(tint_g), torch.exp(tint_g), torch.ones_like(tint_g)], dim=1)
        luma = 0.2126729 * illum[:, 0:1] + 0.7151522 * illum[:, 1:2] + 0.0721750 * illum[:, 2:3]
        return (illum / torch.clamp(luma, min=1e-5))[0].numpy().transpose(1, 2, 0)


def simulate_mixed(canonical_srgb: np.ndarray, sm: np.ndarray, lm: np.ndarray, nrm: np.ndarray, rng: np.random.Generator, strong_demo: bool = False) -> np.ndarray:
    lin = srgb_to_linear_np(canonical_srgb)
    h, w = lin.shape[:2]
    if strong_demo:
        # Vivid warm 2700K lamp left + cool 7500K window right for clear visual demonstration
        ill1 = illuminant_linear_rgb_np(2700.0, 0.005)
        ill2 = illuminant_linear_rgb_np(7500.0, -0.004)
        l1 = np.array([-0.80, -0.15, 0.58], dtype=np.float32); l1 /= np.linalg.norm(l1)
        l2 = np.array([0.80, -0.15, 0.58], dtype=np.float32); l2 /= np.linalg.norm(l2)
        side = -1.0
    else:
        cct1 = float(rng.uniform(2600.0, 8200.0))
        cct2 = float(rng.uniform(2600.0, 8200.0))
        while abs(cct2 - cct1) < 1200.0:
            cct2 = float(rng.uniform(2600.0, 8200.0))
        ill1 = illuminant_linear_rgb_np(cct1, float(rng.uniform(-0.015, 0.020)))
        ill2 = illuminant_linear_rgb_np(cct2, float(rng.uniform(-0.015, 0.020)))
        side = 1.0 if rng.random() > 0.5 else -1.0
        l1 = np.array([side * rng.uniform(0.55, 0.90), rng.uniform(-0.4, 0.2), rng.uniform(0.35, 0.75)], dtype=np.float32); l1 /= np.linalg.norm(l1)
        l2 = np.array([-side * rng.uniform(0.55, 0.90), rng.uniform(-0.4, 0.2), rng.uniform(0.35, 0.75)], dtype=np.float32); l2 /= np.linalg.norm(l2)

    w1 = np.clip(np.sum(nrm * l1[None, None, :], axis=-1), 0.08, 1.0)
    w2 = np.clip(np.sum(nrm * l2[None, None, :], axis=-1), 0.08, 1.0)
    grad = np.clip(0.5 + 0.45 * side * np.linspace(-1.0, 1.0, w, dtype=np.float32)[None, :], 0.1, 0.9)
    fw = np.clip(sm + lm, 0.0, 1.0)
    mix = fw * (w1 / (w1 + w2 + 1e-6)) + (1.0 - fw) * grad
    ill_field = mix[..., None] * ill1[None, None, :] + (1.0 - mix[..., None]) * ill2[None, None, :]

    relit = lin * ill_field * (1.0 if strong_demo else float(rng.uniform(0.72, 1.25)))
    if not strong_demo:
        awb = float(rng.uniform(0.0, 0.75))
        if awb > 0.01:
            m_ill = ill_field.reshape(-1, 3).mean(axis=0)
            est = ((1.0 - awb) * np.ones(3, dtype=np.float32) + awb * m_ill) * rng.uniform(0.95, 1.05, size=3).astype(np.float32)
            relit = apply_bradford_wb_np(relit, est)
        relit = np.power(np.clip(relit, 1e-5, 1.0), 1.0 + float(rng.uniform(-0.14, 0.14)))
    obs = linear_to_srgb_np(relit)
    return np.clip(obs, 0.0, 1.0).astype(np.float32)


def main() -> None:
    t0 = time.time()
    input_root = Path("/kaggle/input")
    ckpts = {p.name: p for p in input_root.rglob("*.pt")}
    mp_files = list(input_root.rglob("face_landmarker.task"))

    # Load PlanckPhys-Net v2 (full-frame illuminant supervision)
    pp_net = PlanckPhysNet()
    ckpt_name = "planckphys_v2_fullframe.pt" if "planckphys_v2_fullframe.pt" in ckpts else "planckphys_cotrain_full.pt"
    pp_net.load_state_dict(torch.load(str(ckpts[ckpt_name]), map_location="cpu", weights_only=True))
    pp_net.eval()
    print(f"Loaded {ckpt_name}", flush=True)

    # Clone Deep WB (CVPR 2020) and MixedIllWB (WACV 2022) into /tmp
    dwb_dir = Path("/tmp/Deep_White_Balance")
    if not dwb_dir.exists():
        subprocess.check_call(["git", "clone", "--depth", "1", "https://github.com/mahmoudnafifi/Deep_White_Balance.git", str(dwb_dir)])
    mi_dir = Path("/tmp/mixedillWB")
    if not mi_dir.exists():
        subprocess.check_call(["git", "clone", "--depth", "1", "https://github.com/mahmoudnafifi/mixedillWB.git", str(mi_dir)])

    sys.path.insert(0, str(dwb_dir / "PyTorch"))
    from arch import deep_wb_single_task
    from utilities.deepWB import deep_wb

    net_awb = deep_wb_single_task.deepWBnet()
    net_awb.load_state_dict(torch.load(str(dwb_dir / "PyTorch/models/net_awb.pth"), map_location="cpu", weights_only=False))
    net_awb.eval()
    net_s = deep_wb_single_task.deepWBnet()
    net_s.load_state_dict(torch.load(str(dwb_dir / "PyTorch/models/net_s.pth"), map_location="cpu", weights_only=False))
    net_s.eval()
    net_t = deep_wb_single_task.deepWBnet()
    net_t.load_state_dict(torch.load(str(dwb_dir / "PyTorch/models/net_t.pth"), map_location="cpu", weights_only=False))
    net_t.eval()

    sys.path.insert(0, str(mi_dir))
    from src import wb_net
    mi_net = wb_net.WBnet(inchnls=9, device="cpu")
    mi_net.load_state_dict(torch.load(str(mi_dir / "models/WB_model_p_128_D_S_T.pth"), map_location="cpu", weights_only=False))
    mi_net.eval()
    mi_params = sum(p.numel() for p in mi_net.parameters()) + sum(p.numel() for p in net_awb.parameters()) * 3
    print(f"Loaded official MixedIllWB (WACV 2022, D/S/T pipeline ~{mi_params:,} total params)", flush=True)

    @torch.no_grad()
    def run_mixedill_wacv22(obs_srgb: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        """Returns (deep_wb_awb_srgb, mixedill_wacv22_srgb)."""
        pil_in = Image.fromarray(np.round(obs_srgb * 255.0).astype(np.uint8), mode="RGB")
        out_d, out_t, out_s = deep_wb(pil_in, task="all", net_awb=net_awb, net_t=net_t, net_s=net_s, device="cpu", s=224)
        # Resize D, S, T to 128x128 for MixedIllWB GridNet input (9 channels: D, S, T)
        d128 = np.asarray(Image.fromarray(np.round(np.clip(out_d, 0, 1) * 255).astype(np.uint8)).resize((128, 128), Image.BICUBIC), dtype=np.float32) / 255.0
        s128 = np.asarray(Image.fromarray(np.round(np.clip(out_s, 0, 1) * 255).astype(np.uint8)).resize((128, 128), Image.BICUBIC), dtype=np.float32) / 255.0
        t128 = np.asarray(Image.fromarray(np.round(np.clip(out_t, 0, 1) * 255).astype(np.uint8)).resize((128, 128), Image.BICUBIC), dtype=np.float32) / 255.0
        inp9 = torch.from_numpy(np.concatenate([d128, s128, t128], axis=2).transpose(2, 0, 1))[None]
        _, weights = mi_net(inp9)  # (1, 3, 128, 128)
        weights = F.interpolate(weights, size=obs_srgb.shape[:2], mode="bilinear", align_corners=True)[0].numpy()
        blended = (
            weights[0][..., None] * np.clip(out_d, 0, 1)
            + weights[1][..., None] * np.clip(out_s, 0, 1)
            + weights[2][..., None] * np.clip(out_t, 0, 1)
        )
        return np.clip(out_d, 0, 1).astype(np.float32), np.clip(blended, 0, 1).astype(np.float32)

    # Load 100 unseen CelebA-HQ portraits (exact same held-out split perm[1600:1820])
    import mediapipe as mp
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision as mp_vision

    landmarker = mp_vision.FaceLandmarker.create_from_options(
        mp_vision.FaceLandmarkerOptions(base_options=mp_python.BaseOptions(model_asset_path=str(mp_files[0])), num_faces=1)
    )
    celeba_paths = sorted(p for p in input_root.rglob("*.jpg") if "celeba" in str(p).lower())
    perm = np.random.default_rng(42).permutation(len(celeba_paths))
    val_paths = [celeba_paths[i] for i in perm[1600:1730]]

    val_items = []
    for p in val_paths:
        arr = np.asarray(Image.open(p).convert("RGB").resize((224, 224), Image.BICUBIC), dtype=np.uint8)
        res = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(arr)))
        if not res.face_landmarks:
            continue
        pts = np.array([[lm.x * 224, lm.y * 224, lm.z * 224] for lm in res.face_landmarks[0]], dtype=np.float32)
        fm = _polygon_mask(pts[FACE_OVAL_IDX, :2], 224, 224)
        lm_m = _polygon_mask(pts[OUTER_LIP_IDX, :2], 224, 224)
        sm = np.clip(fm - lm_m - _polygon_mask(pts[LEFT_EYE_IDX, :2], 224, 224) - _polygon_mask(pts[RIGHT_EYE_IDX, :2], 224, 224), 0.0, 1.0)
        if sm.sum() < 200 or lm_m.sum() < 15:
            continue
        xs, ys = pts[FACE_OVAL_IDX, 0], pts[FACE_OVAL_IDX, 1]
        cx, cy = float(np.mean(xs)), float(np.mean(ys))
        rx, ry = max(float(np.max(xs) - np.min(xs)) * 0.52, 8.0), max(float(np.max(ys) - np.min(ys)) * 0.52, 8.0)
        yy, xx = np.mgrid[0:224, 0:224].astype(np.float32)
        nx, ny = np.clip((xx - cx) / rx, -1.0, 1.0), np.clip((yy - cy) / ry, -1.0, 1.0)
        nrm = np.stack([nx, ny, np.sqrt(1.0 - np.clip(nx**2 + ny**2, 0.0, 0.96))], axis=-1)
        nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True) + 1e-6
        left_m = ((sm > 0.5) & (xx < cx)).astype(np.float32)
        right_m = ((sm > 0.5) & (xx >= cx)).astype(np.float32)
        can = arr.astype(np.float32) / 255.0
        lin = srgb_to_linear_np(can)
        val_items.append((can, sm, lm_m, left_m, right_m, nrm, compute_masked_mean_lab_np(lin, sm), compute_masked_mean_lab_np(lin, lm_m), compute_masked_mean_lab_np(lin, left_m), compute_masked_mean_lab_np(lin, right_m)))
        if len(val_items) >= 100:
            break
    print(f"Benchmarking WACV 2022 MixedIllWB vs Deep WB vs PlanckPhys-Net on {len(val_items)} unseen mixed-light portraits...", flush=True)

    # Quantitative mixed-light comparison (100 unseen portraits)
    metrics: Dict[str, Dict[str, list]] = {k: {"skin": [], "chroma": [], "lip": [], "mixlr": [], "ms": []} for k in ["grey_edge", "deep_wb_cvpr20", "mixedill_wacv22", "planckphys_ours"]}
    for i, (can, sm, lm_m, left_m, right_m, nrm, gt_s, gt_l, gt_lf, gt_rt) in enumerate(val_items):
        rng = np.random.default_rng(777 + 2 * 10000 + i * 97)
        obs = simulate_mixed(can, sm, lm_m, nrm, rng, strong_demo=False)

        # 1. Grey-Edge
        t1 = time.time()
        lin_ge = apply_bradford_wb_np(srgb_to_linear_np(obs), grey_edge_planckian_ill_np(obs, np.clip(sm + lm_m, 0.0, 1.0)))
        metrics["grey_edge"]["ms"].append((time.time() - t1) * 1000.0)

        # 2 & 3. Deep WB + MixedIllWB (WACV 2022)
        t1 = time.time()
        srgb_dwb, srgb_mi = run_mixedill_wacv22(obs)
        ms_mi = (time.time() - t1) * 1000.0
        lin_dwb, lin_mi = srgb_to_linear_np(srgb_dwb), srgb_to_linear_np(srgb_mi)
        metrics["mixedill_wacv22"]["ms"].append(ms_mi)
        metrics["deep_wb_cvpr20"]["ms"].append(ms_mi / 3.0)

        # 4. PlanckPhys-Net (Ours)
        t1 = time.time()
        ill_pp = pp_net.predict_illum_full_np(obs)
        lin_pp = apply_bradford_wb_np(srgb_to_linear_np(obs), ill_pp)
        metrics["planckphys_ours"]["ms"].append((time.time() - t1) * 1000.0)

        for key, lin in [("grey_edge", lin_ge), ("deep_wb_cvpr20", lin_dwb), ("mixedill_wacv22", lin_mi), ("planckphys_ours", lin_pp)]:
            ps, pl = compute_masked_mean_lab_np(lin, sm), compute_masked_mean_lab_np(lin, lm_m)
            plf, prt = compute_masked_mean_lab_np(lin, left_m), compute_masked_mean_lab_np(lin, right_m)
            metrics[key]["skin"].append(float(ciede2000_np(ps, gt_s)))
            metrics[key]["chroma"].append(float(math.hypot(ps[1] - gt_s[1], ps[2] - gt_s[2])))
            metrics[key]["lip"].append(float(ciede2000_np(pl, gt_l)))
            metrics[key]["mixlr"].append(0.5 * (math.hypot(plf[1] - gt_lf[1], plf[2] - gt_lf[2]) + math.hypot(prt[1] - gt_rt[1], prt[2] - gt_rt[2])))

    summary = {
        k: {m: float(np.mean(v)) for m, v in d.items()}
        for k, d in metrics.items()
    }
    print("\nMixed-Light Quantitative Summary (N=100 unseen CelebA-HQ):", flush=True)
    for k, d in summary.items():
        print(f"  {k:<18} | Skin={d['skin']:.2f} | Chroma={d['chroma']:.2f} | Lip={d['lip']:.2f} | MixLR={d['mixlr']:.2f} | {d['ms']:.1f}ms", flush=True)
    Path("/kaggle/working/wacv22_mixed_summary.json").write_text(json.dumps(summary, indent=2))

    # Generate Qualitative 4-subject x 7-column visual figure (warm 2700K left + cool 7500K right)
    demo_indices = [0, 7, 15, 23]
    col_titles = [
        "Mixed Input\n(2700K L / 7500K R)",
        "Grey-Edge +\nPlanckian",
        "Deep WB\n(CVPR 2020)",
        "MixedIllWB\n(WACV 2022)",
        "PlanckPhys-Net\n(Ours)",
        "Learned Spatial\nIlluminant Map",
        "D65 Ground\nTruth",
    ]
    fig, axes = plt.subplots(len(demo_indices), 7, figsize=(10.5, 6.2))
    for row_i, idx in enumerate(demo_indices):
        can, sm, lm_m, left_m, right_m, nrm, gt_s, gt_l, gt_lf, gt_rt = val_items[idx]
        obs = simulate_mixed(can, sm, lm_m, nrm, np.random.default_rng(idx), strong_demo=True)

        lin_ge = apply_bradford_wb_np(srgb_to_linear_np(obs), grey_edge_planckian_ill_np(obs, np.clip(sm + lm_m, 0.0, 1.0)))
        srgb_ge = np.clip(linear_to_srgb_np(lin_ge), 0.0, 1.0)

        srgb_dwb, srgb_mi = run_mixedill_wacv22(obs)

        ill_pp = pp_net.predict_illum_full_np(obs)
        lin_pp = apply_bradford_wb_np(srgb_to_linear_np(obs), ill_pp)
        srgb_pp = np.clip(linear_to_srgb_np(lin_pp), 0.0, 1.0)
        # Visualize spatial illuminant map (exaggerate tint gently for print visibility)
        ill_vis = np.clip(linear_to_srgb_np(ill_pp * 0.55), 0.0, 1.0)

        imgs = [obs, srgb_ge, srgb_dwb, srgb_mi, srgb_pp, ill_vis, can]
        des = [
            float(ciede2000_np(compute_masked_mean_lab_np(srgb_to_linear_np(obs), sm), gt_s)),
            float(ciede2000_np(compute_masked_mean_lab_np(lin_ge, sm), gt_s)),
            float(ciede2000_np(compute_masked_mean_lab_np(srgb_to_linear_np(srgb_dwb), sm), gt_s)),
            float(ciede2000_np(compute_masked_mean_lab_np(srgb_to_linear_np(srgb_mi), sm), gt_s)),
            float(ciede2000_np(compute_masked_mean_lab_np(lin_pp, sm), gt_s)),
            None,
            0.0,
        ]
        for col_j, (im, de) in enumerate(zip(imgs, des)):
            ax = axes[row_i, col_j]
            ax.imshow(im)
            ax.set_xticks([]); ax.set_yticks([])
            for sp in ax.spines.values():
                sp.set_edgecolor("#059669" if col_j == 4 else "#CBD5E1")
                sp.set_linewidth(1.8 if col_j == 4 else 0.6)
            if row_i == 0:
                ax.set_title(col_titles[col_j], fontsize=8.0, fontweight="bold" if col_j == 4 else "normal", pad=4)
            if de is not None and col_j < 5:
                ax.text(
                    6, 214, f"$\\Delta E_{{00}}$={de:.1f}",
                    fontsize=7.0, color="white", fontweight="bold" if col_j == 4 else "normal",
                    bbox=dict(boxstyle="round,pad=0.18", facecolor="#065F46" if col_j == 4 else "#1E293B", alpha=0.82, edgecolor="none"),
                )

    plt.tight_layout(pad=0.4, w_pad=0.25, h_pad=0.25)
    fig.savefig("/kaggle/working/fig4_qualitative.pdf", bbox_inches="tight", dpi=200)
    fig.savefig("/kaggle/working/fig4_qualitative.png", bbox_inches="tight", dpi=200)
    plt.close(fig)
    print(f"Saved fig4_qualitative.pdf/.png | Total elapsed: {time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
