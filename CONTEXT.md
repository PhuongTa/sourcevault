# Project Context: SourceVault for NotebookLM

> File context chuẩn cho dự án `source_vault_notebooklm`. Dùng làm ngữ cảnh nền (Level 1/2) cho các phiên làm việc tiếp theo của agent và nhà phát triển.

## 1. Tổng quan dự án

- **Tên dự án:** SourceVault for NotebookLM (`source_vault_notebooklm`)
- **Phiên bản hiện tại:** `0.2.1`
- **Loại sản phẩm:** Chrome Extension (Manifest V3)
- **Mục tiêu cốt lõi:** Xây dựng hệ thống quản lý tri thức đa nguồn (**GitHub Vault** & **YouTube Vault** tách biệt) dưới dạng JSON có cấu trúc, tự động làm giàu metadata, phân loại, tóm tắt, gắn thẻ và chèn hàng loạt vào **NotebookLM**.
- **Giá trị chính:**
  1. Thu thập và lưu trữ link GitHub repo nhanh chóng, chống trùng lặp.
  2. Tự động sinh các properties cần thiết để phân loại chi tiết (mục tiêu, category, VCO module, tags, metadata kỹ thuật).
  3. Phân loại nhóm tự động (auto-categorization) theo luật và ngữ cảnh, vẫn cho phép người dùng chỉnh tay và khóa field.
  4. Chọn nhiều repo (multi-select) và **chèn hàng loạt (batch insert)** vào một **NotebookLM** cụ thể do người dùng lựa chọn.

## 2. Chức năng cốt lõi (Core Features)

### 2.1. Thu thập & Chuẩn hóa Link GitHub
- Lấy URL GitHub repo từ tab hiện tại (1-click) hoặc nhập tay / dán nhiều link cùng lúc.
- Chuẩn hóa URL về dạng canonical: `https://github.com/<owner>/<repo>` (loại bỏ query string, hash, đường dẫn con không cần thiết như `/tree/main/...` trừ khi người dùng chủ động lưu ref).
- Kiểm tra trùng lặp theo khóa `owner/repo` (case-insensitive) trước khi thêm vào vault.

### 2.2. Tự tạo Properties & Phân loại tự động (Auto-Enrichment & Classification)
- Tự động lấy metadata từ GitHub (public GitHub REST API, tùy chọn PAT cá nhân để tăng rate limit, có fallback tối thiểu từ DOM/URL khi offline hoặc chạm rate limit):
  - `description`, `topics`, `language`, `stars`, `default_branch`, `license`, `pushed_at`, `archived`.
- Tự động sinh các trường phân loại phục vụ VCO:
  - `goal`: Mục tiêu sử dụng repo này (học pattern, tham chiếu kiến trúc, tích hợp tool, skill/prompt, automation...).
  - `category`: Nhóm chính (ví dụ: `agent-orchestration`, `context-engineering`, `chrome-extension`, `mcp-tools`, `ui-ux`, `automation`, `knowledge-management`, `other`).
  - `subcategories` & `tags`: Nhãn phụ chi tiết.
  - `vco_target`: Gắn với phần/khả năng nào của hệ thống VCO đang xây dựng.
  - `priority`: Mức độ ưu tiên (`high` | `medium` | `low`).
- Engine phân loại chạy theo pipeline:
  1. **Rule-based classifier** (deterministic, chạy local, miễn phí, nhanh) dựa trên keyword từ tên repo, description, topics, language.
  2. **(Mở rộng tùy chọn)** Adapter AI/LLM do người dùng tự cấu hình endpoint/key nếu muốn tóm tắt sâu hơn.
- **Bảo vệ dữ liệu người dùng:** Các trường người dùng đã sửa tay được ghi vào `user_locked_fields` để lần re-classify sau không ghi đè.

### 2.3. Quản lý danh sách JSON (JSON Vault)
- Lưu trữ **local-first** (không yêu cầu backend server trong MVP).
- CRUD đầy đủ: thêm, sửa, xóa, gắn ghi chú, chỉnh category/goal thủ công, chạy lại auto-classify.
- Lọc & tìm kiếm đa chiều: theo từ khóa, `category`, `vco_target`, `goal`, `language`, `priority`, trạng thái đồng bộ NotebookLM (`synced` / `unsynced` / `failed`).
- **Import / Export JSON:**
  - Export toàn bộ vault hoặc chỉ các mục đang lọc/được chọn.
  - Import có kiểm tra schema (`schema_version`), hỗ trợ chế độ **merge** (giữ nguyên `user_locked_fields`) và báo cáo số lượng thêm mới / cập nhật / bỏ qua.

