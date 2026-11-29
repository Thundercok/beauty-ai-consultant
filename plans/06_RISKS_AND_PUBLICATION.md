# 06 – Risks, Literature Positioning, and Publication Plan

## 1. Novelty status
**Novelty is unverified.** Spatial color constancy, skin-tone estimation under diverse lighting, learned illuminant fusion, camera adaptation, and uncertainty-aware color constancy have prior literature. The paper cannot claim that local estimation, weighted fusion, or uncertainty is individually new.

Potentially defensible contribution, subject to literature review and experiments:
- reliability learning conditioned on facial skin-region evidence and measurement quality;
- spatial fusion validated for facial skin-color measurement;
- uncertainty calibrated against instrument-based skin-color error;
- controlled evaluation across participants, cameras, and illumination.

## 2. Literature review matrix
For every paper record: citation/year; task/output; modality; global/local; skin-specific/general; features/estimators; architecture; uncertainty/calibration; dataset/ground truth; camera/lighting split; metrics; code availability; limitations; exact difference from SAEW-Color.

Review:
1. Classical color constancy (Gray-World, White-Patch, Shades-of-Gray, Gray-Edge).
2. Local/spatial color constancy.
3. Skin-aware white balance and skin-tone estimation.
4. Facial skin color measurement and colorimetric validation.
5. Scene-aware and cross-camera color constancy.
6. Uncertainty-aware illuminant estimation and selective prediction.

Initial reading leads (verify full metadata and exact relevance before citing):
- Skin Tone Estimation under Diverse Lighting Conditions, Journal of Imaging (2024): https://doi.org/10.3390/jimaging10050109
- TRUST: Towards Racially Unbiased Skin Tone Estimation via Scene Disambiguation, ECCV (2022): https://www.ecva.net/papers/eccv_2022/papers_ECCV/html/4584_ECCV_2022_paper.php
- Cross-Camera Convolutional Color Constancy, ICCV (2021): https://openaccess.thecvf.com/content/ICCV2021/html/Afifi_Cross-Camera_Convolutional_Color_Constancy_ICCV_2021_paper.html
- A survey of skin tone assessment in prospective research, npj Digital Medicine (2024): https://doi.org/10.1038/s41746-024-01135-7

Treat these as starting points, not a complete review. Verify publication metadata and add recent papers before manuscript submission.

## 3. Threats to validity

**Reflectance/illumination ambiguity:** one RGB observation cannot uniquely separate reflectance and light. Mitigate with controlled capture, local references, and narrow claims.

**Ground-truth mismatch:** a chart elsewhere may not represent local face illumination; instrument geometry may differ from image sampling. Use spatially characterized references and a separate skin-color protocol.

**Camera processing:** JPEGs may include unknown WB, tone mapping, enhancement, denoising. Use RAW as primary and JPEG as separate evaluation.

**Segmentation error:** mask contamination affects candidates. Use quality features, diagnostics, and mask perturbation tests.

**Coverage imbalance:** underrepresented reflectance ranges can conceal failure. Report coverage, limitations, and abstention; do not use identity proxies.

**Leakage:** image-level random splits inflate performance. Split by participant before deriving samples.

**Uncalibrated uncertainty:** a score is not a probability. Validate calibration and risk-coverage.

**Benchmark overfitting:** many ablations can overfit small data. Freeze final test and report negative results.

## 4. Ethics and reporting
No clinical claims, no Fitzpatrick claims from ITA/RGB, no ethnicity/nationality inference, and no claim that subjective beauty categories are objective truth. Obtain consent and applicable review. Protect raw images. Report counts, exclusions, subgroup limitations, and failure cases.

## 5. Manuscript outline
1. Introduction: problem, motivation, gap, contributions.
2. Related Work: color constancy, facial skin measurement, skin-tone estimation, uncertainty.
3. Problem Formulation: image formation and assumptions.
4. Proposed Method: patches, candidates, reliability MLP, fusion, regularization, correction, uncertainty.
5. Experimental Protocol: participants, devices, lighting, references, splits, baselines, metrics.
6. Results: overall, condition-wise, cross-camera, ablation, robustness, uncertainty.
7. Discussion: strengths, failures, limitations.
8. Conclusion.

## 6. Journal candidates
Investigate Journal of Imaging, Color Research & Application, Journal of Electronic Imaging, Signal, Image and Video Processing, and IEEE Access only after results exist. These are candidates, not guarantees of Scopus/WoS indexing, quartile, fit, or acceptance. Verify current coverage by ISSN/year in Scopus Sources and Clarivate Master Journal List, along with aims/scope, article type, fees, and recent comparable papers.

## 7. Submission checklist
- [ ] Research gap supported by current literature matrix.
- [ ] Novelty claims narrow and experimentally supported.
- [ ] Instrument protocol reproducible.
- [ ] Ethics/consent/privacy statements complete.
- [ ] Participant-level split and leakage checks documented.
- [ ] Strong baselines implemented fairly.
- [ ] Ablation and robustness tests complete.
- [ ] Statistical analysis and confidence intervals included.
- [ ] Failure cases and limitations included.
- [ ] Code/configs/results reproduce paper tables.
- [ ] Journal indexing and fees verified before submission.