# EXP06 Data Audit — Skin Reflectance Bayes Floor (Stage 0)

**Ngày tải & kiểm toán:** 2026-12-22 (UTC)  
**Thư mục lưu dữ liệu gốc (đã gitignore qua `data/private/`):** `data/private/spectral/`  
**Trạng thái tổng thể:** **CHƯA ĐỦ DỮ LIỆU BẮT BUỘC — DỪNG TẠI GIAI ĐOẠN 0.** Đã tải và kiểm toán xong 3/4 nguồn (CIE, Jiang 2013, OHLAB/PMC8347217); nguồn bắt buộc **ISSA (`10.6084/m9.figshare.28228571`) bị chặn HTTP 403 Forbidden bởi Figshare AWS WAF** từ môi trường container hiện tại. Không sử dụng dữ liệu tự sinh thay thế.

---

## 1. Tóm tắt các rào cản môi trường & dữ liệu bắt buộc

1. **ISSA (bắt buộc) — BLOCKED (HTTP 403 Forbidden):**
   - Các đường dẫn đã thử đều bị AWS ELB của Figshare (`server: awselb/2.0`) trả về `403 Forbidden`:
     - `curl -sL -A "Mozilla/5.0 ..." https://api.figshare.com/v2/articles/28228571` → `HTTP/2 403`
     - `playwright-cli open --browser=chromium https://doi.org/10.6084/m9.figshare.28228571` → chuyển hướng tới `https://figshare.com/articles/dataset/The_Leeds_Skin_Database_-_LSDB/28228571` → `HTTP 403 Forbidden`
     - `curl --http1.1` tới `https://ndownloader.figshare.com/articles/28228571/versions/{1,2}`, `https://figshare.com/ndownloader/articles/28228571/versions/{1,2,3,4}`, `https://api.figshare.com/v2/articles/28228571/versions/4` → tất cả `HTTP 403 Forbidden`
     - `https://web.archive.org/cdx/search/cdx?url=figshare.com/*28228571*` → `HTTP 503 Service Unavailable`
     - Tìm bản sao chính thức tại `archive.researchdata.leeds.ac.uk` và `eprints.whiterose.ac.uk` → không có bản tải dữ liệu thay thế.
   - Các nguồn metadata truy cập được:
     - DataCite API (`https://api.datacite.org/dois/10.6084/m9.figshare.28228571`, HTTP 200): xác nhận tiêu đề *"The International Skin Spectra Archive (ISSA): a multicultural human skin phenotype and colour spectra collection"*, dung lượng `9320520 Bytes`, license nguyên văn `"Creative Commons Attribution 4.0 International"` (`cc-by-4.0`, `https://creativecommons.org/licenses/by/4.0/legalcode`).
     - Bài báo *Scientific Data* (`https://www.nature.com/articles/s41597-025-04857-5`, DOI `10.1038/s41597-025-04857-5`, HTTP 200): xác nhận kho dữ liệu chính thức duy nhất là `https://doi.org/10.6084/m9.figshare.28228571.v4` và cột đo màu CIE được tính theo **CIE 1931 standard colorimetric observer (2°)** và **CIE standard illuminant D65**.
   - **Cách gỡ:** Người dùng tải gói dữ liệu ISSA từ `https://doi.org/10.6084/m9.figshare.28228571` trên máy cục bộ và đặt vào `data/private/spectral/issa/` để hoàn tất phần kiểm toán ISSA trước khi bước sang Giai đoạn 1.
2. **Git repository trong container:** `/app/applet` không có thư mục `.git` (`git status` báo `fatal: not a git repository`), nên chưa thể tạo branch `exp06-skin-bayes-floor` hay commit bằng git identity trong container này.
3. **Thư viện Python trong container:** `python3` (3.11.2) chỉ có thư viện chuẩn, chưa cài `numpy` (`experiments/exp04_spectral_camera_validation.py` import `numpy`). Giai đoạn 1 cần chạy trong môi trường có `numpy` (hoặc cài bổ sung trước khi chạy) để tái sử dụng trực tiếp `exp04`.

---

## 2. Bảng kiểm kê nguồn dữ liệu, URL, ngày tải, SHA-256 và License

### 2.1. ISSA — Phổ phản xạ da (CHƯA TẢI ĐƯỢC)

