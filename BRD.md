# Business Requirements Document (BRD)
## Ứng dụng Xem Phim từ Link Facebook — FB Cinema Sync

| Thông tin | Chi tiết |
| :--- | :--- |
| **Tên dự án (tạm gọi)** | FB Cinema Sync |
| **Phiên bản tài liệu** | v1.1 (Chốt — Sẵn sàng thiết kế & phát triển) |
| **Ngày tạo** | 2026-12-09 |
| **Kiến trúc** | Hybrid: Frontend PWA (GitHub Pages) + Backend API (Google Apps Script) + Database (Google Sheets) |
| **Tích hợp Player** | Facebook JS SDK (sử dụng Facebook App ID) + Smart Watch Timer Fallback |
| **Đối tượng sử dụng** | Cá nhân (Single User — đồng bộ xuyên suốt Mobile & PC) |

---

## 1. Bối cảnh & Mục tiêu (Problem Statement & Objectives)

### 1.1. Vấn đề hiện tại
- Người dùng thường xuyên xem phim (phim lẻ và phim bộ nhiều tập) qua các link video công khai trên Facebook (Fanpage, Facebook Watch, Reels).
- **Nhược điểm 1:** Facebook không lưu chính xác mốc thời gian đang xem khi thoát ra hoặc tải lại trang.
- **Nhược điểm 2:** Không thể chuyển đổi liền mạch giữa **Mobile** và **PC** để xem tiếp đúng tập, đúng mốc thời gian.
- **Nhược điểm 3:** Khó quản lý danh sách phim bộ nhiều tập (dễ quên đang xem tới tập nào, mất link tập tiếp theo).

### 1.2. Mục tiêu sản phẩm
Xây dựng một ứng dụng web cá nhân tối ưu trải nghiệm xem phim (Cinema UX), **miễn phí 100% chi phí vận hành**, cho phép:
1. Lưu trữ và tổ chức tập trung cả **phim lẻ** và **phim bộ nhiều tập** từ link Facebook công khai.
2. **Tự động lưu & đồng bộ tiến độ xem** (tập đang xem + mốc thời gian) giữa Mobile và PC theo thời gian thực qua Google Sheets.
3. Trải nghiệm như ứng dụng gốc trên điện thoại (PWA — cài ra màn hình chính, giao diện tối toàn màn hình, không vướng banner Google).

---

## 2. Kiến trúc hệ thống (High-Level Architecture)

```mermaid
flowchart LR
    subgraph Client ["Frontend PWA (GitHub Pages / Cloudflare Pages)"]
        UI["Cinema UI (Dark Mode / Mobile & PC)"]
        Player["Hybrid Player (FB JS SDK + Smart Timer Fallback)"]
        Cache["LocalStorage Cache (Load tức thì)"]
    end

    subgraph GAS ["Backend API (Google Apps Script)"]
        API["doGet / doPost JSON API"]
        Auth["PIN Verification (ScriptProperties)"]
        Resolver["FB Smart Link Resolver (UrlFetchApp)"]
    end

    subgraph DB ["Database (Google Sheets)"]
        S1["Sheet: Movies"]
        S2["Sheet: Episodes"]
        S3["Sheet: Bookmarks"]
    end

    UI <--> Cache
    UI <--> Player
    UI <-->|"HTTPS JSON (text/plain tránh CORS preflight)"| API
    API --> Auth
    API --> Resolver
    API <--> S1
    API <--> S2
    API <--> S3
```

### Lưu ý kỹ thuật trọng yếu
- **Xử lý CORS với Google Apps Script:** Mọi request `POST` từ Frontend gửi sang GAS Web App phải dùng `Content-Type: text/plain;charset=utf-8` (body là chuỗi JSON) để trình duyệt gửi dưới dạng Simple Request, tránh lỗi CORS Preflight (`OPTIONS`) vốn không được GAS hỗ trợ.
- **Cơ chế theo dõi tiến độ 2 lớp (Dual-Mode Progress Tracking):**
  - *Lớp 1 (Tự động — Primary):* Sử dụng **Facebook Embedded Video Player + FB JS SDK** (`xfbml.ready`, `getCurrentPosition()`, `seek()`) để tự động đọc thời gian mỗi 15 giây và tự động tua tới đúng giây khi mở lại.
  - *Lớp 2 (Dự phòng — Smart Timer Fallback):* Khi trình duyệt chặn 3rd-party cookies (đặc biệt trên Safari iOS) hoặc video không trả về đối tượng SDK, hệ thống tự động kích hoạt **Smart Watch Timer** (bộ đếm giờ chạy song song khi xem) + **Thanh chốt mốc nhanh** (`-30s`, `+30s`, nhập `MM:SS`, nút *"Chốt mốc này"*).
  - *Lớp 3 (External Fallback):* Nếu video bị chủ bài đăng tắt nhúng hoặc chuyển sang riêng tư, hiển thị nút **Mở bằng ứng dụng Facebook** kèm giữ nguyên trình quản lý tiến độ thủ công.

