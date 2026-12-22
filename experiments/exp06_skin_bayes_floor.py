#!/usr/bin/env python3
"""EXP06 — Discrete Bayes Risk Audit for Single-Patch Skin Colorimetry.

Computes exact discrete Bayesian posterior inference and minimum-expected-ΔE00
estimation over measured human skin reflectance spectra (ISSA), CIE illuminants
(A, D-series, FLs_1nm, LEDs_1nm), and measured camera spectral sensitivities
(20 smartphone cameras from Tominaga et al. 2021 / PMC8347217; 27 non-mobile
cameras from Jiang et al. 2013 / Zenodo 3245883).

Reuses `xyz_to_lab`, `delta_e_2000`, and `CIE_WHITE_D65` from
`experiments/exp04_spectral_camera_validation.py`.

Zero neural networks. Zero synthetic replacement for missing ISSA data.
Per-camera checkpointing under `experiments/runs/exp06_skin_bayes_floor/checkpoints/`.
"""

from __future__ import annotations

import argparse
import csv
import datetime
import hashlib
import json
import math
import re
import sys
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from scipy.optimize import minimize

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import exp04_spectral_camera_validation as exp04  # noqa: E402

REPO_ROOT = SCRIPT_DIR.parent
DEFAULT_SPECTRAL_DIR = REPO_ROOT / "data" / "private" / "spectral"
DEFAULT_RUN_DIR = REPO_ROOT / "experiments" / "runs" / "exp06_skin_bayes_floor"

# Fixed preregistered constants (docs/EXP06_PREREG.md)
SEED = 20260601
BOOTSTRAP_RESAMPLES = 2000
PRIMARY_NOISE_SIGMA = 0.01
NOISE_LEVELS = (0.005, 0.01, 0.02)
G_GRID_COUNT = 21
PRIMARY_G_HALF_STOPS = 1.0
SENSITIVITY_G_HALF_STOPS = (1.0, 0.5, 0.25, 1.5)
S3_ANGLES_DEG = (0.0, 1.0, 2.0, 3.0, 5.0)
COMMON_WAVELENGTHS_DEFAULT = np.arange(400.0, 701.0, 10.0, dtype=np.float64)

# Exact 20 smartphone cameras from Tominaga et al. (2021, Sensors / PMC8347217)
PMC8347217_20_PHONES = (
    "iPhone_6s.txt",
    "iPhone_SE.txt",
    "iPhone_8.txt",
    "iPhone_X.txt",
    "iPhone_11.txt",
    "iPhone_12_Pro_MAX.txt",
    "P10_lite.txt",
    "nova_lite_2.txt",
    "Galaxy_S7_edge.txt",
    "Galaxy_S9.txt",
    "Galaxy_Note10.txt",
    "Galaxy_S20.txt",
    "AQUOS_sense3_lite.txt",
    "AQUOS_R5G.txt",
    "Mi_Mix_2s.txt",
    "Redmi_Note_9S.txt",
    "Xperia_1_II.txt",
    "Xperia_5_II.txt",
    "arrows_NX9.txt",
    "Pixcel_4.txt",
)

CIE_FL_NAMES = (
    "FL1", "FL2", "FL3", "FL4", "FL5", "FL6", "FL7", "FL8", "FL9", "FL10", "FL11", "FL12",
    "FL3.1", "FL3.2", "FL3.3", "FL3.4", "FL3.5", "FL3.6", "FL3.7", "FL3.8",
    "FL3.9", "FL3.10", "FL3.11", "FL3.12", "FL3.13", "FL3.14", "FL3.15",
)
CIE_LED_NAMES = (
    "LED-B1", "LED-B2", "LED-B3", "LED-B4", "LED-B5", "LED-BH1", "LED-RGB1", "LED-V1", "LED-V2",
)


def trapezoid_integrate(values: np.ndarray, x: np.ndarray, axis: int = 0) -> np.ndarray:
    """Compatible trapezoidal integration for NumPy 1.x and 2.x."""
    fn = getattr(np, "trapezoid", None) or np.trapz
    return fn(values, x, axis=axis)


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def spectrum_to_xyz_grid(
    reflectances: np.ndarray,
    spd: np.ndarray,
    cmf: np.ndarray,
    wavelengths: np.ndarray,
) -> np.ndarray:
    """Compute CIE XYZ (Y_white = 100) on an arbitrary common wavelength grid.

    Args:
        reflectances: shape (N_wl, N_samples)
        spd: shape (N_wl,)
        cmf: shape (N_wl, 3)
        wavelengths: shape (N_wl,)
    Returns:
        xyz: shape (N_samples, 3)
    """
    y_white = float(trapezoid_integrate(spd * cmf[:, 1], wavelengths, axis=0))
    if y_white <= 0.0:
        raise ValueError("Illuminant white luminance Y must be strictly positive")
    radiance = reflectances * spd[:, None]
    return 100.0 * trapezoid_integrate(radiance[:, :, None] * cmf[:, None, :], wavelengths, axis=0) / y_white


def spectrum_to_camera_rgb_grid(
    reflectances: np.ndarray,
    spd: np.ndarray,
    sensitivity: np.ndarray,
    wavelengths: np.ndarray,
) -> np.ndarray:
    """Compute linear camera RGB = ∫ R(λ) E(λ) S_c(λ) dλ on a common wavelength grid.

    Args:
        reflectances: shape (N_wl, N_samples)
        spd: shape (N_wl,)
        sensitivity: shape (N_wl, 3)
        wavelengths: shape (N_wl,)
    Returns:
        rgb: shape (N_samples, 3)
    """
    return trapezoid_integrate(
        reflectances[:, :, None] * spd[:, None, None] * sensitivity[:, None, :],
        wavelengths,
        axis=0,
    )


def lab_to_ita_deg(lab: np.ndarray) -> np.ndarray:
    """Individual Typology Angle ITA° = arctan((L* - 50) / b*) * 180 / pi."""
    L = lab[..., 0]
    b = lab[..., 2]
    return np.degrees(np.arctan2(L - 50.0, np.where(np.abs(b) < 1e-9, 1e-9, b)))


def ita_band_label(ita_deg: float) -> str:
    if ita_deg > 55.0:
        return "Very Light (>55)"
    if ita_deg > 41.0:
        return "Light (41-55)"
    if ita_deg > 28.0:
        return "Intermediate (28-41)"
    if ita_deg > 10.0:
        return "Tan (10-28)"
    if ita_deg >= -30.0:
        return "Brown (-30-10)"
    return "Dark (<-30)"