### 2.4. Chọn nhiều & Chèn Batch vào NotebookLM
- Multi-select bằng checkbox, chọn tất cả theo bộ lọc hiện tại hoặc theo category/group.
- Quản lý danh sách **NotebookLM đích** (lưu tên gợi nhớ + URL/ID notebook do người dùng chọn).
- Thực thi chèn hàng loạt (batch queue):
  - Chạy trên tab NotebookLM đang mở hoặc mở đúng notebook người dùng chọn (dùng phiên đăng nhập hiện có của trình duyệt).
  - Có kiểm soát tốc độ (delay/throttle), hiển thị tiến độ từng link (`pending` → `inserting` → `inserted` / `failed` / `skipped`).
  - Hỗ trợ tạm dừng / hủy / thử lại các link lỗi.
  - Lưu lịch sử đồng bộ ngay trong từng bản ghi JSON (`notebooklm_sync`) để tránh chèn trùng vào cùng một notebook.

## 3. JSON Schema đề xuất

```json
{
  "schema_version": "1.0.0",
  "exported_at": "2026-12-28T08:48:00+07:00",
  "notebooks": [
    {
      "id": "nb_vco_core",
      "name": "VCO Core Research",
      "url": "https://notebooklm.google.com/notebook/<notebook-id>"
    }
  ],
  "repos": [
    {
      "id": "owner/repo",
      "url": "https://github.com/owner/repo",
      "owner": "owner",
      "repo": "repo",
      "title": "repo",
      "description": "Short repository description",
      "goal": "Tham khảo kiến trúc điều phối agent cho VCO",
      "category": "agent-orchestration",
      "subcategories": ["workflow", "multi-agent"],
      "tags": ["typescript", "orchestration"],
      "vco_target": "vco-delegate",
      "priority": "high",
      "github_meta": {
        "language": "TypeScript",
        "topics": ["ai-agents", "orchestration"],
        "stars": 1200,
        "default_branch": "main",
        "license": "MIT",
        "pushed_at": "2026-12-01T00:00:00Z",
        "archived": false
      },
      "auto_classified": {
        "confidence": 0.82,
        "rule_hits": ["topic:ai-agents", "keyword:orchestration"],
        "classified_at": "2026-12-28T08:48:00+07:00"
      },
      "user_locked_fields": ["goal", "priority"],
      "notebooklm_sync": [
        {
          "notebook_id": "nb_vco_core",
          "status": "inserted",
          "synced_at": "2026-12-28T08:50:00+07:00",
          "error": null
        }
      ],
      "notes": "",
      "created_at": "2026-12-28T08:48:00+07:00",
      "updated_at": "2026-12-28T08:50:00+07:00"
    }
  ]
}
```

## 4. Kiến trúc & Tech Stack đề xuất

- **Platform:** Chrome Extension **Manifest V3**
- **Ngôn ngữ & Build:** TypeScript, Vite (bundle extension MV3), React + Tailwind CSS (cho Side Panel & Popup gọn, dễ bảo trì).
- **UI Surface:**
  - **Popup:** Thao tác nhanh 1-click để lưu repo từ tab GitHub hiện tại và xem trạng thái nhanh.
  - **Side Panel:** Giao diện chính để quản lý danh sách JSON, lọc đa chiều, chỉnh sửa properties, multi-select và chạy batch insert vào NotebookLM.
- **Storage:** `chrome.storage.local` cho MVP (config, notebooks, vault vừa/nhỏ). Tách tầng `storage` qua interface để có thể nâng cấp sang `IndexedDB` nếu số lượng repo tăng lớn.
- **Cấu trúc thư mục dự kiến:**
  - `src/types/` — Định nghĩa schema `RepoEntry`, `NotebookTarget`, `VaultExport`, classification rules.
  - `src/capture/` — Lấy và chuẩn hóa URL GitHub từ tab hiện tại hoặc văn bản paste nhiều dòng.
  - `src/enrichment/` — GitHub API client + rule-based auto-classifier + tôn trọng `user_locked_fields`.
  - `src/storage/` — CRUD vault, deduplication, schema migration, JSON import/export.
  - `src/notebooklm/` — Batch queue runner, content script thao tác UI NotebookLM, **tách riêng `selectors.ts`**.
  - `src/ui/` — Popup, Side Panel, filter/search bar, bulk action bar, modal import/export.

