# EXP07 Pre-Registration — Reference-Card Error Budget for Single-Patch Skin Colorimetry

**Trạng thái:** PREREGISTERED — Khóa thiết kế, tham số, và ngưỡng quyết định TRƯỚC khi chạy bất kỳ mô phỏng `exp07` nào trên dữ liệu ISSA. Không sửa ngưỡng sau khi thấy số.  
**Chứng thực đóng băng:** Thời điểm UTC và mã băm SHA-256 của tệp này, `ANTIAGREE.md`, `experiments/post_exp07.c`, và `experiments/run_exp07.py` được ghi vào `experiments/runs/exp07_card_error_budget/prereg_freeze.json` trước khi chạy `run_exp07.py`.

---

## 1. Câu hỏi nghiên cứu & Động cơ
Trong `exp06` (mô phỏng Bayes trên 4.603 phổ da má+trán của 2.102 người từ ISSA v4, 20 cảm biến điện thoại OHLAB, 41 nguồn sáng CIE 15, nhiễu cảm biến 1%, `leave-subject-out`), việc biết chính xác độ phơi sáng (`S2`) giảm rủi ro Bayes `ΔE00` từ `~3,85` (`S1`) xuống `~1,66` (`D_exposure = 2,19 [2,11; 2,26]`, **GO**), và biết cả đèn lẫn độ phơi sáng (`S4`) giảm xuống `~1,09`.

Ngược lại, bằng chứng ngoài đời (ví dụ Kips et al. 2020 được dẫn trong Mbatha et al. 2024 §2.1: LabNet giảm từ `4,23` xuống `3,91` khi thêm ColorChecker; lưu ý công thức ΔE gốc trong Kips 2020 là `UNKNOWN` do bài gốc không truy cập được) cho thấy lợi ích thực tế nhỏ hơn rất nhiều.

**Câu hỏi của `exp07`:** Khi chụp chung một thẻ chuẩn (thẻ xám 18% hiệu chuẩn hoặc giấy in trắng thường) cùng mảng da trong một ảnh điện thoại, **từng nguồn lỗi vật lý (a)–(e) ăn mất bao nhiêu `ΔE00`** so với thẻ lý tưởng (`C0`), **điểm hòa vốn** (thẻ lệch bao nhiêu stop thì lợi ích so với `S1` tụt xuống dưới `1,0 ΔE00`) nằm ở đâu, và ở mức lỗi thực tế của selfie tại nhà thì lợi ích Bayes còn lại có đạt ngưỡng GO hay không?

---

## 2. Kế thừa dữ liệu & chuẩn hóa từ `exp06`
Giữ nguyên 100% tập dữ liệu và quy ước của `exp06` để mọi con số so sánh trực tiếp được với `S1`–`S5`:
- **Phổ da `R_r(λ)`:** ISSA v4, `N = 4.603` bản ghi má (`loc=2`) + trán (`loc=6`), `2.102` người (`(org, sub)`), `32` bản ghi trùng phổ giữa nhiều người (loại đồng thời trong chế độ `leave-subject-out`), `400–700 nm` bước `10 nm` (31 điểm). Đích `Lab*` lấy từ cột `L, a, b` của ISSA (đã kiểm toán `median ΔE00 = 0,000`, `max = 0,15`).
- **Camera `S_{k,c}(λ)`:** 20 điện thoại OHLAB (`Tominaga et al. 2021`, không commit vào git vì license `UNKNOWN`), chuẩn hóa cân bằng trắng D65 giống `exp06.py`.
- **Nguồn sáng `E_l(λ)`:** 41 nguồn sáng CIE 15 bảng `5 nm` lấy mẫu tại `400–700 nm` bước `10 nm` (khớp chính xác `colour.SDS_ILLUMINANTS[n].align(SpectralShape(400,700,10))`, tránh lỗi aliasing vạch thủy ngân ở bảng `1 nm` của `FL10–12`), chuẩn hóa `E_l · ȳ = 1`, prior đều theo 4 nhóm (`A, D, FL, LED`, mỗi nhóm `1/4`).
- **Nhiễu cảm biến & phơi sáng nền:** Nhiễu log-RGB độc lập `σ = 0,01` (1%) trên cả mảng da và mảng thẻ; phơi sáng trên da `g_s ~ Uniform[-ln 2, +ln 2]` (`±1,0 stop` liên tục).
- **Đánh giá:** 1 bản ghi ngẫu nhiên cố định theo seed (`SEED = 20260701`) cho mỗi người × 20 điện thoại (`M = 42.040` quan sát/điều kiện), chế độ chính **`leave-subject-out` (LSO)** (báo kèm `oracle`), khoảng tin cậy 95% bootstrap không tham số theo người (`B = 2.000`).