---

## 3. Yêu cầu chức năng (Functional Requirements)

Phân loại theo chuẩn ưu tiên **MoSCoW** (`MUST`: Bắt buộc ở MVP, `SHOULD`: Nên có sớm, `COULD`: Mở rộng sau).

### 3.1. Quản lý Thư viện Phim & Tập phim (FR-01) — `[MUST]`
- **Thêm Phim mới:**
  - Thông tin: Tên phim, Loại (`Phim lẻ` / `Phim bộ`), Ảnh bìa (URL tùy chọn — nếu bỏ trống tự sinh thẻ bìa tối giản theo tên phim), Thể loại/Tags, Trạng thái (`Đang xem`, `Xem sau`, `Đã xong`, `Tạm dừng`), Yêu thích.
  - Nếu là **Phim lẻ**: Nhập trực tiếp 1 link Facebook (hệ thống tự tạo 1 bản ghi tập mặc định bên dưới).
  - Nếu là **Phim bộ**: Cho phép thêm từng tập hoặc **Thêm hàng loạt (Bulk Add)** bằng cách dán danh sách nhiều link (mỗi dòng 1 link → tự động đánh số `Tập 1`, `Tập 2`, ...).
- **Chỉnh sửa & Xóa:** Cập nhật thông tin phim/tập, sắp xếp lại thứ tự tập, xóa phim (xóa kèm các tập liên quan).

### 3.2. Chuẩn hóa Link Facebook thông minh (FR-02) — `[MUST]`
- Chấp nhận mọi định dạng link Facebook phổ biến:
  - `https://www.facebook.com/watch/?v=...`
  - `https://www.facebook.com/{page}/videos/{id}`
  - `https://www.facebook.com/reel/{id}`
  - `https://fb.watch/...`
  - `https://www.facebook.com/share/v/...`
  - `https://m.facebook.com/...`
- Backend GAS (`UrlFetchApp`) tự động giải mã (resolve redirect) các link rút gọn (`fb.watch`, `/share/v/`) về URL chuẩn để nhúng ổn định vào Player.

### 3.3. Trình phát & Đồng bộ tiến độ xuyên thiết bị (FR-03) — `[MUST]`
- **Tiếp tục xem (Continue Watching):**
  - Khu vực ưu tiên trên cùng của Trang chủ, sắp xếp theo thời gian xem gần nhất (`last_watched_at`).
  - Hiển thị rõ: Tên phim, Tập đang xem, Mốc thời gian đã xem (VD: `Tập 4 • 32:15`), thanh tiến độ % (nếu có tổng thời lượng).
  - Bấm 1 chạm để vào thẳng màn hình phát và khôi phục đúng tập + mốc thời gian.
- **Tự động lưu tiến độ (Auto-Sync):**
  - Tự động gửi mốc thời gian lên Google Sheets mỗi **15 giây** (chỉ gọi API khi thời gian thay đổi ≥ 10 giây để tối ưu quota).
  - Tự động lưu khi người dùng bấm Pause, chuyển tập, hoặc rời trang/chuyển tab (`visibilitychange` / `pagehide` qua `fetch(..., { keepalive: true })`).
- **Điều khiển tối ưu xem phim bộ:**
  - Nút **Tập trước / Tập tiếp theo** 1 chạm ngay dưới trình phát.
  - Nút **Đánh dấu đã xong tập này** (tự động gợi ý chuyển sang tập kế tiếp).
  - Bảng chọn nhanh danh sách tập (hiển thị trạng thái từng tập: Chưa xem / Đang xem dở / Đã xem).

