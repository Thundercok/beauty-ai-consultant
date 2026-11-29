# 02 – Technical Specification

## 1. Design principles
- Classical CV methods generate interpretable illuminant candidates.
- A lightweight model predicts candidate reliability; it does not directly regress final skin color in v1.
- Color spaces, white points, camera assumptions, and normalization must be explicit.
- Inference must be deterministic and independently benchmarkable.
- Global estimation remains a baseline and fallback.

## 2. Input representation
Primary input: RAW or camera-linear RGB with documented black level, white level, demosaicing, and camera metadata when available.

Secondary input: JPEG/sRGB. Inverse sRGB transfer:
- C_lin = C_sRGB / 12.92, if C_sRGB ≤ 0.04045.
- C_lin = ((C_sRGB + 0.055) / 1.055)^2.4, otherwise.

This linearizes the sRGB transfer curve; it does not undo camera white balance, tone mapping, local enhancement, or ISP operations. Report JPEG experiments separately. Never mix RGB values from different color spaces/profiles without an explicit transform.

## 3. Preprocessing and patches
Inputs: image H×W×3, face landmarks, skin probability mask, optional camera and reference metadata.

Create face, skin-confidence, exclusion, highlight, clipping, and valid-pixel masks. Exclude eyes, eyebrows, lips, hair, background, and unreliable pixels. Partition valid facial skin using landmark-defined regions and/or superpixels. Store patch region, valid coverage, area, centroid, and adjacency. Define minimum coverage/pixel thresholds on training/validation only and freeze before test.

## 4. Candidate illuminant estimators
For pixel set Ω and channel c:

**Gray-World**
E_c^GW = mean over p in Ω of I_c(p).

**Shades-of-Gray**
E_c^SoG = (mean over p in Ω of I_c(p)^q)^(1/q).

**Gray-Edge**
E_c^GE = (mean over p in Ω of |∇I_c(p)|^q)^(1/q).

Specify q, gradient operator, scale, border handling, and valid-pixel treatment. Use q for the Minkowski exponent to avoid confusion with pixel index.

**Skin-aware candidate:** robust skin chromaticity/local statistics. Do not assume a universal skin chromaticity prototype. Pigmentation, blood content, makeup, and camera response affect skin appearance; this cue must be allowed low reliability.

Existing Planckian locus, CCT, Duv, and lighting-condition logic may be bounded priors/features, not claimed as novel. Planckian priors do not universally describe fluorescent, multi-peak LED, or mixed illumination.

Normalize candidates for angular comparison: e_tilde = E / (||E||₂ + epsilon). Implement both global and local candidate modes.

## 5. Evidence features
For patch i and candidate k, build z[i,k] from:
- robust linear-RGB mean, standard deviation, and quantiles;
- chromaticity mean and dispersion;
- gradient magnitude and edge density;
- saturation, clipping, and highlight ratios;
- skin-mask confidence and valid-pixel coverage;
- shadow/asymmetry descriptors;
- patch location and facial-region identity;
- candidate illuminant vector and disagreement with other estimators;
- optional camera/metadata features, only if available at inference.

Normalize features using training statistics only. Define missing-metadata behavior.

## 6. Reliability estimator
s[i,k] = MLP_theta(z[i,k])
w[i,k] = softmax over k of s[i,k] / tau
E_hat[i] = sum over k of w[i,k] E[i,k]

Initial experimental configuration: input dimension from fixed feature schema (roughly 32–64); hidden layers 64 and 32; ReLU; dropout 0.1; K output scores; AdamW; learning rate 1e-3; batch size 32–64. These are starting values, not proven optimal settings. Tune on validation only.

Compare learned fusion with uniform fusion, fixed validation-tuned weights, and non-learned reliability heuristics.

## 7. Reliability supervision
Given local reference illuminant E_star[i], candidate angular error:
a[i,k] = arccos(dot(E[i,k], E_star[i]) / (||E[i,k]|| ||E_star[i]|| + epsilon)).

