# SourceVault for NotebookLM

> **Multi-Source Knowledge Vault for NotebookLM** (`v0.2.1`)  
> Chrome Extension (Manifest V3) giúp thu thập, chuẩn hóa, làm giàu metadata, phân loại tự động và chèn hàng loạt nguồn tri thức (**GitHub** & **YouTube**) vào **NotebookLM** theo mô hình *local-first*.

---

## 1. Tính năng chính

### GitHub Vault (`github_vault_v1`)
- **Capture & Chuẩn hóa URL:** Lấy link repo từ tab hiện tại (1-click), quét nhiều tab đang mở, hoặc dán hàng loạt link (`https://github.com/<owner>/<repo>`), tự động chống trùng lặp.
- **Auto-Enrichment & Classification:** Lấy metadata qua GitHub REST API (hỗ trợ PAT cá nhân tùy chọn để tăng rate limit), tự phân loại `category`, `priority`, `vco_target`, `goal`, `tags`.
- **Bảo vệ chỉnh sửa thủ công:** Các trường người dùng tự sửa được ghi vào `user_locked_fields`, không bị ghi đè khi chạy lại auto-classify hoặc merge import.
- **Import / Export JSON & Secret Gist Sync:** Xuất/nhập JSON có kiểm tra schema và đồng bộ đa Chrome Profile qua GitHub Secret Gist (`updated_at` cho danh sách NotebookLM & `cache: 'no-store'`).

### YouTube Vault (`youtube_vault_v1` — tách biệt hoàn toàn với GitHub)
- **Hỗ trợ đa dạng nguồn YouTube:** Lưu **Video** (`watch?v=`, `youtu.be/`, `shorts/`, `live/`), **Kênh** (`@handle`, `/channel/UC...`, `/c/`, `/user/`), và **Playlist** (`playlist?list=`).
- **Trích xuất thông tin & Tóm tắt gọn:** Tự động lấy tên video/kênh/playlist, tên kênh & URL kênh, mô tả gốc, thời lượng, lượt xem/subscriber (không cần API key), lọc bỏ timestamps/link rác để **tóm tắt gọn nội dung mô tả**.
- **Phân loại & Gắn thẻ Tags:** Bộ phân loại riêng cho YouTube (10 nhóm: `AI & Agents`, `Coding & Dev`, `System & Architecture`, `Tutorial & Course`, `Podcast & Talk`, `Product & Business`, `Design & UX`, `DevTools & Workflow`, `Research & Science`, `Other`) kèm trích xuất `#hashtags` và `keywords`.

### Tích hợp NotebookLM
- **Quản lý NotebookLM đích:** Thêm, lấy nhanh từ tab đang mở, sửa tên inline, xóa danh sách NotebookLM đích (dùng chung và đồng bộ giữa cả 2 tab GitHub & YouTube).
- **Chèn 1-click & Batch Queue:** Chèn trực tiếp 1 nguồn hoặc chọn nhiều nguồn để chèn hàng loạt vào NotebookLM (hỗ trợ Pause / Resume / Cancel / Retry, theo dõi trạng thái `notebooklm_sync` để tránh chèn trùng).

---

## 2. Cấu trúc dự án

```text
├── public/
│   ├── manifest.json            # Chrome Extension Manifest V3 (v0.2.1)
│   └── icons/                   # Bộ icon chuẩn MV3 (16, 32, 48, 128px, logo.svg)
├── src/
│   ├── types/                   # Schema TypeScript cho GitHub (vault.ts) & YouTube (youtube.ts)
│   ├── capture/                 # Parser & chuẩn hóa URL (githubUrl.ts, youtubeUrl.ts)
│   ├── enrichment/              # API/HTML extractors & rule-based classifiers
│   ├── storage/                 # CRUD chrome.storage.local, Import/Export, Secret Gist Sync
│   ├── notebooklm/              # Batch queue runner, content script & selectors cô lập
│   ├── popup/                   # Quick Capture Popup (chuyển nguồn GitHub | YouTube)
│   └── sidepanel/               # Side Panel Manager (App.tsx & YoutubeSidePanel.tsx)
├── BRAND_KIT.md                 # Bảng màu, logo và quy chuẩn giao diện SourceVault
├── CONTEXT.md                   # Ngữ cảnh kiến trúc dự án
└── HANDOFF.md                   # Tài liệu bàn giao trạng thái dự án
```

---

## 3. Cài đặt & Sử dụng

### Yêu cầu
- Node.js `>= 18` và npm

### Build & Kiểm thử
```bash
npm install
npm run typecheck   # Kiểm tra kiểu TypeScript (tsc --noEmit)
npm test            # Chạy unit tests (Vitest)
npm run build       # Build bản production ra thư mục dist/
```

### Nạp Extension vào Chrome
1. Mở `chrome://extensions/` và bật **Developer mode**.
2. Chọn **Load unpacked** và trỏ tới thư mục `dist/` sau khi chạy `npm run build`.
3. Mở **Popup** từ thanh công cụ để lưu nhanh tab GitHub/YouTube hiện tại, hoặc mở **Side Panel** để quản lý danh sách và chèn vào NotebookLM.

### Đồng bộ đa Profile (tùy chọn)
1. Tạo GitHub Personal Access Token (chỉ cần quyền `gist`).
2. Mở **Settings** (biểu tượng bánh răng trong tab GitHub Vault) → dán Token → bấm **Tạo Gist mới** (hoặc nhập Gist ID sẵn có ở Profile khác) → bật **Tự động đồng bộ**.

---

## 4. Nguyên tắc an toàn
- **Local-first:** Dữ liệu vault và Token lưu cục bộ trong `chrome.storage.local`; Token không bao giờ được export vào file JSON Vault.
- **Tôn trọng phiên đăng nhập trình duyệt:** Thao tác chèn vào NotebookLM sử dụng phiên đăng nhập sẵn có của người dùng, dừng an toàn khi chưa đăng nhập hoặc giao diện thay đổi.
