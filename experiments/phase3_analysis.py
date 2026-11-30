#!/usr/bin/env python3
"""Phase 3 confirmatory analysis: recommendation stability under room light.

Implements docs/PHASE3_CAPTURE_PROTOCOL.md §7.3 (metrics) and §9 (decision rule)
for the primary outcome (lipstick, auto WB, planckian_grey_edge vs none) and
reports the same metrics for every other arm and product type.

Input: one CSV shaped like data/templates/phase3_pipeline_outputs.csv, one row per
(capture, pipeline arm). Top-3 columns hold product keys separated by "|"; order is
ignored because the metrics are set overlaps (Jaccard).

Usage:
  python3 -I experiments/phase3_analysis.py data/private/phase3/outputs/pipeline_outputs.csv \
      --out data/private/phase3/outputs/analysis.json

Standard library only, so the frozen script runs without an environment to rebuild.
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import statistics
import sys
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field, replace
from itertools import combinations, product
from pathlib import Path

LIGHTS = ("2700K", "4000K", "6500K")
WB_ARMS = ("auto", "locked")
PIPELINE_ARMS = ("none", "planckian_sog", "planckian_grey_edge")
PRODUCT_TYPES = ("lipstick", "blush", "foundation")

PRIMARY_PRODUCT = "lipstick"
PRIMARY_WB = "auto"
TREATMENT_ARM = "planckian_grey_edge"
CONTROL_ARM = "none"

BOOTSTRAP_RESAMPLES = 10_000
BOOTSTRAP_SEED = 20261201
CI_LEVEL = 0.95

REQUIRED_COLUMNS = (
    "capture_id",
    "participant_id",
    "illuminant_condition",
    "wb_arm",
    "pipeline_arm",
    "rejected_by_validity_gate",
    "season",
)


@dataclass(frozen=True)
class Capture:
    capture_id: str
    participant_id: str
    light: str
    wb_arm: str
    pipeline_arm: str
    rejected: bool
    season: str
    top3: dict[str, frozenset[str]] = field(hash=False)
    ref_top3: dict[str, frozenset[str]] = field(hash=False)
    # Protocol §7.1: the chart mask covered face landmarks, so the capture is excluded from every arm.
    failed: bool = False


FAILED_CAPTURE_NOTE = "chart_mask_covers_landmarks="


def parse_top3(raw: str | None) -> frozenset[str]:
    if not raw:
        return frozenset()
    return frozenset(item.strip() for item in raw.split("|") if item.strip())


def parse_bool(raw: str | None) -> bool:
    return (raw or "").strip().lower() in {"1", "true", "yes", "y"}


def load_captures(path: Path) -> list[Capture]:
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        missing = [c for c in REQUIRED_COLUMNS if c not in (reader.fieldnames or [])]
        if missing:
            raise ValueError(f"{path}: missing columns {missing}")
        return captures_from_rows(reader)


def captures_from_rows(rows: Iterable[dict[str, str]]) -> list[Capture]:
    """Parses and validates rows shaped like phase3_pipeline_outputs.csv."""
    captures: list[Capture] = []
    for line_no, row in enumerate(rows, start=2):
        if not (row.get("capture_id") or "").strip():
            continue
        light = row["illuminant_condition"].strip()
        wb = row["wb_arm"].strip()
        arm = row["pipeline_arm"].strip()
        if light not in LIGHTS:
            # Mixed light is an optional secondary condition; it never enters cross-light pairs.
            if light.lower().startswith("mixed"):
                continue
            raise ValueError(f"line {line_no}: unknown illuminant_condition {light!r}")
        if wb not in WB_ARMS:
            raise ValueError(f"line {line_no}: unknown wb_arm {wb!r}")
        if arm not in PIPELINE_ARMS:
            raise ValueError(f"line {line_no}: unknown pipeline_arm {arm!r}")
        captures.append(
            Capture(
                capture_id=row["capture_id"].strip(),
                participant_id=row["participant_id"].strip(),
                light=light,
                wb_arm=wb,
                pipeline_arm=arm,
                rejected=parse_bool(row["rejected_by_validity_gate"]),
                season=(row.get("season") or "").strip(),
                top3={p: parse_top3(row.get(f"{p}_top3")) for p in PRODUCT_TYPES},
                ref_top3={p: parse_top3(row.get(f"{p}_ref_top3")) for p in PRODUCT_TYPES},
                failed=FAILED_CAPTURE_NOTE in (row.get("notes") or ""),
            )
        )
    seen: set[tuple[str, str]] = set()
    for c in captures:
        key = (c.capture_id, c.pipeline_arm)
        if key in seen:
            raise ValueError(f"duplicate row for capture {c.capture_id} arm {c.pipeline_arm}")
        seen.add(key)
    return captures


REJECTION_POLICIES = ("complete_case", "available_case", "rejected_as_miss")
PRIMARY_REJECTION_POLICY = "complete_case"


def apply_rejection_policy(captures: list[Capture], policy: str = PRIMARY_REJECTION_POLICY) -> list[Capture]:
    """Decide which captures enter the stability and agreement metrics.

    Arms are run offline on the same image, so a capture can be rejected by the validity
    gate in one arm and accepted in another. Coverage (rejection rate per arm) is always
    reported separately from the full input; this function only shapes the metric inputs.

    - complete_case (primary): keep a capture only if every pipeline arm has a row for it
      and none rejected it, so all arms are compared on the same images.
    - available_case (sensitivity): drop only the rejected (capture, arm) rows.
    - rejected_as_miss (sensitivity): keep everything; a rejected row's pipeline top-3 is
      replaced by a placeholder unique to that row, so it overlaps nothing (Jaccard 0),
      not even another rejected row.
    """
    if policy == "complete_case":
        arms_ok: dict[str, set[str]] = defaultdict(set)
        for c in captures:
            if not c.rejected:
                arms_ok[c.capture_id].add(c.pipeline_arm)
        keep = {cid for cid, arms in arms_ok.items() if arms == set(PIPELINE_ARMS)}
        return [c for c in captures if c.capture_id in keep]
    if policy == "available_case":
        return [c for c in captures if not c.rejected]
    if policy == "rejected_as_miss":
        return [
            replace(c, top3={p: frozenset({f"__rejected__/{c.capture_id}/{c.pipeline_arm}"}) for p in PRODUCT_TYPES})
            if c.rejected
            else c
            for c in captures
        ]
    raise ValueError(f"unknown rejection policy {policy!r}")


def jaccard(a: frozenset[str], b: frozenset[str]) -> float | None:
    if not a or not b:
        return None
    return len(a & b) / len(a | b)


def mean_or_none(values: list[float | None]) -> float | None:
    kept = [v for v in values if v is not None]
    return statistics.fmean(kept) if kept else None


def group(captures: list[Capture], wb: str, arm: str) -> dict[str, dict[str, list[Capture]]]:
    """participant -> light -> captures for one WB arm and pipeline arm."""
    out: dict[str, dict[str, list[Capture]]] = defaultdict(lambda: defaultdict(list))
    for c in captures:
        if c.wb_arm == wb and c.pipeline_arm == arm:
            out[c.participant_id][c.light].append(c)
    return out


def cross_light_stability(by_light: dict[str, list[Capture]], product_type: str) -> float | None:
    """Mean over the three light pairs of the mean Jaccard over all cross-light capture pairs."""
    pair_means = []
    for light_a, light_b in combinations(LIGHTS, 2):
        values = [
            jaccard(a.top3[product_type], b.top3[product_type])
            for a, b in product(by_light.get(light_a, []), by_light.get(light_b, []))
        ]
        pair_means.append(mean_or_none(values))
    return mean_or_none(pair_means) if all(m is not None for m in pair_means) else None


def within_light_repeatability(by_light: dict[str, list[Capture]], product_type: str) -> float | None:
    values = [
        jaccard(a.top3[product_type], b.top3[product_type])
        for caps in by_light.values()
        for a, b in combinations(caps, 2)
    ]
    return mean_or_none(values)


def reference_agreement(by_light: dict[str, list[Capture]], product_type: str) -> float | None:
    values = [jaccard(c.top3[product_type], c.ref_top3[product_type]) for caps in by_light.values() for c in caps]
    return mean_or_none(values)


def season_flip_rate(by_light: dict[str, list[Capture]]) -> float | None:
    flips = []
    for light_a, light_b in combinations(LIGHTS, 2):
        for a, b in product(by_light.get(light_a, []), by_light.get(light_b, [])):
            if a.season and b.season:
                flips.append(1.0 if a.season != b.season else 0.0)
    return statistics.fmean(flips) if flips else None


def participant_metrics(captures: list[Capture], wb: str, arm: str, product_type: str) -> dict[str, dict[str, float | None]]:
    out = {}
    for pid, by_light in group(captures, wb, arm).items():
        out[pid] = {
            "stability": cross_light_stability(by_light, product_type),
            "agreement": reference_agreement(by_light, product_type),
            "repeatability": within_light_repeatability(by_light, product_type),
            "season_flip_rate": season_flip_rate(by_light),
        }
    return out


def bootstrap_mean_ci(values: list[float], resamples: int, seed: int) -> tuple[float, float]:
    """Participant-level cluster bootstrap: each value is one participant's paired difference."""
    rng = random.Random(seed)
    n = len(values)
    means = sorted(statistics.fmean(rng.choices(values, k=n)) for _ in range(resamples))
    alpha = (1 - CI_LEVEL) / 2
    lo = means[int(alpha * resamples)]
    hi = means[min(resamples - 1, int((1 - alpha) * resamples) - 1)]
    return lo, hi


