# Phase 3 Capture Protocol: Recommendation Stability Under Room Light

**Status:** Confirmatory protocol, not yet run. Fill in the pre-registration block (§1) and commit it before the first confirmatory capture.
**Decision it serves:** The 2026-12-01 entry in [`ANTIAGREE.md`](../ANTIAGREE.md): does the shipped illuminant correction make product recommendations more stable *and* no less correct on real phone photos?
**Relation to other docs:** Capture handling, metadata hygiene and consent follow the [real-capture pilot protocol](REAL_CAPTURE_PILOT_PROTOCOL.md) and the [CV validation plan](CV_VALIDATION_PLAN.md). This document adds the recommendation outcome, the light set, the phone white-balance arms and the analysis plan.

---

## 1. Pre-registration block (fill before capture, then do not edit)

| Item | Value |
|---|---|
| App commit hash (frozen pipeline) | `TBD` |
| `data/product_database.csv` SHA-256 | `TBD` |
| Confirmatory participant count `N` | `TBD` (pilot participants are excluded; see §4) |
| Phone model(s) and camera (front/rear) | `TBD` |
| Chart model and reference-data source | `TBD` (24 patches as L\*a\*b\* in [`phase3_chart_reference.csv`](../data/templates/phase3_chart_reference.csv) format) |
| Light sources (make/model) per condition | `TBD` |
| Pipeline runner path and commit | `experiments/phase3_run_pipeline.ts` with `experiments/phase3_image_tool.py` (tests: `experiments/test_phase3_runner.py`), commit `TBD` |
| Analysis script path and commit | `experiments/phase3_analysis.py` (tests: `experiments/test_phase3_analysis.py`), commit `TBD` |
| Date frozen | `TBD` |

Choose `N` from a power calculation on the pilot's observed variance, or state that the study is descriptive and that the CI width is the result. Do not choose `N` after looking at confirmatory data.

### 1.1 How to choose `N`

`experiments/phase3_power.py` simulates whole studies with `experiments/phase3_synthetic.py` and runs the exact §9 primary test on each, counting how often the verdict is GO. The planted effect is the fraction of the light-induced colour shift that `planckian_grey_edge` removes relative to `none`.

**Smallest effect worth detecting:** correction removes at least **15%** of the shift. Smaller improvements would not change what users are shown often enough to matter.

Results with the generator's default noise model and two alternatives (400 simulated studies per cell, Monte Carlo SE ≤ 0.025; `experiments/runs/phase3_power/*.json`):

| Noise model | False-GO rate (no effect), N ≥ 8 | False-GO rate, N ≤ 6 | Smallest N with P(GO) ≥ 0.8 at 15% removed | at 10% removed |
|---|---|---|---|---|
| Default (light shift 1.0, image noise 0.6) | 0.03–0.05 | 0.05–0.08 | 4 | 8 |
| Phone auto-WB already removes half the shift | 0.03–0.05 | 0.06–0.08 | 16 | > 24 |
| Twice the image noise | 0.03–0.05 | 0.04–0.09 | 8 | 16 |

The percentile bootstrap gives too many false GOs with very few participants (nominal one-sided rate 2.5%), so **`N` is never below 10**, whatever the power says.

**Rule:**
1. After the pilot (§4), fit the generator's two noise parameters to it. Choose `--light-shift-scale` and `--image-noise-sd` so that the synthetic `none` arm's lipstick within-light repeatability and cross-light stability (auto WB) match the pilot's.
2. Run `phase3_power.py` with those values.
3. Set `N` to the smallest participant count with P(GO) ≥ 0.80 at 15% removed, and at least 10.
4. Record the fitted parameters, the command and the resulting `N` in the table above before the first confirmatory capture.

Until the pilot exists, **16** is the planning figure: it reaches 0.80 at 15% removed under all three noise models.

---

## 2. Questions and outcomes

