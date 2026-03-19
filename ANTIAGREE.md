# ANTIAGREE ledger

Commitments from adversarial reviews. Append new entries; only edit an entry's status line.

## 2026-12-01 - Research novelty must come from real-data evaluation, not new methods
- Context: Every pipeline component (Kubelka–Munk cosmetics, selfie CIEDE2000 shade matching, 12-season classification, Grey-Edge + Planckian WB, log-chromaticity chromophore maps) has direct prior art. Evidence so far (exp03–05) is synthetic only.
- Hypothesis: Illuminant correction (Grey-Edge + Planckian projection + Bradford, as shipped) stabilizes top-3 SKU recommendations across room lights on real phone JPEGs, compared with no white balance.
- Test (by 2027-01-31): Phase 3 from `docs/RESEARCH_PLAN.md` on real, consented iPhone captures with a ColorChecker in frame under 2700K / 4000K / 6500K. Metrics: top-3 SKU Jaccard overlap across light pairs, and skin ΔE00 vs the chart-calibrated reference. Fix the participant count and analysis script before capture; reuse the exp05 harness that calls the shipped TypeScript.
- GO if the corrected pipeline's mean top-3 Jaccard is higher than no-WB with a confidence interval that excludes zero.
- KILL (the research angle; the product continues) if the interval includes zero or correction is worse. Do not add more synthetic relighting experiments, spectral K-M work or melanin/hemoglobin maps in the meantime.
- Status: open

## 2026-12-01 - Amendment: add a correctness guard to the Phase 3 test (before any data)
- Reason: Cross-light Jaccard alone can be gamed; a recommender that ignores the photo is perfectly stable. Found while writing the protocol, before any capture.
- Change: Primary product type is foundation (its target is skin colour directly). Primary arm is phone auto white balance. GO additionally requires that agreement with a chart-calibrated reference top-3 is not worse than `none` (point estimate ≥ 0 and CI not entirely below zero). Full rule: `docs/PHASE3_CAPTURE_PROTOCOL.md` §9.
- KILL also if stability improves but reference agreement drops.
- Status: open

## 2026-12-01 - Amendment: Phase 3 primary product type is lipstick, not foundation (before any data)
- Reason: All 53 foundation shades in `data/product_database.csv` are in the "Very Light" ITA band (lowest ITA° 59.4). Medium and deep participants would get the same darkest shades under every light, scoring perfect stability while being wrong.
- Change: Primary outcome is lipstick top-3 from `matchProducts` with Kubelka–Munk lip blending and no season/undertone arguments. Reference is the pipeline run with `wbMethod = "none"` on the chart-corrected image. Foundation is reported descriptively only. Thresholds unchanged: H1 CI excludes zero; H2 point estimate ≥ 0 and CI not entirely below zero. Full rule: `docs/PHASE3_CAPTURE_PROTOCOL.md` §2, §7.2, §9.
- Note: H1 is now an end-to-end test (light → WB → season → lip target → lip base → ranking), not colour correction alone.
- Separate open issue: foundation catalog needs medium to deep shades with sourced swatches before any foundation claim.
- Status: open
