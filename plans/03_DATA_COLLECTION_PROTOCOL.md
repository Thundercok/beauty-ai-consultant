# 03 – BeautyColorBench Data Collection Protocol

## 1. Purpose and planning target
Build a consented, instrumented dataset for facial skin-color evaluation under controlled illumination and camera changes. This dataset does not yet exist as a validated resource.

Initial planning target: 100–150 participants and 3–5 camera devices. Run a pilot and power/sample-size analysis before fixing recruitment targets.

## 2. Ethics and privacy
- Obtain informed consent for face photography and color measurement.
- Explain purpose, capture, storage, access, retention, withdrawal, and deletion.
- Obtain institutional ethics approval or applicable review/waiver before recruitment.
- Never commit identifiable participant photos to a public repository.
- Store identity/contact details separately from research IDs.
- Restrict and encrypt raw image storage; define retention/deletion schedule.
- Prefer derived measurements for shared analysis.
- Do not infer ethnicity, nationality, health status, or other sensitive attributes from images.
- Any optional self-reported descriptors must be ethically justified and separately governed; do not use them as reflectance proxies.

## 3. Acquisition design

### Camera metadata
Record manufacturer/model, front/rear camera, lens if known, sensor mode, resolution, OS, camera app/version, RAW/JPEG, exposure, ISO, aperture if available, white-balance mode, HDR/portrait/beauty filters, computational processing settings, orientation, and timestamp.

Disable beauty filters, retouching, color filters, and HDR where possible. Record anything that cannot be disabled.

### Lighting
Target conditions:
1. daylight / D65-like reference;
2. warm LED around 2700 K;
3. neutral LED around 4000 K;
4. cool LED around 6500 K;
5. fluorescent or green-tinted source;
6. mixed or directional side lighting.

Record illuminance and, where possible, spectral power distribution or defensible source characterization. CCT alone does not describe all LED/fluorescent spectra.

### Geometry
Keep camera distance, height, face orientation, and target geometry consistent. Record deviations. Capture repeats after repositioning. Avoid clipping. Ensure face and reference target are characterized under the relevant lighting.

### Reference targets
Capture a calibrated color target in the same scene. Record model, calibration, condition, placement, orientation, glare, and shading. A target at one position is not guaranteed to represent spatially varying illumination over the entire face.

For mixed illumination, use multiple reference measurements or local light measurements near facial regions. If local illuminant ground truth is unavailable, do not claim patch-level illuminant accuracy for those samples.

## 4. Skin-color reference
Use an appropriate calibrated spectrophotometer/colorimeter at consistent facial sites (e.g. forehead, left cheek, right cheek, chin).

Record device/model, calibration, measurement geometry/aperture, illuminant/observer settings, anatomical site, repeated readings, time gap from photography, makeup/sunscreen/moisturizer/perspiration, and failures/exclusions.

Instrument readings are not automatically interchangeable across devices. Document reference system and any transformation to the paper's Lab conditions.

## 5. Capture sequence
1. Assign pseudonymous research ID.
2. Record consent and protocol version.
3. Record camera and lighting metadata.
4. Capture reference target and face.
5. Measure designated skin sites.
6. Reposition and repeat.
7. Repeat for each lighting condition.
8. Repeat on each camera where feasible.
9. Inspect acquisition quality without selectively deleting difficult valid images.
10. Log every exclusion and reason.

## 6. Suggested dataset structure
beautycolorbench/
- manifest.csv – sample ID, participant token, camera, lighting, format, protocol metadata;
- images/ – access-controlled images, never committed publicly;
- references/ – target and instrument measurements;
- masks/ – face, skin, exclusion masks;
- splits/ – participant-level split manifests;
- annotations/ – quality flags and region mapping;
- README.md – version, schema, governance and restrictions.

Public repository should contain schemas, scripts, synthetic fixtures, and only non-identifying examples permitted by consent/governance.

## 7. Quality control
Predefine checks for face visibility/pose, blur/focus, clipping/saturation, target visibility/glare, exposure changes, mask coverage, site consistency, instrument calibration, and metadata completeness.

Do not exclude a sample solely because the algorithm performs poorly. Exclusions must follow pre-defined acquisition/measurement criteria and be reported.

## 8. Split and leakage prevention
Split by participant before patch extraction, augmentation, or frame expansion. All captures from one participant stay in one partition.

Primary split: participant-independent train/validation/test. Additional tests: held-out camera and held-out illumination; optionally hold out both jointly. Fit normalization and tune thresholds on training/validation only. Never use final test data for model selection or calibration.

## 9. Limitations to report
Skin color varies by facial location and time; instrument geometry may differ from image sampling; makeup and surface products alter appearance; camera ISP may be undocumented; a chart may not characterize local mixed illumination; controlled captures may not represent consumer photography.