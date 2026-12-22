# DRAFT Amendment for `ANTIAGREE.md` (NOT YET COMMITTED TO `ANTIAGREE.md`)

> Trạng thái: **NHÁP — CHƯA ghi vào `ANTIAGREE.md`**. Chỉ append nguyên văn đoạn dưới đây vào `ANTIAGREE.md` sau khi người dùng gõ `"duyệt"` và trước khi chạy bất kỳ kết quả Giai đoạn 1 nào.

---

```markdown
## 2026-12-22 - Amendment: allow exp06 skin-reflectance Bayes risk audit on measured spectra before Phase 3
- Reason: The 2026-12-01 entry prohibits adding more synthetic relighting experiments before Phase 3 real-capture evaluation. `exp06_skin_bayes_floor` is not a synthetic relighting method or model benchmark: it uses real spectrophotometer-measured human skin reflectance spectra (ISSA) and measured camera spectral sensitivities to compute the discrete Bayes risk under the simulator prior for single-patch skin ΔE00 under unknown vs. known illumination, exposure, and camera.
- Change: Permit `exp06_skin_bayes_floor` as a one-off feasibility gate (no model training, no edits to `src/`, no paper claims) with two separate pre-registered decisions evaluated on the 20 smartphone cameras, leave-subject-out, at 1% sensor noise (95% subject-bootstrap CI, 2,000 resamples):
  - `D_light = mean(S1) − mean(S5)` (known illuminant spectrum, unknown exposure `g`) to decide the screen-flash / active-illumination direction.
  - `D_exposure = mean(S1) − mean(S2)` (known exposure `g`, unknown illuminant) to decide the exposure-reference direction.
  - For each direction independently: **GO** if the difference is `≥ 1.0 ΔE00` and the 95% CI lower bound is `> 0.5 ΔE00`; **KILL** if the difference is `< 0.5 ΔE00`; otherwise **INCONCLUSIVE**.
- Scope preserved: The Phase 3 real-capture evaluation commitment, its lipstick top-3 metrics, and its GO/KILL criteria remain completely unchanged and open.
- Status: open
```
