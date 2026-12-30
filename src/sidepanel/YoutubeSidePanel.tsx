import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  ListVideo,
  Loader2,
  Lock,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Tv,
  Unlock,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import {
  extractYoutubeItemsFromText,
  extractYoutubeItemsFromUrls,
  type ParsedYoutubeUrl,
} from '../capture/youtubeUrl';
import { applyEnrichmentToYoutubeEntry } from '../enrichment/youtubeClassifier';
import { autoEnrichYoutubeEntry } from '../enrichment/youtubeEnrichHelper';
import {
  createBatchQueueRunner,
  getRepoSyncStatus,
  type BatchQueueController,
  type BatchQueueState,
} from '../notebooklm/batchQueue';
import { parseNotebookLmUrl } from '../notebooklm/notebookUrl';
import {
  findOrFocusNotebookTab,
  insertUrlIntoNotebookTab,
  pingNotebookTab,
} from '../notebooklm/tabClient';
import { mergeAndPushVaultToGist, updateVaultGist } from '../storage/gistSync';
import { canAutoSyncGist, loadSettings, saveSettings } from '../storage/settingsStorage';
import {
  addNotebookTarget,
  deleteNotebookTarget,
  loadVault,
  renameNotebookTarget,
  saveVault,
  subscribeVaultChanges,
} from '../storage/vaultStorage';
import {
  addYoutubeItemsToVault,
  buildYoutubeVaultExport,
  createEmptyYoutubeVault,
  deleteYoutubeItemsFromVault,
  loadYoutubeVault,
  mergeYoutubeVaultImport,
  parseAndValidateYoutubeImport,
  saveYoutubeVault,
  subscribeYoutubeVaultChanges,
  unlockYoutubeFields,
  updateYoutubeEntry,
  upsertYoutubeNotebookSyncRecord,
} from '../storage/youtubeStorage';
import type { NotebookTarget } from '../types/vault';
import {
  PRIORITIES,
  YOUTUBE_CATEGORIES,
  YOUTUBE_CATEGORY_LABELS,
  YOUTUBE_KINDS,
  YOUTUBE_KIND_LABELS,
  type Priority,
  type YoutubeCategoryId,
  type YoutubeEntry,
  type YoutubeKind,
  type YoutubeVaultData,
} from '../types/youtube';

interface ToastState {
  kind: 'ok' | 'warn' | 'err';
  text: string;
}

