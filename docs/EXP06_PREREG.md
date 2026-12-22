# EXP06 Pre-Registration — Discrete Bayes Risk for Single-Patch Skin Colorimetry

**Trạng thái:** Bản chốt trước khi có dữ liệu ISSA (PREREGISTERED — KHÔNG đổi thiết kế hay ngưỡng sau khi thấy kết quả ISSA).  
**Điều kiện tiên quyết để bắt đầu Giai đoạn 1:** (1) Người dùng gõ `"duyệt"` cho audit, nháp amendment và bản prereg này; (2) Tệp ISSA gốc (`10.6084/m9.figshare.28228571`) có mặt trong `data/private/spectral/issa/`, hoàn tất kiểm toán ISSA trong `docs/EXP06_DATA_AUDIT.md` với cổng chặn `median ΔE00(Lab tính lại vs Lab có sẵn) ≤ 0.5`; (3) Ghi và commit amendment vào `ANTIAGREE.md` cùng `docs/EXP06_PREREG.md` trên branch `exp06-skin-bayes-floor` trước khi chạy bất kỳ kết quả nào.

---

## 0. Thay đổi trước dữ liệu (Pre-Data Revision Log)
- **Ngày chỉnh sửa:** 2026-12-22 (trước khi tải được hoặc xem bất kỳ dữ liệu nào của ISSA).
- **Lý do:** Ngưỡng cũ `mean(S1) − mean(S4)` trộn lẫn giá trị thông tin của phổ đèn với giá trị thông tin của độ sáng (`g`). Một mô phỏng thử bằng phổ da giả lập cho thấy `S1 − S4 = 2.58 ΔE00`, trong đó riêng độ sáng (`S1 − S2`) đóng góp `2.42 ΔE00` còn riêng phổ đèn (`S1 − S5`) chỉ `0.75 ΔE00`. Nếu dùng `S1 − S4`, hướng nháy màn hình có thể đạt GO giả do hiệu ứng độ sáng `g`.
- **Thay đổi đã chốt trước dữ liệu:**
  1. Bổ sung mức `S5 = S1 + biết chính xác phổ đèn, KHÔNG biết g` làm cận lạc quan riêng cho hướng nháy màn hình.
  2. Tách ngưỡng quyết định thành hai kết luận độc lập: `D_light = mean(S1) − mean(S5)` (nháy màn hình) và `D_exposure = mean(S1) − mean(S2)` (vật chuẩn độ sáng), với ngưỡng `GO ≥ 1.0` & CI dưới `> 0.5`, `KILL < 0.5`, còn lại `INCONCLUSIVE`.
  3. Làm rõ sai số góc của `S3` được tính trong không gian RGB tuyến tính của chính camera `s`.
  4. Mở rộng độ nhạy prior `g` thêm `±0.5 stop` và `±0.25 stop`.
- **Xác nhận tính nguyên vẹn:** Chưa ai xem kết quả trên ISSA (tệp ISSA chưa được tải về khi bản chỉnh sửa này được chốt).

---

## 1. Câu hỏi nghiên cứu
Từ một quan sát màu da tuyến tính `rgb` trong **một ảnh duy nhất** (chưa xét nền ảnh), sai số CIEDE2000 (`ΔE00`) kỳ vọng tối ưu theo rủi ro Bayes rời rạc dưới prior của mô phỏng là bao nhiêu, và biết thêm từng thành phần thông tin — **camera (`S1`)**, **độ phơi sáng `g` (`S2`)**, **hướng màu đèn trong RGB tuyến tính camera (`S3`)**, **phổ đèn chính xác mà không biết `g` (`S5`)**, hoặc **cả phổ đèn lẫn `g` (`S4`)** — giảm được bao nhiêu `ΔE00`?

Thí nghiệm này tách biệt hai quyết định đầu tư nghiên cứu: (a) hướng **nháy màn hình / biết phổ đèn** (`D_light`) và (b) hướng **vật chuẩn độ sáng** (`D_exposure`). Không train model, không sửa `src/`, không sửa bài báo hiện tại.

---

## 2. Dữ liệu đầu vào và bộ lọc cố định

### 2.1. Phổ phản xạ da `R(λ)` (ISSA)
- Nguồn: ISSA (`https://doi.org/10.6084/m9.figshare.28228571`).
- Khóa định danh người: `subject_key = (source_dataset_id, subject_id)`.
- Bộ lọc phân tích chính:
  - **Chỉ giữ vùng trán (forehead) và má (cheek)** theo đúng coding scheme chính thức của ISSA.
  - **Không trộn chế độ đo** (ví dụ SCI vs SCE, hoặc hình học đo khác nhau) trong phân tích chính: dùng nhóm chế độ đo có số người lớn nhất làm tập chính; các chế độ đo khác báo riêng trong phụ lục/độ nhạy nếu có.
  - Loại bỏ mọi record có giá trị phổ thiếu, âm, ngoài khoảng hợp lý, hoặc không phủ trọn khoảng bước sóng chung.
