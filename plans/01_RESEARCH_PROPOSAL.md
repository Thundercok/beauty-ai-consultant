# 01 – Research Proposal

## Working title
**Spatially Adaptive Evidence-Weighted Color Constancy for Robust Facial Skin Color Estimation under Varying Illumination**

Method name: SAEW-Color. The title is provisional pending a structured literature review.

## Problem
A camera records facial appearance as a combination of surface reflectance, illumination, camera spectral sensitivity, exposure, and image-processing operations. The same person's skin can therefore produce different RGB values under daylight, warm/cool LEDs, fluorescent lighting, mixed illumination, shadow, or different camera pipelines.

Global color-constancy methods typically estimate one illuminant for an image or crop. This can be inadequate when illumination varies spatially across the face. Local estimates, however, can be noisy due to low texture, highlights, makeup, segmentation errors, and intrinsic pigmentation variation.

## Research question
Can local illuminant candidate estimation, learned evidence reliability, and spatially aware fusion reduce facial skin-color measurement error and improve repeatability under changing illumination and camera conditions compared with global and local classical baselines?

## Hypotheses
- **H1 – Spatial estimation:** Local candidates and spatial fusion reduce skin-color error compared with one global illuminant, especially under directional or mixed illumination.
- **H2 – Reliability learning:** A lightweight learned reliability estimator improves fusion over uniform and fixed-weight fusion.
- **H3 – Regularization:** Edge-aware regularization reduces noisy illumination maps without erasing meaningful illumination boundaries.
- **H4 – Uncertainty:** Calibrated uncertainty identifies unreliable measurements and improves selective risk when the system abstains.
- **H5 – Generalization:** Benefits persist on held-out participants, cameras, and lighting conditions.

Each hypothesis is falsifiable. Unsupported hypotheses must be revised or removed.

## Proposed pipeline
1. Normalize input color representation.
2. Detect face landmarks, skin mask, and exclusion masks.
3. Partition valid facial skin into patches/superpixels.
4. Generate local candidates using Gray-World, Shades-of-Gray, Gray-Edge, skin-region statistics, and justified priors.
5. Extract color, chromaticity, gradient, saturation, clipping, mask-quality, shadow, location, and candidate-disagreement features.
6. Use a compact MLP to predict candidate reliability.
7. Fuse candidates spatially and regularize the illumination map.
8. Correct color in a documented linear color space.
9. Estimate and calibrate uncertainty; abstain when evidence is insufficient.
10. Measure regional CIELAB and compare against instrument-based references.

## Observation model and limitations
A simplified model is I_c(x,y) ≈ R_c(x,y) E_c(x,y), where I is observed linear RGB, R is surface reflectance under the selected representation, and E is illumination. Real image formation also includes spectral integration, camera sensitivity, shading, specular reflection, tone mapping, and ISP operations.

A single RGB image does not generally identify reflectance and illumination uniquely. Describe SAEW-Color as an estimator under specified capture/calibration conditions, not universal physical reflectance recovery.

## Candidate contributions – not yet established
1. Skin-region-specific reliability learning conditioned on mask quality, highlight/clipping, shadow, chromaticity, gradients, and candidate disagreement.
2. Spatially regularized evidence fusion designed and evaluated for facial skin color measurement.
3. Measurement-aware uncertainty evaluated against instrument-based skin-color error.
4. Controlled subject-independent, camera-held-out, and illumination-held-out evaluation.

These are hypotheses, not established novelty claims. Compare against spatial color constancy, skin-tone estimation, scene-aware color constancy, uncertainty-aware illuminant estimation, and camera adaptation.

## Scope
**Included:** facial skin color measurement; controlled/documented illumination; RAW/linear RGB primary path; JPEG as separate practical test; local/global illuminant estimation; reliability learning; uncertainty and abstention; cross-camera evaluation.

**Excluded from core paper:** clinical diagnosis; Fitzpatrick phototype prediction; ethnicity/nationality inference; beauty/attractiveness scoring; exact melanin or hemoglobin concentration from ordinary RGB; full generative relighting.

## Outcomes
Primary: per-region CIEDE2000 error against an instrument-based skin-color reference.

Secondary: illuminant angular error, within-subject repeatability, P90 error, uncertainty calibration, risk/coverage, runtime, and robustness.

## Go/no-go criteria
Proceed with a full method claim only if a reproducible benchmark exists, ground truth supports the claim, participant leakage is excluded, proposed components outperform strong baselines, gains are not isolated to one device/condition/group, and uncertainty is empirically calibrated. If local estimation does not help, investigate whether spatial illumination variation is present before adding model complexity.