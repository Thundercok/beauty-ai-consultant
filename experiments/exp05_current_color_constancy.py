#!/usr/bin/env python3
"""Run the app's current non-skin illuminant estimators on a spectral patch scene.

This calls the actual TypeScript SOG/Grey-Edge/Planckian/Bradford functions via tsx.
Inputs are local spectral datasets from exp04; those files are not copied to the repo.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

from exp04_spectral_camera_validation import (
    SEED,
    TRAIN_FRACTION,
    WAVELENGTHS,
    delta_e_2000,
    interpolate_column,
    read_camera,
    read_csv,
    read_illuminants,
    read_reflectances,
    spectrum_to_camera_rgb,
    spectrum_to_xyz,
    xyz_to_lab,
)

ROOT = Path(__file__).resolve().parents[1]
TS_RUNNER = ROOT / "experiments" / "exp05_run_current_estimators.ts"
DEFAULT_DATA_DIR = Path("/tmp/beauty_exp04_data")
DEFAULT_OUTPUT = ROOT / "experiments" / "runs" / "exp05_current_color_constancy" / "summary.json"

XYZ_TO_SRGB = np.array(
    [[3.2404542, -1.5371385, -0.4985314], [-0.969266, 1.8760108, 0.041556], [0.0556434, -0.2040259, 1.0572252]],
    dtype=np.float64,
)


def linear_to_srgb(rgb: np.ndarray) -> np.ndarray:
    clipped = np.clip(rgb, 0.0, 1.0)
    encoded = np.where(clipped <= 0.0031308, 12.92 * clipped, 1.055 * clipped ** (1 / 2.4) - 0.055)
    return np.round(encoded * 255.0).astype(np.uint8)


def build_scenes(data_dir: Path) -> tuple[dict[str, dict[str, object]], dict[str, object]]:
    cmf_data = read_csv(data_dir / "CIE_xyz_1931_2deg.csv")
    cmf = np.column_stack([interpolate_column(cmf_data, cmf_data[:, 0], c) for c in (1, 2, 3)])
    sensitivity = read_camera(data_dir / "iphone15promax.txt")
    reflectance_names, reflectances = read_reflectances(data_dir / "CIE_srf_cfi_1nm.csv")
    illuminants = read_illuminants(data_dir)
    normalized_illuminants = {
        name: spd / np.trapezoid(spd * cmf[:, 1], WAVELENGTHS)
        for name, spd in illuminants.items()
    }
    d65 = normalized_illuminants["CIE_D65"]
    d65_xyz = spectrum_to_xyz(reflectances, d65, cmf)
    d65_camera = spectrum_to_camera_rgb(reflectances, d65, sensitivity)

    # One deterministic participant-independent patch split. Calibrate only on
    # training spectra and make estimator decisions from held-out chart patches.
    rng = np.random.default_rng(SEED)
    indices = np.arange(len(reflectance_names))
    rng.shuffle(indices)
    train_count = int(round(len(indices) * TRAIN_FRACTION))
    train, test = indices[:train_count], indices[train_count:]
    matrix = np.linalg.lstsq(d65_camera[train], d65_xyz[train], rcond=None)[0]
    scenes: dict[str, dict[str, object]] = {}
    target_out_of_gamut = (d65_xyz[test] @ XYZ_TO_SRGB.T < 0).any(axis=1) | (d65_xyz[test] @ XYZ_TO_SRGB.T > 100).any(axis=1)
    for name, spd in normalized_illuminants.items():
        source_camera = spectrum_to_camera_rgb(reflectances[:, test], spd, sensitivity)
        source_xyz_via_d65_matrix = source_camera @ matrix
        source_linear_srgb = source_xyz_via_d65_matrix @ XYZ_TO_SRGB.T / 100.0
        target_linear_srgb = d65_xyz[test] @ XYZ_TO_SRGB.T / 100.0
        source_white_camera = spectrum_to_camera_rgb(np.ones((len(WAVELENGTHS), 1)), spd, sensitivity)[0]
        source_white_xyz = source_white_camera @ matrix
        source_white_srgb = (source_white_xyz @ XYZ_TO_SRGB.T) / 100.0
        white_luma = float(source_white_srgb @ np.array([0.2126729, 0.7151522, 0.072175]))
        oracle_illuminant = (source_white_srgb / max(white_luma, 1e-12)).tolist()
        source_out_of_gamut = (source_linear_srgb < 0).any(axis=1) | (source_linear_srgb > 1).any(axis=1)
        scenes[name] = {
            "source_srgb_8bit": linear_to_srgb(source_linear_srgb).tolist(),
            "target_srgb_8bit": linear_to_srgb(target_linear_srgb).tolist(),
            "source_out_of_gamut": source_out_of_gamut.tolist(),
            "target_out_of_gamut": target_out_of_gamut.tolist(),
            "oracle_illuminant_linear": oracle_illuminant,
        }

    meta = {
        "test_patch_indices_1_based": [int(index + 1) for index in test],
        "train_patch_count": len(train),
        "test_patch_count": len(test),
        "target_out_of_gamut_count": int(target_out_of_gamut.sum()),
        "camera_to_xyz": "Least-squares D65 camera RGB to XYZ transform fitted only on the training spectra.",
    }
    return scenes, meta


def aggregate(data_dir: Path, output: Path) -> dict[str, object]:
    scenes, split_meta = build_scenes(data_dir)
    temp_scene = output.with_suffix(".scene.tmp.json")
    temp_result = output.with_suffix(".ts-result.tmp.json")
    temp_scene.parent.mkdir(parents=True, exist_ok=True)
    temp_scene.write_text(json.dumps({"tile_size": 16, "scenes": scenes}))
    completed = subprocess.run(
        ["node", "--import", "tsx", str(TS_RUNNER), str(temp_scene), str(temp_result)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    method_results = json.loads(temp_result.read_text())["scenes"]
    temp_scene.unlink(missing_ok=True)
    temp_result.unlink(missing_ok=True)

    summaries: dict[str, dict[str, object]] = {}
    for light, methods in method_results.items():
        summaries[light] = {}
        scene = scenes[light]
        target = np.asarray(scene["target_srgb_8bit"], dtype=np.float64)
        source = np.asarray(scene["source_srgb_8bit"], dtype=np.float64)
        source_valid = (np.min(source, axis=1) > 12) & (np.max(source, axis=1) < 245)
        valid = source_valid & ~np.asarray(scene["source_out_of_gamut"], dtype=bool) & ~np.asarray(scene["target_out_of_gamut"], dtype=bool)
        encoded = target / 255.0
        target_linear = np.where(encoded <= 0.04045, encoded / 12.92, ((encoded + 0.055) / 1.055) ** 2.4)
        target_xyz = target_linear @ np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.072175], [0.0193339, 0.119192, 0.9503041]]).T * 100.0
        target_lab = xyz_to_lab(target_xyz)
        for method, details in methods.items():
            corrections = {method: details["corrected_patch_colors"]}
            if "raw_corrected_patch_colors" in details:
                corrections[f"{method}_raw"] = details["raw_corrected_patch_colors"]
            for key, corrected_values in corrections.items():
                corrected = np.asarray(corrected_values, dtype=np.float64)
                corr_encoded = corrected / 255.0
                corr_linear = np.where(corr_encoded <= 0.04045, corr_encoded / 12.92, ((corr_encoded + 0.055) / 1.055) ** 2.4)
                corr_xyz = corr_linear @ np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.072175], [0.0193339, 0.119192, 0.9503041]]).T * 100.0
                de = delta_e_2000(target_lab[valid], xyz_to_lab(corr_xyz[valid]))
                summaries[light][key] = {
                    "mean_deltaE00": float(np.mean(de)),
                    "median_deltaE00": float(np.median(de)),
                    "p90_deltaE00": float(np.percentile(de, 90)),
                    "scored_patch_count": int(valid.sum()),
                    "estimated_illuminant_linear": details["estimated_linear"],
                    "projected_illuminant_linear": details["projected_linear"],
                    "estimated_cct_kelvin": details["cct_kelvin"],
                    "off_locus_degrees": details["off_locus_deg"],
                }
    aggregate_methods: dict[str, dict[str, float]] = {}
    non_d65 = [light for light in summaries if light != "CIE_D65"]
    for method in next(iter(summaries.values())):
        values = [summaries[light][method]["mean_deltaE00"] for light in non_d65]
        aggregate_methods[method] = {
            "mean_across_illuminants": float(np.mean(values)),
            "best_illuminant": float(np.min(values)),
            "worst_illuminant": float(np.max(values)),
            "mean_per_illuminant_p90": float(np.mean([summaries[light][method]["p90_deltaE00"] for light in non_d65])),
        }
    result = {
        "experiment": "exp05_current_color_constancy",
        "status": "synthetic spectral patch scene scored against D65 targets; not portrait or population validation",
        "scoring": "30 held-out CIE patches, excluding source/target out-of-gamut and 12/245 invalid source values; per-light CIEDE2000 after 8-bit quantization",
        "estimators": "actual TypeScript functions from colorConstancy.ts; SOG and Grey-Edge p=3.5, both with and without the pipeline's Planckian projection",
        "split": split_meta,
        "aggregate_non_d65_illuminants": aggregate_methods,
        "results": summaries,
        "limitations": [
            "The 30 held-out chart patches are generic CIE color samples, not skin pixels or a scene background dataset.",
            "The camera-to-XYZ matrix was calibrated under D65; the spectral camera model omits ISP/JPEG processing and spatial mixtures.",
            "The known-whitepoint Bradford method is an oracle that assumes a perfect neutral reference.",
        ],
    }
    output.write_text(json.dumps(result, indent=2) + "\n")
    return {"output": str(output), "aggregate_non_d65_illuminants": aggregate_methods, "results": summaries}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    required = ("CIE_xyz_1931_2deg.csv", "iphone15promax.txt", "CIE_srf_cfi_1nm.csv", "CIE_std_illum_D65.csv", "CIE_std_illum_A_1nm.csv", "CIE_illum_LEDs_1nm.csv")
    missing = [name for name in required if not (args.data_dir / name).exists()]
    if missing:
        sys.exit(f"Missing files in {args.data_dir}: {', '.join(missing)}")
    result = aggregate(args.data_dir, args.output)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