### 3.4. Giao diện Rạp chiếu & PWA (FR-04) — `[MUST]`
- **Dark Mode Cinema UI:** Nền tối sâu, độ tương phản dễ nhìn ban đêm, không gây chói mắt.
- **Responsive Mobile-First:**
  - Trên **Mobile**: Bố cục dọc 1 cột, trình phát dính (sticky) ở trên cùng để vừa xem vừa cuộn chọn tập/ghi chú; hỗ trợ xoay ngang toàn màn hình; nút bấm đủ lớn cho thao tác 1 tay.
  - Trên **PC**: Bố cục 2 cột (Trình phát lớn bên trái ~70%, Danh sách tập & Ghi chú bên phải ~30%) + chế độ **Cinema Mode** phóng rộng trình phát 100%.
- **PWA Support:** Có `manifest.json` và icon ứng dụng để cài trực tiếp ra màn hình chính iOS/Android ("Add to Home Screen").

### 3.5. Tìm kiếm, Lọc & Phân loại (FR-05) — `[MUST]`
- Tìm kiếm nhanh theo tên phim (client-side tức thì từ dữ liệu đã cache).
- Lọc theo tab trạng thái: `Tất cả`, `Đang xem`, `Xem sau`, `Đã xong`, `Yêu thích`.
- Lọc theo Tag/Thể loại.

### 3.6. Bảo vệ bằng Mã PIN cá nhân (FR-06) — `[MUST]`
- Vì GAS Web App deploy ở chế độ công khai (`ANYONE`) để gọi API không bị vướng lỗi đăng nhập đa tài khoản Google, hệ thống hỗ trợ **Mã PIN cá nhân** (4–6 ký tự/số).
- Mã PIN được lưu bảo mật trong `PropertiesService` của GAS (không nằm trong mã nguồn).
- Người dùng chỉ cần nhập PIN **1 lần duy nhất** trên mỗi thiết bị (Mobile / PC) → lưu phiên vào `localStorage`, các lần mở sau vào thẳng app.

### 3.7. Ghi chú mốc thời gian — Bookmarks (FR-07) — `[SHOULD]`
- Trong khi xem, người dùng có thể bấm **Lưu mốc (Bookmark)** để ghi lại thời điểm hiện tại kèm ghi chú ngắn (VD: `45:20 - Đoạn plot twist`).
- Bấm vào bookmark để tua tới đúng mốc đó (qua SDK) hoặc hiển thị rõ thời gian để tua nhanh.

---

## 4. Thiết kế dữ liệu (Google Sheets Schema)

Sử dụng 1 file Google Sheets làm Database gồm 3 bảng (Sheets):

### Sheet 1: `Movies`
| Cột | Kiểu dữ liệu | Mô tả |
| :--- | :--- | :--- |
| `movie_id` | String (UUID) | Khóa chính |
| `title` | String | Tên phim |
| `type` | Enum | `single` (Phim lẻ) \| `series` (Phim bộ) |
| `poster_url` | String | Link ảnh bìa (tùy chọn) |
| `tags` | String | Danh sách tag cách nhau bởi dấu phẩy |
| `status` | Enum | `watching` \| `plan_to_watch` \| `completed` \| `paused` |
| `is_favorite` | Boolean | `TRUE` / `FALSE` |
| `current_episode_id` | String | ID của tập đang xem gần nhất |
| `last_watched_at` | ISO Datetime | Thời điểm xem gần nhất (dùng để sắp xếp Continue Watching) |
| `created_at` | ISO Datetime | Ngày thêm phim |
| `notes` | String | Ghi chú chung về bộ phim |

### Sheet 2: `Episodes`
| Cột | Kiểu dữ liệu | Mô tả |
| :--- | :--- | :--- |
| `episode_id` | String (UUID) | Khóa chính |
| `movie_id` | String | Khóa ngoại trỏ tới `Movies.movie_id` |
| `episode_number` | Number | Số thứ tự tập (`1`, `2`, `3`...) |
| `title` | String | Tên tập (mặc định: `Tập 1`, `Tập 2`...) |
| `raw_url` | String | Link gốc người dùng dán vào |
| `canonical_url` | String | Link Facebook đã chuẩn hóa để nhúng |
| `current_time_sec` | Number | Mốc thời gian đã xem (tính bằng giây) |
| `duration_sec` | Number | Tổng thời lượng video (giây, `0` nếu chưa biết) |
| `is_completed` | Boolean | Đã xem xong tập này chưa |
| `last_watched_at` | ISO Datetime | Thời điểm cập nhật tiến độ gần nhất |

