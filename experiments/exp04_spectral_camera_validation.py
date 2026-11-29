#!/usr/bin/env python3
"""Spectral relighting test for neutral-WB + a fixed D65 camera matrix.

Input reference datasets are deliberately not bundled. See docs/RESEARCH_CONTINUATION_2026-11.md
for sources, licenses, and the expected temporary data directory. Requires NumPy.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

WAVELENGTHS = np.arange(380.0, 751.0, 1.0)
CIE_WHITE_D65 = np.array([0.95047, 1.0, 1.08883], dtype=np.float64)
SEED = 32029
SPLITS = 30
TRAIN_FRACTION = 0.70


def read_csv(path: Path) -> np.ndarray:
    data = np.genfromtxt(path, delimiter=",", encoding="utf-8-sig")
    if data.ndim != 2 or data.shape[1] < 2 or not np.all(np.isfinite(data[:, 0])):
        raise ValueError(f"Invalid numeric CSV: {path}")
    return data


def interpolate_column(data: np.ndarray, wavelength: np.ndarray, column: int) -> np.ndarray:
    return np.interp(WAVELENGTHS, wavelength, data[:, column], left=0.0, right=0.0)


def read_camera_sensitivity(path: Path) -> np.ndarray:
    content = path.read_text(encoding="utf-8-sig")
    try:
        block = content.split("BEGIN_DATA\n", 1)[1].split("\nEND_DATA", 1)[0]
    except IndexError as error:
        raise ValueError("Expected CAMSS text with BEGIN_DATA / END_DATA markers") from error
    rows: list[list[float]] = []
    for line in block.splitlines():
        fields = line.split()
        if len(fields) == 4:
            rows.append([float(value) for value in fields])
    data = np.asarray(rows, dtype=np.float64)
    if data.shape[0] < 20 or data.shape[1] != 4:
        raise ValueError("Expected at least 20 CAMSS wavelength/R/G/B rows")
    return np.column_stack(
        [np.interp(WAVELENGTHS, data[:, 0], data[:, channel], left=0.0, right=0.0) for channel in (1, 2, 3)]
    )


def read_reflectances(path: Path) -> tuple[list[str], np.ndarray]:
    data = read_csv(path)
    if data.shape[1] == 2:
        return ["cie_skin_sample_15"], interpolate_column(data, data[:, 0], 1)[:, None]
    names = [f"cie_cfi_sample_{index + 1:02d}" for index in range(data.shape[1] - 1)]
    values = np.column_stack(
        [interpolate_column(data, data[:, 0], column) for column in range(1, data.shape[1])]
    )
    return names, np.clip(values, 0.0, 1.0)


def read_camera(path: Path) -> np.ndarray:
    return read_camera_sensitivity(path)


def read_illuminants(data_dir: Path) -> dict[str, np.ndarray]:
    result: dict[str, np.ndarray] = {}
    for name, filename in (
        ("CIE_A", "CIE_std_illum_A_1nm.csv"),
        ("CIE_D65", "CIE_std_illum_D65.csv"),
    ):
        data = read_csv(data_dir / filename)
        spd = interpolate_column(data, data[:, 0], 1)
        result[name] = spd

    led_data = read_csv(data_dir / "CIE_illum_LEDs_1nm.csv")
    led_names = ("LED-B1", "LED-B2", "LED-B3", "LED-B4", "LED-B5", "LED-BH1", "LED-RGB1", "LED-V1", "LED-V2")
    for column, name in enumerate(led_names, start=1):
        if column < led_data.shape[1]:
            result[name] = interpolate_column(led_data, led_data[:, 0], column)
    return result


def integrate(values: np.ndarray) -> np.ndarray:
    return np.trapezoid(values, WAVELENGTHS, axis=0)


def spectrum_to_xyz(reflectances: np.ndarray, spd: np.ndarray, cmf: np.ndarray) -> np.ndarray:
    # Normalize each illuminant so a perfect diffuser has Y=1, then scale XYZ to 100.
    y_white = integrate(spd * cmf[:, 1])
    radiance = reflectances * spd[:, None]
    return 100.0 * integrate(radiance[:, :, None] * cmf[:, None, :]) / y_white


def spectrum_to_camera_rgb(reflectances: np.ndarray, spd: np.ndarray, sensitivity: np.ndarray) -> np.ndarray:
    return integrate(reflectances[:, :, None] * spd[:, None, None] * sensitivity[:, None, :])


def xyz_to_lab(xyz: np.ndarray) -> np.ndarray:
    ratio = xyz / (100.0 * CIE_WHITE_D65)
    delta = 6.0 / 29.0
    f = np.where(ratio > delta**3, np.cbrt(ratio), ratio / (3 * delta**2) + 4.0 / 29.0)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], axis=-1)


def delta_e_2000(lab1: np.ndarray, lab2: np.ndarray) -> np.ndarray:
    # CIEDE2000, unit parametric factors, vectorized over samples.
    L1, a1, b1 = np.moveaxis(lab1, -1, 0)
    L2, a2, b2 = np.moveaxis(lab2, -1, 0)
    C1, C2 = np.hypot(a1, b1), np.hypot(a2, b2)
    Cbar = (C1 + C2) / 2
    G = 0.5 * (1 - np.sqrt(Cbar**7 / (Cbar**7 + 25**7)))
    ap1, ap2 = (1 + G) * a1, (1 + G) * a2
    cp1, cp2 = np.hypot(ap1, b1), np.hypot(ap2, b2)
    hp1 = np.mod(np.degrees(np.arctan2(b1, ap1)), 360)
    hp2 = np.mod(np.degrees(np.arctan2(b2, ap2)), 360)
    dL = L2 - L1
    dC = cp2 - cp1
    dh = hp2 - hp1
    dh = np.where(cp1 * cp2 == 0, 0, np.where(dh > 180, dh - 360, np.where(dh < -180, dh + 360, dh)))
    dH = 2 * np.sqrt(cp1 * cp2) * np.sin(np.radians(dh / 2))
    Lbar = (L1 + L2) / 2
    cpbar = (cp1 + cp2) / 2
    hpbar = np.where(
        cp1 * cp2 == 0,
        hp1 + hp2,
        np.where(np.abs(hp1 - hp2) <= 180, (hp1 + hp2) / 2, np.where(hp1 + hp2 < 360, (hp1 + hp2 + 360) / 2, (hp1 + hp2 - 360) / 2)),
    )
    T = 1 - 0.17 * np.cos(np.radians(hpbar - 30)) + 0.24 * np.cos(np.radians(2 * hpbar)) + 0.32 * np.cos(np.radians(3 * hpbar + 6)) - 0.20 * np.cos(np.radians(4 * hpbar - 63))
    Sl = 1 + 0.015 * (Lbar - 50) ** 2 / np.sqrt(20 + (Lbar - 50) ** 2)
    Sc = 1 + 0.045 * cpbar
    Sh = 1 + 0.015 * cpbar * T
    theta = 30 * np.exp(-((hpbar - 275) / 25) ** 2)
    Rc = 2 * np.sqrt(cpbar**7 / (cpbar**7 + 25**7))
    Rt = -Rc * np.sin(np.radians(2 * theta))
    x, y, z = dL / Sl, dC / Sc, dH / Sh
    return np.sqrt(np.maximum(0.0, x * x + y * y + z * z + Rt * y * z))


def summarize(values: list[float]) -> dict[str, float]:
    arr = np.asarray(values, dtype=np.float64)
    return {
        "mean_deltaE00": float(np.mean(arr)),
        "median_deltaE00": float(np.median(arr)),
        "p90_deltaE00": float(np.percentile(arr, 90)),
        "count": int(arr.size),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=Path("/tmp/beauty_exp04_data"))
    parser.add_argument("--output", type=Path, default=Path("experiments/runs/exp04_spectral_camera_validation/summary.json"))
    args = parser.parse_args()
    data_dir = args.data_dir

    required = (
        "CIE_std_illum_D65.csv", "CIE_std_illum_A_1nm.csv", "CIE_illum_LEDs_1nm.csv",
        "CIE_srf_cfi_1nm.csv", "CIE_srf_PS_5nm.csv", "CIE_xyz_1931_2deg.csv", "iphone15promax.txt",
    )
    missing = [name for name in required if not (data_dir / name).exists()]
    if missing:
        raise SystemExit(f"Missing local spectral input files in {data_dir}: {', '.join(missing)}")

    cmf_data = read_csv(data_dir / "CIE_xyz_1931_2deg.csv")
    cmf = np.column_stack([interpolate_column(cmf_data, cmf_data[:, 0], c) for c in (1, 2, 3)])
    sensitivity = read_camera(data_dir / "iphone15promax.txt")
    illuminants = read_illuminants(data_dir)
    sample_names, reflectances = read_reflectances(data_dir / "CIE_srf_cfi_1nm.csv")
    skin_names, skin_reflectances = read_reflectances(data_dir / "CIE_srf_PS_5nm.csv")
    d65_name = "CIE_D65"
    d65_spd = illuminants[d65_name]
    d65_xyz = spectrum_to_xyz(reflectances, d65_spd, cmf)
    d65_camera = spectrum_to_camera_rgb(reflectances, d65_spd, sensitivity)
    d65_skin_xyz = spectrum_to_xyz(skin_reflectances, d65_spd, cmf)
    d65_skin_camera = spectrum_to_camera_rgb(skin_reflectances, d65_spd, sensitivity)

    rng = np.random.default_rng(SEED)
    n = reflectances.shape[1]
    n_train = int(round(n * TRAIN_FRACTION))
    all_indices = np.arange(n)
    records: dict[str, dict[str, list[float]]] = {
        name: {"no_white_balance": [], "neutral_white_balance": [], "per_light_matrix_oracle": [], "skin_no_white_balance": [], "skin_neutral_white_balance": [], "skin_per_light_matrix_oracle": []}
        for name in illuminants
    }
    for _ in range(SPLITS):
        rng.shuffle(all_indices)
        train, test = all_indices[:n_train], all_indices[n_train:]
        d65_matrix = np.linalg.lstsq(d65_camera[train], d65_xyz[train], rcond=None)[0]
        for name, spd in illuminants.items():
            camera_rgb = spectrum_to_camera_rgb(reflectances, spd, sensitivity)
            skin_camera_rgb = spectrum_to_camera_rgb(skin_reflectances, spd, sensitivity)
            # Ideal neutral reflector estimate: channel gains map source white to D65 white.
            source_white = spectrum_to_camera_rgb(np.ones((len(WAVELENGTHS), 1)), spd, sensitivity)[0]
            d65_white = spectrum_to_camera_rgb(np.ones((len(WAVELENGTHS), 1)), d65_spd, sensitivity)[0]
            wb = d65_white / np.maximum(source_white, 1e-12)
            # Diagnostic supervised correction: source-light camera RGB is mapped to
            # paired D65 target XYZ using known chart reflectances.
            oracle_matrix = np.linalg.lstsq(camera_rgb[train], d65_xyz[train], rcond=None)[0]

            predictions = {
                "no_white_balance": camera_rgb[test] @ d65_matrix,
                "neutral_white_balance": (camera_rgb[test] * wb) @ d65_matrix,
                "per_light_matrix_oracle": camera_rgb[test] @ oracle_matrix,
            }
            references = d65_xyz[test]
            target_lab = xyz_to_lab(references)
            for method, predicted_xyz in predictions.items():
                records[name][method].extend(delta_e_2000(target_lab, xyz_to_lab(predicted_xyz)).tolist())
            skin_predictions = {
                "skin_no_white_balance": skin_camera_rgb @ d65_matrix,
                "skin_neutral_white_balance": (skin_camera_rgb * wb) @ d65_matrix,
                "skin_per_light_matrix_oracle": skin_camera_rgb @ oracle_matrix,
            }
            skin_target_lab = xyz_to_lab(d65_skin_xyz)
            for method, predicted_xyz in skin_predictions.items():
                records[name][method].extend(delta_e_2000(skin_target_lab, xyz_to_lab(predicted_xyz)).tolist())

    result = {
        "experiment": "exp04_spectral_camera_validation",
        "status": "spectral forward simulation; linear sensor model; not smartphone JPEG or population validation",
        "camera_profile": "published iPhone 15 Pro Max camera spectral sensitivity; source file kept outside repository",
        "reflectance_sets": {"cie_cfi_samples": len(sample_names), "cie_skin_test_samples": len(skin_names)},
        "illuminant_count_including_reference": len(illuminants),
        "illuminants": list(illuminants),
        "split": {"seed": SEED, "repeats": SPLITS, "train_fraction": TRAIN_FRACTION, "matrix": "3x3 least-squares camera RGB to XYZ fitted under D65 on training reflectance samples"},
        "methods": {
            "no_white_balance": "Apply the D65-fitted 3x3 matrix directly to source-light RGB.",
            "neutral_white_balance": "Use ideal perfect-diffuser RGB gains from source SPD to D65, then apply the D65-fitted 3x3 matrix.",
            "per_light_matrix_oracle": "Fit a separate 3x3 camera RGB to XYZ matrix under each source light on training samples; diagnostic upper bound, not a deployable no-reference method.",
        },
        "scores": {light: {method: summarize(values) for method, values in methods.items()} for light, methods in records.items()},
        "limitations": [
            "CIE test reflectances and one CIE Japanese-skin test sample are not a representative range of human skin spectra.",
            "Ideal linear sensor responses omit ISP processing, tone curves, local enhancement, noise, exposure errors, lens shading, and real capture mismatch.",
            "CIE LED profiles are standard reference spectra and not measured room fixtures in this project.",
            "The iPhone response source documents a measured camera profile, but the upstream file has no explicit reuse license; it is not bundled or copied into the repository.",
        ],
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    print(json.dumps({"output": str(args.output), "reflectance_count": len(sample_names), "illuminants": result["illuminants"], "scores": result["scores"]}, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