| Tệp / Nguồn | URL chính thức | Ngày thử tải | Dung lượng | SHA-256 | License nguyên văn | Trạng thái |
|---|---|---|---:|---|---|---|
| ISSA dataset (v4) | `https://doi.org/10.6084/m9.figshare.28228571` (`v4`) | 2026-12-22 | `9320520` B (theo DataCite) | `UNKNOWN` (chưa tải được) | `Creative Commons Attribution 4.0 International` (theo DataCite API `rightsList`) | **BLOCKED (Figshare AWS ELB 403)** |

### 2.2. CIE — Phổ đèn tiêu chuẩn & Hàm quan sát (10 tệp CSV + 10 tệp metadata JSON)

Tất cả 10 tệp CSV tải ngày **2026-12-22** từ `https://files.cie.co.at/Publications-datasets/` đều khớp **100% SHA-256** với tệp `*_metadata*.json` chính thức của CIE.  
**License nguyên văn (từ `rightsList` trong JSON metadata của CIE):** `Creative Commons Attribution-ShareAlike 4.0 International` (`CC BY-SA 4.0`, `https://creativecommons.org/licenses/by-sa/4.0/`).

| Tệp (`data/private/spectral/cie/`) | URL | DOI CIE | Bước sóng | Số cột phổ | Giá trị âm / thiếu | SHA-256 |
|---|---|---|---:|---:|---:|---|
| `CIE_std_illum_A_1nm.csv` | `https://files.cie.co.at/Publications-datasets/CIE_std_illum_A_1nm.csv` | `10.25039/CIE.DS.8jsxjrsn` | 300–830 nm (1 nm) | 1 | 0 / 0 | `61ef23fe146b8b665c74706717ab28cec7db6c9022993490bdc71991f43cb59b` |
| `CIE_std_illum_D50.csv` | `https://files.cie.co.at/Publications-datasets/CIE_std_illum_D50.csv` | `10.25039/CIE.DS.etgmuqt5` | 300–830 nm (1 nm) | 1 | 0 / 0 | `b23049c6f7b266c1c1fbe147aa271e8930ca02d6e569c5ae1804c036faea4193` |
| `CIE_illum_D55.csv` | `https://files.cie.co.at/Publications-datasets/CIE_illum_D55.csv` | `10.25039/CIE.DS.qewfb3kp` | 300–780 nm (5 nm) | 1 | 0 / 0 | `3e5aa1a8d5514df1928effef1615ab90e16c9a368ccfe513372cd8556c37bf4b` |
| `CIE_std_illum_D65.csv` | `https://files.cie.co.at/Publications-datasets/CIE_std_illum_D65.csv` | `10.25039/CIE.DS.hjfjmt59` | 300–830 nm (1 nm) | 1 | 0 / 0 | `e76f210bffff3d552ef7113025da5f325d5dfec200dd4b878b1a2f3a507032cb` |
| `CIE_illum_D75.csv` | `https://files.cie.co.at/Publications-datasets/CIE_illum_D75.csv` | `10.25039/CIE.DS.9fvcmrk4` | 300–780 nm (5 nm) | 1 | 0 / 0 | `573a08831f2bcdf18a8e333490049e6d0fabaf1d1c0abbc2a49d6247a939b62d` |
| `CIE_illum_FLs_1nm.csv` | `https://files.cie.co.at/Publications-datasets/CIE_illum_FLs_1nm.csv` | `10.25039/CIE.DS.54hy6srn` | 380–780 nm (1 nm) | 27 (`FL1`–`FL12`, `FL3.1`–`FL3.15`) | 0 / 0 | `929ee966bf465fca2073ada8965afbc332d163f6f2cb54c710a6e193251ab0cc` |
| `CIE_illum_FLs.csv` | `https://files.cie.co.at/Publications-datasets/CIE_illum_FLs.csv` | `10.25039/CIE.DS.ukaymjdn` | 380–780 nm (5 nm) | 27 (`FL1`–`FL12`, `FL3.1`–`FL3.15`) | 0 / 0 | `24303adacbfee5e19b2123ea2c3208a993577a054abaf55ea7e19517f98e4d55` |
| `CIE_illum_LEDs_1nm.csv` | `https://files.cie.co.at/Publications-datasets/CIE_illum_LEDs_1nm.csv` | `10.25039/CIE.DS.dhcw57sd` | 380–780 nm (1 nm) | 9 (`LED-B1`–`B5`, `BH1`, `RGB1`, `V1`, `V2`) | 0 / 0 | `2a065526e1502f138d5b96aa8c9b337320e08667aac028ab5ad428bf1179a4b7` |
| `CIE_xyz_1931_2deg.csv` | `https://files.cie.co.at/Publications-datasets/CIE_xyz_1931_2deg.csv` | `10.25039/CIE.DS.xvudnb9b` | 360–830 nm (1 nm) | 3 (`x̄, ȳ, z̄`) | 0 / 0 | `fa663e3535a7e0763a745993a1f0a192eb0275ac46ad2d1befd7626841e713c1` |
| `CIE_xyz_1964_10deg.csv` | `https://files.cie.co.at/Publications-datasets/CIE_xyz_1964_10deg.csv` | `10.25039/CIE.DS.sqksu2n5` | 360–830 nm (1 nm) | 3 (`x̄10, ȳ10, z̄10`) | 0 / 0 | `1b27fd4e8ca1167b47c3a6aee3aafe56abc57eae51fa20032cb83704224a27dc` |

