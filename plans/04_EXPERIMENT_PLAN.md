# 04 – Experiment Plan

## 1. Objectives
Evaluate skin-color accuracy, repeatability, generalization to unseen participants/cameras/lighting, robustness to image degradation, uncertainty calibration/selective prediction, and runtime.

## 2. Baselines
**Global classical:** Gray-World, White-Patch, Shades-of-Gray, Gray-Edge.

**Chromatic adaptation:** Bradford CAT and CAT16.

**Skin-aware/learning:** a reproducible published skin-aware color-constancy method and a reproducible learning-based color-constancy method if their input modalities and training protocols can be matched.

**Existing system:** current Beauty AI Consultant pipeline.

**Proposed ablations:** global candidates with uniform fusion; local candidates with uniform fusion; local candidates with fixed validation-tuned weights; local candidates with learned reliability; learned fusion plus spatial regularization; full method with uncertainty/abstention.

CAT methods are adaptation baselines, not necessarily independent illuminant estimators. Do not compare incompatible modalities without a separate experiment.

## 3. Splits
Primary split is participant-independent. All captures, patches, and augmentations from one participant remain in one partition.

Provisional split: train 70%, validation 15%, test 15%, subject to sample size and stratification. If data are limited, use participant-grouped cross-validation plus an untouched final test set.

Additional evaluations: held-out camera; held-out illumination; optionally jointly held-out camera and illumination.

## 4. Primary metrics
**Skin color:** CIEDE2000 between predicted and instrument-reference Lab under declared white point and measurement convention. Report mean, median, P90, confidence intervals, anatomical region, and Lab channel-wise MAE.

**Illuminant:** angular error AE = arccos(dot(E_hat,E_ref)/(||E_hat|| ||E_ref|| + epsilon)). Report mean, median, P90 in degrees. Only report patch-level AE where local reference is defensible.

**Repeatability:** within-subject dispersion and paired color differences across repeats and lighting, by anatomical region.

## 5. Secondary metrics
Valid skin-pixel coverage; accepted/abstained proportion; error conditional on accepted samples; risk-coverage curve; uncertainty NLL/calibration; runtime per image/megapixel; memory/model size; robustness degradation.

## 6. Ablation matrix

| ID | Local candidates | Learned weights | Spatial regularization | Uncertainty |
|---|---:|---:|---:|---:|
| B0 Existing pipeline | No | No | No | Existing heuristic |
| B1 Global classical fusion | No | No | No | No |
| B2 Local uniform fusion | Yes | No | No | No |
| B3 Local fixed-weight fusion | Yes | No | No | No |
| B4 Local learned fusion | Yes | Yes | No | No |
| B5 Learned + edge-aware regularization | Yes | Yes | Yes | No |
| B6 Full SAEW-Color | Yes | Yes | Yes | Yes |

Further ablations: remove each candidate; remove skin-aware features; remove shadow/highlight features; vary patch size/partition; compare regularizers; compare uncertainty calibration methods.

## 7. Robustness
Test controlled highlight, shadow, green/magenta cast, exposure shift, compression, downsampling, blur, skin-mask erosion/dilation or segmentation noise, and partial occlusion where appropriate. Report perturbation strength. Synthetic corruptions complement, not replace, real captures.

## 8. Statistical analysis
- Participant-level paired comparisons.
- Bootstrap confidence intervals by participant, not independent patches.
- Paired t-test only when assumptions are reasonable; otherwise paired Wilcoxon or a suitable hierarchical model.
- Report effect sizes and confidence intervals alongside p-values.
- Correct for multiple comparisons where appropriate.
- Report per-camera, per-lighting, and relevant skin-measurement strata where sample size permits.
- Do not overinterpret small subgroup counts.

## 9. Tables and figures
Tables: overall skin error; lighting-wise; camera-wise; region-wise; illuminant AE; repeatability; cross-camera/illumination; ablations; uncertainty; runtime.

Figures: pipeline; masks/patches; candidate and fused illumination maps; reference-vs-predicted Lab; ΔE00 distributions; repeatability; calibration; risk-coverage; failure cases.

## 10. Interpretation
Lower illuminant angular error does not automatically imply lower skin-color error. Visual attractiveness of a corrected image is not evidence of colorimetric accuracy. If full SAEW does not beat the strongest baseline, report negative results and characterize where local estimation helps or fails. Never tune on the test set.