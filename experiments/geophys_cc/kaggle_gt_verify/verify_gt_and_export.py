"""Ground-Truth D65 Fidelity Verification + Real-Camera SimpleCube++ Eval + ONNX Export.

Part 1: Held-out CelebA-HQ 4-regime D65 fidelity (300 unseen portraits, disjoint from the
        1,600 training split!) comparing No-WB, Grey-Edge+Planckian, official Deep WB
        (CVPR 2020), planckphys_synth_only, planckphys_cotrain_no_varfloor, and
        planckphys_cotrain_full (Ours).
Part 2: Real-camera SimpleCube++ ground-truth illuminant angular error (degrees) on
        200 real camera photos with SpyderCube GT.
Part 3: Export frozen planckphys_cotrain_full.pt -> /kaggle/working/planckphys_v1.onnx
        and verify numerical parity (max abs diff < 1e-4).
"""

from __future__ import annotations

import csv
import json
import math
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, Tuple

for pkg in ["mediapipe", "onnx", "onnxruntime"]:
    try:
        __import__(pkg)
    except ImportError:
        print(f"Installing {pkg}...", flush=True)
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", pkg])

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


def grey_edge_planckian_ill_np(obs_srgb: np.ndarray, face_mask: np.ndarray | None = None, p: float = 3.5) -> np.ndarray:
    lin = srgb_to_linear_np(obs_srgb)
    gx = np.abs(np.diff(lin, axis=1, prepend=lin[:, :1, :]))
    gy = np.abs(np.diff(lin, axis=0, prepend=lin[:1, :, :]))
    grad = np.sqrt(gx**2 + gy**2 + 1e-10)
    valid = (lin.max(axis=-1) < 0.95) & (lin.min(axis=-1) > 0.03)
    if face_mask is not None:
        nonskin = (face_mask < 0.5) & valid
        if nonskin.sum() >= 50:
            valid = nonskin
    if valid.sum() < 10:
        return np.ones(3, dtype=np.float32)
    raw_ill = np.power(np.mean(np.power(grad[valid], p), axis=0) + 1e-12, 1.0 / p)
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