### 2.3. Jiang et al. (2013) — Độ nhạy phổ 28 camera (Zenodo 3245883)

Tải ngày **2026-12-22** từ `https://zenodo.org/records/3245883` (API metadata: `title = "Camera Spectral Sensitivity Database - Jiang et al. (2013)"`, license nguyên văn trên Zenodo: `cc-by-nc-sa-4.0`). MD5 khớp 100% với `urls.txt` trong bản ghi Zenodo.

| Tệp (`data/private/spectral/jiang2013/`) | URL | Kích thước | SHA-256 | Kiểm tra chất lượng |
|---|---|---:|---|---|
| `camspec_database.txt` | `https://zenodo.org/records/3245883/files/camspec_database.txt?download=1` | 24,473 B | `32a2700478d4f2b61d7018efebb399ad4f89a152f64a46831b58c1e44c2a8db2` | **28 camera** (27 DSLR/Point-and-Shoot/Industrial + 1 Mobile `Nokia N900`); 33 điểm bước sóng `400–720 nm` bước 10 nm; đỉnh R 580–620 nm, G 510–550 nm, B 450–480 nm; **0 giá trị âm, 0 giá trị thiếu**. |
| `camlist&equipment.txt` | `https://zenodo.org/api/records/3245883/files/camlist%26equipment.txt/content` | 848 B | `90fd42186ecb7bc9eee051872571fbe1e826fa958bb04b3d0483ea9d788d34b8` | Liệt kê 28 máy (20 DSLR, 3 Point-and-Shoot, 2 Industrial, 1 Mobile `Nokia N900`, 1 Hasselblad H2, 1 Phase One). |
| `urls.txt` | `https://zenodo.org/api/records/3245883/files/urls.txt/content` | 252 B | `0d013f4dbf3c735c3d5f5c03473aa4e2a8ea4dfad7bd6f9c83bbef910446aa76` | Chứa MD5 gốc xác thực 2 tệp trên. |

*Ghi chú phân tách nhóm camera:* Trong Giai đoạn 1, `Nokia N900` (Mobile trong Jiang 2013) sẽ **không trộn** vào nhóm máy ảnh DSLR/Compact/Industrial (27 máy) mà chỉ tính vào nhóm máy ảnh khi lọc rõ loại thiết bị (nhóm máy ảnh chính = 27 máy không phải điện thoại; `Nokia N900` được ghi chú riêng nếu đưa vào phân tích độ nhạy).

### 2.4. 20 camera điện thoại — Tominaga et al. (2021, *Sensors* 21(15):4985, PMC8347217)