def paired_effect(
    captures: list[Capture], wb: str, product_type: str, metric: str, resamples: int, seed: int
) -> dict[str, object]:
    treated = participant_metrics(captures, wb, TREATMENT_ARM, product_type)
    control = participant_metrics(captures, wb, CONTROL_ARM, product_type)
    diffs = {
        pid: treated[pid][metric] - control[pid][metric]
        for pid in sorted(set(treated) & set(control))
        if treated[pid][metric] is not None and control[pid][metric] is not None
    }
    if len(diffs) < 2:
        return {"n_participants": len(diffs), "estimate": None, "ci": None, "per_participant": diffs}
    values = list(diffs.values())
    lo, hi = bootstrap_mean_ci(values, resamples, seed)
    return {
        "n_participants": len(values),
        "estimate": statistics.fmean(values),
        "ci": [lo, hi],
        "per_participant": diffs,
    }


def decide(h1: dict[str, object], h2: dict[str, object]) -> tuple[str, str]:
    """§9 decision rule. Returns (verdict, reason)."""
    if h1["ci"] is None or h2["ci"] is None:
        return "INCOMPLETE", "fewer than 2 participants with both arms; no verdict"
    h1_lo, _ = h1["ci"]
    _, h2_hi = h2["ci"]
    if not h1_lo > 0:
        return "KILL", f"H1 CI lower bound {h1_lo:.3f} does not exclude zero in favour of correction"
    if h2["estimate"] < 0 or h2_hi < 0:
        return "KILL", f"H1 passes but H2 estimate {h2['estimate']:.3f} (CI upper {h2_hi:.3f}) shows lost correctness"
    return "GO", f"H1 CI lower bound {h1_lo:.3f} > 0 and H2 estimate {h2['estimate']:.3f} >= 0"