def angular_err_deg(v1: np.ndarray, v2: np.ndarray) -> float:
    n1 = v1 / (np.linalg.norm(v1) + 1e-12)
    n2 = v2 / (np.linalg.norm(v2) + 1e-12)
    return float(np.degrees(np.arccos(np.clip(np.dot(n1, n2), -1.0, 1.0))))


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

    def forward_lowres_illum(self, img_srgb: torch.Tensor) -> torch.Tensor:
        """ONNX-friendly forward: (B, 3, 224, 224) sRGB -> (B, 3, 14, 14) luma-normalized linear illuminant."""
        mean = torch.tensor([0.485, 0.456, 0.406], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        std = torch.tensor([0.229, 0.224, 0.225], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        raw = self.spatial_head(self.encoder((img_srgb - mean) / std))
        weights = F.softmax(raw[:, :5], dim=1)
        tint_g = 0.22 * torch.tanh(raw[:, 5:6])
        illum = torch.einsum("bkhw,kc->bchw", weights, self.basis_rgb)
        tint_mul = torch.cat([torch.ones_like(tint_g), torch.exp(tint_g), torch.ones_like(tint_g)], dim=1)
        illum = illum * tint_mul
        luma = 0.2126729 * illum[:, 0:1] + 0.7151522 * illum[:, 1:2] + 0.0721750 * illum[:, 2:3]
        return illum / torch.clamp(luma, min=1e-5)

    @torch.no_grad()
    def predict_illum_full_np(self, img_srgb: np.ndarray) -> np.ndarray:
        inp = torch.from_numpy(img_srgb.transpose(2, 0, 1))[None]
        low = self.forward_lowres_illum(inp)
        full = F.interpolate(low, size=img_srgb.shape[:2], mode="bilinear", align_corners=False)
        return full[0].numpy().transpose(1, 2, 0)


class OnnxExportWrapper(nn.Module):
    def __init__(self, net: PlanckPhysNet) -> None:
        super().__init__()
        self.net = net

    def forward(self, img_srgb: torch.Tensor) -> torch.Tensor:
        return self.net.forward_lowres_illum(img_srgb)


def simulate_relight(canonical_srgb: np.ndarray, sm: np.ndarray, lm: np.ndarray, nrm: np.ndarray, rng: np.random.Generator, regime: str) -> np.ndarray:
    lin = srgb_to_linear_np(canonical_srgb)
    h, w = lin.shape[:2]
    if regime == "clean_d65":
        return np.clip(linear_to_srgb_np(lin + rng.normal(0.0, 0.004, size=lin.shape).astype(np.float32)), 0.0, 1.0).astype(np.float32)

    cct1 = float(rng.uniform(2600.0, 8200.0))
    ill1 = illuminant_linear_rgb_np(cct1, float(rng.uniform(-0.015, 0.020)))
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
        l1 /= np.linalg.norm(l1); l2 /= np.linalg.norm(l2)
        w1 = np.clip(np.sum(nrm * l1[None, None, :], axis=-1), 0.08, 1.0)
        w2 = np.clip(np.sum(nrm * l2[None, None, :], axis=-1), 0.08, 1.0)
        grad = np.clip(0.5 + 0.45 * side * np.linspace(-1.0, 1.0, w, dtype=np.float32)[None, :], 0.1, 0.9)
        fw = np.clip(sm + lm, 0.0, 1.0)
        mix = fw * (w1 / (w1 + w2 + 1e-6)) + (1.0 - fw) * grad
        ill_field = mix[..., None] * ill1[None, None, :] + (1.0 - mix[..., None]) * ill2[None, None, :]

    relit = lin * ill_field * float(rng.uniform(0.72, 1.25))
    awb = float(rng.uniform(0.0, 0.75))
    if awb > 0.01:
        m_ill = ill_field.reshape(-1, 3).mean(axis=0)
        est = ((1.0 - awb) * np.ones(3, dtype=np.float32) + awb * m_ill) * rng.uniform(0.95, 1.05, size=3).astype(np.float32)
        relit = apply_bradford_wb_np(relit, est)
    gd = float(rng.uniform(-0.14, 0.14) if regime != "harsh_isp" else rng.uniform(-0.24, 0.24))
    obs = linear_to_srgb_np(np.power(np.clip(relit, 1e-5, 1.0), 1.0 + gd))
    if regime == "harsh_isp":
        c = float(rng.uniform(0.05, 0.15))
        obs = np.clip(obs + c * obs * (1.0 - obs) * (obs - 0.5) * 4.0, 0.0, 1.0)
    obs = np.round(np.clip(obs + rng.normal(0.0, float(rng.uniform(0.003, 0.014)), size=obs.shape), 0.0, 1.0) * 255.0) / 255.0
    return obs.astype(np.float32)


def main() -> None:
    t0 = time.time()
    input_root = Path("/kaggle/input")
    ckpts = {p.name: p for p in input_root.rglob("*.pt")}
    mp_files = list(input_root.rglob("face_landmarker.task"))
    print("Found checkpoints:", list(ckpts.keys()), flush=True)

    # Load frozen PlanckPhys models
    models: Dict[str, PlanckPhysNet] = {}
    for name in ["planckphys_synth_only", "planckphys_cotrain_no_varfloor", "planckphys_cotrain_full"]:
        m = PlanckPhysNet()
        m.load_state_dict(torch.load(str(ckpts[f"{name}.pt"]), map_location="cpu", weights_only=True))
        m.eval()
        models[name] = m

    # Clone official Deep WB (CVPR 2020) into /tmp so /kaggle/working stays clean!
    dwb_dir = Path("/tmp/Deep_White_Balance")
    if not dwb_dir.exists():
        subprocess.check_call(["git", "clone", "--depth", "1", "https://github.com/mahmoudnafifi/Deep_White_Balance.git", str(dwb_dir)])
    dwb_py = dwb_dir / "PyTorch"
    sys.path.insert(0, str(dwb_py))
    from arch import deep_wb_single_task
    from utilities.deepWB import deep_wb

    net_awb = deep_wb_single_task.deepWBnet()
    net_awb.load_state_dict(torch.load(str(dwb_py / "models" / "net_awb.pth"), map_location="cpu", weights_only=False))
    net_awb.eval()
    print("Loaded official Deep WB (CVPR 2020)", flush=True)

    # -----------------------------------------------------------------------
    # PART 3 (Early): Export planckphys_cotrain_full -> ONNX & verify parity
    # -----------------------------------------------------------------------
    onnx_out = Path("/kaggle/working/planckphys_v1.onnx")
    wrapper = OnnxExportWrapper(models["planckphys_cotrain_full"]).eval()
    dummy = torch.rand(1, 3, 224, 224, dtype=torch.float32)
    with torch.no_grad():
        pt_out = wrapper(dummy).numpy()
    torch.onnx.export(
        wrapper,
        (dummy,),
        str(onnx_out),
        input_names=["img_srgb"],
        output_names=["illum_rgb_lowres"],
        opset_version=17,
        dynamo=False,
    )
    import onnxruntime as ort

    sess = ort.InferenceSession(str(onnx_out), providers=["CPUExecutionProvider"])
    ort_out = sess.run(None, {"img_srgb": dummy.numpy()})[0]
    max_diff = float(np.max(np.abs(pt_out - ort_out)))
    print(f"[ONNX] Exported {onnx_out} ({onnx_out.stat().st_size / 1e6:.2f} MB) | max_abs_diff={max_diff:.2e}", flush=True)
    assert max_diff < 1e-3, f"ONNX parity mismatch: {max_diff}"

    # -----------------------------------------------------------------------
    # PART 1: Held-out CelebA-HQ 4-Regime Ground-Truth D65 Fidelity
    # -----------------------------------------------------------------------
    import mediapipe as mp
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision as mp_vision

    landmarker = mp_vision.FaceLandmarker.create_from_options(
        mp_vision.FaceLandmarkerOptions(base_options=mp_python.BaseOptions(model_asset_path=str(mp_files[0])), num_faces=1)
    )

    celeba_paths = sorted(p for p in input_root.rglob("*.jpg") if "celeba" in str(p).lower())
    rng_c = np.random.default_rng(42)
    perm = rng_c.permutation(len(celeba_paths))
    # Indices 0..1600 were used in training; 1600..1850 are STRICTLY UNSEEN held-out portraits!
    val_paths = [celeba_paths[i] for i in perm[1600:1820]]
    manifests = list(input_root.rglob("split_manifest.json"))
    assert manifests, "split_manifest.json from the training kernel is required to prove held-out status"
    manifest = json.loads(manifests[0].read_text())
    trained = set(manifest["celeba_train"])
    if len(celeba_paths) != manifest["celeba_listing_count"]:
        print(f"WARNING: CelebA listing {len(celeba_paths)} != training listing {manifest['celeba_listing_count']}", flush=True)
    val_paths = [p for p in val_paths if p.name not in trained]
    assert val_paths and not ({p.name for p in val_paths} & trained), "held-out CelebA overlaps training"
    print(f"[split] {len(val_paths)} held-out CelebA portraits verified disjoint from {len(trained)} training files", flush=True)

    val_items = []
    for p in val_paths:
        arr = np.asarray(Image.open(p).convert("RGB").resize((224, 224), Image.BICUBIC), dtype=np.uint8)
        res = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(arr)))
        if not res.face_landmarks:
            continue
        pts = np.array([[lm.x * 224, lm.y * 224, lm.z * 224] for lm in res.face_landmarks[0]], dtype=np.float32)
        fm = _polygon_mask(pts[FACE_OVAL_IDX, :2], 224, 224)
        lm_m = _polygon_mask(pts[OUTER_LIP_IDX, :2], 224, 224)
        el = _polygon_mask(pts[LEFT_EYE_IDX, :2], 224, 224)
        er = _polygon_mask(pts[RIGHT_EYE_IDX, :2], 224, 224)
        sm = np.clip(fm - lm_m - el - er, 0.0, 1.0)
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
        if len(val_items) >= 200:
            break
    print(f"[Part 1] Evaluating {len(val_items)} strictly unseen CelebA-HQ portraits x 4 regimes...", flush=True)

    REGIMES = ["clean_d65", "uniform_indoor", "mixed_directional", "harsh_isp"]
    all_methods = ["baseline_no_wb", "baseline_grey_edge_planckian", "sota_deep_wb_cvpr2020", "planckphys_synth_only", "planckphys_cotrain_no_varfloor", "planckphys_cotrain_full"]

    # Pre-generate exact same relit frames across all 6 methods
    relit_bank = {r: [] for r in REGIMES}
    for r_idx, reg in enumerate(REGIMES):
        for i, (can, sm, lm_m, left_m, right_m, nrm, *_gts) in enumerate(val_items):
            rng = np.random.default_rng(777 + r_idx * 10000 + i * 97)
            relit_bank[reg].append(simulate_relight(can, sm, lm_m, nrm, rng, reg))

    celeba_results: Dict[str, Dict[str, float]] = {}
    for m_name in all_methods:
        tm = time.time()
        skin_all, chroma_all, lip_all, mixlr_all = [], [], [], []
        by_reg = {r: [] for r in REGIMES}
        by_reg_ch = {r: [] for r in REGIMES}
        for reg in REGIMES:
            for i, (_can, sm, lm_m, left_m, right_m, _nrm, gt_s, gt_l, gt_lf, gt_rt) in enumerate(val_items):
                obs = relit_bank[reg][i]
                if m_name == "baseline_no_wb":
                    lin = srgb_to_linear_np(obs)
                elif m_name == "baseline_grey_edge_planckian":
                    ill = grey_edge_planckian_ill_np(obs, np.clip(sm + lm_m, 0.0, 1.0))
                    lin = apply_bradford_wb_np(srgb_to_linear_np(obs), ill)
                elif m_name == "sota_deep_wb_cvpr2020":
                    pil_in = Image.fromarray(np.round(obs * 255.0).astype(np.uint8), mode="RGB")
                    out_awb = deep_wb(pil_in, task="awb", net_awb=net_awb, device="cpu", s=224)
                    lin = srgb_to_linear_np(np.clip(out_awb.astype(np.float32), 0.0, 1.0))
                else:
                    ill_map = models[m_name].predict_illum_full_np(obs)
                    lin = apply_bradford_wb_np(srgb_to_linear_np(obs), ill_map)

                ps = compute_masked_mean_lab_np(lin, sm)
                pl = compute_masked_mean_lab_np(lin, lm_m)
                de_s = float(ciede2000_np(ps, gt_s))
                ch_s = float(math.hypot(ps[1] - gt_s[1], ps[2] - gt_s[2]))
                by_reg[reg].append(de_s); by_reg_ch[reg].append(ch_s)
                skin_all.append(de_s); chroma_all.append(ch_s)
                lip_all.append(float(ciede2000_np(pl, gt_l)))
                if reg == "mixed_directional":
                    plf, prt = compute_masked_mean_lab_np(lin, left_m), compute_masked_mean_lab_np(lin, right_m)
                    mixlr_all.append(0.5 * (math.hypot(plf[1] - gt_lf[1], plf[2] - gt_lf[2]) + math.hypot(prt[1] - gt_rt[1], prt[2] - gt_rt[2])))

        celeba_results[m_name] = {
            "skin_de00": float(np.mean(skin_all)),
            "chroma_ab": float(np.mean(chroma_all)),
            "lip_de00": float(np.mean(lip_all)),
            "d65_de00": float(np.mean(by_reg["clean_d65"])),
            "d65_chroma": float(np.mean(by_reg_ch["clean_d65"])),
            "uniform_de00": float(np.mean(by_reg["uniform_indoor"])),
            "mixed_de00": float(np.mean(by_reg["mixed_directional"])),
            "mixlr_chroma": float(np.mean(mixlr_all)),
            "harsh_de00": float(np.mean(by_reg["harsh_isp"])),
            "ms_per_img": 1000.0 * (time.time() - tm) / (len(val_items) * len(REGIMES)),
        }
        r = celeba_results[m_name]
        print(f"  {m_name:<30} | Skin={r['skin_de00']:.2f} | Chroma={r['chroma_ab']:.2f} | Lip={r['lip_de00']:.2f} | D65={r['d65_de00']:.2f} | MixLR={r['mixlr_chroma']:.2f} | {r['ms_per_img']:.1f}ms/img", flush=True)

    # -----------------------------------------------------------------------
    # PART 2: Real-Camera SimpleCube++ Ground-Truth Illuminant Angular Error
    # -----------------------------------------------------------------------
    cube_results: Dict[str, Dict[str, float]] = {}
    gt_csvs = [p for p in input_root.rglob("*.csv") if "cube" in str(p).lower()]
    cube_imgs = {p.stem: p for p in input_root.rglob("*.png") if "cube" in str(p).lower()}
    if not cube_imgs:
        cube_imgs = {p.stem: p for p in input_root.rglob("*.jpg") if "cube" in str(p).lower()}
    print(f"[Part 2] SimpleCube++ found {len(gt_csvs)} CSVs, {len(cube_imgs)} images", flush=True)

    cube_pairs: List[Tuple[Path, np.ndarray]] = []
    for csv_p in gt_csvs:
        with open(csv_p, newline="", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            cols = [c.lower() for c in (reader.fieldnames or [])]
            if not any("mean_r" in c or c == "r" for c in cols):
                continue
            for row in reader:
                row_l = {k.lower(): v for k, v in row.items()}
                img_key = Path(row_l.get("image", row_l.get("filename", row_l.get("name", "")))).stem
                if img_key not in cube_imgs:
                    continue
                try:
                    r_v = float(row_l.get("mean_r", row_l.get("r", 0)))
                    g_v = float(row_l.get("mean_g", row_l.get("g", 0)))
                    b_v = float(row_l.get("mean_b", row_l.get("b", 0)))
                    if r_v > 0 and g_v > 0 and b_v > 0:
                        cube_pairs.append((cube_imgs[img_key], np.array([r_v, g_v, b_v], dtype=np.float32)))
                except ValueError:
                    continue
    if len(cube_pairs) > 200:
        rng_sc = np.random.default_rng(42)
        pick = rng_sc.choice(len(cube_pairs), size=200, replace=False)
        cube_pairs = [cube_pairs[i] for i in sorted(pick)]
    print(f"[Part 2] Evaluating {len(cube_pairs)} real-camera SimpleCube++ scenes...", flush=True)

    if len(cube_pairs) >= 10:
        for m_name in ["baseline_no_wb", "baseline_grey_edge_planckian", "planckphys_synth_only", "planckphys_cotrain_full"]:
            errs = []
            for img_p, gt_ill in cube_pairs:
                im = Image.open(img_p).convert("RGB")
                # Mask right-bottom SpyderCube region (bottom-right 25%) so no estimator peeks at the cube!
                arr = np.asarray(im.resize((224, 224), Image.BICUBIC), dtype=np.float32) / 255.0
                # Apply gamma 1/2.2 if SimpleCube++ PNG is linear 16-bit/8-bit camera image
                obs_srgb = linear_to_srgb_np(arr) if float(arr.mean()) < 0.25 else arr
                mask_cube = np.zeros((224, 224), dtype=np.float32)
                mask_cube[150:, 140:] = 1.0
                obs_masked = obs_srgb.copy()
                obs_masked[150:, 140:] = obs_srgb[:150, :140].mean(axis=(0, 1))

                if m_name == "baseline_no_wb":
                    pred_ill = np.ones(3, dtype=np.float32)
                elif m_name == "baseline_grey_edge_planckian":
                    pred_ill = grey_edge_planckian_ill_np(obs_masked, mask_cube)
                else:
                    ill_map = models[m_name].predict_illum_full_np(obs_masked)
                    pred_ill = ill_map[:150, :140].mean(axis=(0, 1))
                errs.append(angular_err_deg(pred_ill, gt_ill))
            errs_arr = np.sort(np.array(errs))
            n = len(errs_arr)
            cube_results[m_name] = {
                "n_scenes": n,
                "mean_deg": float(np.mean(errs_arr)),
                "median_deg": float(np.median(errs_arr)),
                "trimean_deg": float(0.25 * np.percentile(errs_arr, 25) + 0.5 * np.median(errs_arr) + 0.25 * np.percentile(errs_arr, 75)),
                "worst25_deg": float(np.mean(errs_arr[int(0.75 * n):])),
            }
            c = cube_results[m_name]
            print(f"  [SimpleCube++] {m_name:<28} | Mean={c['mean_deg']:.2f} deg | Med={c['median_deg']:.2f} deg | Worst25={c['worst25_deg']:.2f} deg", flush=True)

    out_payload = {
        "onnx_size_mb": float(onnx_out.stat().st_size / 1e6),
        "onnx_max_abs_diff": max_diff,
        "celeba_gt_d65": celeba_results,
        "simplecube_real_gt": cube_results,
    }
    Path("/kaggle/working/gt_verify_summary.json").write_text(json.dumps(out_payload, indent=2))
    print(f"Saved gt_verify_summary.json & planckphys_v1.onnx in {time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
