#!/usr/bin/env python3
"""Simulation-based sample size for the Phase 3 primary test.

For each participant count N and each planted effect, generate many synthetic studies
(phase3_synthetic.py), run the exact §9 primary test from phase3_analysis.py (complete
case, H1 and H2 bootstrap CIs, decision rule) and count how often the verdict is GO.

The planted effect is `removed`: the fraction of the light-induced colour shift that the
grey-edge arm removes relative to `none` (0 = no effect, 1 = perfect correction).
`removed = 0` gives the false-GO rate of the decision rule.

The noise model's scale (light shift and image noise, in catalog-spacing units) is an
assumption until the pilot measures it. Re-run with --light-shift-scale and
--image-noise-sd fitted to pilot data before fixing N in protocol §1.

Usage:
  python3 -I experiments/phase3_power.py --out experiments/runs/phase3_power/power.json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import phase3_analysis as pa  # noqa: E402
import phase3_synthetic as ps  # noqa: E402

DEFAULT_PARTICIPANTS = (6, 9, 12, 15, 18, 24, 30)
DEFAULT_REMOVED = (0.0, 0.1, 0.2, 0.3, 0.5)
TARGET_POWER = 0.8


def one_study(args: tuple[int, float, int, int, float, float]) -> str:
    n, removed, seed, resamples, light_shift_scale, image_noise_sd = args
    scenario = ps.Scenario(
        {"none": 1.0, "planckian_sog": 1.0 - removed / 2, "planckian_grey_edge": 1.0 - removed}, {}, ""
    )
    rows = ps.generate(scenario, n, seed, light_shift_scale=light_shift_scale, image_noise_sd=image_noise_sd)
    used = pa.apply_rejection_policy(pa.captures_from_rows(rows), pa.PRIMARY_REJECTION_POLICY)
    h1 = pa.paired_effect(used, pa.PRIMARY_WB, pa.PRIMARY_PRODUCT, "stability", resamples, seed)
    h2 = pa.paired_effect(used, pa.PRIMARY_WB, pa.PRIMARY_PRODUCT, "agreement", resamples, seed + 1)
    return pa.decide(h1, h2)[0]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Simulate P(GO) by participant count and planted effect.")
    parser.add_argument("--participants", type=int, nargs="+", default=list(DEFAULT_PARTICIPANTS))
    parser.add_argument("--removed", type=float, nargs="+", default=list(DEFAULT_REMOVED))
    parser.add_argument("--studies", type=int, default=200, help="simulated studies per cell")
    parser.add_argument("--resamples", type=int, default=1000, help="bootstrap resamples per study")
    parser.add_argument("--light-shift-scale", type=float, default=1.0)
    parser.add_argument("--image-noise-sd", type=float, default=ps.IMAGE_NOISE_SD)
    parser.add_argument("--seed", type=int, default=1000)
    parser.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    parser.add_argument("--out", type=Path)
    args = parser.parse_args(argv)

    started = time.time()
    cells = [(n, r) for n in args.participants for r in args.removed]
    jobs = [
        (n, r, args.seed + 7919 * i + s, args.resamples, args.light_shift_scale, args.image_noise_sd)
        for i, (n, r) in enumerate(cells)
        for s in range(args.studies)
    ]
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        verdicts = list(pool.map(one_study, jobs, chunksize=8))

    p_go: dict[str, dict[str, float]] = {}
    for i, (n, r) in enumerate(cells):
        cell = verdicts[i * args.studies : (i + 1) * args.studies]
        p_go.setdefault(str(n), {})[f"{r:g}"] = cell.count("GO") / len(cell)

    header = "| N | " + " | ".join(f"removed {r:g}" for r in args.removed) + " |"
    print(header)
    print("|" + "---|" * (len(args.removed) + 1))
    for n in args.participants:
        print(f"| {n} | " + " | ".join(f"{p_go[str(n)][f'{r:g}']:.2f}" for r in args.removed) + " |")
    smallest = {
        f"{r:g}": next((n for n in args.participants if p_go[str(n)][f"{r:g}"] >= TARGET_POWER), None)
        for r in args.removed
        if r > 0
    }
    print(f"Smallest N with P(GO) >= {TARGET_POWER}: {smallest}")
    print(f"Monte Carlo SE of each cell <= {0.5 / args.studies ** 0.5:.3f}; {time.time() - started:.0f}s")

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(
            json.dumps(
                {
                    "p_go": p_go,
                    "smallest_n_for_target_power": smallest,
                    "target_power": TARGET_POWER,
                    "settings": {k: (str(v) if isinstance(v, Path) else v) for k, v in vars(args).items()},
                    "noise_model": {
                        "catalog_size": ps.CATALOG_SIZE,
                        "light_shift": ps.LIGHT_SHIFT,
                        "wb_gain": ps.WB_GAIN,
                        "arm_noise_sd": ps.ARM_NOISE_SD,
                        "reference_noise_sd": ps.REFERENCE_NOISE_SD,
                        "repeats": ps.REPEATS,
                    },
                },
                indent=2,
            )
        )
        print(f"Wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