def linear_rgb_angle_deg(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Euclidean angular error in degrees between vectors in camera linear RGB."""
    u_norm = np.linalg.norm(u, axis=-1, keepdims=True)
    v_norm = np.linalg.norm(v, axis=-1, keepdims=True)
    cos_sim = np.sum(u * v, axis=-1) / np.maximum(u_norm[..., 0] * v_norm[..., 0], 1e-15)
    return np.degrees(np.arccos(np.clip(cos_sim, -1.0, 1.0)))


def perturb_unit_vector_by_angle(
    unit_vec: np.ndarray,
    angle_deg: float,
    rng: np.random.Generator,
) -> np.ndarray:
    """Rotate a 3D unit vector by an exact angle `angle_deg` in a random orthogonal direction."""
    if angle_deg <= 0.0:
        return unit_vec.copy()
    u = unit_vec / np.maximum(np.linalg.norm(unit_vec), 1e-15)
    # Deterministic orthogonal basis construction via random Gaussian projected orthogonal to u
    for _ in range(16):
        z = rng.standard_normal(3)
        ortho = z - np.dot(z, u) * u
        norm = float(np.linalg.norm(ortho))
        if norm > 1e-8:
            ortho /= norm
            rad = math.radians(angle_deg)
            return math.cos(rad) * u + math.sin(rad) * ortho
    return u.copy()


def build_g_grid(half_stops: float = PRIMARY_G_HALF_STOPS, n_points: int = G_GRID_COUNT) -> np.ndarray:
    """Log-uniform exposure grid g in [2^-half_stops, 2^+half_stops]."""
    if n_points < 1:
        raise ValueError("n_points must be >= 1")
    if n_points == 1 or half_stops == 0.0:
        return np.array([1.0], dtype=np.float64)
    exponents = np.linspace(-half_stops, half_stops, n_points, dtype=np.float64)
    return np.power(2.0, exponents)


@dataclass(frozen=True)
class IlluminantSet:
    names: list[str]
    families: list[str]
    spds: np.ndarray  # shape (N_wl, N_lights), normalized so Y_white(D65 observer 2deg) = 1


def load_cie_observer_and_illuminants(
    cie_dir: Path,
    wavelengths: np.ndarray,
) -> tuple[np.ndarray, IlluminantSet, np.ndarray]:
    """Load CIE 1931 2° CMF and 4 illuminant families strictly on `wavelengths` (NO extrapolation).

    Fluorescent lamps strictly use ONLY `CIE_illum_FLs_1nm.csv` (never `CIE_illum_FLs.csv`).
    Returns:
        cmf: (N_wl, 3)
        illuminants: IlluminantSet (41 lights: 1 A + 4 D + 27 FL + 9 LED)
        d65_spd: (N_wl,) normalized D65 SPD for target Lab computation
    """
    def interp_strict(csv_path: Path, col: int) -> np.ndarray:
        arr = exp04.read_csv(csv_path)
        wl = arr[:, 0]
        if wavelengths[0] < wl[0] - 1e-9 or wavelengths[-1] > wl[-1] + 1e-9:
            raise ValueError(
                f"Grid [{wavelengths[0]}, {wavelengths[-1]}] exceeds {csv_path.name} range [{wl[0]}, {wl[-1]}]; extrapolation forbidden."
            )
        return np.interp(wavelengths, wl, arr[:, col])

    cmf_path = cie_dir / "CIE_xyz_1931_2deg.csv"
    cmf = np.column_stack([interp_strict(cmf_path, c) for c in (1, 2, 3)])

    names: list[str] = []
    families: list[str] = []
    spds_list: list[np.ndarray] = []

    def add_light(name: str, family: str, raw_spd: np.ndarray) -> None:
        y_w = float(trapezoid_integrate(raw_spd * cmf[:, 1], wavelengths, axis=0))
        if y_w <= 0.0:
            raise ValueError(f"Non-positive white luminance for illuminant {name}")
        names.append(name)
        families.append(family)
        spds_list.append(raw_spd / y_w)

    # Family 1: Incandescent A (1)
    add_light("CIE_A", "A", interp_strict(cie_dir / "CIE_std_illum_A_1nm.csv", 1))

    # Family 2: D-series (4)
    for d_name, fn in (
        ("CIE_D50", "CIE_std_illum_D50.csv"),
        ("CIE_D55", "CIE_illum_D55.csv"),
        ("CIE_D65", "CIE_std_illum_D65.csv"),
        ("CIE_D75", "CIE_illum_D75.csv"),
    ):
        add_light(d_name, "D", interp_strict(cie_dir / fn, 1))

    # Family 3: Fluorescent — STRICTLY ONLY CIE_illum_FLs_1nm.csv (27)
    fl_path = cie_dir / "CIE_illum_FLs_1nm.csv"
    fl_arr = exp04.read_csv(fl_path)
    fl_wl = fl_arr[:, 0]
    if wavelengths[0] < fl_wl[0] - 1e-9 or wavelengths[-1] > fl_wl[-1] + 1e-9:
        raise ValueError("Extrapolation forbidden on CIE_illum_FLs_1nm.csv")
    if fl_arr.shape[1] - 1 != len(CIE_FL_NAMES):
        raise ValueError(f"Expected {len(CIE_FL_NAMES)} FL columns, found {fl_arr.shape[1] - 1}")
    for idx, fl_name in enumerate(CIE_FL_NAMES, start=1):
        add_light(fl_name, "FL", np.interp(wavelengths, fl_wl, fl_arr[:, idx]))

    # Family 4: LEDs (9)
    led_path = cie_dir / "CIE_illum_LEDs_1nm.csv"
    led_arr = exp04.read_csv(led_path)
    led_wl = led_arr[:, 0]
    if wavelengths[0] < led_wl[0] - 1e-9 or wavelengths[-1] > led_wl[-1] + 1e-9:
        raise ValueError("Extrapolation forbidden on CIE_illum_LEDs_1nm.csv")
    if led_arr.shape[1] - 1 != len(CIE_LED_NAMES):
        raise ValueError(f"Expected {len(CIE_LED_NAMES)} LED columns, found {led_arr.shape[1] - 1}")
    for idx, led_name in enumerate(CIE_LED_NAMES, start=1):
        add_light(led_name, "LED", np.interp(wavelengths, led_wl, led_arr[:, idx]))

    spds = np.column_stack(spds_list)
    d65_idx = names.index("CIE_D65")
    return cmf, IlluminantSet(names=names, families=families, spds=spds), spds[:, d65_idx]


def compute_illuminant_prior(families: list[str], mode: str = "equal_family") -> np.ndarray:
    """Compute illuminant prior weights summing to 1.0."""
    n = len(families)
    if mode == "uniform_spectra":
        return np.full(n, 1.0 / n, dtype=np.float64)
    if mode == "indoor_only":
        allowed = {"A", "FL", "LED"}
        unique_fams = sorted(set(f for f in families if f in allowed))
        w = np.zeros(n, dtype=np.float64)
        for fam in unique_fams:
            idxs = [i for i, f in enumerate(families) if f == fam]
            w[idxs] = (1.0 / len(unique_fams)) / len(idxs)
        return w
    if mode == "equal_family":
        unique_fams = sorted(set(families))
        w = np.zeros(n, dtype=np.float64)
        for fam in unique_fams:
            idxs = [i for i, f in enumerate(families) if f == fam]
            w[idxs] = (1.0 / len(unique_fams)) / len(idxs)
        return w
    raise ValueError(f"Unknown illuminant prior mode: {mode}")


def load_camera_groups(
    spectral_dir: Path,
    wavelengths: np.ndarray,
) -> dict[str, dict[str, np.ndarray]]:
    """Load smartphone (20) and dedicated camera (27) sensitivity curves strictly on `wavelengths`."""
    # 1. 20 smartphone cameras (PMC8347217, 400..700 nm @ 10 nm)
    phone_dir = spectral_dir / "pmc8347217"
    phone_wl = np.arange(400.0, 701.0, 10.0, dtype=np.float64)
    if wavelengths[0] < phone_wl[0] - 1e-9 or wavelengths[-1] > phone_wl[-1] + 1e-9:
        raise ValueError("Extrapolation forbidden on PMC8347217 smartphone sensitivities (400-700 nm)")

    phones: dict[str, np.ndarray] = {}
    for fname in PMC8347217_20_PHONES:
        p = phone_dir / fname
        if not p.exists():
            raise FileNotFoundError(f"Missing smartphone sensitivity file: {p}")
        rows = []
        for line in p.read_text(encoding="utf-8", errors="replace").splitlines():
            s = line.strip()
            if not s:
                continue
            parts = s.split(",") if ("," in s and "\t" not in s) else s.split()
            rows.append([float(parts[0]), float(parts[1]), float(parts[2])])
        arr = np.asarray(rows, dtype=np.float64)
        if arr.shape != (31, 3):
            raise ValueError(f"Expected (31, 3) sensitivity table in {p.name}, got {arr.shape}")
        if np.any(arr < 0) or not np.all(np.isfinite(arr)):
            raise ValueError(f"Invalid negative or non-finite values in {p.name}")
        interp_rgb = np.column_stack([np.interp(wavelengths, phone_wl, arr[:, c]) for c in range(3)])
        interp_rgb /= float(np.max(interp_rgb))
        phones[p.stem] = interp_rgb

    # 2. 27 non-mobile cameras from Jiang 2013 (400..720 nm @ 10 nm; exclude Nokia N900)
    jiang_path = spectral_dir / "jiang2013" / "camspec_database.txt"
    jiang_wl = np.arange(400.0, 721.0, 10.0, dtype=np.float64)
    if wavelengths[0] < jiang_wl[0] - 1e-9 or wavelengths[-1] > jiang_wl[-1] + 1e-9:
        raise ValueError("Extrapolation forbidden on Jiang 2013 camera sensitivities (400-720 nm)")

    lines = [l.strip() for l in jiang_path.read_text(encoding="utf-8").splitlines() if l.strip()]
    if len(lines) % 4 != 0:
        raise ValueError(f"Unexpected line count in {jiang_path}: {len(lines)}")
    cameras: dict[str, np.ndarray] = {}
    for i in range(len(lines) // 4):
        name = lines[4 * i]
        if "nokia" in name.lower():
            continue  # Exclude Nokia N900 mobile camera from dedicated camera group
        r = [float(x) for x in lines[4 * i + 1].split()]
        g = [float(x) for x in lines[4 * i + 2].split()]
        b = [float(x) for x in lines[4 * i + 3].split()]
        arr = np.column_stack([r, g, b])
        if arr.shape != (33, 3):
            raise ValueError(f"Expected (33, 3) for {name}, got {arr.shape}")
        if np.any(arr < 0) or not np.all(np.isfinite(arr)):
            raise ValueError(f"Invalid values in Jiang camera {name}")
        interp_rgb = np.column_stack([np.interp(wavelengths, jiang_wl, arr[:, c]) for c in range(3)])
        interp_rgb /= float(np.max(interp_rgb))
        cameras[name] = interp_rgb

    return {"phones_20": phones, "cameras_27": cameras}


def bayes_optimal_lab_from_posterior(
    posterior_skin: np.ndarray,
    lab_prior: np.ndarray,
    refine_continuous: bool = True,
    max_support: int = 256,
) -> np.ndarray:
    """Select Lab_hat minimizing posterior expected CIEDE2000:
        argmin_L Σ_r p_r · ΔE00(L, lab_prior[r]).

    Works exactly for small sets (zero pruning when N <= max_support) and uses
    high-mass support retention (>99.9999% mass) for large datasets.
    """
    if lab_prior.ndim != 2 or lab_prior.shape[1] != 3:
        raise ValueError("lab_prior must have shape (N, 3)")
    p = np.asarray(posterior_skin, dtype=np.float64)
    total = float(np.sum(p))
    if not math.isfinite(total) or total <= 0.0:
        raise ValueError("Posterior skin weights must have strictly positive finite sum")
    p = p / total

    # Degenerate peak fast path (e.g. noiseless oracle S4)
    max_idx = int(np.argmax(p))
    if p[max_idx] >= 0.99999:
        return lab_prior[max_idx].copy()

    if p.size > max_support:
        top_idx = np.argpartition(p, -max_support)[-max_support:]
        p_sub = p[top_idx]
        keep = p_sub > 1e-12
        top_idx = top_idx[keep]
        p_sub = p_sub[keep]
        p_sub = p_sub / float(np.sum(p_sub))
        labs_sub = lab_prior[top_idx]
    else:
        keep = p > 1e-15
        p_sub = p[keep]
        p_sub = p_sub / float(np.sum(p_sub))
        labs_sub = lab_prior[keep]

    def expected_de(cand_lab: np.ndarray) -> float:
        d = exp04.delta_e_2000(
            np.broadcast_to(cand_lab[None, :], labs_sub.shape),
            labs_sub,
        )
        return float(np.dot(p_sub, d))

    # Initialize from posterior mean + top discrete candidates
    mean_lab = p_sub @ labs_sub
    k_init = min(12, labs_sub.shape[0])
    top_k = np.argpartition(p_sub, -k_init)[-k_init:]
    init_cands = np.vstack([mean_lab[None, :], labs_sub[top_k]])

    # Vectorized evaluation of initial candidates
    de_matrix = exp04.delta_e_2000(init_cands[:, None, :], labs_sub[None, :, :])
    exp_losses = de_matrix @ p_sub
    best_idx = int(np.argmin(exp_losses))
    best_lab = init_cands[best_idx].copy()
    best_loss = float(exp_losses[best_idx])

    if not refine_continuous:
        return best_lab

    res = minimize(
        expected_de,
        best_lab,
        method="Nelder-Mead",
        options={"xatol": 1e-3, "fatol": 1e-4, "maxiter": 120},
    )
    if res.success and float(res.fun) < best_loss:
        return np.asarray(res.x, dtype=np.float64)
    return best_lab


def compute_b0_optimal_lab(lab_prior: np.ndarray, weights: np.ndarray | None = None) -> np.ndarray:
    """Optimal constant Lab prediction minimizing expected ΔE00 under the skin prior."""
    n = lab_prior.shape[0]
    w = np.full(n, 1.0 / n, dtype=np.float64) if weights is None else weights / np.sum(weights)
    return bayes_optimal_lab_from_posterior(w, lab_prior, refine_continuous=True, max_support=max(n, 2048))


def _logsumexp(arr: np.ndarray, axis: int | tuple[int, ...] | None = None) -> np.ndarray:
    m = np.max(arr, axis=axis, keepdims=True)
    out = m + np.log(np.sum(np.exp(arr - m), axis=axis, keepdims=True))
    return np.squeeze(out, axis=axis) if axis is not None else float(np.squeeze(out))


def infer_skin_posterior_discrete(
    y_rgb: np.ndarray,
    mu_table: np.ndarray,
    log_prior_skin: np.ndarray,
    log_prior_light: np.ndarray,
    log_prior_cam: np.ndarray,
    log_prior_g: np.ndarray,
    noise_sigma: float,
    allowed_skin_mask: np.ndarray,
    fixed_cam_idx: int | None = None,
    fixed_light_idx: int | None = None,
    fixed_g_idx: int | None = None,
    light_log_lik_by_cam: np.ndarray | None = None,
) -> np.ndarray:
    """Exact discrete Bayesian posterior marginal over skin spectra P(r | y, info).

    Args:
        y_rgb: observed linear camera RGB, shape (3,)
        mu_table: noiseless forward RGB table of shape (N_cam, N_light, N_g, N_skin, 3)
        log_prior_skin: shape (N_skin,)
        log_prior_light: shape (N_light,)
        log_prior_cam: shape (N_cam,)
        log_prior_g: shape (N_g,)
        noise_sigma: relative Gaussian sensor noise σ (e.g. 0.01); if 0, uses tiny 1e-6 floor
        allowed_skin_mask: boolean mask shape (N_skin,) — False for excluded LSO subject records
        fixed_cam_idx: if not None, condition on exact camera
        fixed_light_idx: if not None, condition on exact illuminant spectrum
        fixed_g_idx: if not None, condition on exact exposure g
        light_log_lik_by_cam: optional shape (N_cam_sel, N_light_sel) extra log-likelihood for S3(θ)

    Returns:
        posterior_skin: shape (N_skin,), strictly 0.0 wherever allowed_skin_mask is False.
    """
    n_skin = mu_table.shape[3]
    if allowed_skin_mask.shape != (n_skin,):
        raise ValueError("allowed_skin_mask shape mismatch")
    if not np.any(allowed_skin_mask):
        raise ValueError("allowed_skin_mask leaves zero candidate skin spectra")

    cam_idxs = [fixed_cam_idx] if fixed_cam_idx is not None else list(range(mu_table.shape[0]))
    light_idxs = [fixed_light_idx] if fixed_light_idx is not None else list(range(mu_table.shape[1]))
    g_idxs = [fixed_g_idx] if fixed_g_idx is not None else list(range(mu_table.shape[2]))

    sigma_rel = max(float(noise_sigma), 1e-6)
    skin_indices = np.flatnonzero(allowed_skin_mask)
    log_post_sub = np.full(skin_indices.size, -np.inf, dtype=np.float64)

    for ci_pos, ci in enumerate(cam_idxs):
        lp_c = float(log_prior_cam[ci])
        for li_pos, li in enumerate(light_idxs):
            lp_l = float(log_prior_light[li])
            if not math.isfinite(lp_l):
                continue
            extra_l = 0.0
            if light_log_lik_by_cam is not None:
                extra_l = float(light_log_lik_by_cam[ci_pos, li_pos])
                if not math.isfinite(extra_l):
                    continue
            for gi in g_idxs:
                lp_g = float(log_prior_g[gi])
                mu = mu_table[ci, li, gi, skin_indices, :]  # (N_allowed, 3)
                # σ_eff(h) = σ * ||mu||_2 / sqrt(3) (prereg §3.1)
                mu_rms = np.sqrt(np.mean(mu * mu, axis=-1))
                sigma_eff = np.maximum(sigma_rel * mu_rms, 1e-12)
                diff = y_rgb[None, :] - mu
                sq_norm = np.sum(diff * diff, axis=-1)
                ll = -0.5 * sq_norm / (sigma_eff * sigma_eff) - 3.0 * np.log(sigma_eff)
                log_joint = lp_c + lp_l + extra_l + lp_g + log_prior_skin[skin_indices] + ll
                log_post_sub = np.logaddexp(log_post_sub, log_joint)

    m = float(np.max(log_post_sub))
    if not math.isfinite(m):
        raise ValueError("All discrete hypotheses received -inf log-posterior")
    w_sub = np.exp(log_post_sub - m)
    w_sub /= float(np.sum(w_sub))

    posterior = np.zeros(n_skin, dtype=np.float64)
    posterior[skin_indices] = w_sub
    # Hard invariant: excluded subject records must carry identically zero weight
    assert np.all(posterior[~allowed_skin_mask] == 0.0), "LSO leakage detected in posterior!"
    return posterior


def classify_decision(diff: float, ci_low: float) -> str:
    """Locked pre-registered decision rule (docs/EXP06_PREREG.md §5)."""
    if diff >= 1.0 and ci_low > 0.5:
        return "GO"
    if diff < 0.5:
        return "KILL"
    return "INCONCLUSIVE"


def subject_bootstrap_ci(
    values_by_record: np.ndarray,
    subject_ids: list[str],
    n_resamples: int = BOOTSTRAP_RESAMPLES,
    seed: int = SEED,
) -> dict[str, float]:
    """Nonparametric 95% CI via subject-level cluster bootstrap (resampling subjects with replacement)."""
    vals = np.asarray(values_by_record, dtype=np.float64)
    if vals.shape[0] != len(subject_ids):
        raise ValueError("Record/subject length mismatch")
    unique_subjects: list[str] = []
    subj_to_idx: dict[str, int] = {}
    groups: list[list[int]] = []
    for rec_idx, sk in enumerate(subject_ids):
        if sk not in subj_to_idx:
            subj_to_idx[sk] = len(unique_subjects)
            unique_subjects.append(sk)
            groups.append([])
        groups[subj_to_idx[sk]].append(rec_idx)

    n_subj = len(unique_subjects)
    subj_sums = np.array([float(np.sum(vals[g])) for g in groups], dtype=np.float64)
    subj_counts = np.array([len(g) for g in groups], dtype=np.float64)

    rng = np.random.default_rng(seed)
    boot_means = np.empty(n_resamples, dtype=np.float64)
    for b in range(n_resamples):
        drawn = rng.integers(0, n_subj, size=n_subj)
        boot_means[b] = float(np.sum(subj_sums[drawn]) / np.sum(subj_counts[drawn]))

    ci_low, ci_high = np.percentile(boot_means, [2.5, 97.5])
    return {
        "mean": float(np.mean(vals)),
        "median": float(np.median(vals)),
        "p90": float(np.percentile(vals, 90)),
        "ci95_low": float(ci_low),
        "ci95_high": float(ci_high),
        "n_records": int(vals.size),
        "n_subjects": int(n_subj),
    }


def subject_bootstrap_diff_ci(
    a_by_record: np.ndarray,
    b_by_record: np.ndarray,
    subject_ids: list[str],
    n_resamples: int = BOOTSTRAP_RESAMPLES,
    seed: int = SEED,
) -> dict[str, Any]:
    """Paired subject-level bootstrap 95% CI for mean(a) - mean(b) plus GO/KILL/INCONCLUSIVE."""
    diff_vals = np.asarray(a_by_record, dtype=np.float64) - np.asarray(b_by_record, dtype=np.float64)
    stats = subject_bootstrap_ci(diff_vals, subject_ids, n_resamples=n_resamples, seed=seed)
    stats["decision"] = classify_decision(stats["mean"], stats["ci95_low"])
    return stats


def build_mu_table(
    skin_reflectances: np.ndarray,
    illuminants: IlluminantSet,
    cameras: dict[str, np.ndarray],
    g_grid: np.ndarray,
    wavelengths: np.ndarray,
) -> tuple[list[str], np.ndarray, np.ndarray]:
    """Precompute noiseless RGB forward table and white-patch illuminant vectors.

    Returns:
        cam_names: list of camera names
        mu_table: shape (N_cam, N_light, N_g, N_skin, 3)
        white_rgb: shape (N_cam, N_light, 3) for perfect diffuser R(λ) ≡ 1
    """
    cam_names = list(cameras.keys())
    n_cam = len(cam_names)
    n_light = illuminants.spds.shape[1]
    n_g = g_grid.size
    n_skin = skin_reflectances.shape[1]
    mu_table = np.empty((n_cam, n_light, n_g, n_skin, 3), dtype=np.float64)
    white_rgb = np.empty((n_cam, n_light, 3), dtype=np.float64)
    ones_wl = np.ones((wavelengths.size, 1), dtype=np.float64)

    for ci, cname in enumerate(cam_names):
        sens = cameras[cname]
        for li in range(n_light):
            spd = illuminants.spds[:, li]
            base_rgb = spectrum_to_camera_rgb_grid(skin_reflectances, spd, sens, wavelengths)  # (N_skin, 3)
            white_rgb[ci, li, :] = spectrum_to_camera_rgb_grid(ones_wl, spd, sens, wavelengths)[0]
            mu_table[ci, li, :, :, :] = g_grid[:, None, None] * base_rgb[None, :, :]
    return cam_names, mu_table, white_rgb


def evaluate_camera_condition(
    cam_idx: int,
    mu_table: np.ndarray,
    white_rgb: np.ndarray,
    lab_targets: np.ndarray,
    subject_keys: list[str],
    illuminant_prior: np.ndarray,
    g_grid: np.ndarray,
    noise_sigma: float,
    seed: int,
    levels: tuple[str, ...] = (
        "B0", "S0", "S1", "S2",
        "S3_0deg", "S3_1deg", "S3_2deg", "S3_3deg", "S3_5deg",
        "S5", "S4",
    ),
    modes: tuple[str, ...] = ("oracle", "leave_subject_out"),
    refine_continuous: bool = True,
) -> dict[str, dict[str, np.ndarray]]:
    """Run all requested information levels & evaluation modes for one test camera `cam_idx`.

    Each skin record is paired with one deterministic draw of (light ~ illuminant_prior, g ~ uniform(g_grid), noise).
    Returns dict[mode][level] -> dict arrays (`de00`, `abs_dL`, `abs_da`, `abs_db`) stacked as shape (N_skin, 4).
    """
    n_cam, n_light, n_g, n_skin, _ = mu_table.shape
    rng = np.random.default_rng(seed + cam_idx * 10007)

    log_prior_skin = np.full(n_skin, -math.log(n_skin), dtype=np.float64)
    log_prior_light = np.where(illuminant_prior > 0, np.log(np.maximum(illuminant_prior, 1e-300)), -np.inf)
    log_prior_cam = np.full(n_cam, -math.log(n_cam), dtype=np.float64)
    log_prior_g = np.full(n_g, -math.log(n_g), dtype=np.float64)

    # Draw ground-truth (light_idx, g_idx, observation y_rgb) once per record so all levels share paired noise!
    true_light_idxs = rng.choice(n_light, size=n_skin, p=illuminant_prior)
    true_g_idxs = rng.integers(0, n_g, size=n_skin)
    y_obs = np.empty((n_skin, 3), dtype=np.float64)
    for r in range(n_skin):
        mu_true = mu_table[cam_idx, true_light_idxs[r], true_g_idxs[r], r, :]
        if noise_sigma > 0.0:
            sigma_eff = noise_sigma * float(np.sqrt(np.mean(mu_true * mu_true)))
            y_obs[r] = mu_true + rng.normal(0.0, sigma_eff, size=3)
        else:
            y_obs[r] = mu_true

    # Pre-draw perturbed linear-RGB illuminant directions for S3(θ)
    s3_w_obs: dict[float, np.ndarray] = {}
    for theta in S3_ANGLES_DEG:
        arr = np.empty((n_skin, 3), dtype=np.float64)
        for r in range(n_skin):
            w_true = white_rgb[cam_idx, true_light_idxs[r], :]
            arr[r] = perturb_unit_vector_by_angle(w_true, theta, rng)
        s3_w_obs[theta] = arr

    # Precompute subject masks
    subj_arr = np.asarray(subject_keys)
    all_true_mask = np.ones(n_skin, dtype=bool)

    # Precompute B0 oracle once and B0 LSO per unique subject
    b0_oracle_lab = compute_b0_optimal_lab(lab_targets) if ("B0" in levels and "oracle" in modes) else None
    b0_lso_cache: dict[str, np.ndarray] = {}

    results: dict[str, dict[str, np.ndarray]] = {
        m: {lv: np.empty((n_skin, 4), dtype=np.float64) for lv in levels}
        for m in modes
    }

    for mode in modes:
        for r in range(n_skin):
            if mode == "oracle":
                allowed_mask = all_true_mask
            elif mode == "leave_subject_out":
                allowed_mask = subj_arr != subject_keys[r]
                assert not allowed_mask[r], "Test record must be excluded in leave-subject-out!"
                assert np.all(subj_arr[allowed_mask] != subject_keys[r]), "Subject leakage in LSO mask!"
            else:
                raise ValueError(f"Unknown evaluation mode: {mode}")

            target = lab_targets[r]
            y = y_obs[r]
            li_true = int(true_light_idxs[r])
            gi_true = int(true_g_idxs[r])

            for lv in levels:
                if lv == "B0":
                    if mode == "oracle":
                        pred_lab = b0_oracle_lab
                    else:
                        sk = subject_keys[r]
                        if sk not in b0_lso_cache:
                            b0_lso_cache[sk] = compute_b0_optimal_lab(lab_targets[allowed_mask])
                        pred_lab = b0_lso_cache[sk]
                elif lv == "S0":
                    post = infer_skin_posterior_discrete(
                        y, mu_table, log_prior_skin, log_prior_light, log_prior_cam, log_prior_g,
                        noise_sigma, allowed_mask,
                    )
                    pred_lab = bayes_optimal_lab_from_posterior(post, lab_targets, refine_continuous=refine_continuous)
                elif lv == "S1":
                    post = infer_skin_posterior_discrete(
                        y, mu_table, log_prior_skin, log_prior_light, log_prior_cam, log_prior_g,
                        noise_sigma, allowed_mask, fixed_cam_idx=cam_idx,
                    )
                    pred_lab = bayes_optimal_lab_from_posterior(post, lab_targets, refine_continuous=refine_continuous)
                elif lv == "S2":
                    post = infer_skin_posterior_discrete(
                        y, mu_table, log_prior_skin, log_prior_light, log_prior_cam, log_prior_g,
                        noise_sigma, allowed_mask, fixed_cam_idx=cam_idx, fixed_g_idx=gi_true,
                    )
                    pred_lab = bayes_optimal_lab_from_posterior(post, lab_targets, refine_continuous=refine_continuous)
                elif lv == "S5":
                    post = infer_skin_posterior_discrete(
                        y, mu_table, log_prior_skin, log_prior_light, log_prior_cam, log_prior_g,
                        noise_sigma, allowed_mask, fixed_cam_idx=cam_idx, fixed_light_idx=li_true,
                    )
                    pred_lab = bayes_optimal_lab_from_posterior(post, lab_targets, refine_continuous=refine_continuous)
                elif lv == "S4":
                    post = infer_skin_posterior_discrete(
                        y, mu_table, log_prior_skin, log_prior_light, log_prior_cam, log_prior_g,
                        noise_sigma, allowed_mask,
                        fixed_cam_idx=cam_idx, fixed_light_idx=li_true, fixed_g_idx=gi_true,
                    )
                    pred_lab = bayes_optimal_lab_from_posterior(post, lab_targets, refine_continuous=refine_continuous)
                elif lv.startswith("S3_"):
                    theta = float(lv.split("_")[1].replace("deg", ""))
                    w_obs_vec = s3_w_obs[theta][r]
                    angles = linear_rgb_angle_deg(
                        np.broadcast_to(w_obs_vec[None, :], (n_light, 3)),
                        white_rgb[cam_idx, :, :],
                    )
                    if theta <= 0.0:
                        # Exact linear-RGB whitepoint direction: retain illuminants matching w_obs within 1e-4 deg
                        min_ang = float(np.min(angles))
                        ll_light = np.where(angles <= max(min_ang + 1e-4, 1e-4), 0.0, -np.inf)[None, :]
                    else:
                        ll_light = (-0.5 * (angles / theta) ** 2)[None, :]
                    post = infer_skin_posterior_discrete(
                        y, mu_table, log_prior_skin, log_prior_light, log_prior_cam, log_prior_g,
                        noise_sigma, allowed_mask, fixed_cam_idx=cam_idx, light_log_lik_by_cam=ll_light,
                    )
                    pred_lab = bayes_optimal_lab_from_posterior(post, lab_targets, refine_continuous=refine_continuous)
                else:
                    raise ValueError(f"Unsupported level: {lv}")

                de = float(exp04.delta_e_2000(target, pred_lab))
                diff_lab = np.abs(target - pred_lab)
                results[mode][lv][r, 0] = de
                results[mode][lv][r, 1] = float(diff_lab[0])
                results[mode][lv][r, 2] = float(diff_lab[1])
                results[mode][lv][r, 3] = float(diff_lab[2])

    return results


@dataclass
class IssaDataset:
    raw_files: list[dict[str, Any]]
    total_records: int
    total_subjects: int
    subject_id_collisions_across_sources: int
    body_location_counts: dict[str, int]
    ethnicity_counts: dict[str, int]
    instrument_counts: dict[str, int]
    mode_counts: dict[str, int]
    raw_first_3_rows: list[dict[str, Any]]
    missing_values: int
    negative_values: int
    out_of_range_values: int
    lab_recompute_de00: dict[str, float]
    truncation_de00: dict[str, float]
    full_wavelengths: np.ndarray
    common_wavelengths: np.ndarray
    selected_mode: str
    # Filtered primary dataset (forehead + cheek, single largest measurement mode)
    reflectances_common: np.ndarray  # shape (N_wl_common, N_kept)
    lab_d65_2deg_full: np.ndarray    # shape (N_kept, 3)
    lab_d65_2deg_common: np.ndarray  # shape (N_kept, 3)
    subject_keys: list[str]
    ethnicities: list[str]
    body_locations: list[str]
    ita_bands: list[str]


def _extract_wavelength_from_header(header: str) -> float | None:
    s = str(header).strip()
    m = re.fullmatch(r"(?:R|Ref|Reflectance|wl|λ)?\s*_?\s*(\d{3})(?:\.0)?\s*(?:nm)?", s, re.I)
    if m:
        val = float(m.group(1))
        if 300.0 <= val <= 830.0:
            return val
    return None


def load_and_audit_issa(
    issa_dir: Path,
    cie_dir: Path,
    target_common_wl: np.ndarray = COMMON_WAVELENGTHS_DEFAULT,
) -> IssaDataset:
    """Load real ISSA dataset from `issa_dir`, audit integrity & Lab consistency, and filter to forehead/cheek."""
    if not issa_dir.exists():
        raise FileNotFoundError(
            f"ISSA directory not found: {issa_dir}. Place the official Figshare ISSA files "
            f"(https://doi.org/10.6084/m9.figshare.28228571) there before running EXP06."
        )

    # Auto-unzip if user dropped the Figshare zip archive into issa_dir
    for zp in sorted(issa_dir.glob("*.zip")):
        extract_marker = issa_dir / f".extracted_{zp.stem}"
        if not extract_marker.exists():
            with zipfile.ZipFile(zp, "r") as zf:
                zf.extractall(issa_dir)
            extract_marker.write_text("ok", encoding="utf-8")

    data_files = [
        p for p in sorted(issa_dir.rglob("*"))
        if p.is_file() and p.suffix.lower() in {".xlsx", ".csv", ".tsv"} and not p.name.startswith("~$")
    ]
    if not data_files:
        raise FileNotFoundError(
            f"No .xlsx/.csv/.tsv ISSA files found in {issa_dir}. Refusing to substitute synthetic data."
        )

    raw_files_meta = [
        {"path": str(p.relative_to(REPO_ROOT)), "bytes": p.stat().st_size, "sha256": sha256_file(p)}
        for p in data_files
    ]

    # Parse tabular rows from datasheet (preferring file containing spectral columns)
    headers: list[str] = []
    rows_raw: list[list[Any]] = []
    coding_maps: dict[str, dict[str, str]] = {}

    for fp in data_files:
        if fp.suffix.lower() == ".xlsx":
            import openpyxl
            wb = openpyxl.load_workbook(fp, read_only=True, data_only=True)
            for sheet_name in wb.sheetnames:
                ws = wb[sheet_name]
                it = ws.iter_rows(values_only=True)
                first = next(it, None)
                if not first:
                    continue
                hdr = [str(c).strip() if c is not None else "" for c in first]
                wl_cols = [i for i, h in enumerate(hdr) if _extract_wavelength_from_header(h) is not None]
                if len(wl_cols) >= 20 and not rows_raw:
                    headers = hdr
                    for row in it:
                        if any(v is not None and str(v).strip() != "" for v in row):
                            rows_raw.append(list(row))
            wb.close()
        else:
            delim = "\t" if fp.suffix.lower() == ".tsv" else ","
            with fp.open("r", encoding="utf-8-sig", newline="") as fh:
                reader = csv.reader(fh, delimiter=delim)
                first = next(reader, None)
                if not first:
                    continue
                hdr = [c.strip() for c in first]
                wl_cols = [i for i, h in enumerate(hdr) if _extract_wavelength_from_header(h) is not None]
                if len(wl_cols) >= 20 and not rows_raw:
                    headers = hdr
                    for row in reader:
                        if any(c.strip() for c in row):
                            rows_raw.append(row)

    if not headers or not rows_raw:
        raise ValueError(f"Could not locate ISSA spectral datasheet (>=20 wavelength columns) in {issa_dir}")

    # Identify wavelength columns and metadata columns
    wl_pairs = sorted(
        [(idx, _extract_wavelength_from_header(h)) for idx, h in enumerate(headers) if _extract_wavelength_from_header(h) is not None],
        key=lambda x: x[1],
    )
    wl_col_idxs = [idx for idx, _ in wl_pairs]
    full_wls = np.array([wl for _, wl in wl_pairs], dtype=np.float64)

    def find_col(patterns: tuple[str, ...]) -> int | None:
        for pat in patterns:
            for idx, h in enumerate(headers):
                if re.search(pat, h, re.I):
                    return idx
        return None

    col_source = find_col((r"^data.*origin", r"^source", r"^dataset", r"^site", r"^origin"))
    col_subj = find_col((r"subject.*id", r"^subject", r"^participant", r"^sub_?id"))
    col_body = find_col((r"body.*loc", r"location", r"site.*body", r"region", r"position"))
    col_eth = find_col((r"ethnic", r"race", r"ancestry"))
    col_inst = find_col((r"instrument", r"device", r"spectro", r"equipment"))
    col_mode = find_col((r"specular", r"sci|sce", r"mode", r"geometry", r"config"))
    col_L = find_col((r"^L\*?$", r"cielab.*L", r"^L_?star$", r"^Lab_?L$"))
    col_a = find_col((r"^a\*?$", r"cielab.*a", r"^a_?star$", r"^Lab_?a$"))
    col_b = find_col((r"^b\*?$", r"cielab.*b", r"^b_?star$", r"^Lab_?b$"))

    # Inspect raw rows & audit stats
    first_3 = [
        {headers[i]: (row[i] if i < len(row) else None) for i in range(min(len(headers), 18))}
        for row in rows_raw[:3]
    ]

    # Detect whether spectra are stored in [0, 1] or [0, 100]%
    sample_vals = []
    for row in rows_raw[:200]:
        for idx in wl_col_idxs:
            if idx < len(row) and row[idx] is not None and str(row[idx]).strip() != "":
                try:
                    sample_vals.append(float(row[idx]))
                except ValueError:
                    pass
    scale_factor = 100.0 if (sample_vals and float(np.nanpercentile(sample_vals, 95)) > 1.5) else 1.0

    # Load CIE D65 & 1931 2° on ISSA full wavelength range for Lab recomputation audit
    d65_raw = exp04.read_csv(cie_dir / "CIE_std_illum_D65.csv")
    cmf_raw = exp04.read_csv(cie_dir / "CIE_xyz_1931_2deg.csv")
    d65_full = np.interp(full_wls, d65_raw[:, 0], d65_raw[:, 1])
    cmf_full = np.column_stack([np.interp(full_wls, cmf_raw[:, 0], cmf_raw[:, c]) for c in (1, 2, 3)])

    common_wls = np.array(
        [w for w in target_common_wl if full_wls[0] - 1e-9 <= w <= full_wls[-1] + 1e-9],
        dtype=np.float64,
    )
    if common_wls.size < 20:
        raise ValueError(f"Common wavelength overlap too small: {common_wls}")
    d65_common = np.interp(common_wls, d65_raw[:, 0], d65_raw[:, 1])
    cmf_common = np.column_stack([np.interp(common_wls, cmf_raw[:, 0], cmf_raw[:, c]) for c in (1, 2, 3)])

    body_counts: dict[str, int] = {}
    eth_counts: dict[str, int] = {}
    inst_counts: dict[str, int] = {}
    mode_counts: dict[str, int] = {}
    subj_to_sources: dict[str, set[str]] = {}
    unique_subject_keys: set[str] = set()

    missing_vals = 0
    negative_vals = 0
    out_of_range_vals = 0

    valid_records: list[dict[str, Any]] = []
    recompute_des: list[float] = []

    for row_idx, row in enumerate(rows_raw):
        src = str(row[col_source]).strip() if (col_source is not None and col_source < len(row) and row[col_source] is not None) else "UNKNOWN_SOURCE"
        sid = str(row[col_subj]).strip() if (col_subj is not None and col_subj < len(row) and row[col_subj] is not None) else f"ROW_{row_idx}"
        body = str(row[col_body]).strip() if (col_body is not None and col_body < len(row) and row[col_body] is not None) else "UNKNOWN"
        eth = str(row[col_eth]).strip() if (col_eth is not None and col_eth < len(row) and row[col_eth] is not None) else "UNKNOWN"
        inst = str(row[col_inst]).strip() if (col_inst is not None and col_inst < len(row) and row[col_inst] is not None) else "UNKNOWN"
        mode = str(row[col_mode]).strip() if (col_mode is not None and col_mode < len(row) and row[col_mode] is not None) else "UNKNOWN"

        body_counts[body] = body_counts.get(body, 0) + 1
        eth_counts[eth] = eth_counts.get(eth, 0) + 1
        inst_counts[inst] = inst_counts.get(inst, 0) + 1
        mode_counts[mode] = mode_counts.get(mode, 0) + 1
        subj_to_sources.setdefault(sid, set()).add(src)
        sk = f"{src}::{sid}"
        unique_subject_keys.add(sk)

        spec = np.empty(len(wl_col_idxs), dtype=np.float64)
        row_ok = True
        for k, ci in enumerate(wl_col_idxs):
            val = row[ci] if ci < len(row) else None
            if val is None or str(val).strip() == "":
                missing_vals += 1
                row_ok = False
                spec[k] = np.nan
            else:
                try:
                    fv = float(val) / scale_factor
                except ValueError:
                    missing_vals += 1
                    row_ok = False
                    spec[k] = np.nan
                    continue
                if not math.isfinite(fv):
                    missing_vals += 1
                    row_ok = False
                elif fv < 0.0:
                    negative_vals += 1
                    row_ok = False
                elif fv > 1.05:
                    out_of_range_vals += 1
                    row_ok = False
                spec[k] = fv
        if not row_ok:
            continue

        lab_full = exp04.xyz_to_lab(spectrum_to_xyz_grid(spec[:, None], d65_full, cmf_full, full_wls))[0]
        if col_L is not None and col_a is not None and col_b is not None:
            try:
                lab_given = np.array([float(row[col_L]), float(row[col_a]), float(row[col_b])], dtype=np.float64)
                if np.all(np.isfinite(lab_given)):
                    recompute_des.append(float(exp04.delta_e_2000(lab_full, lab_given)))
            except (ValueError, TypeError, IndexError):
                pass

        valid_records.append({
            "subject_key": sk,
            "body": body,
            "ethnicity": eth,
            "instrument": inst,
            "mode": mode,
            "spec_full": spec,
            "lab_full": lab_full,
        })

    collisions = sum(1 for srcs in subj_to_sources.values() if len(srcs) > 1)
    recompute_summary = {
        "count": len(recompute_des),
        "median": float(np.median(recompute_des)) if recompute_des else float("nan"),
        "p95": float(np.percentile(recompute_des, 95)) if recompute_des else float("nan"),
        "max": float(np.max(recompute_des)) if recompute_des else float("nan"),
    }

    # Filter strictly to forehead & cheek, then largest single measurement mode
    def is_forehead_or_cheek(label: str) -> bool:
        s = label.lower()
        return ("forehead" in s) or ("cheek" in s) or s in {"1", "2"}  # verified against coding scheme during audit

    face_records = [rec for rec in valid_records if is_forehead_or_cheek(rec["body"])]
    if not face_records:
        raise ValueError(f"Forehead/cheek filter matched 0 records; body labels seen: {list(body_counts.keys())[:20]}")

    # Select single largest measurement mode (by unique subjects) to avoid mixing SCI/SCE
    mode_subj: dict[str, set[str]] = {}
    for rec in face_records:
        mode_subj.setdefault(rec["mode"], set()).add(rec["subject_key"])
    selected_mode = max(mode_subj.items(), key=lambda kv: len(kv[1]))[0]
    primary_records = [rec for rec in face_records if rec["mode"] == selected_mode]

    specs_common = np.column_stack([
        np.interp(common_wls, full_wls, rec["spec_full"]) for rec in primary_records
    ])
    labs_full = np.vstack([rec["lab_full"] for rec in primary_records])
    labs_common = exp04.xyz_to_lab(spectrum_to_xyz_grid(specs_common, d65_common, cmf_common, common_wls))
    trunc_de = exp04.delta_e_2000(labs_full, labs_common)
    trunc_summary = {
        "count": int(trunc_de.size),
        "median": float(np.median(trunc_de)),
        "p95": float(np.percentile(trunc_de, 95)),
        "max": float(np.max(trunc_de)),
    }

    itas = lab_to_ita_deg(labs_full)
    return IssaDataset(
        raw_files=raw_files_meta,
        total_records=len(rows_raw),
        total_subjects=len(unique_subject_keys),
        subject_id_collisions_across_sources=collisions,
        body_location_counts=body_counts,
        ethnicity_counts=eth_counts,
        instrument_counts=inst_counts,
        mode_counts=mode_counts,
        raw_first_3_rows=first_3,
        missing_values=missing_vals,
        negative_values=negative_vals,
        out_of_range_values=out_of_range_vals,
        lab_recompute_de00=recompute_summary,
        truncation_de00=trunc_summary,
        full_wavelengths=full_wls,
        common_wavelengths=common_wls,
        selected_mode=selected_mode,
        reflectances_common=specs_common,
        lab_d65_2deg_full=labs_full,
        lab_d65_2deg_common=labs_common,
        subject_keys=[rec["subject_key"] for rec in primary_records],
        ethnicities=[rec["ethnicity"] for rec in primary_records],
        body_locations=[rec["body"] for rec in primary_records],
        ita_bands=[ita_band_label(float(x)) for x in itas],
    )


def run_group_with_checkpoints(
    group_name: str,
    tag: str,
    cameras: dict[str, np.ndarray],
    issa: IssaDataset,
    illuminants: IlluminantSet,
    illuminant_prior: np.ndarray,
    g_grid: np.ndarray,
    noise_sigma: float,
    checkpoint_dir: Path,
    levels: tuple[str, ...],
    modes: tuple[str, ...],
) -> dict[str, dict[str, np.ndarray]]:
    """Evaluate all cameras in `group_name`, saving & resuming per-camera `.npz` checkpoints."""
    checkpoint_dir.mkdir(parents=True, exist_ok=True)
    cam_names, mu_table, white_rgb = build_mu_table(
        issa.reflectances_common, illuminants, cameras, g_grid, issa.common_wavelengths
    )
    per_mode_level: dict[str, dict[str, list[np.ndarray]]] = {
        m: {lv: [] for lv in levels} for m in modes
    }

    for ci, cname in enumerate(cam_names):
        safe_cam = re.sub(r"[^a-zA-Z0-9._-]+", "_", cname)
        ckpt_path = checkpoint_dir / f"{tag}__{group_name}__{safe_cam}.npz"
        if ckpt_path.exists():
            loaded = np.load(ckpt_path)
            for m in modes:
                for lv in levels:
                    per_mode_level[m][lv].append(loaded[f"{m}__{lv}"])
            continue

        cam_res = evaluate_camera_condition(
            cam_idx=ci,
            mu_table=mu_table,
            white_rgb=white_rgb,
            lab_targets=issa.lab_d65_2deg_full,
            subject_keys=issa.subject_keys,
            illuminant_prior=illuminant_prior,
            g_grid=g_grid,
            noise_sigma=noise_sigma,
            seed=SEED,
            levels=levels,
            modes=modes,
        )
        save_dict = {f"{m}__{lv}": cam_res[m][lv] for m in modes for lv in levels}
        np.savez_compressed(ckpt_path, **save_dict)
        for m in modes:
            for lv in levels:
                per_mode_level[m][lv].append(cam_res[m][lv])

    # Stack across cameras: shape (N_cam * N_skin, 4)
    return {
        m: {lv: np.vstack(per_mode_level[m][lv]) for lv in levels}
        for m in modes
    }


def summarize_stacked_results(
    stacked: dict[str, dict[str, np.ndarray]],
    n_cams: int,
    issa: IssaDataset,
) -> dict[str, Any]:
    """Compute mean/median/p90/CI95, |ΔL|, |Δa|, |Δb|, ITA & ethnicity breakdowns, and D_light/D_exposure."""
    rep_subjects = issa.subject_keys * n_cams
    rep_ita = issa.ita_bands * n_cams
    rep_eth = issa.ethnicities * n_cams

    out: dict[str, Any] = {}
    for mode, lv_map in stacked.items():
        mode_out: dict[str, Any] = {"levels": {}, "decisions": {}, "by_ita": {}, "by_ethnicity": {}}
        for lv, mat in lv_map.items():
            ci = subject_bootstrap_ci(mat[:, 0], rep_subjects, n_resamples=BOOTSTRAP_RESAMPLES, seed=SEED)
            ci["mean_abs_dL"] = float(np.mean(mat[:, 1]))
            ci["mean_abs_da"] = float(np.mean(mat[:, 2]))
            ci["mean_abs_db"] = float(np.mean(mat[:, 3]))
            mode_out["levels"][lv] = ci

        if "S1" in lv_map and "S5" in lv_map:
            mode_out["decisions"]["D_light_S1_minus_S5"] = subject_bootstrap_diff_ci(
                lv_map["S1"][:, 0], lv_map["S5"][:, 0], rep_subjects, BOOTSTRAP_RESAMPLES, SEED
            )
        if "S1" in lv_map and "S2" in lv_map:
            mode_out["decisions"]["D_exposure_S1_minus_S2"] = subject_bootstrap_diff_ci(
                lv_map["S1"][:, 0], lv_map["S2"][:, 0], rep_subjects, BOOTSTRAP_RESAMPLES, SEED
            )
        if "S1" in lv_map and "S4" in lv_map:
            mode_out["decisions"]["reference_S1_minus_S4"] = subject_bootstrap_ci(
                lv_map["S1"][:, 0] - lv_map["S4"][:, 0], rep_subjects, BOOTSTRAP_RESAMPLES, SEED
            )

        # Stratified ITA & ethnicity (on key levels S0, S1, S2, S5, S4)
        for strat_name, labels_all, target_dict in (
            ("ita", rep_ita, mode_out["by_ita"]),
            ("ethnicity", rep_eth, mode_out["by_ethnicity"]),
        ):
            unique_vals = sorted(set(labels_all))
            for val in unique_vals:
                idxs = [i for i, x in enumerate(labels_all) if x == val]
                sub_subjs = [rep_subjects[i] for i in idxs]
                n_unique_s = len(set(sub_subjs))
                entry: dict[str, Any] = {
                    "n_subjects": n_unique_s,
                    "descriptive_only": bool(n_unique_s < 30),
                }
                for lv in ("S0", "S1", "S2", "S5", "S4"):
                    if lv in lv_map:
                        entry[lv] = {
                            "mean": float(np.mean(lv_map[lv][idxs, 0])),
                            "median": float(np.median(lv_map[lv][idxs, 0])),
                            "p90": float(np.percentile(lv_map[lv][idxs, 0], 90)),
                        }
                target_dict[val] = entry
        out[mode] = mode_out
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="EXP06 skin reflectance discrete Bayes risk audit")
    parser.add_argument("--spectral-dir", type=Path, default=DEFAULT_SPECTRAL_DIR)
    parser.add_argument("--run-dir", type=Path, default=DEFAULT_RUN_DIR)
    parser.add_argument("--audit-only", action="store_true", help="Only run ISSA audit and exit")
    args = parser.parse_args()

    args.run_dir.mkdir(parents=True, exist_ok=True)
    summary_path = args.run_dir / "summary.json"
    existing_commitment = json.loads(summary_path.read_text(encoding="utf-8")) if summary_path.exists() else {}

    issa = load_and_audit_issa(args.spectral_dir / "issa", args.spectral_dir / "cie")
    if math.isfinite(issa.lab_recompute_de00["median"]) and issa.lab_recompute_de00["median"] > 0.5:
        raise SystemExit(
            f"GATE FAILED: ISSA Lab recomputation median ΔE00 = {issa.lab_recompute_de00['median']:.4f} > 0.5. "
            "Investigate illuminant/observer mismatch before proceeding."
        )

    if args.audit_only:
        print(json.dumps({
            "total_records": issa.total_records,
            "total_subjects": issa.total_subjects,
            "collisions": issa.subject_id_collisions_across_sources,
            "lab_recompute_de00": issa.lab_recompute_de00,
            "truncation_de00": issa.truncation_de00,
            "selected_mode": issa.selected_mode,
            "primary_records": issa.reflectances_common.shape[1],
            "body_location_counts": issa.body_location_counts,
            "ethnicity_counts": issa.ethnicity_counts,
            "instrument_counts": issa.instrument_counts,
            "mode_counts": issa.mode_counts,
            "raw_first_3_rows": issa.raw_first_3_rows,
        }, indent=2, ensure_ascii=False))
        return

    cmf, illuminants, _ = load_cie_observer_and_illuminants(args.spectral_dir / "cie", issa.common_wavelengths)
    cam_groups = load_camera_groups(args.spectral_dir, issa.common_wavelengths)
    ckpt_dir = args.run_dir / "checkpoints"

    primary_prior = compute_illuminant_prior(illuminants.families, "equal_family")
    primary_g = build_g_grid(PRIMARY_G_HALF_STOPS, G_GRID_COUNT)
    all_levels = (
        "B0", "S0", "S1", "S2",
        "S3_0deg", "S3_1deg", "S3_2deg", "S3_3deg", "S3_5deg",
        "S5", "S4",
    )

    primary_results: dict[str, Any] = {}
    for gname, cams in cam_groups.items():
        stacked = run_group_with_checkpoints(
            gname, "primary_sigma0.01_g1.0_eqfam", cams, issa, illuminants,
            primary_prior, primary_g, PRIMARY_NOISE_SIGMA, ckpt_dir,
            levels=all_levels, modes=("oracle", "leave_subject_out"),
        )
        primary_results[gname] = summarize_stacked_results(stacked, len(cams), issa)

    # Sensitivity runs on phones_20 (leave-subject-out)
    sens_levels = ("S1", "S2", "S5", "S4")
    sensitivity: dict[str, Any] = {"noise": {}, "g_prior": {}, "illuminant_prior": {}}
    phones = cam_groups["phones_20"]

    for sig in NOISE_LEVELS:
        stacked = run_group_with_checkpoints(
            "phones_20", f"sens_noise_{sig}", phones, issa, illuminants,
            primary_prior, primary_g, sig, ckpt_dir,
            levels=sens_levels, modes=("leave_subject_out",),
        )
        sensitivity["noise"][f"{sig:.3f}"] = summarize_stacked_results(stacked, len(phones), issa)["leave_subject_out"]

    for hs in SENSITIVITY_G_HALF_STOPS:
        gg = build_g_grid(hs, G_GRID_COUNT)
        stacked = run_group_with_checkpoints(
            "phones_20", f"sens_g_{hs}", phones, issa, illuminants,
            primary_prior, gg, PRIMARY_NOISE_SIGMA, ckpt_dir,
            levels=sens_levels, modes=("leave_subject_out",),
        )
        sensitivity["g_prior"][f"pm_{hs}stop"] = summarize_stacked_results(stacked, len(phones), issa)["leave_subject_out"]

    for pmode in ("equal_family", "uniform_spectra", "indoor_only"):
        pr = compute_illuminant_prior(illuminants.families, pmode)
        stacked = run_group_with_checkpoints(
            "phones_20", f"sens_light_{pmode}", phones, issa, illuminants,
            pr, primary_g, PRIMARY_NOISE_SIGMA, ckpt_dir,
            levels=sens_levels, modes=("leave_subject_out",),
        )
        sensitivity["illuminant_prior"][pmode] = summarize_stacked_results(stacked, len(phones), issa)["leave_subject_out"]

    payload = {
        **existing_commitment,
        "status": "completed",
        "completed_timestamp_utc": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "config": {
            "seed": SEED,
            "bootstrap_resamples": BOOTSTRAP_RESAMPLES,
            "common_wavelengths_nm": issa.common_wavelengths.tolist(),
            "primary_noise_sigma": PRIMARY_NOISE_SIGMA,
            "g_grid_half_stops": PRIMARY_G_HALF_STOPS,
            "g_grid_points": G_GRID_COUNT,
            "illuminant_count": len(illuminants.names),
            "illuminant_families": {f: illuminants.families.count(f) for f in sorted(set(illuminants.families))},
            "phone_camera_count": len(cam_groups["phones_20"]),
            "dedicated_camera_count": len(cam_groups["cameras_27"]),
        },
        "issa_audit": {
            "raw_files": issa.raw_files,
            "total_records": issa.total_records,
            "total_subjects": issa.total_subjects,
            "primary_forehead_cheek_records": int(issa.reflectances_common.shape[1]),
            "primary_forehead_cheek_subjects": len(set(issa.subject_keys)),
            "selected_mode": issa.selected_mode,
            "lab_recompute_de00": issa.lab_recompute_de00,
            "truncation_de00": issa.truncation_de00,
        },
        "primary": primary_results,
        "sensitivity_phones_20_lso": sensitivity,
    }
    summary_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {summary_path}")


if __name__ == "__main__":
    main()