def constant_recommender(captures: list[Capture], product_type: str) -> dict[str, object]:
    """Scale anchor: always recommend the most common reference top-3."""
    refs = Counter(c.ref_top3[product_type] for c in captures if c.ref_top3[product_type])
    if not refs:
        return {"top3": None, "stability": None, "agreement": None}
    fixed, _ = refs.most_common(1)[0]
    agreement = mean_or_none([jaccard(fixed, ref) for ref in refs.elements()])
    return {"top3": sorted(fixed), "stability": 1.0, "agreement": agreement}


def coverage(captures: list[Capture]) -> dict[str, dict[str, float]]:
    out: dict[str, dict[str, float]] = {}
    for wb in WB_ARMS:
        for arm in PIPELINE_ARMS:
            rows = [c for c in captures if c.wb_arm == wb and c.pipeline_arm == arm]
            if rows:
                out[f"{wb}/{arm}"] = {
                    "captures": len(rows),
                    "rejected": sum(c.rejected for c in rows),
                    "rejection_rate": sum(c.rejected for c in rows) / len(rows),
                }
    return out


def summarise_arms(captures: list[Capture]) -> dict[str, dict[str, float | None]]:
    out = {}
    for product_type in PRODUCT_TYPES:
        for wb in WB_ARMS:
            for arm in PIPELINE_ARMS:
                per_p = participant_metrics(captures, wb, arm, product_type)
                if not per_p:
                    continue
                out[f"{product_type}/{wb}/{arm}"] = {
                    metric: mean_or_none([m[metric] for m in per_p.values()])
                    for metric in ("stability", "agreement", "repeatability", "season_flip_rate")
                } | {"n_participants": len(per_p)}
    return out