- **Bài báo:** `https://pmc.ncbi.nlm.nih.gov/articles/PMC8347217/` (DOI `10.3390/s21154985`, Crossref license của bài báo: `https://creativecommons.org/licenses/by/4.0/` — CC BY 4.0).
- **Trang dữ liệu chính thức của nhóm tác giả (trích trong bài báo):** `http://ohlab.kic.ac.jp/index/mobilespec_database` (chuyển hướng tới `https://sites.google.com/kic.ac.jp/ohlab/index/mobilespec_database`).
- **License trên trang dữ liệu `ohlab.kic.ac.jp` và trong tệp `.txt`:** `UNKNOWN` (trang web và các tệp `.txt`/`.xlsx` không ghi dòng license riêng; chỉ bài báo gốc mang license CC BY 4.0).
- **Cấu trúc đã xác minh:** 20 camera trong bài báo gốc đều có **31 dòng × 3 cột (R, G, B)** ứng với **400–700 nm bước 10 nm** (đỉnh R: 590–600 nm, G: 520–540 nm, B: 460–480 nm; **0 giá trị âm, 0 giá trị thiếu**, dải giá trị `[0.00222, 1.00000]`). Trang còn có thêm 1 camera cập nhật sau bài báo (`iPhone_17.txt`, 61 dòng = 400–700 nm bước 5 nm, phân tách bằng dấu phẩy) và 1 tệp trung bình (`Average.txt`, không đưa vào tập camera riêng lẻ).
- Tải ngày **2026-12-22** vào `data/private/spectral/pmc8347217/`:

| Tệp | Kích thước | Số dòng | Bước sóng | SHA-256 | Vai trò trong Giai đoạn 1 |
|---|---:|---:|---|---|---|
| `iPhone_6s.txt` | 868 B | 31 | 400–700 nm (10 nm) | `d1511879d1b5c40548805cc46e3a9a53584526c9acdd69ed9d269ba29dda7f93` | 20 điện thoại chính |
| `iPhone_SE.txt` | 868 B | 31 | 400–700 nm (10 nm) | `0dd185167a4d95e861b905880bc0be49e5a7739e3c822450c37afeae18f40e88` | 20 điện thoại chính |
| `iPhone_8.txt` | 868 B | 31 | 400–700 nm (10 nm) | `9a121a8ba49adb74b42eaeffe03efa435ed369baa3f7bb81b46ae0ba6ea82f15` | 20 điện thoại chính |
| `iPhone_X.txt` | 961 B | 31 | 400–700 nm (10 nm) | `63f992d333794e639f4b4f28f44cab8054ebb27acadfa651633d384f81ac71ce` | 20 điện thoại chính |
| `iPhone_11.txt` | 868 B | 31 | 400–700 nm (10 nm) | `d29a5b62b7015c2f246236d8e2a495ff3c4f1a51512bd60ff8f5cbade9a38bf2` | 20 điện thoại chính |
| `iPhone_12_Pro_MAX.txt` | 868 B | 31 | 400–700 nm (10 nm) | `9bf20d601f38cebb55048c4a0d5135071b5d1651b732f5c03bb68beb98ebc30a` | 20 điện thoại chính |
| `P10_lite.txt` | 868 B | 31 | 400–700 nm (10 nm) | `dd824e2a26a7a6d2d1111172068c99ebac1dcedfaf1f474ccfa60f38bbc89915` | 20 điện thoại chính |
| `nova_lite_2.txt` | 868 B | 31 | 400–700 nm (10 nm) | `4a3fb2c3d3cd21d56e3781c165e67e1dff62cc6540f8d727a82378e70bd122f4` | 20 điện thoại chính |
| `Galaxy_S7_edge.txt` | 868 B | 31 | 400–700 nm (10 nm) | `e3be6172379f4ad2ceea93bd6f3ef0b5cbb968e5780f6e54570d62b47dec6f55` | 20 điện thoại chính |
| `Galaxy_S9.txt` | 868 B | 31 | 400–700 nm (10 nm) | `94451ead40f777cc2f1c5464c4e97796840831b98b5bb64c654f69a87aa3fd94` | 20 điện thoại chính |
| `Galaxy_Note10.txt` | 961 B | 31 | 400–700 nm (10 nm) | `14636960a951bfe34b32e53653e8abdd0325000ede5d8fb49bbb5ca6573269f4` | 20 điện thoại chính |
| `Galaxy_S20.txt` | 868 B | 31 | 400–700 nm (10 nm) | `93413d9522abd976f61a47f76b3a2ff84c70133bd96fe933df43b0b76e921402` | 20 điện thoại chính |
| `AQUOS_sense3_lite.txt` | 868 B | 31 | 400–700 nm (10 nm) | `3081383b012faf263bf17b2b4f4175b414b36b75374f4b9e3e9ff0c911714751` | 20 điện thoại chính |
| `AQUOS_R5G.txt` | 868 B | 31 | 400–700 nm (10 nm) | `8aa9b80be56918af91ef697b9f9f210be6b0d824058816fb23f399a489bff10c` | 20 điện thoại chính |
| `Mi_Mix_2s.txt` | 868 B | 31 | 400–700 nm (10 nm) | `19197915fd248e231a02ffa94180ac84fca8e6c4099b3d4159bb67c1a7647246` | 20 điện thoại chính |
| `Redmi_Note_9S.txt` | 868 B | 31 | 400–700 nm (10 nm) | `bbd1b57d07313798a89d9211f2681f2f2add2725b7fb2ff4110889036f0bd4df` | 20 điện thoại chính |
| `Xperia_1_II.txt` | 868 B | 31 | 400–700 nm (10 nm) | `3b5d3c6a82d908b9433c5fb6c0759b2c8f2ec02cad8fd32321c841bf9017e9aa` | 20 điện thoại chính |
| `Xperia_5_II.txt` | 868 B | 31 | 400–700 nm (10 nm) | `e64f7aa93f2640e78cfd449e2cda82d8776deba9f5cd586cf2f9e45966e15d2f` | 20 điện thoại chính |
| `arrows_NX9.txt` | 868 B | 31 | 400–700 nm (10 nm) | `262ce599e3efa03154d86a63a58e326ad058e61900a8a5a4b31e6a2cc9ccfe4a` | 20 điện thoại chính |
| `Pixcel_4.txt` | 868 B | 31 | 400–700 nm (10 nm) | `3bb81827498dd0298ad9dd11e0debc6f2183f321eb5fe02c5f9b0b9901587669` | 20 điện thoại chính |
| `iPhone_17.txt` | 1,542 B | 61 | 400–700 nm (5 nm) | `1def4cade2394ac3af29dc82e930239fa783c5a6a5160a3d61e4a0dc73c9c353` | Bổ sung sau bài báo (báo cáo riêng / sensitivity) |
| `Average.txt` | 868 B | 31 | 400–700 nm (10 nm) | `8337ddea6d515f1592fc5bf0b495d2b90154fdeeaa3269de1a80d8d9386ff1ed` | Không dùng làm mẫu camera riêng lẻ |