**H1 (stability).** With the phone's normal auto white balance, the shipped correction (`planckian_grey_edge`) gives higher cross-light top-3 overlap than `none`.

**H2 (correctness guard).** The shipped correction's top-3 agrees with a chart-calibrated reference top-3 at least as often as `none` does.

H2 is required because stability alone can be gamed: a recommender that ignores the photo and always returns the same three SKUs scores perfect stability. §7 reports that constant baseline so readers can see the scale.

### Primary product type

**Lipstick** (`product_type = lipstick`). The ranked list is exactly this call, with no season or undertone arguments, so the order is pure CIEDE2000 distance after Kubelka–Munk blending over the measured lip:

```ts
matchProducts(report.blendedTargets.lip, products, {
  productType: "lipstick",
  lipBaseLab: report.lipMetrics.lipBaseLab,
  topK: 3,
  catalogIlluminant: "D65",
});
```

This makes H1 an **end-to-end** test: light → white balance → skin Lab → season probabilities → lip target → lip base → ranking. A result says whether correction stabilises what the user is actually shown. It does not isolate colour correction alone; §8 lists the paths that §9's secondary analyses separate.

**Blush is secondary** (same call with `productType: "blush"` and `report.blendedTargets.blush`, no lip base).

**Foundation is excluded from the decision.** When this protocol was written, every foundation shade in the catalog was in the "Very Light" ITA band (53 shades; lowest ITA° 59.4), so medium and deeper participants would have been matched to the same darkest shades under every light: perfect stability while being wrong. Commit `ce29d08` added 153 Light-to-Dark shades, but their colours are retailer swatch-photo values, not measurements (`data/product_database_notes.md`). Report foundation descriptively only, with that provenance stated.

---

## 3. Design

Within-participant, fully crossed:

