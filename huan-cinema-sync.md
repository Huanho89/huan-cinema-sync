# Kế hoạch Triển khai — Huan Cinema Sync

## 1. Overview
Xây dựng **Huan Cinema Sync** — ứng dụng Web/PWA cá nhân giúp lưu trữ, phân loại và xem phim lẻ / phim bộ từ link Facebook công khai, tự động đồng bộ tiến độ xem (tập đang xem + mốc thời gian) xuyên suốt giữa **Mobile** và **PC** với chi phí vận hành **0 đồng**.

- **Tài liệu nghiệp vụ:** [BRD.md](file:///d:/xem%20phim%20link%20FB/BRD.md)
- **Facebook App ID:** `2248238362742414`
- **GitHub Pages Domain:** `https://huanho89.github.io/`

## 2. Project Type
- **WEB** (Hybrid Architecture: Static PWA Frontend trên GitHub Pages + REST/JSON Backend trên Google Apps Script + Database trên Google Sheets).

## 3. Success Criteria
- [ ] Backend GAS khởi tạo tự động 3 bảng Google Sheets (`Movies`, `Episodes`, `Bookmarks`) và deploy thành công ở chế độ `ANYONE` + `USER_DEPLOYING`.
- [ ] API GAS xử lý chuẩn `POST` (`text/plain` JSON) không lỗi CORS, bảo vệ bằng PIN lưu trong `PropertiesService`, và dùng `LockService` khi ghi.
- [ ] Smart Link Resolver giải mã được link rút gọn (`fb.watch`, `/share/v/`) sang canonical URL chuẩn để nhúng.
- [ ] Frontend PWA chạy mượt trên cả Mobile (cài được ra Home Screen) và PC, Dark Cinema UI không dùng tông tím, tốc độ hiển thị `< 300ms` nhờ Cache-first.
- [ ] Hybrid Player hỗ trợ **Facebook JS SDK** (`getCurrentPosition` / `seek` tự động lưu mỗi 15 giây) và tự động fallback sang **Smart Watch Timer + Thanh chốt mốc nhanh** khi trình duyệt chặn 3rd-party cookies.
- [ ] Hỗ trợ đầy đủ Phim lẻ, Phim bộ, **Bulk Add** (dán nhiều link tạo hàng loạt tập), **Continue Watching**, **Bookmarks**, Tìm kiếm & Lọc.

## 4. Tech Stack & Rationale
| Thành phần | Công nghệ | Lý do lựa chọn |
| :--- | :--- | :--- |
| **Frontend PWA** | Vanilla HTML5 + CSS3 (Modern Custom Properties) + Modular ES6 JS | Không cần bước build phức tạp, deploy thẳng lên GitHub Pages từ thư mục `/docs`, tải cực nhanh, dễ bảo trì. |
| **Video Player** | Facebook Embedded Video Player + Facebook JS SDK (`v21.0`) + Smart Watch Timer | Hỗ trợ auto-resume/auto-seek cho video Public; có lớp dự phòng an toàn cho Safari iOS. |
| **Backend API** | Google Apps Script (V8 Runtime, quản lý bằng `clasp`) | Miễn phí 100%, tích hợp gốc với Google Sheets, có `UrlFetchApp` giải mã link FB và `PropertiesService` lưu mã PIN an toàn. |
| **Database** | Google Sheets (`Movies`, `Episodes`, `Bookmarks`) | Miễn phí, dễ xem/sao lưu/chỉnh sửa thủ công trực tiếp trên Drive khi cần. |
| **Hosting** | GitHub Pages (Deploy từ branch `main`, thư mục `/docs`) | Miễn phí, HTTPS chuẩn, không vướng thanh banner Google, tách biệt hoàn toàn với code Backend `gas/`. |

## 5. File Structure
```text
d:\xem phim link FB\
├── BRD.md                      # Tài liệu yêu cầu nghiệp vụ (v1.1)
├── HCHANGELOG.md               # Nhật ký thay đổi dự án
├── huan-cinema-sync.md         # Kế hoạch triển khai (file này)
├── gas/                        # Backend Google Apps Script (clasp root)
│   ├── appsscript.json         # Cấu hình Web App (ANYONE, USER_DEPLOYING, Asia/Ho_Chi_Minh)
│   ├── Code.js                 # Entry point (doGet, doPost, Router, PIN Auth, CORS JSON response)
│   ├── Database.js             # Khởi tạo & CRUD Google Sheets (Movies, Episodes, Bookmarks, LockService)
│   └── LinkResolver.js         # Giải mã & chuẩn hóa các định dạng link Facebook (fb.watch, share/v, reel)
└── docs/                       # Frontend PWA (Deploy trực tiếp lên GitHub Pages)
    ├── index.html              # Giao diện chính (Cinema UI: Continue Watching, Library, Player, Modals)
    ├── manifest.json           # Cấu hình PWA (Add to Home Screen, Dark theme)
    ├── sw.js                   # Service Worker (App Shell cache cho PWA)
    ├── css/
    │   └── styles.css          # Dark Cinema Design System (Charcoal/Obsidian + Warm Amber/Red accents, Responsive)
    ├── js/
    │   ├── config.js           # Cấu hình mặc định (FB App ID, LocalStorage keys)
    │   ├── api.js              # Giao tiếp GAS API (text/plain POST, Cache-first, keepalive sync)
    │   ├── player.js           # Hybrid Player (FB JS SDK auto-sync/seek + Smart Watch Timer fallback)
    │   └── app.js              # State management, UI rendering, Bulk Add, Search/Filter, Bookmarks, PIN Gate
    └── assets/
        └── icon.svg            # Biểu tượng ứng dụng PWA
```

## 6. Task Breakdown

| Task ID | Tên công việc | Agent & Skill | Priority | Phụ thuộc | INPUT → OUTPUT → VERIFY |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **T1** | Khởi tạo cấu trúc Backend GAS (`appsscript.json`, `Database.js`) | `backend-specialist` + `google-apps-script-dev` | P0 | - | **IN:** Schema trong `BRD.md` → **OUT:** `gas/appsscript.json`, `gas/Database.js` (có `initDatabase()`, CRUD + `LockService`) → **VERIFY:** Kiểm tra cú pháp JS, đủ 3 bảng & đầy đủ cột. |
| **T2** | Xây dựng Smart Link Resolver & API Router (`LinkResolver.js`, `Code.js`) | `backend-specialist` + `google-apps-script-dev` | P0 | T1 | **IN:** Spec API & định dạng link FB → **OUT:** `gas/LinkResolver.js`, `gas/Code.js` (`doGet`, `doPost`, PIN auth qua `PropertiesService`) → **VERIFY:** Kiểm tra xử lý đủ action CRUD, resolve link, từ chối sai PIN. |
| **T3** | Thiết kế & xây dựng Dark Cinema UI + PWA shell (`index.html`, `styles.css`, `manifest.json`, `sw.js`, `icon.svg`) | `frontend-specialist` + `frontend-design` | P1 | - | **IN:** BRD UX (Mobile-first + PC 2 cột, Dark Mode không dùng màu tím) → **OUT:** Toàn bộ khung HTML/CSS/PWA trong `docs/` → **VERIFY:** Kiểm tra responsive Mobile/PC, contrast, manifest hợp lệ. |
| **T4** | Xây dựng lớp API Client & Cache-first Sync (`config.js`, `api.js`) | `frontend-specialist` + `clean-code` | P1 | T2, T3 | **IN:** Endpoint GAS & FB App ID `2248238362742414` → **OUT:** `docs/js/config.js`, `docs/js/api.js` (CORS-safe `text/plain`, `keepalive` sync, conflict resolution) → **VERIFY:** Kiểm tra luồng gọi API & cache localStorage. |
| **T5** | Xây dựng Hybrid Video Player (`player.js`) | `frontend-specialist` + `clean-code` | P1 | T4 | **IN:** FB JS SDK spec + Fallback timer spec → **OUT:** `docs/js/player.js` (auto-save 15s, auto-seek, Smart Watch Timer, nút `-30s/+30s`, chốt mốc nhanh, External FB Fallback) → **VERIFY:** Kiểm tra cả 2 chế độ SDK và Fallback hoạt động trơn tru. |
| **T6** | Hoàn thiện Logic Ứng dụng (`app.js`) | `frontend-specialist` + `clean-code` | P1 | T3, T4, T5 | **IN:** Toàn bộ FR-01 đến FR-07 → **OUT:** `docs/js/app.js` (Continue Watching, Phim lẻ/Phim bộ, Bulk Add, Search/Filter, Bookmarks, PIN Gate, Setup Wizard) → **VERIFY:** Kiểm tra end-to-end mọi luồng thao tác trên trình duyệt. |
| **T7** | Hướng dẫn & hỗ trợ Deploy GAS (clasp / copy-paste) + GitHub Pages | `devops-engineer` + `google-apps-script-dev` | P2 | T1–T6 | **IN:** Thư mục `gas/` và `docs/` → **OUT:** GAS Web App URL hoạt động + GitHub Pages URL `https://huanho89.github.io/<repo>/` → **VERIFY:** Test thực tế đồng bộ giữa Mobile và PC. |

## 7. Phase X: Verification Checklist
- [x] Không có mã màu tím/violet (Purple Ban) trong CSS.
- [x] Không hardcode mã PIN hoặc Spreadsheet ID nhạy cảm trong code public.
- [x] `appsscript.json` cấu hình đúng `"access": "ANYONE"` và `"executeAs": "USER_DEPLOYING"`.
- [x] Kiểm tra cú pháp JS (`node --check` 8/8 file pass) & kiểm tra JSON hợp lệ (`appsscript.json`, `manifest.json`).
- [x] Cập nhật đầy đủ `HCHANGELOG.md` sau khi hoàn thiện code.

## ✅ PHASE X COMPLETE (Code Ready for Deploy)
- Syntax Check (8/8 JS + 2/2 JSON): ✅ Pass
- Security (No hardcoded PIN / secrets, LockService enabled): ✅ Pass
- Date: 2026-12-09
