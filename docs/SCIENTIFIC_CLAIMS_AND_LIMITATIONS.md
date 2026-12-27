# Scientific Claims, Metrics, and Known Limitations

**Status:** Documentation baseline for the current release. This document describes what the implementation computes; it does not certify real-world accuracy.

## 1. Output taxonomy

| Output | Current method | What it means | What it does not mean |
|---|---|---|---|
| Skin color | Landmark-constrained pixel sampling, white balance, CIELAB and ITA° | Estimated appearance of sampled pixels in the submitted image | A clinical skin assessment or a standardized spectrophotometer reading |
| Skin-tone category | ITA° bands | A coarse ITA-derived color category | Fitzpatrick phototype or UV-response classification |
| 12-season palette | Distance to hand-authored Gaussian prototypes in L*, hue and chroma | A rule-based palette suggestion | A trained or population-validated ML classifier |
| Face shape | Landmark-derived ratios compared with hand-authored Gaussian parameters | A geometric tendency to help browse styling advice | A validated anatomical classification or objective identity attribute |
| Analysis quality | Weighted heuristic using lighting, landmarks, sample count and season margin | A diagnostic indicator of input/evidence quality | A calibrated probability that the result is correct |
| Product color similarity | CIEDE2000 distance, optionally after modeled lipstick blending | Perceptual color proximity under the stated color-space assumptions | Wearability, personal suitability, purchase satisfaction or product quality |
| Match percentage | Monotonic display rescaling of ΔE00 into a bounded UI range | A readable relative proximity indicator | A probability, confidence interval or percentage chance of a good match |
| Virtual makeup | Landmark masks and color blending, including a finite-layer Kubelka–Munk approximation | A visual approximation for exploration | A physically exact prediction of how a real cosmetic will look on skin |

## 2. Terminology requirements

- Use **ITA-derived skin-tone category** when describing the ITA° output. The runtime category values are plain ITA band names (Very Light, Light, Intermediate, Tan, Brown, Dark), with no Fitzpatrick labels.
- Do not label ITA bands as Fitzpatrick I–VI. ITA and Fitzpatrick are different systems; Fitzpatrick concerns skin response to ultraviolet exposure and cannot be inferred from pixel color alone.
- Call the 12-season and face-shape methods **rule-based / prototype-based estimates**, not trained AI classifiers.
- Call the 0–100 analysis value an **analysis quality score** or **evidence-quality indicator**, not a correctness probability.
- Call the lipstick value a **color-similarity score**. Never describe it as probability of suitability or recommendation confidence.
- Keep CIEDE2000 ΔE00 and its perceptual tier available as the primary explanation for color matching.

## 3. Known evidence gaps

1. **Skin sampling:** fixed color gates and landmark masks have not been evaluated on a representative, consented, multi-device dataset.
2. **Lip sampling:** lip-region evidence needs its own sample count, clipping diagnostics and fail-safe state. Skin evidence must not be treated as proof that lip color was measured reliably.
3. **Illuminant correction:** the bundled relighting set is an engineering regression fixture, not representative validation across phone sensors and real mixed-light spectra.
4. **Season and face-shape prototypes:** hand-authored means/variances need comparison against independent expert labels and inter-rater agreement before accuracy claims.
5. **Analysis quality score:** thresholds and weights are heuristic until calibrated against observed measurement error.
6. **Cosmetic matching:** swatch accuracy, formula opacity, finish, texture, application thickness, oxidation, lighting and user preference all affect real-world outcomes beyond ΔE00.

## 4. Product and privacy boundaries

- The app provides cosmetic exploration and decision support, not medical or dermatological diagnosis.
- Do not infer health, ethnicity, nationality, or UV response from skin-color measurements.
- Do not assume a single Vietnamese skin tone, undertone, lip pigmentation pattern or beauty preference.
- Keep portrait processing local as described in the README. Persist only the data explicitly described by the local-profile documentation; do not silently add image upload or remote analytics.
- Catalog prices and stock must remain clearly labeled as estimates unless verified against a live source.

## 4a. Certainty rules and the photo pool

- No skin-colour verdict is shown unless the analysis passes the certainty gate (quality score of 75 or more, no severe mixed colour cast, brightness recovered). Otherwise the app says so and lets the user browse without a verdict.
- The user may add photos one after another. A photo is used only when real skin was measured, the full face mesh was found, brightness was recovered and its brightness uncertainty is below 3.6 L*. Unusable photos stay listed with a plain reason and are never mixed in.
- Used photos are averaged in CIELAB, weighted by 1 / brightness-uncertainty squared. With 3 or more, photos more than 6 dE00 from the median are left out.
- Photos confirm each other only when their light really differs (illuminant distance, exposure and side shadow, the same measure as in two-light fusion). Photos in nearly the same light count as one vote, and a repeated photo changes nothing.
- The pool is "good" when two photos in different light agree within 4 dE00, or one photo is certain alone and no other usable photo disagrees. After 6 photos without "good" the app says it cannot judge.
- A verdict (shade checker and try-on) is shown only when it is the same on the measured colour and on 10 shifted copies of it; otherwise the app shows "Chưa rõ" with the reason, and no score.
- When the answer is not the same on all 11 colours, the app may say "Khả năng hợp" (likely: no copy gave a clash) or "Khả năng không hợp" (unlikely: no copy gave a fit). These are estimates from this photo, with no tier and no score, and only a firm fit or a "likely" is offered as a suggested shade.
- The user may tap one of 9 skin shades. The pick replaces the photo's brightness guess (taken as right within 2 sigma = 6 L*); the measured hue and chroma are kept, and the answer is checked again with the same 10 shifted copies.
- The app judges colour only, not texture, wear time or allergy. A colour picked from a shop's picture may differ from the real product.
- Photos stay in memory only and are never stored.
- **Limitation:** these rules and thresholds were checked on one portrait with simulated light and on synthetic reports, not on real users or real devices. The softer answers and the shade pick were tested on four portraits with simulated light, not on real people. They are heuristics, not calibrated error bounds.

## 5. Release wording checklist

Before a release, verify that:

- UI, reports and README use ITA terminology without Fitzpatrick equivalence.
- UI and reports explain that season and face-shape outputs are estimates.
- The analysis quality indicator is not presented as probability of correctness.
- Any match percentage is explicitly described as relative color similarity.
- A missing or unreliable lip measurement is not presented as a personalized measured result.
- No accuracy, fairness or population-level performance claim appears without a documented evaluation set, metrics and limitations.

## 6. Change control

When implementation behavior changes, update this document and the validation plan in the same pull request. A documentation change does not itself mean that the corresponding algorithm has been fixed or validated.