### Sheet 3: `Bookmarks` *(Phase 2 / Should-have)*
| Cột | Kiểu dữ liệu | Mô tả |
| :--- | :--- | :--- |
| `bookmark_id` | String (UUID) | Khóa chính |
| `episode_id` | String | Khóa ngoại trỏ tới `Episodes.episode_id` |
| `time_sec` | Number | Mốc thời gian (giây) |
| `note` | String | Nội dung ghi chú |
| `created_at` | ISO Datetime | Thời điểm tạo |

---

## 5. Yêu cầu phi chức năng (Non-Functional Requirements)

| Tiêu chí | Yêu cầu cụ thể |
| :--- | :--- |
| **Tốc độ mở app** | Hiển thị danh sách phim trong `< 300ms` nhờ cơ chế **Cache-first (`localStorage`)**, sau đó tự động đồng bộ nền với GAS API trong `< 1.5s`. |
| **Đồng bộ không xung đột** | Khi mở cả Mobile và PC, hệ thống ưu tiên mốc thời gian có `last_watched_at` mới hơn và cung cấp nút **Làm mới (Sync)** thủ công 1 chạm. |
| **Tối ưu giới hạn GAS** | Không spam ghi Google Sheets liên tục; gom/giới hạn tần suất ghi (debounce/throttle mỗi 15 giây) và sử dụng `LockService` khi ghi để tránh lỗi ghi đè dữ liệu. |
| **Bảo mật** | Không hardcode PIN hoặc Spreadsheet ID nhạy cảm trong code public; lưu cấu hình nhạy cảm trong GAS `PropertiesService`. |
| **Chi phí vận hành** | **0 VNĐ/tháng** (Google Sheets + Google Apps Script Free Tier + GitHub Pages / Cloudflare Pages Free). |

---

## 6. Tiêu chí nghiệm thu chính (Acceptance Criteria — MVP)

- [ ] **AC-01 (Thêm & Chuẩn hóa link):** Dán link `fb.watch`, `facebook.com/share/v/...`, `facebook.com/watch/?v=...` hoặc `reel` → hệ thống chuẩn hóa được và phát video thành công trên trình phát.
- [ ] **AC-02 (Phim bộ):** Tạo được 1 bộ phim và thêm hàng loạt 5 tập trong 1 lần dán → danh sách tập hiển thị đúng thứ tự và chuyển tập mượt mà.
- [ ] **AC-03 (Đồng bộ Mobile ↔ PC):** Xem tập 2 trên PC đến phút `15:30` → đóng PC → mở ứng dụng trên Mobile → thấy ngay phim ở mục **Tiếp tục xem** tại `Tập 2 • 15:30` và tiếp tục xem được.
- [ ] **AC-04 (Fallback an toàn):** Khi FB JS SDK không khả dụng (ví dụ Safari iOS chặn cookie), Smart Watch Timer và nút chốt mốc nhanh vẫn hoạt động mượt mà, không bị đứng hay lỗi giao diện.
- [ ] **AC-05 (Bảo mật PIN):** Truy cập từ trình duyệt ẩn danh yêu cầu nhập PIN trước khi xem/sửa dữ liệu; nhập sai PIN bị từ chối từ Backend GAS.
- [ ] **AC-06 (PWA):** Có thể thêm ứng dụng ra màn hình chính điện thoại và mở toàn màn hình không có banner cảnh báo của Google.

---

## 7. Lộ trình triển khai dự kiến (Phased Delivery)

1. **Giai đoạn 1 — Thiết kế & Khởi tạo Backend (GAS + Google Sheets):**
   - Tạo cấu trúc Google Sheets tự động (script `initDatabase()`).
   - Xây dựng API CRUD (`Movies`, `Episodes`, `Bookmarks`), Smart Link Resolver, và xác thực PIN.
   - Deploy GAS Web App qua `clasp`.
2. **Giai đoạn 2 — Xây dựng Frontend PWA (Mobile & PC Cinema UI):**
   - Thiết kế giao diện tối (Dark Cinema), trang chủ Continue Watching, màn hình Player (FB JS SDK + Smart Timer Fallback), Modal thêm phim & Bulk Add.
   - Tích hợp Cache-first + Auto-sync với GAS API.
3. **Giai đoạn 3 — Triển khai & Kiểm thử thực tế (Deploy & QA):**
   - Deploy Frontend lên GitHub Pages / Cloudflare Pages.
   - Kiểm thử thực tế đồng bộ giữa Mobile và PC, kiểm thử các dạng link Facebook.
