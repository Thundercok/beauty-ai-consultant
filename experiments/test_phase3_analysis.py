"""Tests for phase3_analysis.py against synthetic data with planted answers.

Run: python3 -I -m unittest discover -s experiments -p "test_phase3_*.py"
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import phase3_analysis as pa  # noqa: E402
import phase3_synthetic as ps  # noqa: E402

RESAMPLES = 1000


def captures_from(rows: list[dict[str, str]]) -> list[pa.Capture]:
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "rows.csv"
        ps.write_csv(rows, path)
        return pa.load_captures(path)


def row(capture_id: str, arm: str, *, pid: str = "P001", light: str = "2700K", rejected: bool = False,
        top3: str = "a|b|c", ref: str = "a|b|c") -> dict[str, str]:
    out = dict.fromkeys(ps.COLUMNS, "")
    out.update(capture_id=capture_id, participant_id=pid, illuminant_condition=light, wb_arm="auto",
               pipeline_arm=arm, rejected_by_validity_gate="true" if rejected else "false",
               season="s", lipstick_top3="" if rejected else top3, lipstick_ref_top3=ref)
    return out


class PlantedScenarios(unittest.TestCase):
    def test_each_scenario_recovers_its_planted_verdict(self) -> None:
        for name, scenario in ps.SCENARIOS.items():
            with self.subTest(scenario=name):
                result = pa.analyse(captures_from(ps.generate(scenario, 24, seed=7)), resamples=RESAMPLES)
                self.assertEqual(result["verdict"], scenario.expected, result["reason"])

    def test_stable_but_wrong_is_killed_by_h2_not_h1(self) -> None:
        result = pa.analyse(captures_from(ps.generate(ps.SCENARIOS["stable_but_wrong"], 24, seed=7)), resamples=RESAMPLES)
        self.assertGreater(result["h1_stability"]["ci"][0], 0)
        self.assertLess(result["h2_agreement"]["ci"][1], 0)

    def test_gate_dropping_hard_cases_fools_available_case_but_not_complete_case(self) -> None:
        # No real effect; the corrected arm's gate drops its worst ~30% of captures.
        rows = ps.generate(ps.SCENARIOS["null"], 24, seed=7, gate_error_threshold={"planckian_grey_edge": 2.0})
        result = pa.analyse(captures_from(rows), resamples=RESAMPLES)
        self.assertEqual(result["verdict"], "KILL", result["reason"])
        self.assertEqual(result["rejection_sensitivity"]["available_case"]["verdict"], "GO")
        self.assertGreater(result["coverage"]["auto/planckian_grey_edge"]["rejection_rate"], 0.2)

    def test_gate_rejecting_every_hard_light_capture_gives_no_verdict(self) -> None:
        rows = ps.generate(ps.SCENARIOS["null"], 24, seed=7, gate_error_threshold={"planckian_grey_edge": 1.0})
        self.assertEqual(pa.analyse(captures_from(rows), resamples=RESAMPLES)["verdict"], "INCOMPLETE")

    def test_same_seed_gives_identical_result(self) -> None:
        caps = captures_from(ps.generate(ps.SCENARIOS["go"], 12, seed=3))
        self.assertEqual(pa.analyse(caps, resamples=500), pa.analyse(caps, resamples=500))


class Policies(unittest.TestCase):
    def test_complete_case_drops_capture_rejected_or_missing_in_any_arm(self) -> None:
        rows = [row("c1", arm) for arm in pa.PIPELINE_ARMS]
        rows += [row("c2", "none"), row("c2", "planckian_sog", rejected=True), row("c2", "planckian_grey_edge")]
        rows += [row("c3", "none"), row("c3", "planckian_grey_edge")]
        kept = {c.capture_id for c in pa.apply_rejection_policy(captures_from(rows), "complete_case")}
        self.assertEqual(kept, {"c1"})

    def test_available_case_drops_only_rejected_rows(self) -> None:
        rows = [row("c1", "none"), row("c1", "planckian_grey_edge", rejected=True)]
        kept = pa.apply_rejection_policy(captures_from(rows), "available_case")
        self.assertEqual([(c.capture_id, c.pipeline_arm) for c in kept], [("c1", "none")])

    def test_rejected_as_miss_scores_zero_even_against_another_rejection(self) -> None:
        rows = [row("c1", "none", rejected=True), row("c2", "none", light="4000K", rejected=True)]
        a, b = pa.apply_rejection_policy(captures_from(rows), "rejected_as_miss")
        self.assertEqual(pa.jaccard(a.top3["lipstick"], b.top3["lipstick"]), 0.0)
        self.assertEqual(pa.jaccard(a.top3["lipstick"], a.ref_top3["lipstick"]), 0.0)

    def test_unknown_policy_raises(self) -> None:
        with self.assertRaises(ValueError):
            pa.apply_rejection_policy([], "best_looking")


class Basics(unittest.TestCase):
    def test_jaccard(self) -> None:
        self.assertEqual(pa.jaccard(frozenset("abc"), frozenset("abd")), 0.5)
        self.assertIsNone(pa.jaccard(frozenset(), frozenset("abc")))

    def test_one_participant_is_incomplete_not_kill(self) -> None:
        result = pa.analyse(captures_from(ps.generate(ps.SCENARIOS["go"], 1, seed=1)), resamples=200)
        self.assertEqual(result["verdict"], "INCOMPLETE")

    def test_duplicate_capture_arm_row_raises(self) -> None:
        with self.assertRaises(ValueError):
            captures_from([row("c1", "none"), row("c1", "none")])

    def test_mixed_light_is_skipped_and_unknown_light_raises(self) -> None:
        self.assertEqual(captures_from([row("c1", "none", light="mixed_6500K_2700K")]), [])
        with self.assertRaises(ValueError):
            captures_from([row("c1", "none", light="3000K")])

    def test_capture_with_chart_mask_over_face_is_excluded_from_every_arm(self) -> None:
        rows = [row(cid, arm) for cid in ("c1", "c2") for arm in pa.PIPELINE_ARMS]
        for r in rows:
            if r["capture_id"] == "c2":
                r["notes"] = "face=found;chart_mask_covers_landmarks=4;validity=ok"
        result = pa.analyse(captures_from(rows), resamples=200)
        self.assertEqual(result["failed_captures_excluded"], 1)
        self.assertEqual(result["captures_in"], 1)


if __name__ == "__main__":
    unittest.main()