## 5. Ràng buộc kỹ thuật & Nguyên tắc an toàn

1. **Local-first & Tối giản:** Không dựng backend server khi chưa thực sự cần; dữ liệu chính luôn xuất được thành file JSON sạch.
2. **Không hardcode bí mật:** Token/API key (nếu người dùng tự bật GitHub PAT hoặc LLM adapter) chỉ lưu cục bộ trong Settings, không commit vào source code.
3. **Cô lập DOM selectors của NotebookLM:** Mọi selector phục vụ chèn link tự động đặt tập trung tại `src/notebooklm/selectors.ts` kèm pre-flight check. Nếu giao diện NotebookLM thay đổi hoặc gặp lỗi phiên đăng nhập, dừng queue an toàn và báo rõ lý do cho người dùng.
4. **Không vượt rào bảo mật:** Tận dụng phiên đăng nhập sẵn có của người dùng trên trình duyệt; không tự động vượt CAPTCHA/anti-bot hoặc dùng endpoint nội bộ không được hỗ trợ.
5. **Chống mất dữ liệu:** Mọi thao tác import/migrate JSON đều phải validate schema trước khi ghi; không ghi đè field nằm trong `user_locked_fields`.
6. **Batch insert có kiểm soát:** Có delay hợp lý giữa các lần chèn, tránh spam UI, hỗ trợ dừng/tiếp tục và ghi nhận trạng thái từng item.

## 6. Lộ trình triển khai gợi ý

1. **Phase 1 — MVP Vault:** Khởi tạo Chrome Extension MV3, capture & chuẩn hóa link GitHub, CRUD JSON vault, deduplication, Import/Export JSON, giao diện Side Panel cơ bản.
2. **Phase 2 — Auto-Metadata & Auto-Categorization:** Tích hợp lấy metadata GitHub, xây rule engine phân loại tự động (`category`, `goal`, `vco_target`, `tags`), hỗ trợ `user_locked_fields`.
3. **Phase 3 — Batch Insert to NotebookLM:** Quản lý danh sách notebook đích, multi-select, batch queue runner, content script chèn nguồn, theo dõi `notebooklm_sync`.
4. **Phase 4 — Tối ưu cho VCO:** Presets lọc/export riêng cho từng luồng VCO, re-classify hàng loạt, phím tắt và báo cáo thống kê nhóm repo.

## 7. Trạng thái hiện tại

- **Phiên bản:** `0.2.1`
- **Tên dự án:** `source_vault_notebooklm`
- **Tính năng đã hoàn thành:**
  - **GitHub Vault (`github_vault_v1`):** Capture URL / quét tab, GitHub REST API + PAT tùy chọn, rule-based classifier, `user_locked_fields`, Import/Export JSON, đồng bộ đa Profile qua GitHub Secret Gist (`gistSync.ts` với `updated_at` cho NotebookLM targets & `cache: 'no-store'`).
  - **YouTube Vault (`youtube_vault_v1`):** Tách biệt hoàn toàn với GitHub; hỗ trợ Video, Kênh (`@handle`, `/channel/`, `/c/`, `/user/`), và Playlist; tự lấy metadata (HTML/oEmbed), tóm tắt gọn mô tả, phân loại 10 nhóm chuyên biệt, gắn thẻ tags, Import/Export JSON.
  - **NotebookLM Integration:** Quản lý danh sách NotebookLM đích (thêm, lấy từ tab đang mở, sửa tên inline, xóa) ở cả tab GitHub và YouTube; chèn nhanh 1-click và chèn hàng loạt (batch queue với pause/resume/cancel/retry).
  - **Brand Kit:** [BRAND_KIT.md](BRAND_KIT.md) & bộ icon MV3 tại `public/icons/`.
- **Kiểm thử:** `npm run typecheck`, `npm test` (10 file test, 39 tests pass), `npm run build` (`dist/`).