| Factor | Levels |
|---|---|
| Room light | 2700K warm LED, 4000K neutral LED, 6500K daylight-type source. Optional secondary: mixed (6500K + 2700K from opposite sides) |
| Phone white balance | **Auto** (primary: what real users submit) and **locked** at one fixed setting (stress arm: shows what the app's correction does when the phone does not help) |
| Repeat | 3 per cell, participant and phone repositioned between repeats |
| Pipeline arm (offline, same image) | `none`, `planckian_sog`, `planckian_grey_edge` |

Light order is counterbalanced across participants with a 3×3 Latin square (rows: 2700-4000-6500, 4000-6500-2700, 6500-2700-4000), assigned by participant index modulo 3. Within a light, run auto then locked WB in alternating order per participant.

Pipeline arms are applied offline to the same submitted image, so arm comparisons are paired within image.

---

## 4. Pilot before confirmation

Run 2–3 pilot sessions with the full procedure. Use them only to check the rig, timing, file naming, chart detection, glare and clipping rates, and to fit the noise parameters that set `N` (§1.1). That fit uses only the `none` arm's repeatability and stability, never a comparison between arms. **Exclude pilot data from the confirmatory analysis.** If the pilot forces a procedure change, update this document *before* filling §1.

---

## 5. Equipment

- One phone model fixed for the study (record OS version; disable beauty filters, portrait mode, HDR where the camera allows; record anything that cannot be disabled).
- Tripod or fixed mount; fixed face–camera distance (record it).
- Calibrated colour chart with reference spectral or L\*a\*b\* data. If no certified data exist for the physical chart, measure it once and record the instrument, illuminant and observer.
- Three light sources, each with measured SPD, CCT, Duv and illuminance at the face/chart plane.
- Optional but strongly preferred: a calibrated spectrophotometer or colorimeter for a fixed cheek site (3 readings per session).
- Neutral, matte, non-coloured background; record its colour.

---

## 6. Session procedure

Per participant:

1. Consent (see §10). Ask participants to come bare-faced **and with bare lips**: the primary outcome depends on the measured lip base, so lipstick, tint, gloss and tinted balm must be removed and the lips left for a few minutes before capture. Record sunscreen, clear balm or any residue instead of excluding silently.
2. Instrument readings at the cheek site (3×), before photos.
3. For each light, in the participant's Latin-square order:
   1. Switch on, wait for the source to stabilise, measure SPD, CCT, Duv and lux at the face plane.
   2. Place the chart in the cheek plane, beside the face, with no glare and no shadow.
   3. Capture 3 repeats with **auto WB**: save the processed JPEG exactly as the app would receive it, plus RAW/DNG where available. On iPhone set the camera format to *Most Compatible* (JPEG): Safari converts HEIC to JPEG when a photo is uploaded, so JPEG is what the app sees, and the runner does not read HEIC.
   4. Capture 3 repeats with **locked WB** at the fixed setting.
   5. Reposition participant and phone between repeats.
4. Optional mixed-light condition last, with the same steps.
5. Instrument readings again (3×), after photos, to bracket drift.

File naming: `p3_<session>_<light>_<wb>_rep<nn>.<ext>` in `data/private/phase3/` (git-ignored). Record every capture in the [capture manifest template](../data/templates/exp04_capture_manifest.csv); use `illuminant_condition` for the light and `white_balance_locked` for the WB arm. `submitted_image_path` is relative to the manifest file.

After the session, annotate the chart in every image in [`phase3_chart_annotations.csv`](../data/templates/phase3_chart_annotations.csv) format: the pixel centres of patches 1, 6, 24 and 19 (patch 1 is the top-left patch of the upright chart), in the image as displayed, with its EXIF rotation applied. The runner fits a perspective map through these four points, so a tilted or angled chart is fine. Annotation happens before any pipeline output exists, so it cannot be steered by the arms.

---

## 7. Processing and outcomes

### 7.1 Frozen run

For every submitted image and each pipeline arm, run `runPortraitAnalysisPipeline` at the frozen commit with fixed options: `occasion = "daily"`, `texture = "combination"`, `catalogIlluminant = "D65"`, MediaPipe landmarks on. Record one row per (capture, arm) in [`data/templates/phase3_pipeline_outputs.csv`](../data/templates/phase3_pipeline_outputs.csv). Write each top-3 as product keys (`brand::product_name`) separated by `|`; order does not matter. Write outputs to `data/private/phase3/outputs/`.

Mask the chart out of the image before running the pipeline arms (fill it with background colour), so the estimators cannot use it as a white reference. Keep an unmasked copy for building the reference.

**Runner.** `experiments/phase3_run_pipeline.ts` does §7.1 and §7.2 for every capture in the manifest and writes the output CSV:

```bash
npx tsx experiments/phase3_run_pipeline.ts \
  --manifest data/private/phase3/manifest.csv \
  --charts data/private/phase3/chart_annotations.csv \
  --chart-reference data/private/phase3/chart_reference.csv
```

It uses the app's own code for everything except two steps Node cannot do, which `experiments/phase3_image_tool.py` does in Python: decoding the image (EXIF rotation, embedded ICC profile converted to sRGB) and running the app's `face_landmarker.task` model with the app's options. The order matches the app: resize to 420 px wide (`imageElementToBuffer`), `enhancePortraitForLandmarks`, landmarks, `canonicalizeLandmarks`, `detectInitialFaceBox`, `runPortraitAnalysisPipeline`, `assessAnalysisValidity`. Chart patches are sampled at full resolution before the resize; the chart is then masked (patch grid plus 0.6 patch pitch on every side, filled with the median colour of a 0.6-pitch ring around it), so the arms and the reference start from the same masked image and differ only by the chart correction. When the gate rejects an arm, its top-3 columns are left blank, as the app withholds products; its colour measurements are still logged.

Where the runner can differ from the app in a browser: MediaPipe runs natively instead of as WASM (same model file and options), the resize is an area average instead of the browser's unspecified high-quality filter, and ICC conversion uses LittleCMS instead of the browser's colour management. **Pilot check:** run the pilot images through the app in a browser and through the runner, and compare skin L\*a\*b\* and the lipstick top-3 for the `none` arm. If any skin ΔE00 exceeds 1.0 or any top-3 differs, find the cause before freezing §1.

The `notes` column logs, per row: source size, whether an ICC profile was converted, masked pixel count, chart-fit patches and residual ΔE00 (mean and max), face detection outcome, validity verdict, the same two for the reference run, and `chart_mask_covers_landmarks` when the chart mask overlaps detected face landmarks. Two capture-level rules, fixed now because they apply to every arm alike:

- A capture whose chart mask covers any face landmark is a failed capture: re-take it during the session if noticed, otherwise exclude it from every arm and report the count.
- A patch is left out of the chart fit if any sampled pixel has a channel at or above 254 or at or below 2. With fewer than 12 usable patches the capture has no reference: its reference columns are blank, it drops out of H2 for every arm, and it still counts for H1.

### 7.2 Reference ranking

Lipstick ranking depends on skin colour (through season probabilities) and on lip colour (through the Kubelka–Munk substrate), so the reference must correct both. For each capture:

1. Fit a 3×3 linear colour-correction matrix from the chart patches in the unmasked image to the chart's reference XYZ (D65).
2. Apply it to the whole image, then mask the chart as in §7.1.
3. Run `runPortraitAnalysisPipeline` on that chart-corrected image with `wbMethod = "none"` and the §7.1 options.
4. Run the §2 `matchProducts` call on its `blendedTargets.lip` and `lipMetrics.lipBaseLab`. That is the **reference top-3** for the capture.

With `wbMethod = "none"` the pipeline passes no estimated CCT to the season classifier, so the reference and the `none` arm share the same season sigma. The corrected arms do not (§8, item 1); log season probabilities for all three so this difference is visible.

If instrument readings exist, also report ΔE00 between the chart-calibrated skin Lab and the instrument Lab, so readers can see how good the reference itself is. No instrument reference exists for lip colour; state this as a limit of H2.

### 7.3 Metrics

| Metric | Definition | Role |
|---|---|---|
| Cross-light stability | Per participant, WB arm and pipeline arm: mean Jaccard of lipstick top-3 sets over the three light pairs, each pair averaged over all 3×3 cross-light capture pairs | **Primary (H1)** |
| Reference agreement | Per capture: Jaccard of pipeline lipstick top-3 vs reference top-3, averaged per participant | **Co-primary (H2)** |
| Skin ΔE00 | Pipeline skin Lab vs chart-calibrated skin Lab | Secondary |
| Lip-base ΔE00 | Pipeline `lipBaseLab` vs the reference run's `lipBaseLab` | Secondary |
| Lip-target ΔE00 | Pipeline `blendedTargets.lip` vs the reference run's | Secondary (shows whether instability enters through the target or the substrate) |
| Within-light repeatability | Jaccard across the 3 repeats in one light | Secondary (noise floor) |
| Season flip rate | Share of light pairs where the season label changes | Secondary |
| Coverage | Valid skin pixel count; share of captures rejected by validity gates | Secondary (an arm that rejects more images must not look better by dropping hard cases) |
| Constant recommender | Stability and agreement of a fixed top-3 (the most common reference top-3 across captures) | Scale anchor |

Report blush with the same metrics as a secondary outcome, and foundation descriptively with the §2 coverage flag.

---

## 8. Known confounds found in the current code

Log these per capture and report how much of any instability they explain. Do not change the code during the study.

The former "Vietnamese beauty ideal" transform, which lightened measured skin before matching, was removed on 2026-12-01, before this protocol was frozen. Freeze a commit after that removal.

1. **Season uses the estimated light.** `classifySeason` widens its Gaussian sigma from the estimated CCT (`src/lib/beauty/faceAnalysis.ts`, `seasonSigmaForLight`). The `none` arm passes no CCT, so the arms differ in season sigma as well as in colour. Secondary analysis: rerun the corrected arms with the `none` arm's sigma.
2. **Lipstick targets are season-mediated.** Rank changes in lipstick can come from season flips, the lip base used for Kubelka–Munk blending, or skin colour. Secondary analyses: (a) hold season probabilities fixed at the participant's 6500K reference values; (b) hold the lip base fixed at the reference run's value. Report how much cross-light instability each removes.
3. **Targets are a 12-season average.** `blendTargetColorsLab` averages every season's palette by probability (current code, since commit `f294ab5`). When probabilities are spread out, the target drifts toward the middle of the palette set and small probability changes move it. Log `season_top_probability`; report stability split by whether it is above or below its median.
4. **Phone auto-WB already corrects.** Under auto WB the phone may already remove most of the cast, leaving little for the app to fix. That outcome is a valid result, not a failed capture.

---

## 9. Analysis and decision

- Unit of analysis: participant. Captures are nested in participants.
- Effect: paired difference `planckian_grey_edge − none` in each primary metric, under the **auto WB** arm.
- Uncertainty: participant-level cluster bootstrap, 10,000 resamples, 95% percentile CI, fixed seed (`20261201`).
- Rejected captures: **complete case** for the decision. A capture enters the metrics only if every pipeline arm has a row for it and no arm's validity gate rejected it, so all arms are compared on the same images. Two sensitivity analyses are reported but do not enter the decision: *available case* (drop only the rejected arm's row) and *rejected as miss* (a rejected row scores zero overlap). Rejection rate per arm is reported from all captures. Reason: on synthetic data with no real effect, a corrected arm whose gate drops only its worst 12% of captures makes available case report a false GO; complete case does not (`experiments/test_phase3_analysis.py`).
- Fewer than 2 participants with usable data in both arms gives no verdict (`INCOMPLETE`), not KILL.
- Primary product type: lipstick (§2). Locked-WB, mixed-light, `planckian_sog`, blush, foundation and the §8 secondary analyses are reported but do not enter the decision.