- Đích (ground truth): `Lab*(R)` tính từ phổ `R(λ)` dưới **CIE D65** và **CIE 1931 2° standard observer**, tái sử dụng trực tiếp hàm `xyz_to_lab` và `delta_e_2000` từ `experiments/exp04_spectral_camera_validation.py`.

### 2.2. Phổ đèn `E(λ)` (CIE chính thức)
- Tập 4 nhóm đèn từ `data/private/spectral/cie/`:
  1. **Incandescent (A):** `CIE_std_illum_A_1nm.csv` (1 phổ: `A`).
  2. **Daylight (D-series):** `CIE_std_illum_D50.csv`, `CIE_illum_D55.csv`, `CIE_std_illum_D65.csv`, `CIE_illum_D75.csv` (4 phổ).
  3. **Fluorescent (FL):** `CIE_illum_FLs_1nm.csv` (`FL1`–`FL12`, `FL3.1`–`FL3.15`; 27 phổ).
  4. **LED:** `CIE_illum_LEDs_1nm.csv` (`LED-B1`–`B5`, `LED-BH1`, `LED-RGB1`, `LED-V1`, `LED-V2`; 9 phổ).
- **Prior đèn chính:** Đều theo **nhóm đèn** (`P(nhóm) = 1/4` cho mỗi nhóm A, D, FL, LED), rồi đều bên trong từng nhóm (`P(e | nhóm) = 1 / |nhóm|`), KHÔNG đều theo tổng số phổ.
- Chuẩn hóa năng lượng từng đèn: mỗi `E(λ)` chuẩn hóa sao cho tấm phản xạ trắng hoàn hảo `R ≡ 1` có `Y = 1` dưới CIE 1931 2° (trùng quy ước `exp04`) trước khi nhân hệ số phơi sáng `g`.

### 2.3. Độ nhạy phổ camera `S_c(λ)` (báo riêng 2 nhóm)
- **Nhóm điện thoại (chính cho các ngưỡng quyết định):** 20 camera điện thoại từ bài báo Tominaga et al. (2021, *Sensors*, `PMC8347217`, tải từ `ohlab.kic.ac.jp/index/mobilespec_database`). Không đưa `Average.txt` vào tập mẫu; `iPhone_17.txt` (thêm sau bài báo) báo ở mục độ nhạy nếu cần.
- **Nhóm máy ảnh (báo riêng):** 27 camera DSLR / Point-and-Shoot / Industrial từ Jiang et al. (2013, Zenodo `3245883`, tách riêng `Nokia N900` khỏi nhóm máy ảnh chuyên dụng).
- Chuẩn hóa kênh camera: mỗi camera `S_c(λ)` chia cho một hằng số vô hướng duy nhất, giữ nguyên tỷ lệ độ nhạy R:G:B vật lý nội tại của từng cảm biến.

### 2.4. Khoảng bước sóng chung (KHÔNG ngoại suy)
- Dùng giao khoảng bước sóng của tất cả các nguồn (`400–700 nm`, bước `10 nm`, 31 điểm; xác nhận lại sau khi đọc ISSA). Không ngoại suy bất kỳ phổ hay đường cong camera nào.
- Trước khi chạy suy diễn Bayes, tính và báo cáo `median`, `p95`, `max ΔE00` của sai số cắt khoảng bước sóng (`Lab_full_ISSA` so với `Lab_common_grid`) trên toàn bộ record trán/má.

---

## 3. Mô hình quan sát và Suy diễn Bayes rời rạc

### 3.1. Mô hình tạo tín hiệu tuyến tính
Với mỗi bộ `(r, e, s, g)`:
```text
mu_c(r, e, s, g) = g · ∫_{λ_min}^{λ_max} R_r(λ) · E_e(λ) · S_{s,c}(λ) dλ,   c ∈ {R, G, B}
y_c = mu_c + ε_c,   ε_c ~ N(0, (σ · ||mu||_2 / √3)^2)
```
- **Mức nhiễu cảm biến:** `σ ∈ {0.005, 0.01, 0.02}` (tương ứng `0.5%`, `1%`, `2%`), độc lập trên 3 kênh tuyến tính R, G, B.
- **Lưới độ phơi sáng `g` (chính):** Prior `log2(g) ~ Uniform(-1, +1)` (`g ∈ [0.5, 2.0]`, ±1 stop), rời rạc hóa đều theo `log2(g)` gồm **`M_g = 21` điểm** (`0.1` stop/bước).

