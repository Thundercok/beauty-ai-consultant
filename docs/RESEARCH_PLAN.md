# Research Plan: Illumination-Invariant Skin Colorimetry & Chromophore Separation

> **Research continuation (2026-11):** Before implementing `exp03`, see [the hypothesis audit and revised protocol](RESEARCH_CONTINUATION_2026-11.md). It narrows the invariance claim to the tested linear image-formation model and treats chromophore semantics as unproven until independently validated.

## 1. Practical & Scientific Goal

Buying accurate cosmetic shades (foundation, blush, lipstick) from a casual smartphone selfie fails primarily because indoor room lighting (2700K warm LEDs, 4000K office fluorescents, mixed window light) shifts perceived skin chromaticity far beyond the human just-noticeable difference ($\Delta E_{00} \approx 2.0$).

Our goal is to design and verify a **physically grounded, deterministic optical pipeline** that separates:
1. **Room illuminant ($\mathbf{E}$)** and geometric shading ($s(x)$), from
2. **Intrinsic skin chromophores** — relative and absolute melanin ($c_M$) and hemoglobin ($c_H$) — and D65 skin/lip colorimetry for accurate cosmetic matching.

---

## 2. Verified Baseline Failure Modes

| Experiment | Finding | Implication |
| :--- | :--- | :--- |
| `exp01_baseline_failure.py` | Under 2700K vs. 6500K with **no WB**, skin shifts by $\Delta E_{00} = 9.1$, $ITA^\circ$ drops by $11.4^\circ$, naive Melanin drops $53\%$, and Hemoglobin rises $63\%$. | Raw sRGB selfies cannot reliably classify undertone or chromophores. |
| `exp01_baseline_failure.py` | **Skin-ROI Gray-World WB** destroys true skin color even at ideal 6500K ($\Delta E_{00} = 13.7\text{–}18.7$, $a^*, b^* \to 0$, Hemoglobin $\to 0$). | Never assume skin pixels average to achromatic gray. |
| `exp02_illuminant_estimation.py` | On `sample_face.jpg` (512×512) at 6500K, **Sclera WB** (75 px) gives $\Delta E_{00} = 9.41$ and **brightest-skin specular** gives $\Delta E_{00} = 7.27$. **Non-Skin SoG ($p=6$)** stabilizes $b^*$ across 2700K–8000K (`15.4–15.9`) but suffers background color bias ($\Delta E_{00} = 5.46\text{–}7.70$). | Any single-region "white point" heuristic introduces systematic color bias when that region is not truly achromatic. |

---

## 3. Experimental Roadmap (Incremental & Falsifiable)

### Phase 1 — Illumination-Invariant Relative Chromophore Maps (`exp03`)
- **Narrow hypothesis:** For linear, unclipped RGB and a shared diagonal channel-gain transform, ROI-centered log-linear-RGB features are invariant to the transform, apart from quantization/noise. Scalar shading is canceled by chromaticity projection.
- **Semantic requirement:** These features are not melanin/hemoglobin estimates unless their maps are independently validated against chromophore references. See [the `exp03` audit and synthetic run](RESEARCH_CONTINUATION_2026-11.md).
- **Falsification criterion:** Measure per-pixel correlation ($r$), RMSE, bias, and retained-pixel coverage under scalar shading, shared diagonal gains, and measured spectral relighting as separate conditions. Compare linear-RGB log features with raw sRGB-log features and the current basis projection.

### Phase 2 — Constrained Illuminant Estimation for Absolute Skin Tone (`exp04`)
- **Hypothesis:** Restricting candidate illuminants to the 1D Planckian/daylight locus (2500K–9000K) combined with a physiological skin-chromaticity prior reduces absolute $\Delta E_{00}$ and $ITA^\circ$ drift below both `No WB` and `Non-Skin SoG` without erasing warm/cool undertone.
- **Validation:** Multi-portrait synthetic relighting suite + small real-world validation set captured under 3 controlled lights with a physical gray card / ColorChecker reference (kept local under `data/private/`).
- **Spectral prerequisite:** [A first linear-sensor simulation](RESEARCH_CONTINUATION_2026-11.md) shows residual ΔE under standard LED spectra after ideal neutral white balance. It does not validate the hypothesis on JPEG selfies; camera/ISP and real-scene measurements remain outstanding.
- **Estimator benchmark:** Current Shades-of-Gray and Grey-Edge implementations were compared in the linear spectral patch simulator. Grey-Edge + Planckian projection performed best on average among the app's estimators, with meaningful per-source variation and a D65 overcorrection case; see the [benchmark results and limits](RESEARCH_CONTINUATION_2026-11.md).

### Phase 3 — End-to-End Cosmetic Matching Validation
- **Protocol:** [Phase 3 capture protocol](PHASE3_CAPTURE_PROTOCOL.md) — pre-registration block, light/white-balance design, reference ranking and GO/KILL rule.
- Verify whether improved D65 skin & lip recovery stabilizes top-3 K-beauty SKU recommendations ($\Delta E_{00}$ rank stability / Jaccard overlap across 2700K, 4000K, 6500K).