---

## 3. Mô hình quan sát Thẻ + Da & 5 nguồn lỗi vật lý (a)–(e)

Gọi `LX[k, l, c, r] = log(∫ R_r(λ) E_l(λ) C̃_{k,c}(λ) dλ)` và `LW[k, l, c] = log(∫ E_l(λ) C̃_{k,c}(λ) dλ)`.

Trong mỗi ảnh, cảm biến thu đồng thời mảng da `o_s ∈ R^3` và mảng thẻ `o_c ∈ R^3`.

### 3.0. Đối chứng chuẩn
- **`S1`:** Chỉ có mảng da `o_s = LX[k, l_1, :, r] + g_s + ε_s` (không có thẻ).
- **`C0` (Thẻ xám 18% lý tưởng, `ρ_0 = 0,18` biết chính xác):**
  - `o_s = LX[k, l_1, :, r] + g_s + ε_s`
  - `o_c = LW[k, l_1, :] + log(ρ_0) + g_s + ε_c`

### 3.1. Các nguồn lỗi riêng lẻ (tham số kèm nguồn hoặc ghi rõ `ASSUMPTION / SWEEP`)

| Ký hiệu | Nguồn lỗi | Công thức tạo tín hiệu | Tham số & Nguồn / Nhãn giả định | Dải quét (`SWEEP`) | Mức thực tế chốt trước (`R_CAL` / `R_PAPER`) |
|---|---|---|---|---|---|
| **(a)** | Lệch độ sáng giữa thẻ và da (`Δg = g_c - g_s`) | `g_c = g_s + Δg`, `Δg ~ N(0, (σ_stop ln 2)^2)` | **Vật lý hình học Lambert + bình phương nghịch đảo:** góc nghiêng thẻ `±15°` dưới đèn `45°` cho `cos(60°)/cos(45°) = 0,707` (`-0,50 stop`) đến `cos(30°)/cos(45°) = 1,225` (`+0,29 stop`); lệch khoảng cách `10 cm` ở đèn cách `1 m` cho `-0,28 stop`. Không có phân bố chuẩn duy nhất cho selfie tại nhà → ghi rõ **`ASSUMPTION / SWEEP`**. | `σ_stop ∈ {0, 0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50, 0.75, 1.00}` stop | `σ_stop = 0,25` stop (nhạy cảm: `0,15` lạc quan / `0,40` nặng) |
| **(b)** | Lệch màu đèn giữa thẻ và da (2 nguồn sáng) | Thẻ nhận `E_c = (1 - α) E_{l_1} + α E_{l_2}` với `l_2` rút độc lập từ prior 4 nhóm đèn CIE | Không có tham số thực nghiệm duy nhất cho tỷ lệ pha trộn 2 nguồn sáng trong selfie → ghi rõ **`ASSUMPTION / SWEEP`**. | `α ∈ {0, 0.10, 0.20, 0.25, 0.35, 0.50, 0.75, 1.00}` | `α = 0,25` (nhạy cảm: `0,10` / `0,50`) |
| **(c)** | Phản xạ thẻ không biết chính xác | `log R_{card,c} = log ρ_0 + δ_ρ + δ_{tint,c}`, `δ_ρ ~ N(0, σ_ρ^2)`, `δ_{tint,c} ~ N(0, σ_tint^2)` | **Thẻ xám hiệu chuẩn (X-Rite / Calibrite 18% N5):** phổ phẳng, sai lệch sản xuất/lão hóa nhỏ (`σ_ρ = 0,02`, `σ_tint = 0,005`). **Giấy in trắng thường (`ρ_0 = 0,85`):** chứa chất tẩy trắng quang học OBA phát huỳnh quang xanh `420–460 nm` phụ thuộc tia UV (ISO 13655; X-Rite / RIT), độ trắng giữa các loại giấy dao động rộng → mức `σ_ρ, σ_tint` cụ thể là **`ASSUMPTION / SWEEP`**. | 4 mức: `(0.02, 0.005)` [xám chuẩn]; `(0.05, 0.015)` [thẻ cũ]; `(0.10, 0.04)` [giấy in bảo thủ]; `(0.15, 0.08)` [giấy in rộng/OBA] | `R_CAL`: `(0.02, 0.005)`, `ρ_0=0,18`; `R_PAPER`: `(0.10, 0.04)`, `ρ_0=0,85` |
| **(d)** | Tone curve / ISP không biết | Đường cong đơn điệu dạng S trong log-RGB quanh trung xám `x_0 = log(0,18)`: `f(x; γ, κ) = x_0 + (γ/κ) tanh(κ (x - x_0))` (khi `κ=0`: `x_0 + γ(x-x_0)`), áp lên cả `o_s` và `o_c` trước khi cộng nhiễu | **Grossberg & Nayar (2003, DoRF)** chứng minh đáp ứng camera thực lệch khỏi pure gamma thành đường cong S; tuy nhiên phân bố `(γ, κ)` sau giải mã sRGB trên JPEG điện thoại hiện đại không có bộ tham số chuẩn công khai → ghi rõ **`ASSUMPTION / SWEEP`**. Thử cả thẻ xám (`ρ_0=0,18`, ở giữa dải) và thẻ trắng (`ρ_0=0,85`, gần vùng nén sáng highlight). | 3 mức: `mild` `γ∈[0.95,1.05], κ∈[0,0.10]`; `moderate` `γ∈[0.85,1.15], κ∈[0,0.20]`; `strong` `γ∈[0.75,1.25], κ∈[0,0.35]` (báo cả `ρ_0=0,18` và `ρ_0=0,85`) | `moderate`: `γ∈[0.85,1.15], κ∈[0,0.20]` |
| **(e)** | Bóng dầu (phản xạ gương Fresnel) trên da | Mô hình lưỡng sắc (Shafer 1985): `I_{s,c} = (1 - β) e^{LX_c} + β e^{LW_c}`, `β ~ Uniform[0, β_max]` | **Weyrich et al. (2005, 2006) & Tuchin (2000):** chiết suất lớp sừng `η ≈ 1,38–1,55` cho phản xạ gương Fresnel trực giao `R_0 = ((η-1)/(η+1))^2 ≈ 2,6%–4,7%`. Dải `0,10–0,15` đại diện vùng trán/chữ T nhiều dầu (`ASSUMPTION / SWEEP`). | `β_max ∈ {0.00, 0.02, 0.04, 0.05, 0.08, 0.12, 0.15}` | `β_max = 0,05` (trung bình `2,5%`, bao trọn dải Fresnel `2,6%–4,7%`) |

