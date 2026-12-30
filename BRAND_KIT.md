# SourceVault — Brand Kit

> **Tagline:** Multi-Source Knowledge Vault for NotebookLM  
> **Version:** 0.2.1  
> **Product Name:** SourceVault (`source-vault-notebooklm`)

---

## 1. Color Palette (Dark-First)

| Token | Hex | Tailwind Class | Usage |
| :--- | :--- | :--- | :--- |
| **Background Primary** | `#020617` | `bg-slate-950` | Main canvas (Popup & Side Panel) |
| **Surface Card** | `#0F172A` | `bg-slate-900` | Cards, panels, modals |
| **Border Subtle** | `#1E293B` | `border-slate-800` | Dividers, card borders |
| **Brand Primary (Indigo)** | `#6366F1` | `indigo-500` | Primary brand accent, logo frame, active focus |
| **GitHub Source** | `#0EA5E9` | `sky-500` | GitHub Vault switcher & repo badges |
| **YouTube Source** | `#E11D48` | `rose-600` | YouTube Vault switcher & video/channel/playlist badges |
| **NotebookLM Sync** | `#10B981` | `emerald-500` | Sync success, inserted status, NotebookLM actions |
| **Warning / Locked** | `#F59E0B` | `amber-500` | Priority medium/high accents, locked field indicators |
| **Text Primary** | `#F1F5F9` | `text-slate-100` | Headings, titles |
| **Text Muted** | `#94A3B8` | `text-slate-400` | Subtitles, metadata labels |

---

## 2. Logo & Extension Icons

- **Concept:** Rounded dark slate vault badge (`#0F172A`) framed with an Indigo accent (`#6366F1`), containing a central **Vault Core** node connected to multi-source nodes (**GitHub Sky** `#0EA5E9`, **YouTube Rose** `#E11D48`, **NotebookLM Emerald** `#10B981`).
- **Generated Assets:**
  - `public/icons/logo.svg` (Vector master)
  - `public/icons/icon16.png` (16×16 toolbar)
  - `public/icons/icon32.png` (32×32 Windows/Retina)
  - `public/icons/icon48.png` (48×48 Extensions page)
  - `public/icons/icon128.png` (128×128 Chrome Web Store / install dialog)

---

## 3. Typography & UI Voice

- **Primary UI Font:** System sans-serif (`Inter`, `-apple-system`, `Segoe UI`, `sans-serif`)
- **Code / IDs / Tags:** Monospace (`JetBrains Mono`, `Consolas`, monospace)
- **Voice & Tone:** Ngắn gọn, rõ ràng, định hướng hành động (tiếng Việt cho giao diện người dùng, tiếng Anh chuẩn cho schema/identifiers).