### 3.2. Posterior rời rạc & Ước lượng Bayes tối ưu theo `ΔE00`
Không dùng mạng nơ-ron. Với mỗi quan sát `y` thuộc điều kiện thông tin `S_k`, tính trực tiếp phân phối hậu nghiệm trên tập giả thuyết rời rạc hợp lệ `H_k`:
```text
log w(h | y) = log P(h) - 0.5 · Σ_{c∈{R,G,B}} [ (y_c - mu_c(h))^2 / σ_eff(h)^2 + log(2π σ_eff(h)^2) ]
P(h | y) = softmax(log w(h | y))
```
Suy ra hậu nghiệm biên trên tập phổ da `r`: `p_r(y) = Σ_{e,s,g ∈ H_k} P(r, e, s, g | y)`.

Chọn ước lượng `Lab_hat(y)` cực tiểu hóa `ΔE00` kỳ vọng theo hậu nghiệm:
```text
Lab_hat(y) = argmin_{L ∈ C}  Σ_r p_r(y) · ΔE00(L, Lab*(r))
```
trong đó tập ứng viên `C` gồm toàn bộ `{Lab*(r)}` trong prior (khởi tạo) + tinh chỉnh cục bộ trong không gian `Lab*` (đồng thời báo đối chứng với điểm rời rạc tốt nhất trong `C`).

### 3.3. Hai chế độ đánh giá (luôn báo cả hai)
1. **`oracle`**: toàn bộ record của người test vẫn nằm trong prior (cận lạc quan).
2. **`leave-subject-out` (LSO)**: loại bỏ **toàn bộ record** có cùng `(source, subject_id)` với người test khỏi prior (thực tế hơn). Bắt buộc có `assert` kiểm tra không còn record nào của người test trong prior.

### 3.4. Các mức thông tin (`B0`, `S0`–`S5`)
- **`B0`**: Không nhìn ảnh — luôn dự đoán một màu `Lab*` hằng số cực tiểu hóa `E[ΔE00]` theo prior (tính theo LSO cho từng người).
- **`S0`**: Chỉ quan sát màu da `y` — tích phân biên trên toàn bộ `(đèn, camera, g)`.
- **`S1`**: `S0` + biết chính xác camera `s`.
- **`S2`**: `S1` + biết chính xác `g` (vẫn chưa biết phổ đèn `e`).
- **`S3(θ)`**: `S1` + biết hướng màu đèn trong **không gian RGB tuyến tính của chính camera `s`**, với sai số góc `θ ∈ {0°, 1°, 2°, 3°, 5°}`:
  - Gọi `w_e = spectrum_to_camera_rgb(1, E_e, S_s) ∈ R^3_+` là đáp ứng RGB tuyến tính của tấm phản xạ trắng hoàn hảo dưới đèn `E_e` trên camera `s`.
  - Quan sát hướng màu đèn `w_obs` được tạo bằng cách quay vector đơn vị `ŵ_true = w_{e_true} / ||w_{e_true}||_2` một góc nhiễu trong RGB tuyến tính camera có độ lớn đặc trưng `θ` (với `θ = 0°`, `w_obs = ŵ_true`), và sai số góc giữa hai vector trắng bất kỳ được định nghĩa bằng góc Euclid trong RGB tuyến tính camera:
    `angle_rgb(u, v) = arccos( clip( (u · v) / (||u||_2 ||v||_2), -1, 1 ) )`.
  - Likelihood hướng màu đèn trong hậu nghiệm: `p(w_obs | e, s) ∝ exp(-angle_rgb(w_obs, w_e)^2 / (2 θ^2))` (tại `θ = 0°`, chỉ giữ các đèn thỏa `angle_rgb(w_obs, w_e) ≤ 1e-6 rad` hoặc cực tiểu góc đúng hướng `ŵ_true`). Vẫn tích phân biên trên `g`.
  - Mức `S3` mô phỏng trường hợp có ước lượng màu đèn từ nền ảnh / AWB với sai số góc trong RGB tuyến tính của camera.
- **`S5`**: `S1` + biết chính xác phổ đèn `e`, **KHÔNG biết `g`** (vẫn tích phân biên trên lưới `g`). Đây là **cận lạc quan cho hướng nháy màn hình** (biết phổ nguồn sáng nhưng độ phơi sáng/hệ số cường độ `g` chưa chuẩn hóa tuyệt đối).
- **`S4`**: `S1` + biết chính xác cả phổ đèn `e` và độ sáng `g` (giới hạn tối đa khi loại bỏ cả hai ẩn số chiếu sáng và phơi sáng, chỉ còn nhiễu cảm biến và metamerism camera–da).

---

