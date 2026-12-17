# Phase 3 Pre-registration Draft and Capture Checklist

**Status:** Working draft. Not pre-registered. Nothing here is frozen until it is copied into §1 of [`PHASE3_CAPTURE_PROTOCOL.md`](PHASE3_CAPTURE_PROTOCOL.md) and committed **before the first confirmatory capture**. If this draft and the protocol disagree, the protocol wins.

---

## A. Pre-registration fields

| Item | Draft value | Fill when |
|---|---|---|
| App commit hash (frozen pipeline) | `TBD`. Must come from a **clean** working tree (`git status` empty). Run the runner at this commit only. | At freeze |
| `data/product_database.csv` SHA-256 | `108f3c1e4fa252407319bfd777a16041f745fda3d6a08259b4f63f9100ad22c0` (as of 2026-12-17). Recompute at freeze; if it differs, use the new value. | At freeze |
| Confirmatory participant count `N` | Planning figure **16**. Final `N` = smallest count with P(GO) ≥ 0.80 at 15% removed, never below 10 (protocol §1.1), using noise parameters fitted to the pilot. | After pilot |
| Phone model(s) and camera | `TBD`: one phone, one camera (front or rear), OS version recorded. | Before pilot |
| Chart model and reference-data source | `TBD`: 24 patches as L\*a\*b\* in `phase3_chart_reference.csv` format. Record certified vs. self-measured, instrument, illuminant, observer. | Before pilot |
| Light sources per condition | `TBD`: 2700K warm LED, 4000K neutral LED, 6500K daylight-type. Make/model and measured SPD, CCT, Duv, lux at face plane for each. | Before pilot |
| Pipeline runner path and commit | `experiments/phase3_run_pipeline.ts` with `experiments/phase3_image_tool.py`; commit = frozen app commit. | At freeze |
| Analysis script path and commit | `experiments/phase3_analysis.py`; commit = frozen app commit. | At freeze |
| Date frozen | `TBD` | At freeze |

### Fixed by the protocol (copy as-is)

- **Primary outcome:** lipstick top-3 from `matchProducts`, Kubelka–Munk lip blending, no season or undertone arguments (protocol §2).
- **H1:** with phone auto WB, `planckian_grey_edge` gives higher cross-light top-3 overlap than `none`.
- **H2:** `planckian_grey_edge` agrees with the chart-calibrated reference top-3 at least as often as `none`.
- **Decision:** GO needs the H1 CI lower bound above 0 and an H2 point estimate of at least 0. KILL otherwise, including when H1 passes but H2 drops.
- **Foundation:** descriptive only; catalog swatch values are not measurements.
- **Design:** 3 lights × 2 WB (auto primary, locked stress) × 3 repeats, 3×3 Latin square by participant index mod 3.
- **Pilot data are excluded** from the confirmatory analysis.

### Open decisions to settle before freezing

1. Include the optional mixed-light condition (6500K + 2700K from opposite sides)? It adds 1 light and 6 images per participant.
2. Fixed WB setting for the locked arm (e.g. 5000K).
3. Front or rear camera.
4. Spectrophotometer available? If not, skip skin ground truth and say so.

### Image counts

| Stage | Participants | Images (3 lights × 2 WB × 3 reps = 18 each) | With mixed light (+6 each) |
|---|---|---|---|
| Pilot | 3 | 54 | 72 |
| Confirmatory, N = 10 | 10 | 180 | 240 |
| Confirmatory, N = 16 | 16 | 288 | 384 |

Each image also needs 4 chart-corner annotations (protocol §6).

---

## B. Capture checklist

### B1. Before the first session (once)

- [ ] Phone fixed. Beauty filters, portrait mode and HDR off where possible. List anything that cannot be disabled.
- [ ] iPhone: camera format set to **Most Compatible** (JPEG). The runner does not read HEIC.
- [ ] Phone OS version recorded.
- [ ] Tripod or mount fixed. Face-to-camera distance measured and recorded.
- [ ] Matte neutral background in place. Its colour recorded.
- [ ] Chart reference values entered in `phase3_chart_reference.csv` format.
- [ ] Each light's SPD, CCT, Duv and lux at the face plane recorded.
- [ ] `data/private/phase3/` exists and is git-ignored (`git check-ignore data/private/phase3/x` prints a rule).
- [ ] Consent form ready. Re-identification key stored **separately** from the captures.
- [ ] Latin-square assignment written down: participant index mod 3 → light order.

### B2. Per participant

**Before arriving**
- [ ] Participant told: come bare-faced and **bare-lipped** (no lipstick, tint, gloss or tinted balm).
- [ ] Random participant ID assigned. No names or contact details in any data file.

**At arrival**
- [ ] Consent signed.
- [ ] Residue noted (sunscreen, clear balm, anything on lips or face).
- [ ] Wait a few minutes with bare lips before the first photo.
- [ ] Skin instrument readings ×3 at the cheek site (if available).

**For each light, in the participant's Latin-square order**
- [ ] Light on and stable. SPD, CCT, Duv and lux checked at the face plane.
- [ ] Chart in the cheek plane beside the face. No glare. No cast shadow. Not covering the measurement cheek.
- [ ] **Auto WB:** 3 repeats, repositioning participant and phone each time. Save the JPEG exactly as the app would receive it, plus RAW/DNG if available.
- [ ] **Locked WB:** 3 repeats at the fixed setting, repositioning each time.
- [ ] Auto and locked order alternates per participant.
- [ ] Exposure, WB and focus lock state recorded per image. Auto-controlled values are not treated as locked.

**After the last light**
- [ ] Skin instrument readings ×3 again, to bracket drift.
- [ ] Every image listed in the capture manifest (`exp04_capture_manifest.csv`): `illuminant_condition` = light, `white_balance_locked` = WB arm.
- [ ] Files named `p3_<session>_<light>_<wb>_rep<nn>.<ext>` and stored in `data/private/phase3/`.

### B3. After each session

- [ ] Chart annotated in **every** image (`phase3_chart_annotations.csv`): centres of patches 1, 6, 24, 19, in the displayed image with EXIF rotation applied.
- [ ] Annotation done **before** any pipeline output exists.
- [ ] Spot check: 3 random images open, and the annotation corners land on the right patches.
- [ ] Reject notes written for any image with glare, clipping, blur or a hidden chart. Never delete rejected images silently.

### B4. Pilot only (2–3 sessions, protocol §4)

- [ ] Rig, timing and file naming checked.
- [ ] Chart detection, glare and clipping rates recorded.
- [ ] Noise parameters fitted from the `none` arm only: within-light repeatability and cross-light stability.
- [ ] `phase3_power.py` run with the fitted values. `N`, parameters and command recorded.
- [ ] Any procedure change written into the protocol **before** §1 is filled.
- [ ] Pilot data tagged so it cannot enter the confirmatory analysis.

### B5. Freeze (before the first confirmatory capture)

- [ ] Working tree clean. Pending changes committed or stashed.
- [ ] Commit hash and catalog SHA-256 recorded.
- [ ] All `TBD` rows in the protocol's §1 filled and committed.
- [ ] After this point the §1 block is not edited.
