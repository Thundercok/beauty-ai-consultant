#!/usr/bin/env python3
"""Synthetic Phase 3 data with a planted answer, for testing phase3_analysis.py.

Model (in units of catalog spacing; lipstick shades sit at integer positions 0..K-1):
- each participant has a true position u;
- each light pushes the observed colour by LIGHT_SHIFT[light] * wb_gain * arm_gain;
- image noise is drawn once per capture and shared by all pipeline arms (paired);
- the reference is u plus small chart-calibration noise;
- a top-3 is the 3 shades nearest the observed position.

Scenarios plant a known outcome for the primary test (lipstick, auto WB, grey-edge vs none):
- go:               correction removes most of the light shift          -> expected GO
- null:             correction changes nothing                           -> expected KILL (H1)
- worse:            correction amplifies the shift                       -> expected KILL (H1)
- stable_but_wrong: correction pulls every face toward the catalog middle -> expected KILL (H2)

Usage:
  python3 -I experiments/phase3_synthetic.py go --participants 24 --out /tmp/p3_go.csv
"""

from __future__ import annotations

import argparse
import csv
import random
import sys
from dataclasses import dataclass
from pathlib import Path

CATALOG_SIZE = 40
LIGHT_SHIFT = {"2700K": 2.0, "4000K": 0.0, "6500K": -2.0}
WB_GAIN = {"auto": 1.0, "locked": 2.0}
IMAGE_NOISE_SD = 0.6
ARM_NOISE_SD = 0.15
REFERENCE_NOISE_SD = 0.3
REPEATS = 3
COLUMNS = [
    "capture_id", "participant_id", "illuminant_condition", "wb_arm", "pipeline_arm", "app_commit",
    "catalog_sha256", "estimated_cct_k", "estimated_duv", "valid_skin_pixel_count", "rejected_by_validity_gate",
    "skin_L", "skin_a", "skin_b", "ref_skin_L", "ref_skin_a", "ref_skin_b", "skin_deltaE00_vs_ref",
    "lip_base_L", "lip_base_a", "lip_base_b", "season", "season_top_probability", "undertone",
    "foundation_top3", "foundation_ref_top3", "lipstick_top3", "lipstick_ref_top3", "blush_top3", "blush_ref_top3",
    "notes",
]


@dataclass(frozen=True)
class Scenario:
    """arm_gain scales the light shift per pipeline arm; collapse pulls toward the catalog middle."""

    arm_gain: dict[str, float]
    collapse: dict[str, float]
    expected: str


SCENARIOS = {
    "go": Scenario({"none": 1.0, "planckian_sog": 0.6, "planckian_grey_edge": 0.25}, {}, "GO"),
    "null": Scenario({"none": 1.0, "planckian_sog": 1.0, "planckian_grey_edge": 1.0}, {}, "KILL"),
    "worse": Scenario({"none": 1.0, "planckian_sog": 1.2, "planckian_grey_edge": 1.5}, {}, "KILL"),
    "stable_but_wrong": Scenario(
        {"none": 1.0, "planckian_sog": 1.0, "planckian_grey_edge": 1.0}, {"planckian_grey_edge": 0.85}, "KILL"
    ),
}


def top3(position: float, prefix: str) -> str:
    nearest = sorted(range(CATALOG_SIZE), key=lambda k: (abs(k - position), k))[:3]
    return "|".join(f"{prefix}-{k:02d}" for k in sorted(nearest))


def season_label(position: float) -> str:
    return f"season-{min(11, max(0, int(position / CATALOG_SIZE * 12)))}"


def generate(
    scenario: Scenario,
    participants: int,
    seed: int,
    rejection_rate: dict[str, float] | None = None,
    gate_error_threshold: dict[str, float] | None = None,
    light_shift_scale: float = 1.0,
    image_noise_sd: float = IMAGE_NOISE_SD,
) -> list[dict[str, str]]:
    """rejection_rate rejects at random per arm; gate_error_threshold rejects an arm's row when
    its observed position is further than the threshold from the truth (a gate that drops hard cases)."""
    rng = random.Random(seed)
    middle = (CATALOG_SIZE - 1) / 2
    rejection_rate = rejection_rate or {}
    gate_error_threshold = gate_error_threshold or {}
    rows: list[dict[str, str]] = []
    for p in range(participants):
        pid = f"P{p + 1:03d}"
        u = rng.uniform(6, CATALOG_SIZE - 7)
        for light, shift in LIGHT_SHIFT.items():
            for wb, wb_gain in WB_GAIN.items():
                for rep in range(1, REPEATS + 1):
                    capture_id = f"p3_{pid}_{light}_{wb}_rep{rep:02d}"
                    image_noise = rng.gauss(0, image_noise_sd)
                    reference = u + rng.gauss(0, REFERENCE_NOISE_SD)
                    for arm, gain in scenario.arm_gain.items():
                        observed = u + shift * light_shift_scale * wb_gain * gain + image_noise + rng.gauss(0, ARM_NOISE_SD)
                        observed += scenario.collapse.get(arm, 0.0) * (middle - observed)
                        rejected = rng.random() < rejection_rate.get(arm, 0.0) or abs(observed - u) > gate_error_threshold.get(
                            arm, float("inf")
                        )
                        row = dict.fromkeys(COLUMNS, "")
                        row.update(
                            capture_id=capture_id,
                            participant_id=pid,
                            illuminant_condition=light,
                            wb_arm=wb,
                            pipeline_arm=arm,
                            rejected_by_validity_gate="true" if rejected else "false",
                            season="" if rejected else season_label(observed),
                            lipstick_top3="" if rejected else top3(observed, "lip"),
                            lipstick_ref_top3=top3(reference, "lip"),
                            blush_top3="" if rejected else top3(observed, "blush"),
                            blush_ref_top3=top3(reference, "blush"),
                            notes="synthetic",
                        )
                        rows.append(row)
    return rows


def write_csv(rows: list[dict[str, str]], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate synthetic Phase 3 pipeline outputs.")
    parser.add_argument("scenario", choices=sorted(SCENARIOS))
    parser.add_argument("--participants", type=int, default=24)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    write_csv(generate(SCENARIOS[args.scenario], args.participants, args.seed), args.out)
    print(f"Wrote {args.out} ({args.scenario}, expected {SCENARIOS[args.scenario].expected})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
