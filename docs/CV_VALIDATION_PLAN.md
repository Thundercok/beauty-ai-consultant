# Computer-Vision Validation Plan

**Status:** Proposed protocol; no population-level validation results are claimed.
**Scope:** Skin and lip color measurement, illumination robustness, season/face-shape estimates, and quality warnings.

For the current controlled-light color study, use the [real-capture pilot protocol](REAL_CAPTURE_PILOT_PROTOCOL.md) and its blank [capture](../data/templates/exp04_capture_manifest.csv) and [reference measurement](../data/templates/exp04_reference_measurements.csv) templates.

## 1. Principles

- Participation must be informed and opt-in. Do not commit identifiable face images to the public repository.
- Keep nationality separate from measured color and do not use nationality as a model prior.
- Record device, lighting and capture conditions so failures can be analyzed rather than hidden in one aggregate score.
- Skin and lip measurements require separate evidence gates and separate evaluation.
- Establish baseline performance before setting pass/fail thresholds.

## 2. Capture protocol

For each consented session, record only the metadata needed for evaluation:

- Device make/model, camera (front/rear), operating system and app version.
- Lighting: daylight, warm LED, cool LED, fluorescent/green cast, mixed light and flash.
- Capture distance, face orientation and whether exposure/white balance was locked.
- A calibrated color reference captured in the same scene where practical.
- Separate skin-depth descriptors, self-described undertone and lip characteristics; none should be treated as ground truth for another.
- Whether the participant wears foundation, sunscreen, lipstick, balm or gloss.
- Repeat captures after repositioning and under at least two lighting conditions.

Include a broad range of skin depths, undertones, lip pigmentation patterns, ages and device camera pipelines. Report coverage gaps explicitly.

## 3. Reference and annotation

- Skin color: compare sampled regions with a suitable calibrated reference captured under the same illumination. Document reference instrument, calibration and geometry.
- Lip color: annotate the visible lip vermilion region and record product/finish state. Do not use skin color as a proxy for lip color.
- Lip mask: create manually reviewed masks for a subset and compare the current landmark-circle mask with contour-derived alternatives.
- Season labels: obtain independent assessments from multiple trained color consultants using a documented protocol; measure agreement before treating consensus as a reference label.
- Face shape: if retained, define a repeatable annotation protocol and report inter-rater agreement. Treat subjective labels cautiously.

## 4. Metrics

| Component | Metrics to report | Required breakdowns |
|---|---|---|
| Skin color | Median and P90 ΔE00 vs reference; within-person repeatability | Device, lighting, skin-depth group |
| Skin sampling | Valid-pixel coverage, false rejection, background contamination | Device, lighting, skin-depth group |
| Lip color | Median and P90 ΔE00 vs lip reference; fallback rate | Device, lighting, pigmentation, product/finish |
| Lip mask | IoU, precision, recall | Device, pose, lip shape / occlusion |
| Illuminant correction | Residual color error before/after correction | Lighting type, device, skin-depth group |
| Season estimate | Confusion matrix, macro-F1, calibration and abstention rate | Reference-consensus strength and capture conditions |
| Face-shape estimate | Confusion matrix only if labels are sufficiently reliable; otherwise report agreement and geometric error | Annotator agreement, device, pose |
| Quality indicator | Error distributions by quality band; warning sensitivity | All capture strata |

Do not select thresholds after looking only at aggregate accuracy. Report confidence intervals and sample counts. Include failure examples and abstentions.

## 5. Suggested evaluation sequence

1. **Instrumentation:** add lip evidence fields (sample count, valid-pixel ratio, clipping count, fallback flag and status) before changing the sampling algorithm.
2. **Pilot:** collect a small consented multi-device set to test the protocol and identify missing strata. This pilot is not sufficient for public accuracy claims.
3. **Baseline:** evaluate the existing pipeline without tuning; preserve a reproducible version and configuration.
4. **Ablations:** compare skin gates, white-balance options and lip-mask alternatives independently.
5. **Calibration:** tune warning thresholds only on a development split; reserve a participant/device-separated holdout set.
6. **Release review:** publish sample counts, metrics, subgroup breakdowns, failure cases and limitations before making accuracy claims.

## 6. Initial release gates

No numerical accuracy gate is set yet. First establish a reference-device pilot and quantify measurement repeatability. A release must not:

- silently substitute a default lip color when lip evidence is missing;
- display high analysis quality when skin evidence is absent;
- equate ITA categories with Fitzpatrick phototypes;
- claim validated performance for Vietnamese users from bundled portraits or unit tests alone;
- tune and report performance on the same participants or images.

## 7. Data governance

Use explicit consent, a defined retention period and restricted access to raw images. Prefer storing derived measurements and annotations separately from identifiable images. Delete raw images when the agreed evaluation purpose is complete. Never publish participant images or metadata that could identify a person without separate, explicit permission.