## 4. Chỉ số báo cáo, Bootstrap CI & Phân tích độ nhạy
- **Chỉ số chính:** `mean`, `median`, `p90` của `ΔE00`, cùng `mean` của `|ΔL*|`, `|Δa*|`, `|Δb*|`.
- **Phân tầng:**
  - Theo 6 dải ITA° chuẩn (`Very Light > 55°`, `Light 41–55°`, `Intermediate 28–41°`, `Tan 10–28°`, `Brown -30–10°`, `Dark < -30°`).
  - Theo nhóm dân tộc ghi trong ISSA. **Mọi nhóm dưới 30 người chỉ báo mô tả**, không rút kết luận suy diễn.
- **Khoảng tin cậy 95% (CI):** Bootstrap không tham số **theo NGƯỜI** (`subject_key`, lấy mẫu có hoàn lại toàn bộ record của mỗi người), **`B = 2,000` lần**, seed cố định **`SEED = 20260601`**.
- **Độ nhạy bắt buộc:**
  1. Prior đèn: đều theo 4 nhóm (chính) vs đều theo phổ vs chỉ đèn trong nhà (`A + FL + LED`).
  2. Prior `g`: **`±1.0 stop` (chính)**, **`±0.5 stop`**, **`±0.25 stop`** (và tùy chọn kiểm tra biên rộng `±1.5 stop`, lưới dày `M_g = 41`).
  3. Mức nhiễu cảm biến: `0.5%`, `1%` (chính), `2%`.

---

## 5. Ngưỡng quyết định cố định (KHÓA TRƯỚC DỮ LIỆU ISSA)
Đánh giá trên **nhóm 20 camera điện thoại**, chế độ **`leave-subject-out`**, mức nhiễu **`1%`**, khoảng tin cậy 95% bootstrap theo người (`B = 2,000`, `SEED = 20260601`). Rút **hai kết luận độc lập**:

1. **Hướng nháy màn hình (biết phổ đèn, không biết `g`):**
   `D_light = mean(S1) − mean(S5)`
2. **Hướng vật chuẩn độ sáng (biết `g`, không biết phổ đèn):**
   `D_exposure = mean(S1) − mean(S2)`

**Quy tắc quyết định áp dụng riêng cho từng hiệu (`D ∈ {D_light, D_exposure}`):**
- **GO:** `D ≥ 1.0 ΔE00` **VÀ** cận dưới CI 95% `> 0.5 ΔE00`.
- **KILL:** `D < 0.5 ΔE00`.
- **INCONCLUSIVE:** mọi trường hợp còn lại (ví dụ `0.5 ≤ D < 1.0`, hoặc `D ≥ 1.0` nhưng cận dưới CI 95% `≤ 0.5`).

*(Bỏ hoàn toàn ngưỡng cũ `mean(S1) − mean(S4)`; `S4` vẫn được báo cáo như cận tham chiếu chung khi biết đồng thời cả phổ đèn và `g`.)*

---

## 6. Yêu cầu kiểm thử bắt buộc (`experiments/test_exp06_*.py`, chạy bằng `python3 -I -m unittest`)
1. `delta_e_2000` khớp toàn bộ cặp chuẩn của Sharma, Wu & Dalal (2005) (sai số tuyệt đối `< 1e-4`).
2. `S4` không nhiễu (`σ → 0`), chế độ `oracle`: sai số `≈ 0` (`< 1e-3 ΔE00`), trừ các cặp metamer được liệt kê rõ ràng.
3. Bài toán nhỏ tính tay / vét cạn: posterior và `Lab_hat` khớp lời giải vét cạn.
4. `leave-subject-out`: `assert` trực tiếp trong quá trình tính rằng tập prior không chứa bất kỳ record nào có cùng `(source, subject_id)` với mẫu test.
5. Tính đơn điệu thông tin trong chế độ `oracle`: `E[ΔE00(B0)] ≥ E[ΔE00(S0)] ≥ E[ΔE00(S1)] ≥ E[ΔE00(S2)] ≥ E[ΔE00(S4)]` và `E[ΔE00(S1)] ≥ E[ΔE00(S3(θ))] ≥ E[ΔE00(S5)] ≥ E[ΔE00(S4)]` trong phạm vi sai số Monte Carlo.

---

## 7. Ranh giới diễn giải (KHÔNG ĐƯỢC VI PHẠM)
- `S0` là sàn khi chỉ có **MÀU DA** (một mảng đơn), KHÔNG phải sàn của cả bức ảnh (vì nền ảnh có thể cung cấp gợi ý nguồn sáng — vai trò của `S3`).
- Mọi kết quả chỉ đúng với tập prior đã khai báo và mô hình cảm biến tuyến tính; JPEG điện thoại thực tế còn có ISP, AWB, tone curve, nén và khử nhiễu chưa được mô phỏng.
- Không tuyên bố kết quả là *"chính xác trên người dùng thật"*.