---

## 3. Kiểm toán chi tiết ISSA (CHƯA THỂ CHẠY DO CHẶN TẢI FIGSHARE 403)

Theo Luật cứng 1 & 2, **không điền số từ bài báo như thể đã đo từ tệp gốc**. Các hạng mục sau giữ trạng thái `PENDING / BLOCKED` cho đến khi có tệp ISSA gốc trong `data/private/spectral/issa/`:

- **Số record, số người, phân bố theo vùng cơ thể, nhóm dân tộc, thiết bị và chế độ đo (SCI/SCE, hình học đo):** `UNKNOWN` (chờ tệp ISSA).
- **3 dòng thô đầu tiên:** `UNKNOWN` (chờ tệp ISSA).
- **Kiểm tra trùng `Subject ID` giữa các nguồn dữ liệu con trong ISSA (khóa người = `(nguồn, subject ID)`):** `UNKNOWN` (chờ tệp ISSA).
- **Giá trị thiếu, âm, hoặc ngoài khoảng hợp lý `[0, 1]` (hoặc `[0, 100]%`):** `UNKNOWN` (chờ tệp ISSA).
- **Tính lại CIELAB từ phổ (theo đúng illuminant D65 và observer CIE 1931 2° ghi trong bài báo/coding scheme) so với cột Lab có sẵn (`median`, `p95`, `max ΔE00`, cổng chặn `median ≤ 0.5`):** `UNKNOWN` (chờ tệp ISSA).
- **Khoảng bước sóng chung thực tế sau khi giao với ISSA:** Dự kiến giao giữa CIE (`380–780 nm`), Jiang 2013 (`400–720 nm @ 10 nm`), OHLAB 20 điện thoại (`400–700 nm @ 10 nm`) và ISSA (bài báo ghi phổ biến `360–780 nm`, cần xác minh bước sóng của từng nguồn con trong tệp gốc) sẽ là **`400–700 nm` bước `10 nm`** (không ngoại suy). Sai số Lab do cắt khoảng `360–780 nm → 400–700 nm` sẽ được đo trực tiếp trên dữ liệu ISSA ngay khi mở khóa tệp.
