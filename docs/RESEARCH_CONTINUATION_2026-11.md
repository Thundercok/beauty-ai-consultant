# Research Continuation: Audit of the `exp03` Chromophore Hypothesis

**Date:** 2026-11-29  
**Status:** Literature and model audit; no new image experiment has been run.  
**Scope:** Test whether the proposed centered log-chromaticity projection can support illumination-invariant *relative* chromophore maps from ordinary RGB selfies.

## Finding

The algebraic invariance claim is valid only under a narrow image-formation model. It does not establish that RGB-derived maps measure melanin or hemoglobin. The proposed fixed physiological basis vectors are not justified for arbitrary camera RGB: camera channels integrate broad, device-specific spectral sensitivities, and RGB values have already been processed by exposure, tone mapping, denoising, and often local image enhancement. Prior mobile-selfie work instead transforms through a camera/illuminant model into an estimated spectral-reflectance representation and uses chromophore priors to constrain component identity; it also notes the limitations of ordinary RGB for spectral recovery. [Constrained ICA paper](https://library.imaging.org/ei/articles/32/14/art00018)

There is a second identifiability issue: a 3-channel observation cannot in general uniquely recover an illuminant spectrum, skin reflectance spectrum, shading, and multiple chromophore concentrations without calibration or strong priors. Dedicated multispectral skin methods explicitly model layered tissue, scattering, melanin, and oxy-/deoxyhemoglobin. [Skin parameter mapping with multispectral imaging](https://pmc.ncbi.nlm.nih.gov/articles/PMC3789448/), [in-vivo skin optical properties](https://pmc.ncbi.nlm.nih.gov/articles/PMC2754563/). A smartphone RGB reconstruction paper reports that its calibration is illumination-specific and that changing illumination may require recalibration. [Smartphone pseudo-hyperspectral study](https://doi.org/10.1364/BOE.378470)

## Algebraic check

For linear, unclipped camera RGB under a **diagonal channel-gain** illuminant model,

`I(x) = s(x) · diag(E) · R(x)`

and log values `d(x) = -log(I(x))`, define chromaticity with a projection `P` orthogonal to `(1,1,1)`. Then `P d(x)` cancels scalar shading `s(x)`. Subtracting the mean projected skin value also cancels the *spatially constant* term `P log(E)`. Thus the centered representation is invariant to a global diagonal gain shared across the ROI, in exact arithmetic and absent clipping/noise.

This derivation does **not** prove invariance to arbitrary illuminant spectra. Real camera channel responses integrate across wavelength, so spectral illumination changes are not generally equivalent to independent channel gains applied to a fixed reflectance. It also does not guarantee chromophore semantics: a projection yields one scalar invariant channel, while two centered coordinates can still mix reflectance variation, camera effects, specularity, residual white-balance/tone mapping, and skin structure. Per-pixel spatially varying illuminant color also remains after subtracting a single ROI mean.

## Revised, falsifiable `exp03`

Treat the output as **relative appearance features** unless validated against suitable references. Do not name channels “melanin” and “hemoglobin” before semantic validation.

1. Generate paired images from the same linear-RGB reflectance/skin maps under (a) scalar shading only, (b) diagonal RGB gains, and (c) spectral illuminants integrated through documented camera sensitivities. Keep unclipped and clipped/noisy variants separate.
2. Compare raw sRGB log, linear-RGB log-chromaticity, centered two-dimensional log-chromaticity, and a calibrated spectral/camera-model baseline where available. Treat unconstrained ICA as a component-separation baseline only; resolve sign/permutation by a fixed, declared rule.
3. Report per-pixel Pearson `r`, RMSE, and bias for relative synthetic parameter maps, with repeated seeds and confidence intervals. Also report skin-ROI color error and valid-pixel coverage; mask highlights, shadows near black, and clipped channels before logs.
4. Evaluate invariance claims separately: scalar shading; shared diagonal gains; measured narrow-band or broad-spectrum illuminants. Do not combine them into one “lighting robustness” score.
5. For any real-photo claim, require linear RAW or characterized camera response, a measured illuminant/reference, and an independent chromophore reference or multispectral acquisition. Without those, limit conclusions to synthetic robustness and feature stability.

## Synthetic runs

The runnable audit is [the experiment script](../experiments/exp03_diagonal_relight.py), with its machine-readable [summary output](../experiments/runs/exp03_diagonal_relight/summary.json). Run it from the repository root with `python3 experiments/exp03_diagonal_relight.py` (requires Pillow and NumPy). It uses seven bundled JPEG fixtures, a fixed center crop (not a skin mask), linear-RGB scalar multipliers and diagonal channel gains, then 8-bit quantization. The report includes scores on pixels remaining between the app's 12/245 dark/clip limits in every transform, plus current-basis scores recomputed using each condition's own validity mask.

Across the seven images, mean Pearson correlation between reference and transformed current basis maps ranged from **0.99968 to 0.99985 for the melanin-named channel** and **0.99887 to 0.99971 for the hemoglobin-named channel** under tested diagonal gains; centered linear-log RGB feature correlations were at least **0.99995**. The current basis projection's mean RMSE ranged from **0.019 to 0.028** for the melanin-named channel and **0.009 to 0.018** for the hemoglobin-named channel. These are numerical stability results under the simulator only, not accuracy values.

Clipping is a practical limit: average clipped-pixel fraction was about **20.5%** for the warm diagonal transform, **6.0%** for cool, **14.2%** for 1.25× brightening, and **32.3%** for 1.60× brightening. Corresponding per-condition valid-pixel coverage averaged **64.5%, 83.2%, 71.4%, and 56.0%** respectively (the extreme warm transform retained only **49.3%** coverage). Recomputing the current maps with each condition's own validity mask shifted their means: for example, melanin-channel mean RMSE rose from **0.022** on common pixels to **0.186** under 1.25× scalar brightening. Thus a high correlation can hide an offset and substantial evidence loss.

Spatial scalar shading from 0.55× to 1.15× preserved high correlations (current basis mean `r`: **0.9998 / 0.9991** for its melanin-/hemoglobin-named channels). Spatial chromatic shifts did not: a smooth warm-to-cool gradient reduced the corresponding correlations to **0.923 / 0.975**, while a left/right mixed-light split reduced them to **0.657 / 0.881**. On common pixels, the split's correlations were somewhat higher (**0.702 / 0.908**), showing that condition-specific validity masks add further drift. This matches the model limitation: one ROI-wide mean cannot cancel different illuminants at different positions.

These are simulator results only. The fixed crop includes non-skin pixels and provides no chromophore ground truth. No measured non-diagonal spectral lighting, characterized camera pipeline, face/skin segmentation, or physiological reference was tested.

**Interpretation:** The runs support the predicted invariance of centered log-linear-RGB features under shared diagonal gains and scalar shading, with finite 8-bit quantization error. They also show that spatial color mixtures break the global-centering assumption and that clip-based masking can shift outputs as evidence is lost. The next experiment should use measured spectral illumination and a characterized camera response, then compare recovered color against a color target before making claims about real scenes or biology.

## Spectral camera simulation

[The spectral forward-model script](../experiments/exp04_spectral_camera_validation.py) integrates reflectance × illuminant × camera sensitivity, calibrates a linear 3×3 camera-to-XYZ matrix under D65, then tests color recovery under other illuminants with (a) no white balance, (b) ideal neutral-reflector channel gains, and (c) a supervised per-light matrix diagnostic. The machine-readable aggregate results are in [summary.json](../experiments/runs/exp04_spectral_camera_validation/summary.json). It uses 30 reproducible 70/30 splits of 99 reflectance samples; one additional CIE skin test sample is held out from matrix fitting and evaluated separately.

On CIE illuminant A, ideal neutral white balance lowered mean ΔE00 across held-out color samples from **20.7** to **5.4**. Across the nine CIE LED spectra, the mean across-sample ΔE00 after neutral white balance ranged from **3.0 to 5.9** by LED profile (mean of profile means: **4.4**). The single CIE skin sample had mean ΔE00 of **3.6** under A and **0.9–5.6** across the LED profiles after ideal neutral white balance. The D65-only calibrated matrix itself has a **1.6** mean ΔE00 floor on the general CIE test set and **2.5** on the skin sample. This indicates that neutral WB corrects much of the modeled cast, while a fixed D65 camera matrix retains illuminant-dependent error.

The per-light supervised matrix reduced the mean across-sample LED error to **1.5–3.5**, but this is an oracle diagnostic requiring paired chart reflectances under each source. It is not a consumer selfie method. On the held-out skin spectrum, it was sometimes worse than neutral WB because the correction was fitted only on the 99 general-purpose color samples; this exposes a calibration-set transfer issue.

### Data and limits

- The CIE dataset registry supplies [standard illuminant A](https://cie.co.at/datatable/cie-standard-illuminant-1-nm), [D65](https://cie.co.at/datatable/cie-standard-illuminant-d65), [typical LED spectra](https://www.cie.co.at/datatable/relative-spectral-power-distributions-illuminants-representing-typical-led-lamps-1nm), [99 test reflectances](https://www.cie.co.at/datatable/spectral-radiance-factors-99-test-samples-cie-colour-fidelity-index-calculation-1nm), the [single Japanese-skin test reflectance](https://www.cie.co.at/datatable/spectral-radiance-factors-test-colour-sample-15-japanese-skin-complexion-5nm-wavelength), and the [CIE 1931 2° observer functions](https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer). The CIE LED metadata marks the spectra as approximated standard profiles; they are not this project's measured room lamps.
- The camera curve is the iPhone 15 Pro Max camera sensitivity file from the authors' [ICCV 2025 spectral-sensitivity repository](https://github.com/lilika-makabe/camera-sensitivity-estimation-with-grating/blob/main/data/cam_calib/iphone15promax.txt). Its source repository does not state a reuse license in the file metadata. The reference files were downloaded to `/tmp/beauty_exp04_data` for this local analysis only and were not added to this repository.
- This forward model represents a linear sensor, not a processed iPhone JPEG or the app's current input path. It omits the image signal processor, exposure/white-balance metadata, noise, compression, lens shading, and spatially mixed lights.
- One standardized skin reflectance is not evidence across human skin variation. The 99 general-purpose CIE reflectances are not a skin dataset. No accuracy or population claim follows from this run.

**Interpretation:** Under the ideal linear model, neutral-target white balance is a useful baseline, but it cannot by itself eliminate sensor/color-matrix errors under arbitrary spectra. Before implementation changes, this should be replicated with a legally reusable camera profile and the project's own RAW captures under spectrally measured lights and a calibrated chart.

## Current estimator benchmark

[The next experiment](../experiments/exp05_current_color_constancy.py) synthesizes a 30-patch held-out chart scene from the same spectral data, then calls the **actual TypeScript** `estimateNonskinIlluminant`, `projectToPlanckianLocus`, and `applyBradfordWhiteBalance` code. It compares no correction, Shades-of-Gray (p=3.5) and Grey-Edge (p=3.5), each with and without the pipeline's Planckian projection, plus a known-whitepoint Bradford oracle. The 3×3 camera-to-XYZ matrix is fitted on the other 69 CIE spectra under D65. [Results](../experiments/runs/exp05_current_color_constancy/summary.json)

Across illuminant A and the nine CIE LED spectra, mean ΔE00 across the held-out patches was **15.1** with no correction, **7.2** with Shades-of-Gray + Planckian projection, and **6.7** with Grey-Edge + Planckian projection. The known-whitepoint oracle averaged **6.4**. Unprojected Grey-Edge averaged **12.0**, with one LED profile reaching **38.8**; projecting it to the Planckian locus limited that case to **8.3**. For the CIE D65 chart, no correction scored **1.8**, while Shades-of-Gray + projection scored **4.0**, showing that scene-content assumptions can cause overcorrection even at the reference light. Results vary by illuminant: for LED-B5, no correction scored **4.8** and Shades-of-Gray scored **5.9**.

Only **14–27** of the 30 held-out patches were scored per illuminant after excluding source/target gamut failures and invalid dark/clipped values. Those are chart patches used as non-skin scene content, not face pixels. The current estimators receive no neutral reference; the oracle uses the known sensor profile and perfect-diffuser whitepoint. The simulation is still linear-sensor-to-sRGB and does not include a phone ISP, genuine room backgrounds, face masks, mixed spatial lighting, or participant portraits.

**Interpretation:** The current color pipeline has a useful spectral-simulation baseline, and Planckian projection appears to reduce extreme Grey-Edge failures in this setup. It is not ready for a code change or performance claim: the source camera profile's reuse license is unclear, D65 scene content already triggered an SoG overcorrection, and held-out coverage is small. Next, replicate with multiple camera profiles whose licenses permit reuse and add paired RAW captures containing a neutral/color target under spectrally measured sources.

### Revised acceptance language

- Passing synthetic tests supports only invariance under the tested image-formation transforms.
- Correlation with synthetic source maps supports recovery under the simulator, not physiological validity on people.
- “Melanin map” or “hemoglobin map” requires independent semantic validation; until then call these “relative pigmentation/erythema proxy maps” only if the proxy itself is validated, otherwise call them “relative log-chromaticity feature maps.”

## References reviewed

- Drew, Salahuddin, and Fathi, “A Standardized Workflow for Illumination-Invariant Image Extraction,” [PDF](https://ai.stanford.edu/~alireza/publication/cic15.pdf). Establishes projection in log-chromaticity space and notes camera dependence of the illumination direction.
- “Skin Chromophore Estimation from Mobile Selfie Images using Constrained Independent Component Analysis,” [IS&T paper](https://library.imaging.org/ei/articles/32/14/art00018). Uses a camera/illuminant model and constrained priors rather than interpreting arbitrary RGB components directly.
- Tseng et al., “Chromophore concentrations, absorption and scattering properties of human skin in-vivo,” [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC2754563/). Discusses in-vivo absorption and scattering measurements.
- “Skin Parameter Map Retrieval from a Dedicated Multispectral Imaging System Applied to Dermatology/Cosmetology,” [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC3789448/). Models skin layers and spectral absorption properties.
- “Hyperspectral imaging enabled by an unmodified smartphone…,” [Optics Express](https://doi.org/10.1364/BOE.378470). Demonstrates calibrated pseudo-hyperspectral reconstruction, while noting illumination-specific calibration limits.