**Decision rule** (matches `ANTIAGREE.md`, with the H2 guard added in its 2026-12-01 amendment):

| Outcome | Verdict |
|---|---|
| H1 CI excludes zero in favour of correction **and** H2 point estimate ≥ 0 **and** H2 CI does not lie entirely below zero | **GO** for the research angle |
| H1 CI includes zero, or correction is worse | **KILL** the research angle; the product continues |
| H1 passes but H2 shows correction agrees less with the reference | **KILL**: stability is bought by losing correctness |

Report every arm, product type and confound analysis regardless of outcome, with sample counts and failure examples.

---

## 10. Consent and data governance

- Adults only, informed opt-in consent that names the purpose (colour-measurement research), retention period and who can access raw images.
- Random participant IDs only; no names, contacts or birth dates in manifests. Keep the ID key and consent forms separately with restricted access.
- Raw images stay in `data/private/` (git-ignored). Never commit portraits. Publish derived metrics only.
- Record self-described skin depth/undertone only if the participant chooses to give it; do not record or infer ethnicity, nationality or health.
- Delete raw images at the end of the stated retention period.

---

## 11. Limits of what this study can show

- One phone model shows that effect on that phone, not across devices.
- A chart-calibrated reference is better than no reference, but it is not a spectrophotometer reading of skin. §7.2 reports how close the two are.
- Rank stability among catalog SKUs depends on catalog density: if neighbouring lipstick shades, after Kubelka–Munk blending over a participant's lip base, are under ~1 ΔE00 apart, small colour errors flip ranks regardless of correction. Report each participant's nearest-neighbour ΔE00 distribution of rendered lipstick shades alongside the results.
- Lip colour has no instrument reference, so H2 for lipstick rests on chart calibration alone.
- Lipstick results do not transfer to foundation: the medium-to-deep foundation shades are swatch-photo colours, not measurements (§2).
- No claim about population performance, Vietnamese users in general, or wear-test satisfaction follows from this study.