### 3.2. Kịch bản cộng dồn (Cumulative Error Budget)
Xếp chồng tuần tự trên thẻ xám 18% hiệu chuẩn:
1. `C0` (lý tưởng)
2. `+ (a)` (`σ_stop = 0,25`)
3. `+ (a+b)` (`+ α = 0,25`)
4. `+ (a+b+c)` (`+ σ_ρ = 0,02, σ_tint = 0,005`)
5. `+ (a+b+c+d)` (`+ γ ∈ [0.85, 1.15], κ ∈ [0, 0.20]`)
6. **`R_CAL` = `+ (a+b+c+d+e)`** (`+ β ∈ [0, 0.05]`) — **kịch bản quyết định chính cho thẻ xám hiệu chuẩn**.
7. **`R_PAPER`** — toàn bộ `(a)+(b)+(d)+(e)` như trên, thay thẻ bằng **giấy in trắng thường** (`ρ_0 = 0,85`, `σ_ρ = 0,10`, `σ_tint = 0,04`).
8. **Nhạy cảm cho `R_CAL`:**
   - `R_CAL_OPT` (tự chụp cẩn thận): `σ_stop = 0,15`, `α = 0,10`, thẻ chuẩn `(0.02, 0.005)`, `mild` ISP, `β_max = 0,02`.
   - `R_CAL_HARSH` (tự chụp khó/da dầu): `σ_stop = 0,40`, `α = 0,50`, thẻ chuẩn `(0.02, 0.005)`, `strong` ISP, `β_max = 0,10`.

---

## 4. Hai bộ ước lượng (Luôn báo cả hai)
1. **`aware` (Bayes-optimal dưới đúng mô hình lỗi — CHỈ SỐ QUYẾT ĐỊNH CHÍNH):** Bộ ước lượng biết phân bố lỗi `(a)–(e)` và tích phân biên hóa chính xác trong hậu nghiệm. Đây là **rủi ro Bayes tối ưu dưới prior mô phỏng** khi đã mô hình hóa đầy đủ lỗi thẻ.
2. **`naive` (Chuẩn hóa theo thẻ lý tưởng `C0` — CHỈ SỐ CHẨN ĐOÁN THỰC TẾ):** Bộ ước lượng tin tưởng thẻ là lý tưởng (dùng hàm hợp lý `C0`) bất chấp lỗi `(a)–(e)` đang hiện diện trong dữ liệu tạo ra. Mô phỏng quy trình chuẩn hóa ColorChecker/thẻ trắng thông thường ngoài thực tế (để đối chiếu nghịch lý Kips 2020).