function KindBadge({ kind }: { kind: YoutubeKind }) {
  const icon =
    kind === 'video' ? (
      <Youtube className="h-3 w-3" />
    ) : kind === 'playlist' ? (
      <ListVideo className="h-3 w-3" />
    ) : (
      <Tv className="h-3 w-3" />
    );
  const color =
    kind === 'video'
      ? 'border-rose-800/60 bg-rose-950/70 text-rose-300'
      : kind === 'playlist'
        ? 'border-violet-800/60 bg-violet-950/70 text-violet-300'
        : 'border-amber-800/60 bg-amber-950/70 text-amber-300';
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${color}`}>
      {icon}
      {YOUTUBE_KIND_LABELS[kind]}
    </span>
  );
}

export function YoutubeSidePanel() {
  const [vault, setVault] = useState<YoutubeVaultData>(createEmptyYoutubeVault);
  const [notebooks, setNotebooks] = useState<NotebookTarget[]>([]);
  const [activeNotebookId, setActiveNotebookId] = useState('');
  const [toast, setToast] = useState<ToastState | null>(null);

  // Capture / Scan
  const [urlInput, setUrlInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scannedItems, setScannedItems] = useState<ParsedYoutubeUrl[] | null>(null);
  const [selectedScanIds, setSelectedScanIds] = useState<Set<string>>(new Set());

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | YoutubeKind>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | YoutubeCategoryId>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');
  const [syncFilter, setSyncFilter] = useState<'all' | 'synced' | 'unsynced' | 'failed'>('all');

  // Selection & UI
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedDescIds, setExpandedDescIds] = useState<Set<string>>(new Set());
  const [editingEntry, setEditingEntry] = useState<YoutubeEntry | null>(null);
  const [editForm, setEditForm] = useState({
    title: '',
    channel_name: '',
    category: 'other' as YoutubeCategoryId,
    priority: 'medium' as Priority,
    summary: '',
    description: '',
    tagsText: '',
    notes: '',
  });
  const [enrichingId, setEnrichingId] = useState<string | null>(null);

  // Batch NotebookLM
  const [forceReinsert, setForceReinsert] = useState(false);
  const [batchState, setBatchState] = useState<BatchQueueState | null>(null);
  const [notebookModalOpen, setNotebookModalOpen] = useState(false);
  const [nbNameInput, setNbNameInput] = useState('');
  const [nbUrlInput, setNbUrlInput] = useState('');
  const [editingNbId, setEditingNbId] = useState<string | null>(null);
  const [editingNbName, setEditingNbName] = useState('');
  const batchCtrlRef = useRef<BatchQueueController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      const [ytVault, ghVault] = await Promise.all([loadYoutubeVault(), loadVault()]);
      if (!active) return;
      setVault(ytVault);
      setNotebooks(ghVault.notebooks);
      if (ghVault.notebooks.length > 0) {
        setActiveNotebookId((prev) => prev || ghVault.notebooks[0].id);
      }
    }
    void init();
    const unsubYt = subscribeYoutubeVaultChanges((next) => {
      setVault(next);
    });
    const unsubNlm = subscribeVaultChanges((nextGh) => {
      setNotebooks(nextGh.notebooks);
      setActiveNotebookId((prev) =>
        prev && nextGh.notebooks.some((n) => n.id === prev)
          ? prev
          : nextGh.notebooks[0]?.id ?? '',
      );
    });
    return () => {
      active = false;
      unsubYt();
      unsubNlm();
    };
  }, []);

  async function persistVault(next: YoutubeVaultData) {
    setVault(next);
    await saveYoutubeVault(next);
  }

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vault.items.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false;
      if (syncFilter !== 'all' && activeNotebookId) {
        const st = getRepoSyncStatus(item, activeNotebookId);
        if (syncFilter === 'synced' && st !== 'inserted') return false;
        if (syncFilter === 'unsynced' && st === 'inserted') return false;
        if (syncFilter === 'failed' && st !== 'failed') return false;
      }
      if (!q) return true;
      const haystack = [
        item.title,
        item.channel_name,
        item.summary,
        item.description,
        item.notes,
        ...item.tags,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [vault.items, searchQuery, kindFilter, categoryFilter, priorityFilter, syncFilter, activeNotebookId]);

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((item) => selectedIds.has(item.id));

  function toggleSelectAllFiltered() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const item of filteredItems) next.delete(item.id);
      } else {
        for (const item of filteredItems) next.add(item.id);
      }
      return next;
    });
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleDesc(id: string) {
    setExpandedDescIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function addParsedItems(parsed: ParsedYoutubeUrl[]) {
    if (parsed.length === 0) {
      setToast({ kind: 'warn', text: 'Không tìm thấy link YouTube hợp lệ (video/kênh/playlist).' });
      return;
    }
    setAdding(true);
    setToast(null);
    try {
      const current = await loadYoutubeVault();
      const addedResult = addYoutubeItemsToVault(current, parsed);
      if (addedResult.added.length === 0) {
        setToast({ kind: 'warn', text: 'Tất cả link YouTube đều đã có trong Vault.' });
        return;
      }

      const enrichedMap = new Map<string, YoutubeEntry>();
      let remoteOk = 0;
      for (const item of addedResult.added) {
        const res = await autoEnrichYoutubeEntry(item);
        enrichedMap.set(item.id.toLowerCase(), res.entry);
        if (res.usedRemote) remoteOk += 1;
      }

      const nextVault: YoutubeVaultData = {
        ...addedResult.vault,
        items: addedResult.vault.items.map(
          (item) => enrichedMap.get(item.id.toLowerCase()) ?? item,
        ),
      };
      await persistVault(nextVault);
      setToast({
        kind: 'ok',
        text: `Đã thêm ${addedResult.added.length} mục YouTube (lấy metadata: ${remoteOk}/${addedResult.added.length}).`,
      });
    } catch {
      setToast({ kind: 'err', text: 'Thêm mục YouTube thất bại.' });
    } finally {
      setAdding(false);
    }
  }

  async function handleAddFromInput() {
    const parsed = extractYoutubeItemsFromText(urlInput);
    await addParsedItems(parsed);
    if (parsed.length > 0) setUrlInput('');
  }

  async function handleScanTabs() {
    if (scanning || adding) return;
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
      setToast({ kind: 'err', text: 'Không thể truy cập danh sách tab.' });
      return;
    }
    setScanning(true);
    try {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const urls = tabs.map((t) => t.url).filter((u): u is string => Boolean(u));
      const found = extractYoutubeItemsFromUrls(urls);
      const existing = new Set(vault.items.map((i) => i.id.toLowerCase()));
      setScannedItems(found);
      setSelectedScanIds(
        new Set(found.filter((i) => !existing.has(i.id.toLowerCase())).map((i) => i.id)),
      );
      if (found.length === 0) {
        setToast({ kind: 'warn', text: 'Không tìm thấy tab YouTube nào đang mở.' });
      }
    } finally {
      setScanning(false);
    }
  }

  async function handleReEnrich(entry: YoutubeEntry) {
    setEnrichingId(entry.id);
    try {
      const res = await autoEnrichYoutubeEntry(entry);
      const nextVault: YoutubeVaultData = {
        ...vault,
        items: vault.items.map((item) => (item.id === entry.id ? res.entry : item)),
      };
      await persistVault(nextVault);
      setToast({
        kind: res.usedRemote ? 'ok' : 'warn',
        text: res.usedRemote
          ? `Đã cập nhật metadata & phân loại "${res.entry.title}".`
          : `Đã chạy lại phân loại local cho "${res.entry.title}".`,
      });
    } finally {
      setEnrichingId(null);
    }
  }

  async function handleReclassifySelected() {
    const targets = vault.items.filter((i) => selectedIds.has(i.id));
    if (targets.length === 0) return;
    const nowIso = new Date().toISOString();
    const updatedMap = new Map<string, YoutubeEntry>();
    for (const item of targets) {
      const res = applyEnrichmentToYoutubeEntry(item, null, nowIso);
      updatedMap.set(item.id, res.entry);
    }
    const nextVault: YoutubeVaultData = {
      ...vault,
      items: vault.items.map((item) => updatedMap.get(item.id) ?? item),
    };
    await persistVault(nextVault);
    setToast({ kind: 'ok', text: `Đã phân loại lại ${targets.length} mục đã chọn.` });
  }

  async function handleDeleteSelected() {
    if (selectedIds.size === 0) return;
    const next = deleteYoutubeItemsFromVault(vault, [...selectedIds]);
    await persistVault(next);
    setSelectedIds(new Set());
    setToast({ kind: 'ok', text: `Đã xóa ${selectedIds.size} mục khỏi YouTube Vault.` });
  }

  function openEditModal(entry: YoutubeEntry) {
    setEditingEntry(entry);
    setEditForm({
      title: entry.title,
      channel_name: entry.channel_name,
      category: entry.category,
      priority: entry.priority,
      summary: entry.summary,
      description: entry.description,
      tagsText: entry.tags.join(', '),
      notes: entry.notes,
    });
  }

  async function handleSaveEdit() {
    if (!editingEntry) return;
    const tags = editForm.tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const nextVault = updateYoutubeEntry(vault, editingEntry.id, {
      title: editForm.title,
      channel_name: editForm.channel_name,
      category: editForm.category,
      priority: editForm.priority,
      summary: editForm.summary,
      description: editForm.description,
      tags,
      notes: editForm.notes,
    });
    await persistVault(nextVault);
    setEditingEntry(null);
    setToast({ kind: 'ok', text: 'Đã lưu chỉnh sửa & khóa các trường vừa sửa.' });
  }

  async function handleUnlockAll(entryId: string) {
    const next = unlockYoutubeFields(vault, entryId);
    await persistVault(next);
    if (editingEntry?.id === entryId) {
      const updated = next.items.find((i) => i.id === entryId) ?? null;
      setEditingEntry(updated);
    }
    setToast({ kind: 'ok', text: 'Đã mở khóa tất cả trường.' });
  }

  async function syncNotebooksWithGist(nextVault: Awaited<ReturnType<typeof loadVault>>, replaceRemote = false) {
    try {
      const settings = await loadSettings();
      if (!canAutoSyncGist(settings)) return;
      if (replaceRemote) {
        await updateVaultGist({
          pat: settings.githubPat,
          gistId: settings.gistId,
          vault: nextVault,
        });
      } else {
        const res = await mergeAndPushVaultToGist({
          pat: settings.githubPat,
          gistId: settings.gistId,
          localVault: nextVault,
        });
        const notebooksChanged =
          JSON.stringify(res.vault.notebooks) !== JSON.stringify(nextVault.notebooks);
        if (res.addedFromRemote > 0 || res.updatedFromRemote > 0 || notebooksChanged) {
          await saveVault(res.vault);
          setNotebooks(res.vault.notebooks);
        }
      }
      await saveSettings({ ...settings, lastSyncedAt: new Date().toISOString() });
    } catch {
      // Local save succeeded; GitHub tab shows sync status if needed
    }
  }

  async function handleAddNotebook() {
    const parsed = parseNotebookLmUrl(nbUrlInput);
    if (!parsed) {
      setToast({
        kind: 'err',
        text: 'URL NotebookLM không hợp lệ (cần dạng https://notebooklm.google.com/notebook/...).',
      });
      return;
    }
    const current = await loadVault();
    const next = addNotebookTarget(current, {
      id: parsed.id,
      name: nbNameInput.trim() || `Notebook ${parsed.id.slice(0, 8)}`,
      url: parsed.url,
    });
    await saveVault(next);
    setNotebooks(next.notebooks);
    setActiveNotebookId(parsed.id);
    setNbNameInput('');
    setNbUrlInput('');
    void syncNotebooksWithGist(next);
    setToast({ kind: 'ok', text: 'Đã thêm NotebookLM đích.' });
  }

  async function handleDeleteNotebook(notebookId: string) {
    const current = await loadVault();
    const next = deleteNotebookTarget(current, notebookId);
    await saveVault(next);
    setNotebooks(next.notebooks);
    if (activeNotebookId === notebookId) {
      setActiveNotebookId(next.notebooks[0]?.id ?? '');
    }
    void syncNotebooksWithGist(next, true);
    setToast({ kind: 'ok', text: 'Đã xóa NotebookLM đích.' });
  }

  async function handleRenameNotebook(notebookId: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const current = await loadVault();
    const next = renameNotebookTarget(current, notebookId, trimmed);
    await saveVault(next);
    setNotebooks(next.notebooks);
    setEditingNbId(null);
    void syncNotebooksWithGist(next);
    setToast({ kind: 'ok', text: `Đã đổi tên Notebook thành "${trimmed}".` });
  }

  async function handleUseCurrentNotebookTab() {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) return;
    const parsed = parseNotebookLmUrl(tab.url);
    if (!parsed) {
      setToast({ kind: 'warn', text: 'Tab hiện tại không phải trang NotebookLM.' });
      return;
    }
    setNbUrlInput(parsed.url);
    if (!nbNameInput.trim() && tab.title) {
      setNbNameInput(tab.title.replace(/\s*-\s*NotebookLM.*$/i, '').trim());
    }
  }

  async function handleStartBatchInsert(
    overrideItems?: YoutubeEntry[],
    skipAlreadyInserted = !forceReinsert,
  ) {
    const targetNotebook = notebooks.find((n) => n.id === activeNotebookId);
    if (!targetNotebook) {
      setNotebookModalOpen(true);
      setToast({
        kind: 'warn',
        text: 'Chưa có NotebookLM đích. Hãy thêm Notebook ở cửa sổ vừa mở.',
      });
      return;
    }
    const targetItems = overrideItems ?? vault.items.filter((i) => selectedIds.has(i.id));
    if (targetItems.length === 0) {
      setToast({ kind: 'warn', text: 'Hãy chọn ít nhất 1 mục YouTube để chèn vào NotebookLM.' });
      return;
    }

    const tab = await findOrFocusNotebookTab(targetNotebook.url);
    if (!tab?.id) {
      setToast({ kind: 'err', text: 'Không thể mở tab NotebookLM.' });
      return;
    }
    const ping = await pingNotebookTab(tab.id);
    if (!ping.ok) {
      setToast({
        kind: 'err',
        text: ping.message || 'Trang NotebookLM chưa sẵn sàng. Hãy đảm bảo đã đăng nhập.',
      });
      return;
    }

    let latestVault = vault;
    const { controller, promise } = createBatchQueueRunner({
      notebookId: targetNotebook.id,
      repos: targetItems,
      skipAlreadyInserted,
      insertFn: async (url) => insertUrlIntoNotebookTab(tab.id!, url),
      onItemUpdate: (item) => {
        if (item.status === 'inserted' || item.status === 'failed') {
          latestVault = upsertYoutubeNotebookSyncRecord(latestVault, item.repoId, {
            notebook_id: targetNotebook.id,
            status: item.status,
            synced_at: new Date().toISOString(),
            error: item.error,
          });
          void persistVault(latestVault);
        }
      },
      onStateChange: (nextState) => {
        setBatchState(nextState);
      },
    });
    batchCtrlRef.current = controller;
    const finalState = await promise;
    if (finalState.fatalError) {
      setToast({ kind: 'err', text: finalState.fatalError });
    } else if (!finalState.cancelled) {
      const okCount = finalState.items.filter((i) => i.status === 'inserted').length;
      setToast({
        kind: 'ok',
        text: `Hoàn tất chèn YouTube vào NotebookLM (${okCount}/${finalState.items.length} thành công).`,
      });
    }
  }

  function handleExportJson() {
    const data = buildYoutubeVaultExport(vault);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `youtube-vault-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportJson(file: File) {
    try {
      const text = await file.text();
      const incoming = parseAndValidateYoutubeImport(text);
      const merged = mergeYoutubeVaultImport(vault, incoming);
      await persistVault(merged.vault);
      setToast({
        kind: 'ok',
        text: `Import YouTube JSON: +${merged.addedCount} mới, ~${merged.updatedCount} cập nhật.`,
      });
    } catch (err) {
      setToast({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Import JSON thất bại.',
      });
    }
  }

  return (
    <div className="space-y-3">
      {toast && (
        <div
          className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
            toast.kind === 'ok'
              ? 'border-emerald-800/60 bg-emerald-950/60 text-emerald-300'
              : toast.kind === 'warn'
                ? 'border-amber-800/60 bg-amber-950/60 text-amber-300'
                : 'border-rose-800/60 bg-rose-950/60 text-rose-300'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="ml-2 opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Add YouTube URL(s) + Scan Tabs */}
      <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">
            Thêm Video / Kênh / Playlist YouTube
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
              title="Export YouTube JSON"
            >
              <Download className="h-3 w-3" />
              Export
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
              title="Import YouTube JSON"
            >
              <Upload className="h-3 w-3" />
              Import
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportJson(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <textarea
          rows={2}
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Dán 1 hoặc nhiều link YouTube (watch?v=..., youtu.be/..., @kenh, playlist?list=...)..."
          className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={adding || !urlInput.trim()}
            onClick={() => void handleAddFromInput()}
            className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
          >
            {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            {adding ? 'Đang lấy metadata...' : 'Thêm & Phân loại'}
          </button>
          <button
            type="button"
            disabled={scanning || adding}
            onClick={() => void handleScanTabs()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5 text-rose-400" />}
            Quét tab YouTube
          </button>
        </div>

        {scannedItems && scannedItems.length > 0 && (
          <div className="mt-2 space-y-2 rounded-md border border-slate-800 bg-slate-950/80 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-200">
                Tab YouTube đang mở ({scannedItems.length})
              </span>
              <button
                type="button"
                onClick={() => setScannedItems(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="max-h-32 space-y-1 overflow-y-auto">
              {scannedItems.map((item) => {
                const exists = vault.items.some((v) => v.id.toLowerCase() === item.id.toLowerCase());
                return (
                  <label
                    key={item.id}
                    className={`flex items-center justify-between gap-2 rounded px-1.5 py-1 text-[11px] ${
                      exists ? 'opacity-50' : 'cursor-pointer hover:bg-slate-900'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <input
                        type="checkbox"
                        disabled={exists}
                        checked={exists || selectedScanIds.has(item.id)}
                        onChange={() =>
                          setSelectedScanIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.id)) next.delete(item.id);
                            else next.add(item.id);
                            return next;
                          })
                        }
                      />
                      <KindBadge kind={item.kind} />
                      <span className="truncate text-slate-200">{item.url}</span>
                    </span>
                    {exists && <span className="text-[10px] text-emerald-400">Đã lưu</span>}
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              disabled={adding || selectedScanIds.size === 0}
              onClick={() => {
                const targets = scannedItems.filter((i) => selectedScanIds.has(i.id));
                void addParsedItems(targets).then(() => setScannedItems(null));
              }}
              className="w-full rounded bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              Thêm {selectedScanIds.size} mục đã chọn
            </button>
          </div>
        )}
      </section>

      {/* NotebookLM Batch Bar */}
      <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <BookOpen className="h-3.5 w-3.5 text-emerald-400" />
            <select
              value={activeNotebookId}
              onChange={(e) => setActiveNotebookId(e.target.value)}
              className="max-w-[180px] rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
            >
              {notebooks.length === 0 ? (
                <option value="">Chưa có Notebook đích</option>
              ) : (
                notebooks.map((nb) => (
                  <option key={nb.id} value={nb.id}>
                    {nb.name}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => setNotebookModalOpen(true)}
              className="shrink-0 text-[11px] font-medium text-sky-400 hover:underline"
              title="Thêm hoặc quản lý NotebookLM đích"
            >
              Quản lý
            </button>
            <label className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <input
                type="checkbox"
                checked={forceReinsert}
                onChange={(e) => setForceReinsert(e.target.checked)}
              />
              Chèn lại
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            {batchState?.running ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    batchState.paused
                      ? batchCtrlRef.current?.resume()
                      : batchCtrlRef.current?.pause()
                  }
                  className="inline-flex items-center gap-1 rounded border border-amber-700 bg-amber-950/60 px-2 py-1 text-[11px] text-amber-300"
                >
                  {batchState.paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                  {batchState.paused ? 'Tiếp tục' : 'Tạm dừng'}
                </button>
                <button
                  type="button"
                  onClick={() => batchCtrlRef.current?.cancel()}
                  className="inline-flex items-center gap-1 rounded border border-rose-700 bg-rose-950/60 px-2 py-1 text-[11px] text-rose-300"
                >
                  <Square className="h-3 w-3" />
                  Hủy
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => void handleStartBatchInsert()}
                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Send className="h-3 w-3" />
                Chèn NLM ({selectedIds.size})
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px]">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-300">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleSelectAllFiltered}
            />
            Chọn tất cả ({filteredItems.length}/{vault.items.length})
          </label>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={() => void handleReclassifySelected()}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              <Sparkles className="h-3 w-3 text-rose-400" />
              Phân loại lại
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={() => void handleDeleteSelected()}
              className="inline-flex items-center gap-1 rounded border border-rose-900/70 bg-rose-950/50 px-2 py-1 text-rose-300 hover:bg-rose-900/60 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              Xóa ({selectedIds.size})
            </button>
          </div>
        </div>
      </section>

      {/* Filters */}
      <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên video, kênh, mô tả, tóm tắt, #tag..."
            className="w-full rounded-md border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as 'all' | YoutubeKind)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="all">Loại: Tất cả</option>
            {YOUTUBE_KINDS.map((k) => (
              <option key={k} value={k}>
                {YOUTUBE_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | YoutubeCategoryId)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="all">Nhóm: Tất cả</option>
            {YOUTUBE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {YOUTUBE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | Priority)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="all">Ưu tiên: Tất cả</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={syncFilter}
            onChange={(e) =>
              setSyncFilter(e.target.value as 'all' | 'synced' | 'unsynced' | 'failed')
            }
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="all">NLM: Tất cả</option>
            <option value="unsynced">Chưa chèn</option>
            <option value="synced">Đã chèn</option>
            <option value="failed">Lỗi</option>
          </select>
        </div>
      </section>

      {/* Item List */}
      <section className="space-y-2">
        {filteredItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
            Chưa có mục YouTube nào khớp bộ lọc.
          </div>
        ) : (
          filteredItems.map((item) => {
            const checked = selectedIds.has(item.id);
            const descExpanded = expandedDescIds.has(item.id);
            const syncStatus = activeNotebookId
              ? getRepoSyncStatus(item, activeNotebookId)
              : null;

            return (
              <article
                key={item.id}
                className={`rounded-lg border p-3 transition ${
                  checked
                    ? 'border-rose-600/70 bg-rose-950/15'
                    : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(item.id)}
                    className="mt-1 h-3.5 w-3.5 shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-100 hover:text-rose-300"
                        >
                          <span className="line-clamp-2">{item.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                        </a>
                        {item.channel_name && (
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            Kênh:{' '}
                            {item.channel_url ? (
                              <a
                                href={item.channel_url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-sky-300 hover:underline"
                              >
                                {item.channel_name}
                              </a>
                            ) : (
                              <span className="text-slate-300">{item.channel_name}</span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={Boolean(batchState?.running)}
                          onClick={() => void handleStartBatchInsert([item], !forceReinsert)}
                          title="Chèn nhanh mục này vào NotebookLM"
                          className="rounded p-1 text-emerald-400 hover:bg-emerald-950/60 hover:text-emerald-300 disabled:opacity-40"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={enrichingId === item.id}
                          onClick={() => void handleReEnrich(item)}
                          title="Cập nhật metadata & phân loại lại"
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${enrichingId === item.id ? 'animate-spin' : ''}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          title="Chỉnh sửa"
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-[10px]">
                      <KindBadge kind={item.kind} />
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
                        {YOUTUBE_CATEGORY_LABELS[item.category]}
                      </span>
                      <span className="rounded bg-amber-950/80 px-1.5 py-0.5 capitalize text-amber-300">
                        {item.priority}
                      </span>
                      {item.youtube_meta.duration_text && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                          {item.youtube_meta.duration_text}
                        </span>
                      )}
                      {item.youtube_meta.view_count_text && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                          {item.youtube_meta.view_count_text} views
                        </span>
                      )}
                      {item.youtube_meta.subscriber_count_text && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                          {item.youtube_meta.subscriber_count_text}
                        </span>
                      )}
                      {item.youtube_meta.video_count !== null && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                          {item.youtube_meta.video_count} videos
                        </span>
                      )}
                      {syncStatus === 'inserted' && (
                        <span className="rounded bg-emerald-950/80 px-1.5 py-0.5 text-emerald-300">
                          NLM: Đã chèn
                        </span>
                      )}
                      {syncStatus === 'failed' && (
                        <span className="rounded bg-rose-950/80 px-1.5 py-0.5 text-rose-300">
                          NLM: Lỗi
                        </span>
                      )}
                      {item.user_locked_fields.length > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 text-amber-300">
                          <Lock className="h-2.5 w-2.5" />
                          {item.user_locked_fields.length}
                        </span>
                      )}
                    </div>

                    {item.summary && (
                      <p className="rounded bg-slate-950/60 px-2 py-1.5 text-[11px] leading-relaxed text-slate-200">
                        {item.summary}
                      </p>
                    )}

                    {item.description && (
                      <div>
                        <button
                          type="button"
                          onClick={() => toggleDesc(item.id)}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                        >
                          {descExpanded ? (
                            <>
                              <ChevronUp className="h-3 w-3" /> Ẩn mô tả gốc
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3 w-3" /> Xem mô tả gốc
                            </>
                          )}
                        </button>
                        {descExpanded && (
                          <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-2 font-sans text-[11px] text-slate-300">
                            {item.description}
                          </pre>
                        )}
                      </div>
                    )}

                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded border border-slate-700/80 bg-slate-950/60 px-1.5 py-0.5 text-[10px] text-slate-300"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Edit Modal */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3">
          <div className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h3 className="font-semibold text-slate-100">Chỉnh sửa mục YouTube</h3>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Tiêu đề</label>
                <input
                  type="text"
                  value={editForm.title}
                  onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Tên kênh</label>
                <input
                  type="text"
                  value={editForm.channel_name}
                  onChange={(e) => setEditForm((f) => ({ ...f, channel_name: e.target.value }))}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Phân loại</label>
                  <select
                    value={editForm.category}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, category: e.target.value as YoutubeCategoryId }))
                    }
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
                  >
                    {YOUTUBE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {YOUTUBE_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Ưu tiên</label>
                  <select
                    value={editForm.priority}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, priority: e.target.value as Priority }))
                    }
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Tóm tắt gọn</label>
                <textarea
                  rows={2}
                  value={editForm.summary}
                  onChange={(e) => setEditForm((f) => ({ ...f, summary: e.target.value }))}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Tags (cách nhau bằng dấu phẩy)</label>
                <input
                  type="text"
                  value={editForm.tagsText}
                  onChange={(e) => setEditForm((f) => ({ ...f, tagsText: e.target.value }))}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Mô tả gốc</label>
                <textarea
                  rows={3}
                  value={editForm.description}
                  onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Ghi chú</label>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 pt-3">
              {editingEntry.user_locked_fields.length > 0 ? (
                <button
                  type="button"
                  onClick={() => void handleUnlockAll(editingEntry.id)}
                  className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:underline"
                >
                  <Unlock className="h-3 w-3" />
                  Mở khóa ({editingEntry.user_locked_fields.length})
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                  <RotateCcw className="h-3 w-3" /> Tự động cập nhật khi re-classify
                </span>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="rounded border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveEdit()}
                  className="rounded bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500"
                >
                  Lưu thay đổi
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NotebookLM Management Modal */}
      {notebookModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3">
          <div className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h3 className="font-semibold text-slate-100">Quản lý NotebookLM đích</h3>
              <button
                type="button"
                onClick={() => setNotebookModalOpen(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] text-slate-400">Thêm Notebook mới</label>
                <button
                  type="button"
                  onClick={() => void handleUseCurrentNotebookTab()}
                  className="text-[11px] text-sky-400 hover:underline"
                >
                  Lấy từ tab đang mở
                </button>
              </div>
              <input
                type="text"
                value={nbNameInput}
                onChange={(e) => setNbNameInput(e.target.value)}
                placeholder="Tên gợi nhớ (vd: Nghiên cứu AI Agents)"
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              />
              <input
                type="text"
                value={nbUrlInput}
                onChange={(e) => setNbUrlInput(e.target.value)}
                placeholder="https://notebooklm.google.com/notebook/..."
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              />
              <button
                type="button"
                disabled={!nbUrlInput.trim()}
                onClick={() => void handleAddNotebook()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm NotebookLM
              </button>
            </div>

            <div className="space-y-1.5 border-t border-slate-800 pt-2">
              <p className="text-[11px] font-medium text-slate-300">
                Danh sách đã lưu ({notebooks.length})
              </p>
              {notebooks.length === 0 ? (
                <p className="text-[11px] text-slate-500">Chưa có NotebookLM nào.</p>
              ) : (
                <ul className="max-h-40 space-y-1 overflow-y-auto">
                  {notebooks.map((nb) => {
                    const isEditing = editingNbId === nb.id;
                    return (
                      <li
                        key={nb.id}
                        className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950 px-2 py-1.5"
                      >
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                autoFocus
                                value={editingNbName}
                                onChange={(e) => setEditingNbName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleRenameNotebook(nb.id, editingNbName);
                                  } else if (e.key === 'Escape') {
                                    setEditingNbId(null);
                                  }
                                }}
                                className="min-w-0 flex-1 rounded border border-sky-500 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => void handleRenameNotebook(nb.id, editingNbName)}
                                className="rounded bg-sky-500 px-1.5 py-0.5 text-[10px] font-semibold text-slate-950 hover:bg-sky-400"
                              >
                                Lưu
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingNbId(null)}
                                className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <>
                              <p className="truncate font-medium text-slate-200">{nb.name}</p>
                              <p className="truncate text-[10px] text-slate-500">{nb.url}</p>
                            </>
                          )}
                        </div>
                        {!isEditing && (
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNbId(nb.id);
                                setEditingNbName(nb.name);
                              }}
                              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                              title="Đổi tên Notebook"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteNotebook(nb.id)}
                              className="rounded p-1 text-rose-400 hover:bg-rose-950/60"
                              title="Xóa Notebook"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