def analyse(
    captures: list[Capture], resamples: int = BOOTSTRAP_RESAMPLES, seed: int = BOOTSTRAP_SEED
) -> dict[str, object]:
    failed_ids = {c.capture_id for c in captures if c.failed}
    captures = [c for c in captures if not c.failed]

    def primary_test(policy: str) -> dict[str, object]:
        policy_used = apply_rejection_policy(captures, policy)
        h1 = paired_effect(policy_used, PRIMARY_WB, PRIMARY_PRODUCT, "stability", resamples, seed)
        h2 = paired_effect(policy_used, PRIMARY_WB, PRIMARY_PRODUCT, "agreement", resamples, seed + 1)
        verdict, reason = decide(h1, h2)
        return {"verdict": verdict, "reason": reason, "h1_stability": h1, "h2_agreement": h2}

    primary = primary_test(PRIMARY_REJECTION_POLICY)
    used = apply_rejection_policy(captures, PRIMARY_REJECTION_POLICY)
    sensitivity = {
        policy: {k: v for k, v in primary_test(policy).items()}
        for policy in REJECTION_POLICIES
        if policy != PRIMARY_REJECTION_POLICY
    }
    return {
        "verdict": primary["verdict"],
        "reason": primary["reason"],
        "primary": {
            "product_type": PRIMARY_PRODUCT,
            "wb_arm": PRIMARY_WB,
            "effect": f"{TREATMENT_ARM} - {CONTROL_ARM}",
            "rejection_policy": PRIMARY_REJECTION_POLICY,
        },
        "h1_stability": primary["h1_stability"],
        "h2_agreement": primary["h2_agreement"],
        "rejection_sensitivity": sensitivity,
        "bootstrap": {"resamples": resamples, "seed": seed, "ci_level": CI_LEVEL},
        "failed_captures_excluded": len(failed_ids),
        "captures_in": len({c.capture_id for c in captures}),
        "captures_used": len({c.capture_id for c in used}),
        "coverage": coverage(captures),
        "constant_recommender": {p: constant_recommender(used, p) for p in PRODUCT_TYPES},
        "arms": summarise_arms(used),
    }


def _fmt_effect(name: str, effect: dict[str, object]) -> str:
    if effect["ci"] is None:
        return f"{name}: n={effect['n_participants']}, not estimable"
    lo, hi = effect["ci"]
    return f"{name}: n={effect['n_participants']}  estimate {effect['estimate']:+.3f}  95% CI [{lo:+.3f}, {hi:+.3f}]"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("csv", type=Path, help="phase3 pipeline outputs CSV")
    parser.add_argument("--out", type=Path, help="write the full result as JSON")
    parser.add_argument("--resamples", type=int, default=BOOTSTRAP_RESAMPLES)
    parser.add_argument("--seed", type=int, default=BOOTSTRAP_SEED)
    args = parser.parse_args(argv)

    result = analyse(load_captures(args.csv), args.resamples, args.seed)
    print(f"Verdict: {result['verdict']} ({result['reason']})")
    print(_fmt_effect("H1 stability   ", result["h1_stability"]))
    print(_fmt_effect("H2 agreement   ", result["h2_agreement"]))
    print(f"Captures used: {result['captures_used']} of {result['captures_in']} (policy: {PRIMARY_REJECTION_POLICY})")
    for policy, sens in result["rejection_sensitivity"].items():
        print(f"Sensitivity {policy}: {sens['verdict']}  |  " + _fmt_effect("H1", sens["h1_stability"]))
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(result, indent=2, sort_keys=True))
        print(f"Wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