---

## 5. Ngưỡng quyết định cố định (KHÓA TRƯỚC KHI CHẠY)
Đánh giá trên **20 điện thoại OHLAB**, chế độ **`leave-subject-out` (LSO)**, nhiễu cảm biến **`1%`**, khoảng tin cậy 95% bootstrap theo người (`B = 2.000`, `SEED = 20260701`), dùng bộ ước lượng **`aware`** (rủi ro Bayes tối ưu):

- **Quyết định chính (Thẻ xám 18% hiệu chuẩn ở mức lỗi thực tế `R_CAL`):**
  `D_card_cal = mean(S1) − mean(R_CAL_aware)`
  - **GO:** `D_card_cal ≥ 1,0 ΔE00` **VÀ** cận dưới CI 95% `> 0,5 ΔE00`.
  - **KILL:** `D_card_cal < 0,5 ΔE00`.
  - **INCONCLUSIVE:** mọi trường hợp còn lại.

- **Quyết định phụ (Giấy in trắng thường `R_PAPER`):**
  `D_card_paper = mean(S1) − mean(R_PAPER_aware)` — áp dụng cùng ngưỡng `GO / KILL / INCONCLUSIVE`.

- **Điểm hòa vốn (Break-even):**
  - Báo giá trị nội suy tuyến tính `σ_stop*` (theo stop) nơi lợi ích so với `S1` tụt xuống dưới `1,0 ΔE00` (và dưới `0,5 ΔE00`) cho cả `aware` và `naive`, dưới `(a)` đơn lẻ và dưới `(a)` cộng sẵn các lỗi nền `(b)+(c)+(d)+(e)`.

- **Phân tầng bắt buộc:** Báo bảng theo 6 dải ITA° (`Dark ≤ -30°`, `Brown -30..10°`, `Tan 10..28°`, `Inter 28..41°`, `Light 41..55°`, `VLight > 55°`; nhóm `n < 30` như `VLight` chỉ báo mô tả).

---

## 6. Kiểm thử bắt buộc (`experiments/test_exp07.py`, chạy trước khi chạy dữ liệu thật)
1. Khi mọi lỗi bằng `0` (`σ_stop=0, α=0, σ_ρ=0, σ_tint=0, γ=1, κ=0, β_max=0`), `C0` khớp lời giải vét cạn tích phân số trên `g_s` (`max posterior err < 1e-5`).
2. Khi `σ_stop → ∞` (lớn, ví dụ `100 stop`) và `σ_tint → ∞`, `aware` hội tụ về đúng hậu nghiệm `S1` (`max posterior err < 1e-5`).
3. Với mỗi nguồn lỗi riêng `(a), (b), (c), (d), (e)` và tổ hợp `R_CAL`, hàm C `post_exp07` khớp lời giải vét cạn tính bằng Python trên bài toán nhỏ (`N=12, L=6`).
4. `leave-subject-out` đảm bảo không rò rỉ bất kỳ bản ghi nào cùng `(org, sub)` hoặc trùng phổ `shared`.
5. Tính đơn điệu trong chế độ `oracle`: `E[ΔE00(C0)] ≤ E[ΔE00(C_error_aware)] ≤ E[ΔE00(S1)]` (trong sai số Monte Carlo), và `E[ΔE00(C_error_aware)] ≤ E[ΔE00(C_error_naive)]`.

---

## 7. Ranh giới diễn giải
- Mọi giá trị `ΔE00` là **rủi ro Bayes dưới prior của mô phỏng**, KHÔNG phải "cận dưới của mọi model" (một model nhìn thêm nền ảnh, hình học khuôn mặt, hay dùng ảnh RAW đa khung có thể khai thác thông tin ngoài mảng da+thẻ) và KHÔNG phải độ chính xác đo trên người thật.
- Phân biệt rõ ràng kết quả mô phỏng (`exp06`, `exp07`) và kết quả ảnh thật (`Kips 2020`, `Mbatha 2024`, Phase 3 tương lai).
- Không sửa `src/`, không train model, không sửa `docs/planckphys_paper.tex`, không commit `phones/`.