Soft target:
t[i,k] = softmax over k of (-a[i,k] / T).

Reliability loss:
L_rel = -sum_i sum_k t[i,k] log(w[i,k] + epsilon).

Choose T on validation data. Local reference illuminant must be measured or derived by a defensible spatial protocol. A chart elsewhere in the scene is not automatically valid local ground truth for every facial patch.

## 8. Spatial regularization
For neighboring patches (i,j):
L_smooth = sum over (i,j) in N of a_ij ||E_hat[i] - E_hat[j]||₂².

One edge-aware coefficient:
a_ij = exp(-||c_i - c_j||₂² / (2 sigma_c²)),
where c_i is a patch appearance descriptor.

Evaluate boundary preservation and over-smoothing. This is a regularizer, not proof that similar patch colors share illumination. Choose either differentiable optimization during training or deterministic post-processing and document numerical behavior.

## 9. Color correction
Simplified diagonal correction in linear RGB:
R_hat_c(p) = I_c(p) / (E_hat_i,c + epsilon).

Define illuminant scale/reference white, avoid division by near-zero values, and document clipping/gamut handling. Bradford CAT/CAT16 may be alternative adaptation baselines. Do not stack diagonal division and CAT without a defined target white and evidence against double correction.

Convert corrected data to documented Lab conditions (e.g. D65) using a valid RGB-to-XYZ transform/profile. Report robust measurements by anatomical region, not only a whole-face average.

## 10. Uncertainty and abstention
A variance head may predict log_sigma2[i] = MLP_phi(z[i]). For supervised target y and prediction mu:
L_NLL = 0.5 sum_d ((y_d - mu_d)^2 / sigma2_d + log(sigma2_d)).
Use a positive variance parameterization such as softplus plus epsilon.

Illuminant uncertainty must be trained against illuminant reference. Skin-color uncertainty must be evaluated against skin-color measurement error. Do not equate the two. Raw MLP scores are not calibrated probabilities. Calibrate on validation data; report NLL, reliability diagrams, calibration error, risk-coverage, and selective risk. Freeze abstention threshold before test.

## 11. Overall objective and training
Candidate objective:
L = lambda_ang L_ang + lambda_rel L_rel + lambda_smooth L_smooth + lambda_nll L_NLL.

Include NLL only when a valid supervised uncertainty target exists. Select loss weights on validation and report ablations.

Stages:
1. Train reliability estimator from soft candidate-reliability targets.
2. Fine-tune with fused angular loss and spatial regularization.
3. Train/calibrate uncertainty using a separated calibration split or validation-only calibration protocol.

## 12. Suggested module contracts
Research in Python/PyTorch; eventual application integration in TypeScript under src/lib/beauty/saewColor/.

- preprocessing/linearizeRgb: sRGB to linear RGB with metadata.
- preprocessing/skinRegion: skin mask and confidence.
- preprocessing/facePartition: patch geometry and adjacency.
- preprocessing/artifactMask: highlight, clipping, exclusion masks.
- features/colorStatistics: robust patch statistics.
- features/gradientFeatures: gradient features.
- features/illuminationFeatures: fixed feature schema and normalization.
- estimators/grayWorld, shadesOfGray, grayEdge, skinAware, planckianPrior: candidate generation.
- learning/reliabilityEstimator: model adapter.
- learning/uncertaintyEstimator: uncertainty output and calibration.
- fusion/evidenceFusion: weighted fusion.
- fusion/spatialRegularization: map regularization.
- correction/adaptiveCorrection: linear-RGB correction.
- correction/labMeasurement: Lab conversion and regional measurement.
- saewPipeline: orchestration and diagnostics.

Export to ONNX or another runtime only after Python/TypeScript parity tests.

## 13. Result contract
Expose corrected Lab per facial region, aggregate Lab and aggregation rule, patch illumination map, candidate weights, uncertainty and calibration version, quality/abstention decision and reason, input color space/white point, camera metadata availability, processing time, and model version.

Never expose a generic confidence value as a probability unless its probabilistic meaning is validated.