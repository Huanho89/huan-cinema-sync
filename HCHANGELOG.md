# HCHANGELOG - Nhật ký dự án

Tất cả các thay đổi đáng chú ý của dự án **Ứng dụng Xem Phim từ Link Facebook (Google Apps Script)** sẽ được ghi nhận tại đây theo chuẩn [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/).

---

## [2.9.3] - 2026-12-17

### Fixed
- **Sửa triệt để lỗi `"Thời gian chờ khóa: một quá trình khác đã giữ khóa quá lâu"` khi thêm nhiều tập phim (v2.9.3):**
  - Đưa toàn bộ thao tác gọi mạng giải mã link Facebook (`resolveFacebookVideoUrl`) và lấy ảnh bìa (`fetchFacebookOgImage`) ra **ngoài** `ScriptLock` trong [Database.js](file:///d:/xem phim link FB/gas/Database.js) (`dbSaveMovie`, `dbAddEpisodes`, `dbUpdateEpisode`, `dbImportBatch`) — giảm thời gian giữ khóa ghi Google Sheets từ 15–30 giây xuống dưới 1 giây.
  - Nâng thời gian chờ `tryLock` từ `15s` lên `30s` kèm thông báo tiếng Việt thân thiện; deploy in-place bản **`@9`** lên Google Apps Script.
  - **Developer**: Tách hàm `preResolveLinksList()` chạy trước khi acquire `LockService.getScriptLock()`, tránh xung đột khóa giữa luồng tự động đồng bộ tiến độ (`syncProgress`) và luồng dán nhiều tập hàng loạt.
  - **PM**: Khắc phục lỗi chặn thao tác thêm nhiều tập khi đang xem phim trên máy khác hoặc khi mạng Facebook phản hồi chậm.
  - **Người dùng cuối**: Dán nhiều tập phim hàng loạt mượt mà, không còn bị báo lỗi chờ khóa kể cả khi thiết bị khác đang xem và tự động lưu mốc cùng lúc.

## [2.9.2] - 2026-12-15

### Changed
- **Gỡ thao tác vuốt dọc 2 bên chỉnh độ sáng & âm lượng (v2.9.2):**
  - Bỏ vùng vuốt dọc 2 cạnh (`#gestureLeft`, `#gestureRight`), lớp phủ làm tối `#brightnessOverlay` và HUD độ sáng/âm lượng khỏi [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css) và [app.js](file:///d:/xem phim link FB/docs/js/app.js).
  - Mở rộng vùng chạm `#gestureCenter` ra toàn bề ngang (`left: 0; right: 0; touch-action: pan-y`) để vuốt dọc cuộn trang trên điện thoại tự nhiên hơn, đồng thời vẫn giữ nguyên **đè giữ `2.0x`**, **chạm đúp trái/phải `±10s`** và **vuốt ngang tua nhanh**; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.9.2`.
  - **Developer**: Xóa `bindVerticalSwipe` và chuyển `touch-action` sang `pan-y` để không cản cuộn dọc trên mobile/Fold.
  - **PM**: Loại bỏ thao tác gây nhầm lẫn ít sử dụng, tăng độ mượt khi cuộn trang trên điện thoại.
  - **Người dùng cuối**: Không còn bị vô tình làm tối màn hình hay đổi âm lượng khi vuốt 2 cạnh video, vẫn giữ nguyên đè giữ `2.0x` và chạm đúp tua `±10s`.

## [2.9.1] - 2026-12-15

### Changed
- **Tinh gọn thanh điều khiển xem phim (v2.9.1):**
  - Gỡ bỏ 2 nút ít dùng **`▶ Đếm giờ`** (`#btnTimerToggle`) và **`☁ Đẩy máy khác`** (`#btnSyncNow`) khỏi thanh điều khiển trong [index.html](file:///d:/xem phim link FB/docs/index.html) giúp giao diện gọn gàng hơn (tiến độ vẫn tự đồng bộ khi Pause/15s và phím `Space` vẫn Play/Pause bình thường trong [app.js](file:///d:/xem phim link FB/docs/js/app.js)); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.9.1`.
  - **Developer**: Bảo vệ null-check cho các callback cũ để không phát sinh lỗi JS khi gỡ phần tử DOM.
  - **PM**: Giảm nhiễu UI theo đúng thói quen sử dụng thực tế của người dùng.
  - **Người dùng cuối**: Thanh điều khiển xem phim thoáng và gọn hơn, chỉ giữ lại các nút thực sự hay dùng.

## [2.9.0] - 2026-12-15

### Added
- **Bổ sung trường dữ liệu `Phần` (`P1, P2, P3...`) cho tập phim (v2.9):**
  - **Cơ sở dữ liệu Google Sheets (`gas/Database.js`):** Thêm cột `part` vào bảng `Episodes` với cơ chế tự động migrate schema không mất dữ liệu cũ; hỗ trợ đọc/ghi `part` đầy đủ khi tạo phim mới, thêm tập hàng loạt, sửa tập và nhập Excel/CSV.
  - **Giao diện Thêm phim mới & Thêm tập hàng loạt ([index.html](file:///d:/xem phim link FB/docs/index.html), [app.js](file:///d:/xem phim link FB/docs/js/app.js)):** Bổ sung ô **`Phần`** (`VD: P1, P2...`) ngay cạnh ô `Tập`. Khi nhập `Tập` + `Phần` (VD: `Tập: 2`, `Phần: P1`) và dán nhiều link (mỗi dòng 1 phần), hệ thống tự động giữ nguyên `Tập 2` và tự tăng **`P1`, `P2`, `P3...`**; hỗ trợ cả cú pháp nâng cao `Tập 2 | P1 | Link`.
  - **Chỉnh sửa tập phim & Nhập Excel/CSV:** Thêm ô `Phần` trong modal Sửa tập phim; hỗ trợ cột tùy chọn `Phần` khi nhập từ Excel/CSV (kèm cập nhật file mẫu `.xlsx` và bảng xem trước 4 cột).
  - **Sắp xếp & hiển thị thông minh ([app.js](file:///d:/xem phim link FB/docs/js/app.js), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css)):** Tự sắp xếp chuẩn theo thứ tự `(Số tập → Số phần)` (`Tập 1` → `Tập 2 • P1` → `Tập 2 • P2` → `Tập 3`), gắn nhãn pill **`P1`** màu hổ phách nổi bật trên danh sách tập và hiển thị đồng nhất trên Hero, Đang xem, Tiêu đề xem phim, QR Handoff và Cửa sổ Ẩn mình; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.9`.
  - **Developer**: Tách các hàm chuẩn hóa `normalizePartLabel()`, `extractSmartPartNumber()` và `formatEpisodeDisplayTitle()`, đồng bộ Backend GAS (in-place deployment `@8`) và Frontend PWA.
  - **PM**: Đáp ứng nhu cầu thực tế các tập phim dài trên Facebook thường bị cắt thành nhiều phần `P1, P2, P3`, giữ mạch xem & Auto-Next liền mạch giữa các phần.
  - **Người dùng cuối**: Khi thêm phim/tập chia nhiều phần, chỉ cần điền `Phần: P1` rồi dán các link — tự động gán `P1, P2, P3`, tự sắp xếp đúng thứ tự và tự chuyển sang phần tiếp theo khi xem hết.

## [2.8.0] - 2026-12-12

### Added
- **Gói nâng cấp toàn diện `🥷 Cửa sổ Ẩn mình Pro` (v2.8 — Gồm 4 tính năng 2, 4, 5, 6):**
  - **#2 — Ẩn hoàn toàn thanh điều khiển video gốc (Zero-Chrome Stealth):** Tự động ẩn thanh Play/Pause/Seek nền đen của Chrome trong Cửa sổ Ẩn mình ([player.js](file:///d:/xem phim link FB/docs/js/player.js)), thay bằng điều khiển tàng hình: **Click chuột trái** = Pause & hiện ngụy trang ngay; **Cuộn con lăn chuột** = chỉnh âm lượng (`±6%`); **`Shift + Cuộn chuột`** = chỉnh độ mờ `%` mượt mà; **Đường kẻ xanh Excel siêu mảnh `2px`** dưới đáy bấm để tua nhanh; phím tắt `Space`/`K`, `←`/`→` (`±10s`), `↑`/`↓` (Vol), `[`/`]` (Tốc độ), `M` (Mute), `P`/`N` (Tập trước/sau); mọi phản hồi hiện kín đáo tại chữ `Ready` góc dưới.
  - **#4 — Tự động ngụy trang khi chuyển app khác (`Auto-Boss on Blur / Alt+Tab`):** Thêm tab **`Log`** trên thanh Excel đáy cửa sổ (tự nhớ vào `localStorage`) xoay vòng 3 chế độ: **`Che + Dừng`** (mặc định an toàn nhất), **`Chỉ che hình (giữ tiếng tai nghe)`**, và **`Tắt`** ([player.js](file:///d:/xem phim link FB/docs/js/player.js), [pip.html](file:///d:/xem phim link FB/docs/pip.html)).
  - **#5 — Chuyển tập liền mạch & Auto-Next ngay trong Cửa sổ Ẩn mình:** Thêm mũi tên cuộn sheet **`◀ ▶`** ở góc trái thanh đáy (và phím `P`/`N`) để chuyển tập trước/sau trực tiếp không cần về tab chính, đồng thời tự động nạp và phát tập tiếp theo khi xem hết tập ([app.js](file:///d:/xem phim link FB/docs/js/app.js), [player.js](file:///d:/xem phim link FB/docs/js/player.js), [pip.html](file:///d:/xem phim link FB/docs/pip.html)).
  - **#6 — Ngụy trang đa ứng dụng văn phòng (7 mẫu ngẫu nhiên + đổi cả Favicon Taskbar):** Nâng cấp [boss-disguise.js](file:///d:/xem phim link FB/docs/js/boss-disguise.js) từ 4 mẫu Excel lên **7 mẫu ngẫu nhiên** (4 mẫu Excel + **Tờ trình/Báo cáo Microsoft Word** + **Email công việc Outlook** + **Biên bản họp/Checklist Notes**), tự động đổi luôn **biểu tượng Favicon (`X` xanh lá, `W` xanh đậm, `O` xanh dương, `N` xám)** và tiêu đề cửa sổ theo đúng ứng dụng đang ngụy trang; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.8`.
  - **Developer**: Tách `bindStealthVideo()` + `this.stealthHooks` giúp thay thế phần tử `<video>` khi chuyển tập/Auto-Next vẫn giữ nguyên chế độ Zero-Chrome và không rò rỉ event listener khi trả về tab chính.
  - **PM**: Đạt trải nghiệm xem ẩn mình văn phòng trọn vẹn nhất — không lộ UI trình phát video, tự che khi `Alt+Tab`, xem liên tục cả bộ không phải quay về tab chính và ngụy trang đa dạng 4 loại phần mềm văn phòng.
  - **Người dùng cuối**: Rê chuột vào cửa sổ không còn hiện thanh đen Chrome; chuyển sang app khác (`Alt+Tab`) tự biến thành Excel/Word/Outlook/Notes; hết tập tự chạy tiếp hoặc bấm `◀ ▶` chuyển tập ngay tại chỗ.

## [2.7.1] - 2026-12-12

### Added
- **Tự động hiện bảng Excel giả mỗi khi Pause trong `🥷 Cửa sổ Ẩn mình` (v2.7.1):**
  - Bất kỳ khi nào tạm dừng video (bấm nút Pause, phím `Space`, chạm tai nghe Bluetooth, hoặc hết tập) trong chế độ `Cửa sổ Ẩn mình`, giao diện sẽ lập tức bật ngay 1 trong 4 mẫu bảng tính Excel ngẫu nhiên y hệt khi bấm `Esc` ([player.js](file:///d:/xem phim link FB/docs/js/player.js), [pip.html](file:///d:/xem phim link FB/docs/pip.html)).
  - Khi bấm chuột vào bảng Excel (hoặc bấm lại `Esc` / `Space`), lớp Excel biến mất và video tự động phát tiếp mượt mà (có bộ lọc chống nháy khi đang kéo thanh tua `seeking`).
- **Tự động ghi nhớ toàn bộ cấu hình Ẩn mình (`localStorage`):**
  - Tự lưu và khôi phục nguyên vẹn các cài đặt cá nhân qua khóa `hcs_stealth_prefs_v1`: mức độ mờ (`100% / 72% / 42% / 22%`), bật/tắt **Đen trắng** (`Data_Q4`), bật/tắt **Tự mờ khi rời chuột** (`Chi tiết`), và cả **kích thước + vị trí cửa sổ mini** lần cuối bạn kéo ([player.js](file:///d:/xem phim link FB/docs/js/player.js), [pip.html](file:///d:/xem phim link FB/docs/pip.html)); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.7.1`.
  - **Developer**: Dùng chung `hcs_stealth_prefs_v1` cho cả luồng HTML5 Native lẫn Facebook Embed; gỡ sạch listener `pause` khi đóng popup để không rò rỉ sang tab chính.
  - **PM**: Giảm thao tác lặp lại mỗi lần mở cửa sổ ẩn mình và tăng tốc độ che giấu khi tạm dừng đột xuất (kể cả bằng tai nghe không dây).
  - **Người dùng cuối**: Chỉ cần chỉnh `%`, đen trắng, tự mờ và kéo cửa sổ về góc ưng ý 1 lần duy nhất; cứ bấm Pause là màn hình tự biến thành bảng Excel ngay lập tức.

## [2.7.0] - 2026-12-12

### Changed
- **Nâng cấp `🥷 Cửa sổ Ẩn mình` sang Cửa sổ Chrome Mini KHÔNG ghim trên cùng (v2.7):**
  - **Không bị nổi đè lên các ứng dụng khác:** Chuyển `🥷 Cửa sổ Ẩn mình` từ Document PiP (luôn Always-On-Top) sang cửa sổ Chrome Popup thông thường (`window.open(..., 'popup=yes')`) trong [player.js](file:///d:/xem phim link FB/docs/js/player.js) — khi click sang Excel, Word, Zalo, Teams sẽ bị đè lên tự nhiên như 1 cửa sổ Windows bình thường!
  - **Đổi luôn tiêu đề cửa sổ & Favicon thành Microsoft Excel:** Cửa sổ mini hiện tên file `BaoCao_Q4_2026.xlsx - Excel` cùng biểu tượng chữ **`X` xanh lá Excel** trên cả thanh tiêu đề lẫn Taskbar Windows ([player.js](file:///d:/xem phim link FB/docs/js/player.js), [pip.html](file:///d:/xem phim link FB/docs/pip.html)).
  - **Vẫn giữ song song 2 nút rõ ràng** trong [index.html](file:///d:/xem phim link FB/docs/index.html) & [app.js](file:///d:/xem phim link FB/docs/js/app.js): **`🖼 PiP nổi`** (luôn nằm trên cùng) và **`🥷 Cửa sổ Ẩn mình`** (bị app khác đè lên tự nhiên + full Excel Sheet Tabs & Boss Key `Esc`); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.7`.
  - **Developer**: Hỗ trợ liền mạch cả HTML5 Native `<video>` (di chuyển trực tiếp không reload) lẫn Facebook Embed (`pip.html` standalone), tự khôi phục về tab chính trên `pagehide`/`beforeunload`.
  - **PM**: Giải quyết cùng lúc 2 nhu cầu của người dùng: không nổi đè app khác và đổi được tiêu đề/icon cửa sổ giống hệt file Excel.
  - **Người dùng cuối**: Mở `🥷 Cửa sổ Ẩn mình` góc màn hình, bấm sang Excel/Zalo là che khuất ngay tự nhiên, và trên thanh Taskbar/Tiêu đề hiển thị đúng icon `X` xanh lá + tên file `.xlsx`.

## [2.6.1] - 2026-12-12

### Changed
- **Nâng cấp toàn bộ khung viền & thanh nút cửa sổ PiP giống 100% Microsoft Excel (v2.6.1):**
  - **Thanh tiêu đề Excel xanh lá (`#107c41`) + Thanh công thức (`fx =SUM(...)`) + Lưới ô trống phủ kín đáy** trong [boss-disguise.js](file:///d:/xem phim link FB/docs/js/boss-disguise.js) (không còn khoảng trắng trống dưới bảng).
  - **Biến thanh nút đáy PiP thành thanh Sheet Tab & Status Bar chuẩn Excel** (`+ | Tổng hợp | Chi tiết | Data_Q4 .... Ready 72% ⊞`) trong [player.js](file:///d:/xem phim link FB/docs/js/player.js) & [pip.html](file:///d:/xem phim link FB/docs/pip.html), loại bỏ hoàn toàn emoji màu cam dễ gây chú ý; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.6.1`.
  - **Developer**: Ánh xạ kín 5 chức năng Stealth vào các tab Excel quen thuộc (có tooltip hướng dẫn khi rê chuột).
  - **PM**: Hoàn thiện mức độ chân thực của chế độ Boss Key văn phòng từ trên xuống dưới.
  - **Người dùng cuối**: Toàn bộ cửa sổ PiP khi bấm `Esc` trông giống hệt file Excel thật kể cả thanh trên cùng và thanh tab sheet bên dưới.

## [2.6.0] - 2026-12-12

### Added
- Nâng cấp **Boss Key ngụy trang bảng tính Excel ngẫu nhiên 4 phong cách (v2.6)**:
  - Tạo module [boss-disguise.js](file:///d:/xem phim link FB/docs/js/boss-disguise.js) sinh ngẫu nhiên 4 mẫu bảng tính Excel thực tế (không lặp 2 lần liên tiếp, dữ liệu mô phỏng an toàn không chứa email/dữ liệu nội bộ thật lên repo public):
    1. **Bảng theo dõi Lịch & Sự kiện** (EventID, Unit, Title, StartTime, Status).
    2. **Bảng theo dõi ĐVKD có mũi tên Filter Excel (`▼`)**, dòng cảnh báo chữ đỏ & dòng highlight vàng ngẫu nhiên.
    3. **Bảng tổng hợp Lũy kế & Liên kết Bank theo ngày** (header cam kem, cột lũy kế xanh lá nhạt, số liệu cộng dồn tự sinh ngẫu nhiên mỗi lần bấm + dòng highlight vàng).
    4. **Ma trận so sánh Chính sách Ngân hàng** (header đỏ thẫm, phân nhóm Big4/TMCP, thứ tự trộn ngẫu nhiên mỗi lần bấm).
  - Tích hợp đồng nhất vào cả **Document PiP (`Esc` / `📊 Ẩn`)** ([player.js](file:///d:/xem phim link FB/docs/js/player.js), [pip.html](file:///d:/xem phim link FB/docs/pip.html)) lẫn **Tab chính (`X`)** ([index.html](file:///d:/xem phim link FB/docs/index.html), [app.js](file:///d:/xem phim link FB/docs/js/app.js)); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.6`.
  - **Developer**: Sinh giao diện bảng tính động hoàn toàn bằng JS/CSS cục bộ không tải ảnh nặng, đổi tiêu đề cửa sổ theo từng loại bảng tính.
  - **PM**: Đáp ứng yêu cầu ngụy trang đa dạng, chân thực và không lặp lại mỗi lần kích hoạt Boss Key.
  - **Người dùng cuối**: Mỗi lần bấm `Esc` (trong PiP) hoặc `X` (trên tab chính) sẽ hiện ra 1 bảng tính Excel hoàn toàn mới với số liệu, ngày tháng và dòng tô màu ngẫu nhiên.

## [2.5.5] - 2026-12-12

### Fixed
- **Sửa triệt để màn hình đen trong cửa sổ `🥷 PiP Ẩn mình` (v2.5.5):**
  - **Developer**: Bắt trúng lỗi CSS tiêm vào cửa sổ Document PiP thiếu `opacity: 0` trên `.brightness-overlay` (`background: #000; z-index: 6`) khiến lớp phủ làm tối OLED che kín 100% khung `<video>` đang phát phía sau — đã ẩn hẳn `.brightness-overlay` bên trong PiP ở [player.js](file:///d:/xem phim link FB/docs/js/player.js) và nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.5.5`.
  - **PM**: Khắc phục hoàn toàn lỗi hiển thị trong Chrome Document PiP cho luồng HTML5 Native.
  - **Người dùng cuối**: Video trong cửa sổ `🥷 PiP Ẩn mình` hiển thị sáng rõ, phát liền mạch ngay lập tức kèm đầy đủ `📊 Ẩn (Esc)`, `👻 Độ mờ`, `👁 Tự mờ`, `◐ B&W`.

## [2.5.4] - 2026-12-12

### Fixed
- **Sửa dứt điểm lỗi khung HTML5 Native `<video>` bị sập chiều cao (`0px`) & tự dừng khi chuyển vào cửa sổ `🥷 PiP Ẩn mình` (v2.5.4):**
  - **Developer**: Bổ sung CSS `.fb-player-host { width: 100%; height: 100%; display: block; }` và ẩn các lớp `.gesture-zone` bên trong cửa sổ Document PiP, đồng thời tự động gọi `nativeVideo.play()` lại sau khi gắn vào `pipWin.document.body` (và sau khi trả về tab chính trên `pagehide`) trong [player.js](file:///d:/xem phim link FB/docs/js/player.js); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.5.4`.
  - **PM**: Khắc phục chính xác nguyên nhân màn hình đen khi video đang ở chế độ `⚡ HTML5 Native` (không phải FB Embed).
  - **Người dùng cuối**: Video HTML5 Native chạy liền mạch, hiển thị rõ hình ngay khi mở `🥷 PiP Ẩn mình` mà không bị dừng hay mất hình.

## [2.5.3] - 2026-12-12

### Fixed
- **Gia cố độ tin cậy tải `pip.html` & tự fallback iframe khi FB SDK không gắn khung (v2.5.3):**
  - **Developer**: Sửa đường dẫn tuyệt đối tới `pip.html` trong [player.js](file:///d:/xem phim link FB/docs/js/player.js) (tránh lỗi 404 khi URL không có dấu `/` ở cuối), bổ sung kiểm tra chiều cao iframe sau 3.8 giây để tự động chuyển sang `renderIframeFallback()` trong [pip.html](file:///d:/xem phim link FB/docs/pip.html); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.5.3`.
  - **PM**: Đảm bảo bản triển khai `v2.5.3` được xác nhận hoàn tất trên GitHub Pages trước khi kiểm thử.
  - **Người dùng cuối**: Khắc phục lỗi 404 tiềm ẩn và đảm bảo video hiển thị ổn định trong cửa sổ PiP Ẩn mình.

## [2.5.2] - 2026-12-12

### Fixed
- **Giải quyết triệt để lỗi màn hình đen trong Chrome Document PiP cho video Facebook bằng trang cùng nguồn [pip.html](file:///d:/xem phim link FB/docs/pip.html) (v2.5.2):**
  - **Developer**: Tạo trang HTTPS cùng nguồn [docs/pip.html](file:///d:/xem phim link FB/docs/pip.html) (tải Facebook JS SDK trên đúng origin `https://huanho89.github.io`, tự động tua tới đúng mốc `?t=...`, đồng bộ ngược tiến độ về tab chính qua `postMessage`, tích hợp trọn bộ thanh Stealth `📊 Ẩn`, `👻 Độ mờ`, `👁 Tự mờ`, `◐ B&W` và nút dự phòng **`❐ Cửa sổ rời`** mở Chrome Mini Popup); cập nhật [player.js](file:///d:/xem phim link FB/docs/js/player.js) & [sw.js](file:///d:/xem phim link FB/docs/sw.js) (`v2.5.2`).
  - **PM**: Khắc phục hạn chế `about:blank` origin của Chrome Document PiP khi nhúng Facebook Video Player và bổ sung phương án dự phòng 100% chắc ăn (`❐ Cửa sổ rời`).
  - **Người dùng cuối**: Video Facebook hiển thị sắc nét và tự tua đúng mốc ngay trong cửa sổ PiP Ẩn mình, đồng thời vẫn đồng bộ tiến độ về Google Sheets; nếu cần có nút **`❐ Cửa sổ rời`** mở cửa sổ mini Chrome chuẩn HTTPS 1 chạm.

## [2.5.1] - 2026-12-12

### Fixed
- **Sửa lỗi cửa sổ Chrome Document PiP bị màn hình đen khi phát video Facebook Embed (v2.5.1):**
  - **Developer**: Không di chuyển iframe XFBML (vốn phụ thuộc handshake `origin` nên chết đen khi sang `about:blank` của Document PiP) mà khởi tạo trực tiếp iframe `plugins/video.php?href=...&autoplay=true` độc lập bên trong cửa sổ PiP (trong khi HTML5 `<video>` vẫn chuyển trực tiếp không reload) trong [player.js](file:///d:/xem phim link FB/docs/js/player.js), đồng thời khi bấm Boss Key `Esc` sẽ ngắt hẳn nguồn iframe (`about:blank`) để **tắt âm thanh tức thì 100%**; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.5.1`.
  - **PM**: Khắc phục lỗi không phát hình trong cửa sổ nổi Chrome PiP & đảm bảo Boss Key im lặng tuyệt đối.
  - **Người dùng cuối**: Cửa sổ PiP & PiP Ẩn mình hiển thị và phát video Facebook mượt mà ngay lập tức, bấm `Esc` vừa che màn hình vừa tắt tiếng tức thì.

## [2.5.0] - 2026-12-12

### Added
- Ra mắt **Chế độ PiP Ẩn Mình & Boss Key văn phòng (v2.5)** cho trình duyệt Chrome/Edge PC:
  - **Nút `🥷 PiP Ẩn mình`:** Mở cửa sổ nổi Chrome Document PiP siêu gọn (`360 × 236`) với tiêu đề trung tính `Q4_Notes_Workspace`, tự bật sẵn **Auto-Fade khi rời chuột** (rê chuột ra ngoài video tự hạ độ mờ xuống 22% + đen trắng nhẹ, rê vào sáng rõ lại) và chế độ **Đen trắng (B&W)** ít gây chú ý từ xa.
  - **Thanh công cụ Stealth siêu mảnh trong cửa sổ PiP** (tự mờ đi, rê chuột vào mới rõ):
    - **`📊 Ẩn (Esc)` — Boss Key trong PiP:** Bấm `Esc` / `X` hoặc nút `📊` → 0.01 giây che phủ khung video thành bảng tính **`Q4_KPI_Monitor.xlsx`** + **tự động Pause & chốt mốc lên Google Sheets**; bấm lại để xem tiếp.
    - **`👻 Độ mờ` (`100% → 65% → 35% → 18%`)**, **`👁 Tự mờ`**, **`◐ B&W`** (Đen trắng).
  - **Global Boss Key trên tab chính (Phím `X`):** Bấm `X` bất cứ lúc nào trên tab chính → lập tức chuyển toàn màn hình thành bảng tính **`Q4_Operation_Checklist_2026.xlsx`** + đổi tiêu đề tab Chrome + tự động Pause & lưu mốc; bấm `X` lần nữa (hoặc chấm nhỏ góc dưới phải) để quay lại.
  - **Developer**: Cập nhật [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), [player.js](file:///d:/xem phim link FB/docs/js/player.js), [app.js](file:///d:/xem phim link FB/docs/js/app.js), và nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.5`.
  - **PM**: Đáp ứng nhu cầu xem PiP kín đáo, linh hoạt trong môi trường làm việc văn phòng.
  - **Người dùng cuối**: Mở PiP góc màn hình cực kín đáo với độ mờ, đen trắng, tự mờ khi rời chuột và phím tắt `Esc` / `X` ngụy trang thành bảng tính Excel ngay lập tức.

## [2.4.0] - 2026-12-12

### Added
- Nâng cấp **Picture-in-Picture (PiP) toàn diện cho trình duyệt Chrome (v2.4)**:
  - **Dual PiP Architecture:** Tự động dùng **Native Video PiP** (`video.requestPictureInPicture()`) khi ở chế độ `⚡ HTML5 Native`, và tự động nâng cấp sang **Chrome Document Picture-in-Picture API (`window.documentPictureInPicture`)** khi phát video qua **Facebook Embed / Iframe** trên Chrome/Edge PC — bật cửa sổ nổi Always-On-Top chạy được trên **100% link Facebook** (nổi phía trên mọi tab & ứng dụng như Word, Excel, Zalo)!
  - **Nút `🖼 PiP` 1 chạm (phím tắt `I`)** ngay trên thanh tiêu đề màn hình Xem phim + khung chờ `#pipPlaceholder` có nút **`↩ Đưa video về lại đây`** và tự động hoàn trả khung video khi đóng cửa sổ nổi.
  - **Developer**: Cập nhật [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), [player.js](file:///d:/xem phim link FB/docs/js/player.js), [app.js](file:///d:/xem phim link FB/docs/js/app.js), và nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.4`.
  - **PM**: Đáp ứng nhu cầu vừa làm việc trên PC vừa mở cửa sổ xem phim nổi trên Chrome với mọi video Facebook.
  - **Người dùng cuối**: Chỉ cần bấm **`🖼 PiP`** (hoặc phím **`I`**) trên Chrome PC là có ngay cửa sổ phim luôn nổi trên cùng để vừa cày phim vừa làm việc khác.

## [2.3.1] - 2026-12-12

### Changed
- **Củng cố lưu tiến độ độc lập cho từng bộ phim khi cày nhiều phim song song (v2.3.1):**
  - **Developer**: Bổ sung `getLastWatchedEpisodeForMovie()` & `rememberSelectedEpisode()` trong [app.js](file:///d:/xem phim link FB/docs/js/app.js) — tự động lưu ngay con trỏ tập đang chọn khi chuyển tập (kể cả chưa phát quá 10s), tự xả mốc phim cũ trước khi nhảy sang phim khác, mở rộng danh sách **Tiếp tục xem** lên tối đa 18 phim, và làm nổi bật mốc đã lưu (`Tập X • HH:MM:SS / Tổng`) bằng màu hổ phách trên mọi thẻ phim trong [styles.css](file:///d:/xem phim link FB/docs/css/styles.css); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.3.1`.
  - **PM**: Đảm bảo mọi bộ phim trong thư viện đều giữ độc lập tập & cột mốc cuối cùng không bị sót hay đè nhau khi người dùng xem nhiều phim cùng lúc.
  - **Người dùng cuối**: Có thể cày song song 10–18 bộ phim cùng lúc; mở bất kỳ phim nào cũng quay về đúng tập & đúng giây cuối cùng của riêng bộ phim đó, đồng thời nhìn thấy ngay cột mốc nổi bật trên từng thẻ phim ngoài thư viện.

## [2.3.0] - 2026-12-12

### Added
- Ra mắt **Huan Cinema Sync v2.3 — World-Class Mobile Cinema UX** (chắt lọc 6 tinh hoa từ YouTube Mobile, Netflix, MX Player Pro & Bilibili):
  - **Netflix Auto-Hide Fullscreen Controls (3s):** Thanh nút nổi trong Fullscreen tự mờ ẩn sau 3 giây không chạm để màn hình sạch 100%, chạm nhẹ hiện lại ngay.
  - **YouTube Mobile Bottom Sheet:** Tự động chuyển các menu `⚡ 1x`, `🌙 Hẹn giờ`, `⋯ Khác` trên Mobile/Fold thành bảng trượt mượt từ đáy màn hình (kèm backdrop mờ & nút bấm to 1 ngón cái).
  - **YouTube Pinch-to-Zoom 2 ngón tay:** Véo bung 2 ngón trong Fullscreen để chuyển sang `⤢ Lấp đầy` màn hình Galaxy Fold, véo thu vào để quay về `Vừa khung gốc` kèm rung phản hồi.
  - **MX Player Vuốt NGANG tua chính xác:** Vuốt ngang ngón tay giữa khung video (HTML5 Native) hiện đồng hồ nổi **`1:15:30 (+02:15)`**, thả tay nhảy chuẩn đúng giây.
  - **MX Player Audio Boost (`100% → 200%`):** Khuếch đại âm lượng qua Web Audio API (`GainNode`) có bước kiểm tra CORS an toàn tránh làm mất tiếng video FB.
  - **Edge-to-Edge Mobile Watch Mode & Picture-in-Picture (`🖼 Cửa sổ nổi`):** Ẩn thanh Topbar thừa khi vào màn hình Xem phim trên Mobile (+15% diện tích xem) và hỗ trợ cửa sổ nổi PiP để vừa xem phim vừa lướt Zalo/app khác.
  - **Developer**: Cập nhật [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), [player.js](file:///d:/xem phim link FB/docs/js/player.js), [app.js](file:///d:/xem phim link FB/docs/js/app.js), và nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.3`.
  - **PM**: Đưa trải nghiệm trình phát di động đạt chuẩn thương mại ngang các ứng dụng xem phim hàng đầu trên Android & Galaxy Fold.
  - **Người dùng cuối**: Xem phim trên điện thoại/Galaxy Fold mượt, thoáng, toàn thao tác 1–2 ngón tự nhiên (véo zoom, vuốt ngang tua, bảng trượt đáy, cửa sổ nổi PiP, loa khuếch đại).

## [2.2.0] - 2026-12-12

### Added
- Ra mắt **Huan Cinema Sync v2.2 — Samsung Galaxy Z Fold & Touch Gestures Edition**:
  - **Cử chỉ cảm ứng chuyên nghiệp trên trình phát:**
    - **Vuốt mép trái lên/xuống:** Chỉnh độ sáng OLED (`25% – 100%`) qua lớp dimmer AMOLED tiết kiệm pin trên mọi chế độ phát, kèm HUD trong suốt.
    - **Vuốt mép phải lên/xuống:** Chỉnh âm lượng (`0% – 100%`) qua `video.volume` (HTML5 Native) & `fbVideo.setVolume()` (FB SDK), kèm HUD trong suốt.
    - **Đè giữ màn hình (> 0.33s):** Tua nhanh tức thì **`⚡ 2.0x »`** (có phản hồi rung nhẹ trên Android), thả tay tự trả về tốc độ cũ (chế độ HTML5 Native).
    - **Chạm đúp nửa trái/phải:** Tua nhanh **`-10s / +10s`** như YouTube; chạm đơn Play/Pause (chừa trống 58px đáy cho thanh tua gốc).
  - **Tối ưu đặc chế cho Samsung Galaxy Z Fold:**
    - **Flex Mode (`@media (vertical-viewport-segments: 2)`):** Khi gập máy chữ L đặt bàn, nửa màn hình trên tự fit đúng khung video (không bị đường nếp gấp cắt ngang), nửa dưới hiện gọn thanh điều khiển & danh sách tập.
    - **Fullscreen Fold Zoom (`⤢ Vừa khung` → `Phóng vừa` → `Lấp đầy`):** Giảm viền đen trên/dưới cho màn hình gần vuông khi mở rộng Galaxy Fold, không ép khóa xoay ngang trên màn hình mở rộng.
    - **Khóa cảm ứng (`🔒 Khóa` / `🔓 Mở khóa chạm`):** Chống chạm nhầm lòng bàn tay/ngón cái khi cầm Fold 2 tay ở chế độ Toàn màn hình.
    - **Bố cục thích ứng Cover vs. Unfolded:** Tự mở rộng lưới thư viện 3 cột & thanh Continue Watching 2 cột ở màn hình mở rộng (`680px – 960px`).
  - **Developer**: Cập nhật [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), [player.js](file:///d:/xem phim link FB/docs/js/player.js), [app.js](file:///d:/xem phim link FB/docs/js/app.js), và nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.2`.
  - **PM**: Cá nhân hóa sâu trải nghiệm xem phim di động cho thiết bị màn hình gập Samsung Galaxy Z Fold.
  - **Người dùng cuối**: Vuốt trái/phải chỉnh sáng/âm lượng, đè màn hình tua 2x, gập chữ L xem bàn cực tiện, và có nút phóng khung hình + khóa chạm nhầm trong Fullscreen.

## [2.1.0] - 2026-12-12

### Added
- Bổ sung **Trình phát Native HTML5 (`<video>`) & Tốc độ phát `0.75x → 2.5x`** theo Phương án 1:
  - **Backend GAS Direct Stream Extractor:** Thêm `extractFacebookDirectStream()` (thử 3 nguồn Embed Plugin / Desktop Watch / Mobile Web + cache 25 phút trong `ScriptCache` + pass-through trực tiếp cho link `.mp4`) trong [LinkResolver.js](file:///d:/xem phim link FB/gas/LinkResolver.js) và route `getDirectStream` trong [Code.js](file:///d:/xem phim link FB/gas/Code.js).
  - **Frontend Native HTML5 Player & Speed Control:** Nâng cấp [player.js](file:///d:/xem phim link FB/docs/js/player.js) theo kiến trúc 3 tầng (Ưu tiên HTML5 `<video>` có `referrerpolicy="no-referrer"`, tự động fallback `HD → SD → FB Embed` nếu Facebook chặn hoặc link CDN hết hạn), thêm nút **`⚡ 1x`** (`0.75x / 1x / 1.25x / 1.5x / 1.75x / 2x / 2.5x`) lưu tốc độ ưa thích trong [config.js](file:///d:/xem phim link FB/docs/js/config.js), [api.js](file:///d:/xem phim link FB/docs/js/api.js), [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), [app.js](file:///d:/xem phim link FB/docs/js/app.js) + phím tắt PC `[` / `]`; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v2.1`.
  - **Developer**: Tối ưu timeout 4.5s khi gọi `getDirectStream` để không bao giờ làm chậm trải nghiệm tải video; tự động khớp tốc độ cho cả Smart Timer khi fallback.
  - **PM**: Đáp ứng nhu cầu tăng tốc xem phim bộ dài (`1.25x`, `1.5x`, `2x`) trên cả PC lẫn Mobile mà không cần cài thêm Extension.
  - **Người dùng cuối**: Khi trích xuất được luồng gốc (`⚡ HTML5 Native`), xem phim với đầy đủ tốc độ `x1.5 / x2`, toàn màn hình gốc và tự chốt mốc chính xác 100% trên cả điện thoại lẫn máy tính; nếu Facebook chặn link nào thì vẫn phát bình thường qua Facebook Embed.

## [2.0.0] - 2026-12-10

### Added
- Ra mắt **Huan Cinema Sync v2.0** — Trọn gói 14 nâng cấp UX/UI & Chuyển đổi Đa thiết bị Thông minh (`A → N`):
  - **UI/UX Rạp Chiếu (`A, B, C, E, H`):**
    - **[A] Hero Banner "Đang Cày Dở" chuẩn Netflix** ở đầu Trang chủ (nền ảnh bìa blur nghệ thuật, thanh tiến độ, tên thiết bị vừa xem, ghi chú mạch truyện & nút **`▶ Xem tiếp ngay`** 1 chạm).
    - **[B] Chế độ Tắt Đèn Rạp Phim (`💡 Tắt đèn` / phím `D`)** làm tối 90% xung quanh video, giảm mỏi mắt khi xem đêm.
    - **[C] Thanh điều hướng đáy (Bottom Tab Bar)** chuẩn App Native trên Mobile/Tablet để thao tác 1 ngón cái.
    - **[E] Thẻ phim thông minh** có thanh tiến độ ngay chân ảnh bìa + nút **★ Yêu thích 1 chạm** trực tiếp trên thẻ.
    - **[H] Mini Floating Resume Pill** khi quay về Thư viện, giúp nhảy lại tập vừa xem trong 1 chạm.
  - **Sáng tạo cho cày phim bộ (`D, F`):**
    - **[D] Nhắc mạch truyện (Quick Recap Note):** Lưu 1 dòng ngắn gắn với tập đang xem trên Google Sheets, hiển thị trên cả Hero Banner và màn hình Xem phim ở mọi thiết bị.
    - **[F] Nút `🎲 Xem gì?` (Random Picker)** chọn ngẫu nhiên 1 phim trong danh sách hiện tại.
  - **Chuyển đổi Đa thiết bị Mượt tuyệt đối (`G, I, J, K, L, M, N`):**
    - **[G] Offline Sync Queue:** Tự xếp hàng mốc đã xem khi mất mạng tạm thời và tự đồng bộ bù lên Google Sheets ngay khi có mạng lại (`online`).
    - **[I] Nhận diện thiết bị (`💻 PC` / `📲 Tablet` / `📱 Điện thoại`):** Tự phát hiện & cho đổi tên trong Cài đặt, hiển thị rõ thiết bị vừa xem gần nhất.
    - **[J] Chuyển máy 1 chạm bằng Mã QR & Link Handoff (`#watch/...?t=...`):** Bấm `☁ Đẩy máy khác` tự Pause + chốt mốc + hiện Mã QR quét thẳng bằng camera điện thoại & nút Copy Link.
    - **[K] Smart Rewind `-5s`:** Tự lùi nhẹ 5 giây khi chuyển sang thiết bị mới để nghe trọn câu thoại (tùy chọn bật/tắt trong Cài đặt).
    - **[L] Smart Session Guard:** Tự chặn tab cũ quên tắt ghi đè ngược lên mốc cao hơn của thiết bị mới, đồng thời đẩy lại mốc mới nhất về máy cũ.
    - **[M] Background Heartbeat 45s siêu nhẹ:** Cập nhật Handoff xuyên thiết bị khi mở song song mà không làm khựng video đang phát.
    - **[N] Hero Banner tự theo bộ phim mới nhất** từ bất kỳ thiết bị nào vừa xem.
  - **Developer**: Tự động nâng cấp Schema Google Sheets (`Episodes` thêm 3 cột `last_device_id`, `last_device_name`, `recap_note` không mất dữ liệu cũ) và thêm API `heartbeat` trong [Database.js](file:///d:/xem phim link FB/gas/Database.js) & [Code.js](file:///d:/xem phim link FB/gas/Code.js); cập nhật trọn bộ Frontend [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), [config.js](file:///d:/xem phim link FB/docs/js/config.js), [api.js](file:///d:/xem phim link FB/docs/js/api.js), [player.js](file:///d:/xem phim link FB/docs/js/player.js), [app.js](file:///d:/xem phim link FB/docs/js/app.js), [sw.js](file:///d:/xem phim link FB/docs/sw.js) (`v2.0`).
  - **PM**: Đạt chuẩn trải nghiệm đa thiết bị (PC ↔ Tablet ↔ Phone) ngang tầm các nền tảng streaming lớn với chi phí vận hành 0 đồng.
  - **Người dùng cuối**: Quét QR nhảy thẳng sang đúng giây trên điện thoại, không bao giờ mất mốc khi quên tắt tab máy cũ hay mất mạng, giao diện đẹp chuẩn rạp chiếu trên cả PC lẫn điện thoại.

## [Unreleased] - 2026-12-10

### Changed
- **Tối giản mẫu Excel nhập phim chỉ còn đúng 3 cột (`Tên phim`, `Tập`, `Link Facebook`) (v1.6.1):**
  - **Developer**: Rút gọn file mẫu `.xlsx`, bảng Preview trong [index.html](file:///d:/xem phim link FB/docs/index.html) & [app.js](file:///d:/xem phim link FB/docs/js/app.js) xuống 3 cột gọn nhẹ; bổ sung tự động kế thừa `Tên phim` từ dòng trên khi để trống cột A; tự nhận diện `Phim bộ` khi tên tập chứa `Tập/Ep/Phần` trong [Database.js](file:///d:/xem phim link FB/gas/Database.js); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v1.6.1`.
  - **PM**: Giảm tối đa thao tác nhập liệu thủ công theo đúng nhu cầu người dùng.
  - **Người dùng cuối**: Chỉ cần điền 3 cột `Tên phim`, `Tập`, `Link Facebook` (thậm chí không cần lặp lại Tên phim ở các tập kế tiếp), mọi thứ còn lại tự đồng bộ.

### Added
- Bổ sung tính năng **Nhập phim hàng loạt từ file Excel / CSV (v1.6)**:
  - **Backend Batch Import API:** Thêm `dbImportBatch()` trong [Database.js](file:///d:/xem phim link FB/gas/Database.js) và route `importBatch` trong [Code.js](file:///d:/xem phim link FB/gas/Code.js) — tự động gom nhiều dòng cùng tên phim thành Phim bộ, tự gộp tập mới vào phim đã tồn tại, tự bỏ qua link tập bị trùng, ghi hàng loạt bằng `setValues()` trong `LockService`, và tùy chọn giải mã link rút gọn / tự lấy ảnh bìa FB (tối đa 12 phim mới/lần tránh timeout).
  - **Frontend Excel Importer & Template Generator:** Tích hợp SheetJS (`xlsx`) trong [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), [api.js](file:///d:/xem phim link FB/docs/js/api.js), [app.js](file:///d:/xem phim link FB/docs/js/app.js) với nút **`📥 Excel`** trên thanh điều hướng, nút **📄 Tải file mẫu (.xlsx)**, vùng kéo-thả `.xlsx/.xls/.csv`, nhận diện linh hoạt tên cột tiếng Việt có/không dấu, và bảng xem trước (Preview) trước khi xác nhận nhập; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v1.6`.
  - **Developer**: Thiết kế batch write tối ưu quota GAS và cơ chế chống trùng lặp theo normalized title + URL.
  - **PM**: Đáp ứng nhu cầu nạp nhanh hàng loạt danh sách phim/tập từ bảng tính Excel có sẵn của người dùng.
  - **Người dùng cuối**: Tải file Excel mẫu, điền hoặc dán danh sách phim/tập rồi kéo thả vào app để nhập hàng chục bộ phim trong vài giây mà không lo bị trùng.
- Nâng cấp **Huan Cinema Sync v1.5** (Auto Thumbnail + Sleep Timer + Clean Cinema UI):
  - **Tự động lấy ảnh bìa (`og:image`) từ link Facebook:** Bổ sung `fetchFacebookOgImage()` trong [LinkResolver.js](file:///d:/xem phim link FB/gas/LinkResolver.js) và tự động điền `poster_url` khi thêm phim mới trong [Database.js](file:///d:/xem phim link FB/gas/Database.js).
  - **Hẹn giờ đi ngủ (Sleep Timer):** Thêm menu `🌙 Hẹn giờ` (`15p / 30p / 45p / 60p`, đếm ngược trực tiếp trên nút) trong [index.html](file:///d:/xem phim link FB/docs/index.html) & [app.js](file:///d:/xem phim link FB/docs/js/app.js) — hết giờ tự động Pause video và chốt mốc hiện tại lên Google Sheets.
  - **Tinh gọn thanh điều khiển (Clean Cinema Bar):** Sắp xếp lại thanh điều khiển thành 2 hàng gọn gàng trên Mobile/Tablet, gom các nút phụ (`Lưu đoạn hay`, `Đổi Player`, `Mở gốc trên Facebook`) vào menu `⋯ Khác` trong [index.html](file:///d:/xem phim link FB/docs/index.html) & [styles.css](file:///d:/xem phim link FB/docs/css/styles.css); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v1.5`.
  - **Developer**: Tự động deploy cả Backend GAS (`clasp`) lẫn Frontend GitHub Pages (`git push`).
  - **PM**: Hoàn tất 3 nâng cấp ưu tiên (1, 2, 3) nâng cao trải nghiệm xem đêm trên điện thoại/tablet.
  - **Người dùng cuối**: Thư viện tự có ảnh bìa đẹp khi thêm phim mới, xem đêm yên tâm có hẹn giờ tự tắt & chốt mốc, giao diện Mobile/Tablet gọn gàng dễ bấm 1 tay.

## [Unreleased] - 2026-12-09

### Added
- Nâng cấp **Huan Cinema Sync v1.1** (chỉ cập nhật Frontend `docs/`, không cần redeploy GAS):
  - **Tùy biến tập phim**: Thêm ô **"Bắt đầu từ tập:"** khi tạo phim mới & thêm tập hàng loạt, và thêm nút **✎ Sửa tập** (sửa số tập, tên tập, link Facebook, trạng thái đã xong) ngay trong danh sách tập.
  - **Live Cross-Device Handoff (PC ↔ Mobile)**: Tự động đồng bộ tiến độ mới nhất ngay khi quay lại tab/app (`visibilitychange` / `focus`), hiển thị **Handoff Banner** 1 chạm *"Tiếp tục từ mốc mới"* nếu thiết bị kia vừa xem sang tập/mốc mới hơn, cộng thêm nút **☁ Đẩy sang máy khác** (tạm dừng và đẩy mốc lên Google Sheets ngay lập tức) và tự xả tiến độ (≥ 3s) khi ẩn tab/chuyển app.
  - **Trải nghiệm xem tối ưu**: Thêm **Resume Banner** nhắc mốc đã xem, nút chỉnh nhanh `-1p / -30s / +30s / +1p / +5p`, tiến độ tổng Phim bộ (`X/Y tập`) + tự gợi ý hoàn thành phim khi xong tập cuối, thanh lọc nhanh theo **Thể loại / Tags**, giữ đúng phim/tập khi F5 qua URL hash (`#watch/...`), và bộ **Phím tắt trên PC** (`←/→`, `Space`, `S`, `B`, `C`, `P/N`).
  - **Developer**: Cập nhật [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), [player.js](file:///d:/xem phim link FB/docs/js/player.js), [app.js](file:///d:/xem phim link FB/docs/js/app.js), và nâng `CACHE_NAME` trong [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `huan-cinema-sync-v1.1`.
  - **PM**: Đáp ứng phản hồi thực tế sau đợt kiểm thử đầu tiên về tùy biến đánh số tập và tối ưu luồng chuyển đổi liên tục giữa PC và Mobile.
  - **Người dùng cuối**: Tùy chỉnh tự do số tập/tên tập, chuyển đổi xem giữa PC và điện thoại gần như tức thì không lo lệch tập hay mất mốc thời gian.

### Fixed
- **Tự động bật Smart Timer khi bấm Play trên Mobile/Tablet & nhập nhanh mốc thời gian (v1.4.1):**
  - **Developer**: Bổ sung `handleWindowBlur()` trong [player.js](file:///d:/xem phim link FB/docs/js/player.js) để tự động kích hoạt Smart Timer ngay khi người dùng chạm vào iframe video Facebook trên Mobile/Tablet (nơi FB Mobile không trả sự kiện `xfbml.ready`), tăng `sdkTimeout` lên 9 giây; mở rộng `parseTimeToSec()` trong [config.js](file:///d:/xem phim link FB/docs/js/config.js) nhận dấu `.` / `-` / khoảng trắng (`1.29.41`); thêm auto-select + Enter để chốt mốc và nhãn trạng thái rõ ràng trong [app.js](file:///d:/xem phim link FB/docs/js/app.js); nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v1.4.1`.
  - **PM**: Khắc phục tình huống người dùng xem trên trình duyệt di động/tablet bị Facebook chặn JS SDK khiến đồng hồ không tự chạy theo phim.
  - **Người dùng cuối**: Khi bấm phát video trên điện thoại/tablet, đồng hồ tự chạy và tự lưu mốc mỗi 15 giây; đồng thời có thể gõ nhanh `1.29.41` (dùng dấu chấm ngay trên bàn phím số) để chốt mốc trong 2 giây.
- **Sửa lỗi không bật được Toàn màn hình trên điện thoại (v1.4):**
  - **Developer**: Bỏ `position: sticky` gây kẹt fullscreen trên mobile ở `.player-stage` trong [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), tự động gán đầy đủ thuộc tính `allow="fullscreen ..."` / `allowfullscreen` / `webkitallowfullscreen` cho iframe Facebook XFBML trong [player.js](file:///d:/xem phim link FB/docs/js/player.js), bổ sung nút **⛶ Toàn màn hình** riêng (Native Fullscreen API + `screen.orientation.lock('landscape')` cho Android/PC và lớp phủ cố định `100vw × 100dvh` kèm nút `✕ Thoát` cho iOS Safari/PWA) trong [index.html](file:///d:/xem phim link FB/docs/index.html) & [app.js](file:///d:/xem phim link FB/docs/js/app.js), cộng thêm tự fit màn hình khi xoay ngang điện thoại; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v1.4`.
  - **PM**: Giải quyết triệt để hạn chế fullscreen của iframe Facebook trên trình duyệt di động (cả iOS Safari/PWA lẫn Android Chrome).
  - **Người dùng cuối**: Có thể bấm trực tiếp nút **⛶ Toàn màn hình** màu vàng ngay dưới video (hoặc xoay ngang điện thoại) để xem tràn màn hình trên cả iPhone lẫn Android.
- **Sửa lỗi nút tua `-1p / -30s / +30s / +1p / +5p` bị nhảy ngược (v1.3.1):** Đọc trực tiếp thời gian phát hiện tại (`captureLivePosition`) trước khi cộng/trừ, giới hạn trong tổng thời lượng video, và thêm khóa `seekLockUntil` (1.8 giây) trong [player.js](file:///d:/xem phim link FB/docs/js/player.js) để vòng lặp polling 1 giây không ghi đè lại mốc cũ trong lúc trình phát Facebook đang seek; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v1.3.1`.
  - **Developer**: Bổ sung `seekLockUntil` guard trong `readSdkPosition()` và clamp `[0, durationSec]` trong `adjustTime()`/`setTime()`.
  - **PM**: Đảm bảo các nút chỉnh mốc và tua nhanh hoạt động chính xác với Facebook JS SDK.
  - **Người dùng cuối**: Bấm `-1p`, `-30s`, `+30s`, `+1p`, `+5p` tua mượt đúng giây trên video khi đang ở chế độ `🟢 FB SDK Auto-Sync`.
- **Sửa lỗi chốt mốc bị kẹt 00:00 & nâng cấp tự động chốt mốc khi Pause + ưu tiên mốc cao nhất (v1.3):**
  - **Developer**:
    - Cập nhật [player.js](file:///d:/xem phim link FB/docs/js/player.js): chạy polling `fbVideo.getCurrentPosition()` liên tục (không tắt SDK mode khi gặp transient error), tự động chốt mốc ngay khi bấm Pause (cả sự kiện `paused` lẫn bộ phát hiện dừng video sau 2s và khi tua thanh thời gian), tự retry `seek()` sau 700ms khi resume để khớp chính xác trên máy khác, và chặn ghi đè nhầm `00:00`.
    - Cập nhật [app.js](file:///d:/xem phim link FB/docs/js/app.js): tự đồng bộ ô nhập mốc thời gian theo thời gian phát thực tế, nút **Chốt mốc** tự lấy thời gian đang phát nếu ô đang ở `00:00`, thông báo `⏸ Đã tự động chốt mốc ...`, và ưu tiên mốc cao nhất/mới nhất khi đồng bộ xuyên thiết bị.
    - Cập nhật [Database.js](file:///d:/xem phim link FB/gas/Database.js): thêm lớp bảo vệ không cho ghi đè `00:00` lên mốc đã lưu và ưu tiên mốc cao nhất/mới nhất; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v1.3`.
  - **PM**: Giải quyết triệt để lỗi đồng bộ mốc thời gian khi xem phim dài (> 1 tiếng) và tối ưu trải nghiệm tự động lưu khi tạm dừng.
  - **Người dùng cuối**: Chỉ cần bấm Pause hoặc tua video là mốc thời gian tự động được chốt và đồng bộ lên Google Sheets; mở trên điện thoại hay máy tính khác sẽ tự nhảy đúng mốc cao nhất đã xem.
- **Tự động sắp xếp thông minh danh sách tập phim (v1.2.1):** Bổ sung hàm `extractSmartEpisodeNumber()` trong [app.js](file:///d:/xem phim link FB/docs/js/app.js) để tự nhận diện số tập từ tên (`Tập 2`, `Ep 3`, `#10`...) khi sắp xếp, khi dán hàng loạt (`Tập 2 | link`), và tự đồng bộ 2 chiều giữa ô `Số tập` và `Tên hiển thị` trong modal Sửa tập; nâng [sw.js](file:///d:/xem phim link FB/docs/sw.js) lên `v1.2.1`.
  - **Developer**: Thay đổi logic sort trong `getEpisodesForMovie` sang Smart Natural Sort (ưu tiên số tập trích xuất từ tên tập → `episode_number` → `localeCompare` numeric).
  - **PM**: Xử lý triệt để trường hợp người dùng thêm tập bổ sung không theo thứ tự (VD: thêm Tập 2 sau khi đã có Tập 3, Tập 4).
  - **Người dùng cuối**: Các tập phim tự động xếp đúng thứ tự `Tập 2 → Tập 3 → Tập 4` ngay cả khi thêm sau hoặc sửa tên.
- **Sửa lỗi màn hình đen khi phát video Facebook (v1.2):** Đổi `.fb-player-host` từ `display: flex` sang `display: block`, truyền chiều rộng pixel thực (`data-width`) cho Facebook XFBML và ép chiều rộng/cao 100% cho toàn bộ chuỗi wrapper `.fb-video > span > iframe` (tránh lỗi FB SDK render khung `0x0`), đồng thời thêm nút **🔄 Đổi Player** (chuyển nhanh sang Iframe dự phòng).
  - **Developer**: Cập nhật [styles.css](file:///d:/xem phim link FB/docs/css/styles.css), [player.js](file:///d:/xem phim link FB/docs/js/player.js), [index.html](file:///d:/xem phim link FB/docs/index.html), [app.js](file:///d:/xem phim link FB/docs/js/app.js); đổi Service Worker [sw.js](file:///d:/xem phim link FB/docs/sw.js) sang chiến lược **Network-First** (`huan-cinema-sync-v1.2`) để trình duyệt luôn nhận bản cập nhật mới ngay khi tải lại trang.
  - **PM**: Khắc phục lỗi hiển thị player trên thực tế và lỗi cache cũ khiến người dùng không thấy các tính năng v1.1.
  - **Người dùng cuối**: Video Facebook hiển thị rõ toàn khung hình ngay lập tức, có nút Đổi Player dự phòng 1 chạm, và luôn tự cập nhật phiên bản mới nhất khi tải lại trang.
- Đảm bảo luôn render trạng thái Empty State khi tải lần đầu bị lỗi mạng/chưa có cache trong `syncFromServer`.

### Changed
- Deploy thành công Backend Google Apps Script lên Script ID `1AEytEqky5p1WGObvA4HS2Ozi85qwotPDGAxNxZyJVXqzvixJwJkPDevy` (Deployment `@1`, quyền truy cập `ANYONE_ANONYMOUS` không cần đăng nhập Google) và cấu hình sẵn `DEFAULT_GAS_URL` trong [config.js](file:///d:/xem phim link FB/docs/js/config.js).
  - **Developer**: Tạo [gas/.clasp.json](file:///d:/xem phim link FB/gas/.clasp.json), cập nhật `appsscript.json` sang `ANYONE_ANONYMOUS`, chạy `clasp push --force` và `clasp deploy` thành công; tích hợp sẵn endpoint `/exec` mặc định vào Frontend.
  - **PM**: Hoàn tất triển khai Backend API; chuyển sang hướng dẫn người dùng đẩy Frontend lên GitHub Pages (`Huanho89/huan-cinema-sync`).
  - **Người dùng cuối**: Web App API đã hoạt động công khai; khi mở app trên Mobile hay PC sẽ tự kết nối sẵn không cần nhập tay URL API.
- Chốt [BRD.md](file:///d:/xem phim link FB/BRD.md) lên phiên bản **v1.1 (Sẵn sàng phát triển)**: xác nhận triển khai Frontend PWA trên **GitHub Pages** và tích hợp **Facebook App ID** cho Facebook JS SDK để tối ưu tính năng tự động lưu & tua đúng giây.
  - **Developer**: Cố định nền tảng deploy Frontend là GitHub Pages và thiết kế cấu hình `FB_APP_ID` động cho FB JS SDK.
  - **PM**: Đóng giai đoạn Discovery & BRD, chuyển sang chuẩn bị tài nguyên (Facebook App ID, Clasp) trước khi lập kế hoạch triển khai và code.
  - **Người dùng cuối**: Được hướng dẫn lấy Facebook App ID miễn phí để kích hoạt tính năng tự động nhớ/tua mốc thời gian.

### Added
- Hoàn thiện mã nguồn đầy đủ cho **Huan Cinema Sync v1.0** (Backend Google Apps Script + Frontend PWA cho GitHub Pages) và kiểm tra cú pháp 8/8 file JS + 2/2 file JSON đạt chuẩn.
  - **Developer**:
    - Backend (`gas/`): Xây dựng [appsscript.json](file:///d:/xem phim link FB/gas/appsscript.json), [Database.js](file:///d:/xem phim link FB/gas/Database.js) (auto-init 3 bảng Google Sheets + `LockService`), [LinkResolver.js](file:///d:/xem phim link FB/gas/LinkResolver.js) (chuẩn hóa `fb.watch`, `/share/v/`, `/reel/`), và [Code.js](file:///d:/xem phim link FB/gas/Code.js) (CORS-safe `text/plain` POST API + PIN Auth qua `PropertiesService`).
    - Frontend PWA (`docs/`): Xây dựng [index.html](file:///d:/xem phim link FB/docs/index.html), [styles.css](file:///d:/xem phim link FB/docs/css/styles.css) (Dark Cinema UI responsive), [manifest.json](file:///d:/xem phim link FB/docs/manifest.json), [sw.js](file:///d:/xem phim link FB/docs/sw.js), [config.js](file:///d:/xem phim link FB/docs/js/config.js) (tích hợp sẵn FB App ID `2248238362742414`), [api.js](file:///d:/xem phim link FB/docs/js/api.js) (Cache-first + `keepalive` sync), [player.js](file:///d:/xem phim link FB/docs/js/player.js) (Hybrid FB JS SDK + Smart Watch Timer Fallback), và [app.js](file:///d:/xem phim link FB/docs/js/app.js).
  - **PM**: Đáp ứng đủ toàn bộ các hạng mục MVP trong [BRD.md](file:///d:/xem phim link FB/BRD.md) (Phim lẻ/Phim bộ, Bulk Add, Continue Watching, Bookmarks, PIN cá nhân, PWA), sẵn sàng deploy và kiểm thử thực tế.
  - **Người dùng cuối**: Sẵn sàng đưa ứng dụng lên Google Apps Script và GitHub Pages để xem phim Facebook đồng bộ mượt mà giữa Mobile và PC.
- Lập kế hoạch triển khai chi tiết tại [huan-cinema-sync.md](file:///d:/xem phim link FB/huan-cinema-sync.md) cho kiến trúc Hybrid (`gas/` cho Backend Google Apps Script + `docs/` cho Frontend PWA trên GitHub Pages).
  - **Developer**: Thiết kế cấu trúc thư mục tách biệt `gas/` và `docs/` (deploy trực tiếp GitHub Pages từ `/docs`), phân rã 7 task (T1–T7) có tiêu chí kiểm thử rõ ràng.
  - **PM**: Chốt lộ trình triển khai gắn với Facebook App ID `2248238362742414` và domain `huanho89.github.io`.
  - **Người dùng cuối**: Hoàn tất bước cấu hình Meta for Developers, sẵn sàng bước vào giai đoạn lập trình ứng dụng Huan Cinema Sync.
- Khởi tạo dự án và hoàn thiện tài liệu yêu cầu nghiệp vụ [BRD.md](file:///d:/xem phim link FB/BRD.md) (v1.0) theo kiến trúc Hybrid (Frontend PWA + Backend Google Apps Script API + Google Sheets).
  - **Developer**: Chốt kiến trúc Hybrid tránh giới hạn iframe của GAS, định nghĩa Schema 3 bảng Google Sheets (`Movies`, `Episodes`, `Bookmarks`), cơ chế CORS `text/plain` cho GAS, và cơ chế theo dõi tiến độ 2 lớp (FB JS SDK + Smart Watch Timer Fallback).
  - **PM**: Hoàn thiện phạm vi MVP theo chuẩn MoSCoW (Phim lẻ & Phim bộ, Bulk Add, Smart Link Resolver, Continue Watching, Cinema UI, bảo mật PIN cá nhân) cùng 6 tiêu chí nghiệm thu (AC-01 đến AC-06).
  - **Người dùng cuối**: Chốt bản thiết kế tính năng ứng dụng xem phim cá nhân từ link Facebook công khai, đồng bộ tiến độ tức thì giữa Mobile và PC với chi phí 0 đồng.
