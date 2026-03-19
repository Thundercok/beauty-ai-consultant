# Real Capture Pilot: Lighting-Robust Color

**Status:** Ready-to-use feasibility protocol; not a population validation study.  
**Purpose:** Measure whether the current camera pipeline preserves reference color under controlled lighting and whether it estimates the reference whitepoint consistently.  
**Data location:** Keep raw captures, consent records, measured spectra, and instrument exports locally under ignored `data/private/`.

## 1. Pilot scope

Start with one phone camera and three lighting conditions:

1. Daylight-like, stable source (prefer a daylight simulator over changing outdoor sunlight).
2. Warm white LED.
3. Mixed light: daylight-like plus warm LED, both illuminating the face and chart.

Measure the spectrum of each source at the subject position. Record CCT and Duv as summaries, but retain the measured spectral power distribution (SPD); CCT alone does not describe different LED spectra with the same nominal color temperature. The CIE standard camera-characterization procedure describes both narrow-band stimulation and a spectrally/colorimetrically calibrated target; this pilot uses the calibrated-target route. [ISO 17321-1](https://www.iso.org/standard/56537.html)

For a feasibility pilot, capture at least three repeated stills per light after repositioning the participant and phone. Include a calibrated color target in the same plane as the cheek, close enough to share lighting, with no glare and no cast shadow. Keep camera, target, and subject geometry consistent. Record exposure, white-balance, and focus lock state; do not silently treat auto-controlled values as locked.

If testing skin measurements, recruit consenting adults and use a calibrated spectrophotometer/colorimeter on a fixed facial site with documented geometry. Take repeated instrument readings and record the body site and calibration details. Skin color measurement varies with instrument, geometry, location, and subject, so these are part of the evidence, not incidental notes. [CIE Measurement of Human Skin Colour](https://www.cie.co.at/publications/measurement-human-skin-colour-0)

## 2. Capture sequence

For each light condition:

1. Allow the light to stabilize. Measure its SPD at the face/chart plane and record illuminance, CCT, and Duv.
2. Place the chart beside the face in the same plane. Keep the chart away from specular glare; do not cover the measurement cheek.
3. Capture a native RAW/DNG plus the matching processed still when the device supports it. Also save the exact image submitted to the web app. Record which file is which.
4. Capture three repeats, repositioning between each. Keep the order of light conditions documented; randomize or rotate the order across participants when practical.
5. Record chart target ID and certified/calibrated patch reference values. If no certified spectral data are available for that physical chart, measure the chart and state the instrument and illuminant/observer conditions used.
6. For skin ground truth, take three instrument readings at the same cheek site after the photos, without changing source, participant orientation, or light geometry.

Record cosmetics, sunscreen, facial products, and visible reflections. Do not infer nationality, ethnicity, health, or UV response. Keep skin and lip measurements separate; this pilot tests skin color and chart color only.

## 3. Required comparisons

Run each capture through a frozen app revision/configuration and compare:

- No white balance.
- Shades-of-Gray + Planckian projection.
- Grey-Edge + Planckian projection.
- The camera/OS processed image path used by the app, with the RAW/DNG path retained for sensor-level analysis where available.

Use chart patches to assess camera/color correction and the instrument reading to assess the measured cheek region. Keep these outcomes separate. Report median and P90 ΔE00, valid-pixel coverage, clipped-channel rate, and within-condition repeatability by device and light condition. Show sample counts and failure examples. Do not tune and score on the same participant/capture; reserve a participant-separated holdout before any calibration.

## 4. Minimum metadata

Use the blank [capture manifest template](../data/templates/exp04_capture_manifest.csv) and [reference measurement template](../data/templates/exp04_reference_measurements.csv). Use random participant/session IDs; do not put names, contact details, exact birth dates, or other direct identifiers in these files.

File naming suggestion: `session_<id>_light_<condition>_rep_<nn>_<device>_<camera>.<ext>`. Store files in `data/private/`, which is git-ignored. Keep the consent form and the ID re-identification key separately with restricted access.

## 5. Go/no-go for algorithm changes

This feasibility pilot can reveal systematic failure, missing metadata, and repeatability limits. It cannot support broad accuracy or demographic-performance claims. Change color logic only after a reproducible baseline shows the failure mode and the candidate improves held-out captures without reducing coverage or erasing genuine warm/cool differences. Set numeric release limits after the reference-device pilot quantifies measurement uncertainty and repeatability.

## 6. References

- [ISO 17321-1:2012, digital still camera color characterization](https://www.iso.org/standard/56537.html) — calibrated-target and narrow-band methods for camera color characterization.
- [CIE, Measurement of Human Skin Colour](https://www.cie.co.at/publications/measurement-human-skin-colour-0) — measurement uncertainty, instrumentation, geometry, body location, and repeatability considerations.
- [Computer-Vision Validation Plan](CV_VALIDATION_PLAN.md) — project privacy, sampling, subgroup reporting, holdout, and release principles.
