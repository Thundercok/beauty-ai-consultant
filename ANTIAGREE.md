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

## 2026-12-22 - Amendment: allow exp06 skin-reflectance Bayes risk audit on measured spectra before Phase 3
- Reason: The 2026-12-01 entry prohibits adding more synthetic relighting experiments before Phase 3 real-capture evaluation. `exp06_skin_bayes_floor` is not a synthetic relighting method or model benchmark: it uses real spectrophotometer-measured human skin reflectance spectra (ISSA) and measured camera spectral sensitivities to compute the discrete Bayes risk under the simulator prior for single-patch skin ΔE00 under unknown vs. known illumination, exposure, and camera.
- Change: Permit `exp06_skin_bayes_floor` as a one-off feasibility gate (no model training, no edits to `src/`, no paper claims) with two separate pre-registered decisions evaluated on the 20 smartphone cameras, leave-subject-out, at 1% sensor noise (95% subject-bootstrap CI, 2,000 resamples):
  - `D_light = mean(S1) − mean(S5)` (known illuminant spectrum, unknown exposure `g`) to decide the screen-flash / active-illumination direction.
  - `D_exposure = mean(S1) − mean(S2)` (known exposure `g`, unknown illuminant) to decide the exposure-reference direction.
  - For each direction independently: **GO** if the difference is `≥ 1.0 ΔE00` and the 95% CI lower bound is `> 0.5 ΔE00`; **KILL** if the difference is `< 0.5 ΔE00`; otherwise **INCONCLUSIVE**.
- Scope preserved: The Phase 3 real-capture evaluation commitment, its lipstick top-3 metrics, and its GO/KILL criteria remain completely unchanged and open.
- Status: closed 2026-12-24 (D_exposure GO, D_light INCONCLUSIVE; see the close-out entry below)

## 2026-12-24 - Close-out: exp06 skin-reflectance Bayes risk audit
- Result (20 phones, leave-subject-out, 1% noise): `D_exposure` = 2.187 ΔE00 [2.108, 2.261] → **GO**. `D_light` = 0.982 ΔE00 [0.934, 1.029] → **INCONCLUSIVE** (threshold 1.0). It is not rounded up, although some secondary settings pass.
- Sensitivity: with a ±0.25 stop exposure prior, `D_exposure` falls to 0.792 [0.764, 0.820], which is INCONCLUSIVE. The GO depends on exposure being uncertain by more than that.
- Deviations from `docs/EXP06_PREREG.md`: continuous exposure instead of the 21-point grid, one random record per subject, per-channel camera scaling, log-signal noise, and others. Full list and items not run: `experiments/runs/exp06_skin_bayes_floor/summary.json`. The 21-point grid check has no result in the repo yet.
- Provenance: `CONFIG_FROZEN.md` carries a self-recorded timestamp (2026-12-22T09:00:06Z) but was first committed on 2026-12-24 together with the results, so git history does not independently prove the freeze.
- Limits: Bayes risk under a simulator prior with a linear sensor and exactly known exposure. Not accuracy on real users.
- Scope: exp06 was a one-off. This GO does not authorize more simulation or change Phase 3, which stays open.
- Status: closed
