import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  ExternalLink,
  FolderGit2,
  Loader2,
  Lock,
  Maximize2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Star,
  Trash2,
  Unlock,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import { YoutubeSidePanel } from './YoutubeSidePanel';
import {
  extractGithubReposFromText,
  extractGithubReposFromUrls,
  type ParsedGithubRepo,
} from '../capture/githubUrl';
import { applyEnrichmentToRepo } from '../enrichment/classifier';
import { autoEnrichRepo } from '../enrichment/enrichHelper';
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
import {
  createVaultGist,
  extractGistId,
  mergeAndPushVaultToGist,
  pullAndMergeFromGist,
  updateVaultGist,
} from '../storage/gistSync';
import {
  canAutoSyncGist,
  loadSettings,
  saveSettings,
  type VaultSettings,
} from '../storage/settingsStorage';
import {
  addNotebookTarget,
  addReposToVault,
  buildVaultExport,
  createEmptyVault,
  deleteNotebookTarget,
  deleteReposFromVault,
  loadVault,
  mergeVaultImport,
  parseAndValidateImport,
  renameNotebookTarget,
  saveVault,
  subscribeVaultChanges,
  unlockRepoFields,
  updateRepoEntry,
  upsertNotebookSyncRecord,
} from '../storage/vaultStorage';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  PRIORITIES,
  type CategoryId,
  type NotebookTarget,
  type Priority,
  type RepoEntry,
  type VaultData,
} from '../types/vault';

interface ToastState {
  kind: 'ok' | 'warn' | 'err';
  text: string;
}

function formatCompactStars(stars: number): string {
  if (stars >= 1000) {
    return `${(stars / 1000).toFixed(stars >= 10000 ? 1 : 1).replace(/\.0$/, '')}k`;
  }
  return String(stars);
}

export function SidePanelApp() {
  const isFullPage = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('mode') === 'full';
  }, []);

  const [sourceMode, setSourceMode] = useState<'github' | 'youtube'>('github');
  const [vault, setVault] = useState<VaultData>(createEmptyVault);
  const [settings, setSettings] = useState<VaultSettings>({
    githubPat: '',
    gistId: '',
    autoSyncGist: true,
    lastSyncedAt: null,
  });
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'ok' | 'err'>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const settingsRef = useRef<VaultSettings>(settings);
  const syncTimerRef = useRef<number | null>(null);
  const pendingReplaceRemoteRef = useRef(false);
  const syncingRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [showAddBox, setShowAddBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [scanningTabs, setScanningTabs] = useState(false);
  const [scannedRepos, setScannedRepos] = useState<ParsedGithubRepo[] | null>(null);
  const [selectedScanIds, setSelectedScanIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryId | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all');
  const [syncFilter, setSyncFilter] = useState<'all' | 'synced' | 'unsynced' | 'failed'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [activeNotebookId, setActiveNotebookId] = useState<string>('');
  const [notebookModalOpen, setNotebookModalOpen] = useState(false);
  const [queueState, setQueueState] = useState<BatchQueueState | null>(null);
  const queueControllerRef = useRef<BatchQueueController | null>(null);
  const vaultRef = useRef<VaultData>(vault);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingRepo, setEditingRepo] = useState<RepoEntry | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [enrichingIds, setEnrichingIds] = useState<Set<string>>(new Set());
  const [bulkEnriching, setBulkEnriching] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    vaultRef.current = vault;
  }, [vault]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

  async function updateLastSynced(iso: string) {
    const nextSettings: VaultSettings = { ...settingsRef.current, lastSyncedAt: iso };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    await saveSettings(nextSettings);
  }

  async function runAutoPull(activeSettings: VaultSettings) {
    if (!canAutoSyncGist(activeSettings) || syncingRef.current) return;
    syncingRef.current = true;
    setSyncState('syncing');
    setSyncError(null);
    try {
      const result = await pullAndMergeFromGist({
        pat: activeSettings.githubPat,
        gistId: activeSettings.gistId,
        localVault: vaultRef.current,
      });
      const notebooksChanged =
        JSON.stringify(result.vault.notebooks) !== JSON.stringify(vaultRef.current.notebooks);
      if (result.addedFromRemote > 0 || result.updatedFromRemote > 0 || notebooksChanged) {
        vaultRef.current = result.vault;
        setVault(result.vault);
        await saveVault(result.vault);
        notify(
          'ok',
          `Đã tự đồng bộ từ Gist (+${result.addedFromRemote} mới, ${result.updatedFromRemote} cập nhật${notebooksChanged ? ', cập nhật Notebook' : ''}).`,
        );
      }
      await updateLastSynced(new Date().toISOString());
      setSyncState('ok');
    } catch (err) {
      setSyncState('err');
      setSyncError(err instanceof Error ? err.message : 'Đồng bộ Gist thất bại.');
    } finally {
      syncingRef.current = false;
    }
  }

  async function runPushSync(replaceRemote: boolean, showToast = false) {
    const currentSettings = settingsRef.current;
    if (!currentSettings.githubPat || !currentSettings.gistId) {
      if (showToast) {
        setSettingsOpen(true);
        notify('warn', 'Hãy cấu hình GitHub Token và Secret Gist ID trong Settings.');
      }
      return;
    }
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncState('syncing');
    setSyncError(null);
    try {
      if (replaceRemote) {
        await updateVaultGist({
          pat: currentSettings.githubPat,
          gistId: currentSettings.gistId,
          vault: vaultRef.current,
        });
        await updateLastSynced(new Date().toISOString());
        setSyncState('ok');
        if (showToast) notify('ok', 'Đã cập nhật Vault lên Secret Gist.');
      } else {
        const result = await mergeAndPushVaultToGist({
          pat: currentSettings.githubPat,
          gistId: currentSettings.gistId,
          localVault: vaultRef.current,
        });
        const notebooksChanged =
          JSON.stringify(result.vault.notebooks) !== JSON.stringify(vaultRef.current.notebooks);
        if (result.addedFromRemote > 0 || result.updatedFromRemote > 0 || notebooksChanged) {
          vaultRef.current = result.vault;
          setVault(result.vault);
          await saveVault(result.vault);
        }
        await updateLastSynced(new Date().toISOString());
        setSyncState('ok');
        if (showToast) {
          notify(
            'ok',
            `Đồng bộ Gist xong (+${result.addedFromRemote} mới, ${result.updatedFromRemote} cập nhật${notebooksChanged ? ', đã cập nhật Notebook' : ''}${result.pushed ? ', đã đẩy lên' : ''}).`,
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Đồng bộ Gist thất bại.';
      setSyncState('err');
      setSyncError(msg);
      if (showToast) notify('err', msg);
    } finally {
      syncingRef.current = false;
    }
  }

  function scheduleAutoPush(replaceRemote = false) {
    if (!canAutoSyncGist(settingsRef.current)) return;
    if (replaceRemote) pendingReplaceRemoteRef.current = true;
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      const shouldReplace = pendingReplaceRemoteRef.current;
      pendingReplaceRemoteRef.current = false;
      void runPushSync(shouldReplace, false);
    }, 2000);
  }

  useEffect(() => {
    Promise.all([loadVault(), loadSettings()])
      .then(([data, loadedSettings]) => {
        setVault(data);
        vaultRef.current = data;
        setSettings(loadedSettings);
        settingsRef.current = loadedSettings;
        if (data.notebooks.length > 0) {
          setActiveNotebookId(data.notebooks[0].id);
        }
        if (canAutoSyncGist(loadedSettings)) {
          void runAutoPull(loadedSettings);
        }
      })
      .finally(() => setLoading(false));

    const unsubscribe = subscribeVaultChanges((nextVault) => {
      vaultRef.current = nextVault;
      setVault(nextVault);
      setActiveNotebookId((prev) => {
        if (prev && nextVault.notebooks.some((nb) => nb.id === prev)) return prev;
        return nextVault.notebooks[0]?.id ?? '';
      });
    });

    return unsubscribe;
  }, []);

  async function handleReloadVault() {
    const [data, loadedSettings] = await Promise.all([loadVault(), loadSettings()]);
    vaultRef.current = data;
    setVault(data);
    setSettings(loadedSettings);
    if (!activeNotebookId && data.notebooks.length > 0) {
      setActiveNotebookId(data.notebooks[0].id);
    }
    notify('ok', `Đã tải lại danh sách (${data.repos.length} repo).`);
  }

  const activeNotebook = useMemo(
    () => vault.notebooks.find((nb) => nb.id === activeNotebookId) ?? null,
    [vault.notebooks, activeNotebookId],
  );

  const filteredRepos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vault.repos.filter((repo) => {
      if (categoryFilter !== 'all' && repo.category !== categoryFilter) return false;
      if (priorityFilter !== 'all' && repo.priority !== priorityFilter) return false;
      if (syncFilter !== 'all' && activeNotebookId) {
        const status = getRepoSyncStatus(repo, activeNotebookId);
        if (syncFilter === 'synced' && status !== 'inserted') return false;
        if (syncFilter === 'failed' && status !== 'failed') return false;
        if (syncFilter === 'unsynced' && status === 'inserted') return false;
      }
      if (!q) return true;
      return (
        repo.id.toLowerCase().includes(q) ||
        repo.title.toLowerCase().includes(q) ||
        repo.description.toLowerCase().includes(q) ||
        repo.goal.toLowerCase().includes(q) ||
        repo.vco_target.toLowerCase().includes(q) ||
        repo.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [vault.repos, searchQuery, categoryFilter, priorityFilter, syncFilter, activeNotebookId]);

  useEffect(() => {
    const visibleIds = new Set(filteredRepos.map((r) => r.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (visibleIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [filteredRepos]);

  function notify(kind: ToastState['kind'], text: string) {
    setToast({ kind, text });
  }

  async function persistVault(
    next: VaultData,
    options?: { skipAutoPush?: boolean; replaceRemote?: boolean },
  ) {
    vaultRef.current = next;
    setVault(next);
    await saveVault(next);
    if (!options?.skipAutoPush) {
      scheduleAutoPush(Boolean(options?.replaceRemote));
    }
  }

  async function handleSaveNotebook(name: string, rawUrl: string): Promise<string | null> {
    const parsed = parseNotebookLmUrl(rawUrl);
    if (!parsed) {
      return 'URL không hợp lệ. Hãy mở chi tiết 1 notebook (dạng https://notebooklm.google.com/notebook/<id>).';
    }
    const target: NotebookTarget = {
      id: parsed.id,
      name: name.trim() || `Notebook ${parsed.id.slice(0, 6)}`,
      url: parsed.url,
    };
    const next = addNotebookTarget(vaultRef.current, target);
    await persistVault(next);
    setActiveNotebookId(target.id);
    setNotebookModalOpen(false);
    notify('ok', `Đã lưu Notebook đích: ${target.name}.`);
    return null;
  }

  async function handleDeleteNotebook(notebookId: string) {
    const next = deleteNotebookTarget(vaultRef.current, notebookId);
    await persistVault(next, { replaceRemote: true });
    if (activeNotebookId === notebookId) {
      setActiveNotebookId(next.notebooks[0]?.id ?? '');
    }
    notify('ok', 'Đã xóa Notebook đích khỏi danh sách.');
  }

  async function handleRenameNotebook(notebookId: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const next = renameNotebookTarget(vaultRef.current, notebookId, trimmed);
    await persistVault(next);
    notify('ok', `Đã đổi tên Notebook thành "${trimmed}".`);
  }

  async function handleStartBatchInsert(targetRepos: RepoEntry[], skipAlreadyInserted = true) {
    if (!activeNotebook) {
      setNotebookModalOpen(true);
      notify('warn', 'Vui lòng chọn hoặc thêm một NotebookLM đích trước.');
      return;
    }
    if (targetRepos.length === 0) {
      notify('warn', 'Hãy chọn ít nhất 1 repo để chèn vào NotebookLM.');
      return;
    }
    if (queueState?.running) return;

    try {
      const tab = await findOrFocusNotebookTab(activeNotebook.url);
      if (!tab || tab.id === undefined) {
        if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
          await chrome.tabs.create({ url: activeNotebook.url });
        }
        notify('warn', `Đã mở ${activeNotebook.name}. Đợi trang tải xong rồi bấm Chèn lại.`);
        return;
      }

      const ping = await pingNotebookTab(tab.id);
      if (!ping.ok || !ping.ready) {
        notify('err', ping.message ?? 'Trang NotebookLM chưa sẵn sàng để chèn tự động.');
        return;
      }

      const tabId = tab.id;
      const { controller, promise } = createBatchQueueRunner({
        notebookId: activeNotebook.id,
        repos: targetRepos,
        delayMs: 1500,
        skipAlreadyInserted,
        insertFn: (url) => insertUrlIntoNotebookTab(tabId, url),
        onStateChange: (nextState) => setQueueState(nextState),
        onItemUpdate: (item) => {
          if (item.status === 'inserted' || item.status === 'failed') {
            const updated = upsertNotebookSyncRecord(vaultRef.current, item.repoId, {
              notebook_id: activeNotebook.id,
              status: item.status,
              synced_at: item.status === 'inserted' ? new Date().toISOString() : null,
              error: item.error,
            });
            void persistVault(updated);
          }
        },
      });

      queueControllerRef.current = controller;
      const finalState = await promise;
      queueControllerRef.current = null;

      const insertedCount = finalState.items.filter((i) => i.status === 'inserted').length;
      const failedCount = finalState.items.filter((i) => i.status === 'failed').length;
      const skippedCount = finalState.items.filter((i) => i.status === 'skipped').length;

      if (finalState.fatalError) {
        notify('err', `Đã dừng an toàn: ${finalState.fatalError}`);
      } else if (finalState.cancelled) {
        notify('warn', `Đã hủy batch (chèn: ${insertedCount}, bỏ qua: ${skippedCount}, lỗi: ${failedCount}).`);
      } else if (insertedCount === 0 && failedCount === 0 && skippedCount > 0) {
        notify(
          'warn',
          `${skippedCount} repo đang đánh dấu đã chèn (NLM). Nếu bạn đã xóa trong NotebookLM, bấm nút ↻ bên cạnh "Chèn" để ép chèn lại.`,
        );
      } else if (failedCount > 0) {
        notify('warn', `Hoàn tất batch: ${insertedCount} chèn thành công, ${failedCount} lỗi, ${skippedCount} bỏ qua.`);
      } else {
        notify('ok', `Hoàn tất batch: ${insertedCount} chèn thành công, ${skippedCount} bỏ qua.`);
      }
    } catch (err) {
      queueControllerRef.current = null;
      notify(
        'err',
        err instanceof Error ? `Lỗi khi chèn vào NotebookLM: ${err.message}` : 'Lỗi không xác định khi chèn.',
      );
    }
  }

  async function addAndEnrichParsedRepos(parsed: ParsedGithubRepo[]): Promise<boolean> {
    if (parsed.length === 0) {
      notify('warn', 'Không tìm thấy URL GitHub repo hợp lệ nào.');
      return false;
    }
    const result = addReposToVault(vaultRef.current, parsed);
    if (result.added.length === 0) {
      notify('warn', `Tất cả ${result.duplicates.length} repo đều đã tồn tại.`);
      return false;
    }
    // Instant rule-based pre-classification before GitHub API finishes
    const preClassified = result.added.map((repo) => applyEnrichmentToRepo(repo, null).repo);
    const preMap = new Map(preClassified.map((r) => [r.id.toLowerCase(), r]));
    const nextVault: VaultData = {
      ...result.vault,
      repos: result.vault.repos.map((r) => preMap.get(r.id.toLowerCase()) ?? r),
    };
    await persistVault(nextVault);
    const dupNote = result.duplicates.length > 0 ? ` (bỏ qua ${result.duplicates.length} trùng)` : '';
    notify('ok', `Đã thêm ${result.added.length} repo${dupNote} — đang tự lấy metadata & phân loại...`);
    void handleEnrichRepos(preClassified);
    return true;
  }

  async function handleAddFromPaste() {
    const parsed = extractGithubReposFromText(pasteText);
    const ok = await addAndEnrichParsedRepos(parsed);
    if (ok) setPasteText('');
  }

  async function handleScanWindowTabs() {
    if (scanningTabs) return;
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
      notify('err', 'Không thể truy cập danh sách tab trong cửa sổ.');
      return;
    }
    setScanningTabs(true);
    try {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const found = extractGithubReposFromUrls(tabs.map((t) => t.url));
      const existing = new Set(vaultRef.current.repos.map((r) => r.id.toLowerCase()));
      const newIds = new Set(
        found.filter((r) => !existing.has(r.id.toLowerCase())).map((r) => r.id),
      );
      setScannedRepos(found);
      setSelectedScanIds(newIds);
      if (found.length === 0) {
        notify('warn', 'Không tìm thấy tab GitHub repo nào trong cửa sổ hiện tại.');
      } else {
        notify('ok', `Đã quét ${found.length} tab GitHub (${newIds.size} mới).`);
      }
    } catch {
      notify('err', 'Quét các tab thất bại. Vui lòng thử lại.');
    } finally {
      setScanningTabs(false);
    }
  }

  async function handleAddScannedRepos() {
    if (!scannedRepos) return;
    const existing = new Set(vaultRef.current.repos.map((r) => r.id.toLowerCase()));
    const targets = scannedRepos.filter(
      (r) => selectedScanIds.has(r.id) && !existing.has(r.id.toLowerCase()),
    );
    if (targets.length === 0) {
      notify('warn', 'Hãy chọn ít nhất 1 repo mới để thêm.');
      return;
    }
    const ok = await addAndEnrichParsedRepos(targets);
    if (ok) {
      setScannedRepos(null);
      setSelectedScanIds(new Set());
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllFiltered() {
    const allSelected =
      filteredRepos.length > 0 && filteredRepos.every((r) => selectedIds.has(r.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        filteredRepos.forEach((r) => next.delete(r.id));
      } else {
        filteredRepos.forEach((r) => next.add(r.id));
      }
      return next;
    });
  }

  async function handleDeleteSelected() {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    const next = deleteReposFromVault(vault, Array.from(selectedIds));
    await persistVault(next, { replaceRemote: true });
    setSelectedIds(new Set());
    if (editingRepo && selectedIds.has(editingRepo.id)) {
      setEditingRepo(null);
    }
    notify('ok', `Đã xóa ${count} repo khỏi Vault.`);
  }

  function handleExportJson() {
    const ids = selectedIds.size > 0 ? Array.from(selectedIds) : undefined;
    const payload = buildVaultExport(vault, ids);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `github-vault-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('ok', `Đã xuất ${payload.repos.length} repo ra JSON.`);
  }

  async function handleImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const incoming = parseAndValidateImport(text);
      const merged = mergeVaultImport(vault, incoming);
      await persistVault(merged.vault);
      notify(
        'ok',
        `Import thành công: +${merged.addedCount} mới, ${merged.updatedCount} cập nhật, ${merged.skippedCount} bỏ qua.`,
      );
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Import JSON thất bại.');
    }
  }

  async function handleSaveEdit(updated: {
    title: string;
    goal: string;
    category: CategoryId;
    priority: Priority;
    vco_target: string;
    tags: string;
    notes: string;
  }) {
    if (!editingRepo) return;
    const parsedTags = updated.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const next = updateRepoEntry(vault, editingRepo.id, {
      title: updated.title.trim() || editingRepo.repo,
      goal: updated.goal.trim(),
      category: updated.category,
      priority: updated.priority,
      vco_target: updated.vco_target.trim(),
      tags: parsedTags,
      notes: updated.notes.trim(),
    });
    await persistVault(next);
    setEditingRepo(null);
    notify('ok', `Đã cập nhật ${editingRepo.id} (đã khóa các trường sửa tay).`);
  }

  async function handleUnlockAllFields(repoId: string) {
    const next = unlockRepoFields(vault, repoId);
    await persistVault(next);
    const updatedRepo = next.repos.find((r) => r.id.toLowerCase() === repoId.toLowerCase()) ?? null;
    setEditingRepo(updatedRepo);
    notify('ok', `Đã mở khóa toàn bộ trường cho ${repoId}.`);
  }

  async function handleSaveSettings(nextSettings: VaultSettings) {
    const normalized: VaultSettings = {
      ...nextSettings,
      gistId: extractGistId(nextSettings.gistId),
    };
    const saved = await saveSettings(normalized);
    settingsRef.current = saved;
    setSettings(saved);
    setSettingsOpen(false);
    setSyncError(null);
    if (canAutoSyncGist(saved)) {
      notify('ok', 'Đã lưu Settings — đang tự đồng bộ với Secret Gist...');
      void runPushSync(false, true);
    } else if (saved.githubPat) {
      notify('ok', 'Đã lưu GitHub PAT cục bộ.');
    } else {
      notify('ok', 'Đã xóa GitHub PAT khỏi Settings.');
    }
  }

  async function handleEnrichRepos(targetRepos: RepoEntry[]) {
    if (targetRepos.length === 0 || bulkEnriching) return;
    const isBulk = targetRepos.length > 1;
    if (isBulk) setBulkEnriching(true);

    setEnrichingIds((prev) => {
      const next = new Set(prev);
      targetRepos.forEach((r) => next.add(r.id));
      return next;
    });

    const updatedMap = new Map<string, RepoEntry>();
    let okCount = 0;
    let fallbackCount = 0;
    let skippedLockedTotal = 0;
    let rateLimitedMsg: string | null = null;

    try {
      for (const repo of targetRepos) {
        if (rateLimitedMsg) {
          const fallback = applyEnrichmentToRepo(repo, null);
          updatedMap.set(repo.id.toLowerCase(), fallback.repo);
          skippedLockedTotal += fallback.skippedLockedFields.length;
          fallbackCount += 1;
          continue;
        }

        const result = await autoEnrichRepo(repo, settings.githubPat);
        updatedMap.set(repo.id.toLowerCase(), result.repo);
        skippedLockedTotal += result.skippedLockedFields.length;
        if (result.usedApi) {
          okCount += 1;
        } else {
          if (result.rateLimited && result.errorMessage) {
            rateLimitedMsg = result.errorMessage;
          }
          fallbackCount += 1;
        }
      }

      const nextVault: VaultData = {
        ...vaultRef.current,
        repos: vaultRef.current.repos.map((r) => updatedMap.get(r.id.toLowerCase()) ?? r),
      };
      await persistVault(nextVault);

      const lockNote = skippedLockedTotal > 0 ? ` • giữ nguyên ${skippedLockedTotal} field đã khóa` : '';
      if (rateLimitedMsg) {
        notify(
          'warn',
          `${rateLimitedMsg} (API: ${okCount}, rule-only: ${fallbackCount}${lockNote})`,
        );
      } else if (fallbackCount > 0) {
        notify(
          'warn',
          `Đã phân loại ${okCount + fallbackCount} repo (API: ${okCount}, rule-only: ${fallbackCount}${lockNote}).`,
        );
      } else {
        notify('ok', `Đã lấy metadata & phân loại ${okCount} repo${lockNote}.`);
      }
    } finally {
      if (isBulk) setBulkEnriching(false);
      setEnrichingIds((prev) => {
        const next = new Set(prev);
        targetRepos.forEach((r) => next.delete(r.id));
        return next;
      });
    }
  }

  const categoryCounts = useMemo(() => {
    const counts = new Map<CategoryId, number>();
    for (const repo of vault.repos) {
      counts.set(repo.category, (counts.get(repo.category) ?? 0) + 1);
    }
    return counts;
  }, [vault.repos]);

  const inventoryStats = useMemo(() => {
    let synced = 0;
    let failed = 0;
    let archived = 0;
    for (const repo of vault.repos) {
      if (repo.github_meta.archived) archived += 1;
      if (activeNotebookId) {
        const s = getRepoSyncStatus(repo, activeNotebookId);
        if (s === 'inserted') synced += 1;
        else if (s === 'failed') failed += 1;
      }
    }
    return {
      total: vault.repos.length,
      synced,
      unsynced: Math.max(0, vault.repos.length - synced),
      failed,
      archived,
    };
  }, [vault.repos, activeNotebookId]);

  const totalPages = Math.max(1, Math.ceil(filteredRepos.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRepos = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRepos.slice(start, start + pageSize);
  }, [filteredRepos, safePage, pageSize]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, categoryFilter, priorityFilter, syncFilter, pageSize]);

  function handleOpenFullPage() {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getURL && chrome.tabs?.create) {
      void chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html?mode=full') });
    } else if (typeof window !== 'undefined') {
      window.open(`${window.location.pathname}?mode=full`, '_blank');
    }
  }

  const allFilteredSelected =
    filteredRepos.length > 0 && filteredRepos.every((r) => selectedIds.has(r.id));

  const selectedSyncedCount = useMemo(() => {
    if (!activeNotebookId || selectedIds.size === 0) return 0;
    return vault.repos.filter(
      (r) => selectedIds.has(r.id) && getRepoSyncStatus(r, activeNotebookId) === 'inserted',
    ).length;
  }, [vault.repos, selectedIds, activeNotebookId]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-10 border-b border-slate-800/80 bg-slate-950/95 px-3 py-2 backdrop-blur">
        <div className={`${isFullPage ? 'mx-auto max-w-5xl' : ''} mb-2 flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1`}>
          <button
            type="button"
            onClick={() => setSourceMode('github')}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md py-1 text-[11px] font-medium transition ${
              sourceMode === 'github'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FolderGit2 className="h-3.5 w-3.5" />
            GitHub Vault
          </button>
          <button
            type="button"
            onClick={() => setSourceMode('youtube')}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md py-1 text-[11px] font-medium transition ${
              sourceMode === 'youtube'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Youtube className="h-3.5 w-3.5" />
            YouTube Vault
          </button>
        </div>

        <div className={`${isFullPage ? 'mx-auto max-w-5xl' : ''} flex items-center justify-between gap-2`}>
          <div className="flex min-w-0 items-center gap-2">
            <FolderGit2 className="h-4 w-4 shrink-0 text-sky-400" />
            <div className="min-w-0">
              <h1 className="truncate text-xs font-semibold leading-tight">
                GitHub Vault {isFullPage ? 'Manager' : ''}
              </h1>
              <p className="truncate text-[10px] text-slate-400">
                {inventoryStats.total} repo
                {activeNotebookId && ` • ${inventoryStats.synced}/${inventoryStats.total} sync`}
                {selectedIds.size > 0 && ` • ${selectedIds.size} chọn`}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleImportFile}
            />
            {!isFullPage && (
              <button
                type="button"
                onClick={handleOpenFullPage}
                className="inline-flex items-center rounded border border-slate-700/80 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-slate-100"
                title="Mở trang quản lý đầy đủ"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleReloadVault()}
              className="inline-flex items-center rounded border border-slate-700/80 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-slate-100"
              title="Tải lại danh sách từ bộ nhớ"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setShowAddBox((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-1 text-[10px] font-medium ${
                showAddBox
                  ? 'border-sky-600 bg-sky-950/60 text-sky-300'
                  : 'border-slate-700/80 bg-slate-900 text-slate-200 hover:bg-slate-800'
              }`}
              title="Dán thêm URL GitHub repo"
            >
              <Plus className="h-3 w-3" />
              {isFullPage ? 'Thêm repo' : ''}
            </button>
            <button
              type="button"
              onClick={() => void runPushSync(false, true)}
              disabled={syncState === 'syncing'}
              className={`inline-flex items-center rounded border p-1.5 hover:bg-slate-800 disabled:opacity-60 ${
                syncState === 'err'
                  ? 'border-rose-700/70 bg-rose-950/30 text-rose-300'
                  : canAutoSyncGist(settings)
                    ? 'border-sky-700/70 bg-sky-950/30 text-sky-300'
                    : 'border-slate-700/80 bg-slate-900 text-slate-400'
              }`}
              title={
                syncState === 'syncing'
                  ? 'Đang đồng bộ Gist...'
                  : syncState === 'err'
                    ? `Lỗi sync: ${syncError ?? 'Không xác định'} (bấm để thử lại)`
                    : canAutoSyncGist(settings)
                      ? `Tự đồng bộ Gist đang bật${settings.lastSyncedAt ? ` (lần cuối: ${new Date(settings.lastSyncedAt).toLocaleTimeString('vi-VN')})` : ''} — bấm để đồng bộ ngay`
                      : 'Chưa cấu hình Secret Gist Sync (bấm để mở Settings)'
              }
            >
              {syncState === 'syncing' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : canAutoSyncGist(settings) ? (
                <Cloud className="h-3 w-3" />
              ) : (
                <CloudOff className="h-3 w-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center rounded border p-1.5 hover:bg-slate-800 ${
                settings.githubPat
                  ? 'border-emerald-700/70 bg-emerald-950/30 text-emerald-300'
                  : 'border-slate-700/80 bg-slate-900 text-slate-300'
              }`}
              title={settings.githubPat ? 'Settings (đã cấu hình GitHub PAT)' : 'Settings (GitHub PAT tùy chọn)'}
            >
              <Settings className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center rounded border border-slate-700/80 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-slate-100"
              title="Import JSON"
            >
              <Upload className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-0.5 rounded border border-slate-700/80 bg-slate-900 px-1.5 py-1 text-[10px] text-slate-200 hover:bg-slate-800"
              title={selectedIds.size > 0 ? 'Xuất các mục đã chọn' : 'Xuất toàn bộ JSON'}
            >
              <Download className="h-3 w-3" />
              {selectedIds.size > 0 ? selectedIds.size : ''}
            </button>
          </div>
        </div>

        {toast && (
          <div
            className={`${isFullPage ? 'mx-auto max-w-5xl' : ''} mt-1.5 flex items-center justify-between gap-2 rounded px-2 py-1 text-[10px] ${
              toast.kind === 'ok'
                ? 'bg-emerald-950/80 text-emerald-300'
                : toast.kind === 'warn'
                  ? 'bg-amber-950/80 text-amber-300'
                  : 'bg-rose-950/80 text-rose-300'
            }`}
          >
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </header>

      {sourceMode === 'youtube' ? (
        <main className={`${isFullPage ? 'mx-auto w-full max-w-5xl' : ''} flex-1 space-y-2 p-2.5`}>
          <YoutubeSidePanel />
        </main>
      ) : (
        <main className={`${isFullPage ? 'mx-auto w-full max-w-5xl' : ''} flex-1 space-y-2 p-2.5`}>
        {(showAddBox || vault.repos.length === 0) && (
          <section className="space-y-2 rounded-md border border-slate-800 bg-slate-900/50 p-2">
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={2}
              placeholder="Dán 1 hoặc nhiều URL GitHub repo (mỗi dòng 1 link)..."
              className="w-full resize-none rounded border border-slate-700/80 bg-slate-950 px-2 py-1 text-[11px] text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                disabled={scanningTabs}
                onClick={() => void handleScanWindowTabs()}
                className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                title="Quét tất cả tab GitHub repo đang mở trong cửa sổ này"
              >
                {scanningTabs ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <ScanSearch className="h-3 w-3 text-sky-400" />
                )}
                Quét các tab
              </button>
              <div className="flex items-center gap-1.5">
                {vault.repos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAddBox(false)}
                    className="rounded px-2 py-1 text-[10px] text-slate-400 hover:bg-slate-800"
                  >
                    Đóng
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddFromPaste}
                  className="inline-flex items-center gap-1 rounded bg-sky-500 px-2.5 py-1 text-[10px] font-semibold text-slate-950 hover:bg-sky-400"
                >
                  <Plus className="h-3 w-3" />
                  Thêm & Phân loại
                </button>
              </div>
            </div>

            {scannedRepos && scannedRepos.length > 0 && (() => {
              const existingSet = new Set(vault.repos.map((r) => r.id.toLowerCase()));
              const newItems = scannedRepos.filter((r) => !existingSet.has(r.id.toLowerCase()));
              const allNewSelected =
                newItems.length > 0 && newItems.every((r) => selectedScanIds.has(r.id));
              return (
                <div className="space-y-1.5 rounded border border-slate-700/70 bg-slate-950/70 p-2">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-medium text-slate-200">
                      Tìm thấy {scannedRepos.length} tab GitHub ({newItems.length} mới)
                    </span>
                    <div className="flex items-center gap-2">
                      {newItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedScanIds(
                              allNewSelected ? new Set() : new Set(newItems.map((r) => r.id)),
                            )
                          }
                          className="text-sky-400 hover:underline"
                        >
                          {allNewSelected ? 'Bỏ chọn' : 'Chọn mới'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setScannedRepos(null);
                          setSelectedScanIds(new Set());
                        }}
                        className="text-slate-400 hover:text-slate-200"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <ul className="max-h-36 space-y-0.5 overflow-y-auto">
                    {scannedRepos.map((repo) => {
                      const isExisting = existingSet.has(repo.id.toLowerCase());
                      const checked = selectedScanIds.has(repo.id);
                      return (
                        <li
                          key={repo.id}
                          className={`flex items-center gap-1.5 rounded px-1 py-0.5 text-[10px] ${
                            isExisting ? 'opacity-50' : 'hover:bg-slate-800/70'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={isExisting}
                            checked={!isExisting && checked}
                            onChange={() =>
                              setSelectedScanIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(repo.id)) next.delete(repo.id);
                                else next.add(repo.id);
                                return next;
                              })
                            }
                            className="h-3 w-3 shrink-0 rounded border-slate-600 bg-slate-900 accent-sky-500"
                          />
                          <span className="min-w-0 flex-1 truncate text-sky-300">{repo.id}</span>
                          {isExisting && (
                            <span className="shrink-0 rounded bg-slate-800 px-1 py-0 text-[9px] text-slate-400">
                              đã có
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={selectedScanIds.size === 0}
                      onClick={() => void handleAddScannedRepos()}
                      className="inline-flex items-center gap-1 rounded bg-sky-500 px-2.5 py-1 text-[10px] font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      <Plus className="h-3 w-3" />
                      Thêm {selectedScanIds.size} repo đã quét
                    </button>
                  </div>
                </div>
              );
            })()}
          </section>
        )}

        <section className="space-y-1.5">
          <div className="flex items-center gap-1.5 rounded-md border border-slate-800/80 bg-slate-900/40 px-2 py-1.5">
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            <select
              value={activeNotebookId}
              onChange={(e) => setActiveNotebookId(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-100 focus:outline-none"
            >
              <option value="" className="bg-slate-900">-- Chọn NotebookLM đích --</option>
              {vault.notebooks.map((nb) => (
                <option key={nb.id} value={nb.id} className="bg-slate-900">
                  {nb.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setNotebookModalOpen(true)}
              className="shrink-0 text-[10px] text-sky-400 hover:underline"
              title="Quản lý danh sách NotebookLM đích"
            >
              Quản lý
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0 || Boolean(queueState?.running)}
              onClick={() => {
                const targets = vault.repos.filter((r) => selectedIds.has(r.id));
                void handleStartBatchInsert(targets, true);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded bg-emerald-500 px-2 py-1 text-[10px] font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
              title="Chèn các repo đã chọn (tự bỏ qua repo đã đánh dấu NLM)"
            >
              <Send className="h-2.5 w-2.5" />
              Chèn ({selectedIds.size})
            </button>
            {selectedSyncedCount > 0 && (
              <button
                type="button"
                disabled={Boolean(queueState?.running)}
                onClick={() => {
                  const targets = vault.repos.filter((r) => selectedIds.has(r.id));
                  void handleStartBatchInsert(targets, false);
                }}
                className="inline-flex shrink-0 items-center rounded border border-amber-600/70 bg-amber-950/50 p-1 text-amber-300 hover:bg-amber-900/60 disabled:opacity-40"
                title={`Ép chèn lại ${selectedIds.size} repo (bỏ qua trạng thái đã sync)`}
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>

          {queueState && (
            <div className="rounded-md border border-sky-800/70 bg-sky-950/30 px-2 py-1.5 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-sky-300">
                  {queueState.running
                    ? queueState.paused
                      ? 'Đang tạm dừng...'
                      : 'Đang chèn vào NotebookLM...'
                    : queueState.fatalError
                      ? 'Queue dừng do lỗi'
                      : 'Kết quả batch'}
                </span>
                <div className="flex items-center gap-1">
                  {queueState.running && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          queueState.paused
                            ? queueControllerRef.current?.resume()
                            : queueControllerRef.current?.pause()
                        }
                        className="rounded border border-slate-600 bg-slate-900 p-0.5 text-slate-200 hover:bg-slate-800"
                        title={queueState.paused ? 'Tiếp tục' : 'Tạm dừng'}
                      >
                        {queueState.paused ? (
                          <Play className="h-2.5 w-2.5" />
                        ) : (
                          <Pause className="h-2.5 w-2.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => queueControllerRef.current?.cancel()}
                        className="rounded border border-rose-700/70 bg-rose-950/60 p-0.5 text-rose-300 hover:bg-rose-900/60"
                        title="Hủy queue"
                      >
                        <Square className="h-2.5 w-2.5" />
                      </button>
                    </>
                  )}
                  {!queueState.running &&
                    queueState.items.some((i) => i.status === 'failed') && (
                      <button
                        type="button"
                        onClick={() => {
                          const failedIds = new Set(
                            queueState.items
                              .filter((i) => i.status === 'failed')
                              .map((i) => i.repoId),
                          );
                          const retryRepos = vault.repos.filter((r) => failedIds.has(r.id));
                          void handleStartBatchInsert(retryRepos, false);
                        }}
                        className="inline-flex items-center gap-0.5 rounded border border-amber-700/70 bg-amber-950/60 px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-amber-900/60"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        Thử lại
                      </button>
                    )}
                  {!queueState.running && (
                    <button
                      type="button"
                      onClick={() => setQueueState(null)}
                      className="text-slate-400 hover:text-slate-200"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-1 flex flex-wrap gap-2 text-[10px]">
                <span className="text-emerald-300">
                  OK: {queueState.items.filter((i) => i.status === 'inserted').length}
                </span>
                <span className="text-slate-400">
                  Bỏ qua: {queueState.items.filter((i) => i.status === 'skipped').length}
                </span>
                <span className="text-rose-300">
                  Lỗi: {queueState.items.filter((i) => i.status === 'failed').length}
                </span>
                <span className="text-sky-300">
                  Chờ: {queueState.items.filter((i) => i.status === 'pending' || i.status === 'inserting').length}
                </span>
              </div>
              {queueState.items.some((i) => i.status === 'failed' && i.error) && (
                <ul className="mt-1 space-y-0.5 border-t border-sky-900/60 pt-1 text-[10px] text-rose-300">
                  {queueState.items
                    .filter((i) => i.status === 'failed' && i.error)
                    .slice(0, 3)
                    .map((i) => (
                      <li key={i.repoId} className="truncate" title={i.error ?? undefined}>
                        • {i.repoId}: {i.error}
                      </li>
                    ))}
                </ul>
              )}
            </div>
          )}

          {vault.repos.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`rounded-full px-2 py-0.5 text-[10px] transition ${
                  categoryFilter === 'all'
                    ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/50'
                    : 'bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                Tất cả ({vault.repos.length})
              </button>
              {CATEGORIES.filter((cat) => (categoryCounts.get(cat) ?? 0) > 0).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(categoryFilter === cat ? 'all' : cat)}
                  className={`rounded-full px-2 py-0.5 text-[10px] transition ${
                    categoryFilter === cat
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/50'
                      : 'bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {CATEGORY_LABELS[cat]} ({categoryCounts.get(cat)})
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm repo, tag, mô tả..."
                className="w-full rounded border border-slate-800 bg-slate-900 py-1 pl-7 pr-2 text-[11px] text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as Priority | 'all')}
              className="rounded border border-slate-800 bg-slate-900 px-1.5 py-1 text-[10px] capitalize text-slate-200 focus:border-sky-500 focus:outline-none"
            >
              <option value="all">Priority</option>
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
              disabled={!activeNotebookId}
              className="rounded border border-slate-800 bg-slate-900 px-1.5 py-1 text-[10px] text-slate-200 focus:border-sky-500 focus:outline-none disabled:opacity-40"
            >
              <option value="all">Sync</option>
              <option value="synced">Synced ({inventoryStats.synced})</option>
              <option value="unsynced">Chờ ({inventoryStats.unsynced})</option>
              <option value="failed">Lỗi ({inventoryStats.failed})</option>
            </select>
          </div>
        </section>

        <section className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-1.5 text-[10px] text-slate-400">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleSelectAllFiltered}
              className="h-3 w-3 rounded border-slate-600 bg-slate-900 accent-sky-500"
            />
            Chọn tất cả ({filteredRepos.length})
          </label>
          <div className="flex items-center gap-1">
            {filteredRepos.length > 0 && (
              <button
                type="button"
                disabled={bulkEnriching}
                onClick={() => {
                  const targets =
                    selectedIds.size > 0
                      ? vault.repos.filter((r) => selectedIds.has(r.id))
                      : filteredRepos;
                  void handleEnrichRepos(targets);
                }}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-sky-400 hover:bg-sky-950/60 disabled:opacity-50"
                title="Cập nhật metadata & phân loại lại theo quy tắc mới"
              >
                {bulkEnriching ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                ) : (
                  <Sparkles className="h-2.5 w-2.5" />
                )}
                {selectedIds.size > 0 ? `Phân loại (${selectedIds.size})` : 'Phân loại lại'}
              </button>
            )}
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-rose-400 hover:bg-rose-950/60"
              >
                <Trash2 className="h-2.5 w-2.5" />
                Xóa ({selectedIds.size})
              </button>
            )}
          </div>
        </section>

        {loading ? (
          <p className="py-8 text-center text-[11px] text-slate-500">Đang tải...</p>
        ) : filteredRepos.length === 0 ? (
          <div className="rounded-md border border-dashed border-slate-800 py-8 text-center text-[11px] text-slate-500">
            Chưa có repo nào khớp bộ lọc.
          </div>
        ) : (
          <>
            <ul className="divide-y divide-slate-800/70 rounded-md border border-slate-800/80 bg-slate-900/30">
              {pagedRepos.map((repo) => {
                const syncStatus = activeNotebookId ? getRepoSyncStatus(repo, activeNotebookId) : null;
                const isSelected = selectedIds.has(repo.id);
                return (
                  <li
                    key={repo.id}
                    className={`flex items-start gap-2 px-2 py-1.5 transition ${
                      isSelected ? 'bg-sky-950/25' : 'hover:bg-slate-900/70'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(repo.id)}
                      className="mt-1 h-3 w-3 shrink-0 rounded border-slate-600 bg-slate-900 accent-sky-500 sm:mt-0 sm:self-center"
                    />
                    <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-2.5">
                      {/* Repo identity */}
                      <div className="flex items-center justify-between gap-1.5 sm:w-[210px] sm:shrink-0 sm:justify-start lg:w-[240px]">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <a
                            href={repo.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-medium text-sky-300 hover:underline"
                          >
                            <span className="truncate">{repo.id}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-50" />
                          </a>
                          {repo.github_meta.stars !== null && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-[9.5px] text-amber-300/80">
                              <Star className="h-2.5 w-2.5" />
                              {formatCompactStars(repo.github_meta.stars)}
                            </span>
                          )}
                          {syncStatus === 'inserted' && (
                            <span className="shrink-0 rounded bg-emerald-950/80 px-1 py-0 text-[9px] text-emerald-300">
                              NLM
                            </span>
                          )}
                          {syncStatus === 'failed' && (
                            <span className="shrink-0 rounded bg-rose-950/80 px-1 py-0 text-[9px] text-rose-300">
                              lỗi
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center sm:hidden">
                          <button
                            type="button"
                            disabled={enrichingIds.has(repo.id)}
                            onClick={() => void handleEnrichRepos([repo])}
                            className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-sky-300 disabled:opacity-50"
                            title="Lấy metadata GitHub & phân loại lại"
                          >
                            {enrichingIds.has(repo.id) ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingRepo(repo)}
                            className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-100"
                            title="Chỉnh sửa / xem chi tiết"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {/* Description (10px minimal) */}
                      <p
                        className="min-w-0 truncate text-[10px] leading-snug text-slate-400 sm:flex-1"
                        title={repo.description || undefined}
                      >
                        {repo.description || ''}
                      </p>

                      {/* Meta badges */}
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[9.5px] text-slate-400 sm:mt-0 sm:shrink-0 sm:flex-nowrap">
                        <span
                          className="rounded bg-slate-800/90 px-1.5 py-0 text-slate-200"
                          title={
                            repo.auto_classified
                              ? `${repo.goal || CATEGORY_LABELS[repo.category]} • ${Math.round(repo.auto_classified.confidence * 100)}% (${repo.auto_classified.rule_hits.join(', ') || 'fallback'})`
                              : repo.goal || undefined
                          }
                        >
                          {CATEGORY_LABELS[repo.category]}
                        </span>
                        <span
                          className={`capitalize ${
                            repo.priority === 'high'
                              ? 'text-rose-300/90'
                              : repo.priority === 'medium'
                                ? 'text-amber-300/80'
                                : 'text-slate-500'
                          }`}
                        >
                          {repo.priority}
                        </span>
                        {repo.github_meta.language && (
                          <span className="text-slate-500">{repo.github_meta.language}</span>
                        )}
                        {repo.github_meta.archived && (
                          <span className="inline-flex items-center gap-0.5 text-amber-400">
                            <Archive className="h-2.5 w-2.5" />
                            archived
                          </span>
                        )}
                        {repo.user_locked_fields.length > 0 && (
                          <span
                            className="inline-flex items-center gap-0.5 text-emerald-400"
                            title={`Đã khóa: ${repo.user_locked_fields.join(', ')}`}
                          >
                            <Lock className="h-2.5 w-2.5" />
                            {repo.user_locked_fields.length}
                          </span>
                        )}
                      </div>

                      {/* Desktop actions */}
                      <div className="hidden shrink-0 items-center sm:flex">
                        <button
                          type="button"
                          disabled={enrichingIds.has(repo.id)}
                          onClick={() => void handleEnrichRepos([repo])}
                          className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-sky-300 disabled:opacity-50"
                          title="Lấy metadata GitHub & phân loại lại"
                        >
                          {enrichingIds.has(repo.id) ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Sparkles className="h-3 w-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRepo(repo)}
                          className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-100"
                          title="Chỉnh sửa / xem chi tiết"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-slate-400">
              <div className="flex items-center gap-1.5">
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="rounded border border-slate-800 bg-slate-900 px-1 py-0.5 text-[10px] text-slate-300 focus:outline-none"
                >
                  <option value={10}>10 / trang</option>
                  <option value={20}>20 / trang</option>
                  <option value={50}>50 / trang</option>
                </select>
                <span>
                  {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredRepos.length)} / {filteredRepos.length}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-slate-800 bg-slate-900 p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                  title="Trang trước"
                >
                  <ChevronLeft className="h-3 w-3" />
                </button>
                <span className="px-1">
                  {safePage}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded border border-slate-800 bg-slate-900 p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                  title="Trang sau"
                >
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          </>
        )}
      </main>
      )}

      {editingRepo && (
        <EditRepoModal
          repo={editingRepo}
          onClose={() => setEditingRepo(null)}
          onSave={handleSaveEdit}
          onUnlockAll={() => handleUnlockAllFields(editingRepo.id)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          vault={vault}
          onClose={() => setSettingsOpen(false)}
          onSave={handleSaveSettings}
        />
      )}

      {notebookModalOpen && (
        <NotebookManagerModal
          notebooks={vault.notebooks}
          onClose={() => setNotebookModalOpen(false)}
          onAdd={handleSaveNotebook}
          onRename={handleRenameNotebook}
          onDelete={handleDeleteNotebook}
        />
      )}
    </div>
  );
}

interface NotebookManagerModalProps {
  notebooks: NotebookTarget[];
  onClose: () => void;
  onAdd: (name: string, url: string) => Promise<string | null>;
  onRename: (id: string, newName: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

function NotebookManagerModal({
  notebooks,
  onClose,
  onAdd,
  onRename,
  onDelete,
}: NotebookManagerModalProps) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  async function handleUseCurrentTab() {
    setFormError(null);
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
      setFormError('Không thể đọc tab hiện tại.');
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) {
      setFormError('Không tìm thấy URL ở tab hiện tại.');
      return;
    }
    setUrl(tab.url);
    if (!name.trim() && tab.title) {
      setName(tab.title.replace(/\s*-\s*NotebookLM.*$/i, '').trim());
    }
    if (!parseNotebookLmUrl(tab.url)) {
      setFormError('Tab hiện tại không phải trang chi tiết một NotebookLM (cần URL dạng .../notebook/<id>).');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const err = await onAdd(name, url);
    if (err) {
      setFormError(err);
      return;
    }
    setName('');
    setUrl('');
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-3">
      <div className="w-full max-w-sm space-y-3 rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <h2 className="text-xs font-semibold text-sky-300">Quản lý NotebookLM đích</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2">
          <label className="block">
            <span className="mb-1 block text-[11px] text-slate-300">Tên gợi nhớ</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="vd: VCO Core Research"
              className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] text-slate-300">URL NotebookLM</span>
              <button
                type="button"
                onClick={() => void handleUseCurrentTab()}
                className="text-[10px] text-sky-400 hover:underline"
              >
                Lấy từ tab hiện tại
              </button>
            </div>
            <input
              type="text"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="https://notebooklm.google.com/notebook/..."
              className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </label>
          {formError && (
            <p className="rounded border border-amber-800/70 bg-amber-950/60 px-2 py-1.5 text-[11px] text-amber-200">
              {formError}
            </p>
          )}
          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Lưu Notebook
            </button>
          </div>
        </form>

        <div className="border-t border-slate-800 pt-2">
          {notebooks.length === 0 ? (
            <p className="py-1 text-center text-[11px] text-slate-500">
              Chưa có NotebookLM nào được lưu.
            </p>
          ) : (
            <ul className="max-h-40 space-y-1.5 overflow-y-auto">
              {notebooks.map((nb) => {
                const isEditing = editingId === nb.id;
                return (
                  <li
                    key={nb.id}
                    className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/60 px-2 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            autoFocus
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void onRename(nb.id, editingName).then(() => setEditingId(null));
                              } else if (e.key === 'Escape') {
                                setEditingId(null);
                              }
                            }}
                            className="min-w-0 flex-1 rounded border border-sky-500 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void onRename(nb.id, editingName).then(() => setEditingId(null))
                            }
                            className="rounded bg-sky-500 px-1.5 py-0.5 text-[10px] font-semibold text-slate-950 hover:bg-sky-400"
                          >
                            Lưu
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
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
                            setEditingId(nb.id);
                            setEditingName(nb.name);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                          title="Đổi tên notebook"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDelete(nb.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-950/60 hover:text-rose-300"
                          title="Xóa notebook"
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
  );
}

interface SettingsModalProps {
  settings: VaultSettings;
  vault: VaultData;
  onClose: () => void;
  onSave: (settings: VaultSettings) => Promise<void>;
}

function SettingsModal({ settings, vault, onClose, onSave }: SettingsModalProps) {
  const [githubPat, setGithubPat] = useState(settings.githubPat);
  const [gistId, setGistId] = useState(settings.gistId);
  const [autoSyncGist, setAutoSyncGist] = useState(settings.autoSyncGist);
  const [creatingGist, setCreatingGist] = useState(false);
  const [gistMessage, setGistMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  async function handleCreateNewGist() {
    setGistMessage(null);
    if (!githubPat.trim()) {
      setGistMessage({
        kind: 'err',
        text: 'Hãy nhập GitHub Token (có quyền "gist") trước khi tạo Secret Gist.',
      });
      return;
    }
    setCreatingGist(true);
    try {
      const created = await createVaultGist({ pat: githubPat, vault });
      setGistId(created.gistId);
      setAutoSyncGist(true);
      setGistMessage({
        kind: 'ok',
        text: `Đã tạo Secret Gist mới: ${created.gistId}. Bấm "Lưu" để bật tự đồng bộ.`,
      });
    } catch (err) {
      setGistMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Không thể tạo Secret Gist.',
      });
    } finally {
      setCreatingGist(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await onSave({
      githubPat,
      gistId: extractGistId(gistId),
      autoSyncGist,
      lastSyncedAt: settings.lastSyncedAt,
    });
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/70 p-3">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-3 rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <h2 className="text-xs font-semibold text-sky-300">Settings (Lưu cục bộ)</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-300">
            GitHub Personal Access Token (tùy chọn)
          </span>
          <input
            type="password"
            value={githubPat}
            onChange={(e) => setGithubPat(e.target.value)}
            placeholder="ghp_... hoặc github_pat_..."
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
          <span className="mt-1 block text-[10px] leading-relaxed text-slate-400">
            Chỉ lưu trong <code>chrome.storage.local</code> và <strong>không</strong> xuất vào JSON Vault.
            Thêm quyền <strong>Gists (Read &amp; write)</strong> để tự đồng bộ giữa nhiều Profile Chrome.
          </span>
        </label>

        <div className="space-y-2 rounded-md border border-slate-800 bg-slate-950/60 p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-sky-300">
              Đồng bộ nhiều Profile (Secret Gist)
            </span>
            <button
              type="button"
              disabled={creatingGist}
              onClick={() => void handleCreateNewGist()}
              className="inline-flex items-center gap-1 rounded border border-sky-700/70 bg-sky-950/50 px-2 py-0.5 text-[10px] text-sky-300 hover:bg-sky-900/60 disabled:opacity-50"
            >
              {creatingGist ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Plus className="h-2.5 w-2.5" />}
              Tạo Gist mới
            </button>
          </div>
          <input
            type="text"
            value={gistId}
            onChange={(e) => setGistId(e.target.value)}
            placeholder="Gist ID hoặc URL https://gist.github.com/..."
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
          <label className="flex cursor-pointer items-center gap-2 text-[10px] text-slate-300">
            <input
              type="checkbox"
              checked={autoSyncGist}
              onChange={(e) => setAutoSyncGist(e.target.checked)}
              className="h-3 w-3 rounded border-slate-600 bg-slate-900 accent-sky-500"
            />
            Tự động đồng bộ khi mở &amp; sau khi thêm/sửa/xóa
          </label>
          {settings.lastSyncedAt && (
            <p className="text-[10px] text-slate-500">
              Đồng bộ gần nhất: {new Date(settings.lastSyncedAt).toLocaleString('vi-VN')}
            </p>
          )}
          {gistMessage && (
            <p
              className={`rounded px-2 py-1 text-[10px] ${
                gistMessage.kind === 'ok'
                  ? 'bg-emerald-950/70 text-emerald-300'
                  : 'bg-rose-950/70 text-rose-300'
              }`}
            >
              {gistMessage.text}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            Hủy
          </button>
          <button
            type="submit"
            className="rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            Lưu
          </button>
        </div>
      </form>
    </div>
  );
}

interface EditRepoModalProps {
  repo: RepoEntry;
  onClose: () => void;
  onSave: (data: {
    title: string;
    goal: string;
    category: CategoryId;
    priority: Priority;
    vco_target: string;
    tags: string;
    notes: string;
  }) => Promise<void>;
  onUnlockAll: () => Promise<void>;
}

function EditRepoModal({ repo, onClose, onSave, onUnlockAll }: EditRepoModalProps) {
  const [title, setTitle] = useState(repo.title);
  const [goal, setGoal] = useState(repo.goal);
  const [category, setCategory] = useState<CategoryId>(repo.category);
  const [priority, setPriority] = useState<Priority>(repo.priority);
  const [vcoTarget, setVcoTarget] = useState(repo.vco_target);
  const [tags, setTags] = useState(repo.tags.join(', '));
  const [notes, setNotes] = useState(repo.notes);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await onSave({ title, goal, category, priority, vco_target: vcoTarget, tags, notes });
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/70 p-3">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-2.5 rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <h2 className="truncate text-xs font-semibold text-sky-300">{repo.id}</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-400">Title</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-[11px] text-slate-400">Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as CategoryId)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] text-slate-400">Priority</span>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs capitalize text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-400">VCO Target</span>
          <input
            type="text"
            value={vcoTarget}
            onChange={(e) => setVcoTarget(e.target.value)}
            placeholder="vd: vco-delegate"
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-400">Mục tiêu</span>
          <input
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-400">Tags (phân cách bằng dấu phẩy)</span>
          <input
            type="text"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-400">Ghi chú</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full resize-none rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
        </label>

        {repo.user_locked_fields.length > 0 && (
          <div className="flex items-center justify-between gap-2 rounded border border-emerald-800/60 bg-emerald-950/30 px-2 py-1.5 text-[10px] text-emerald-300">
            <span className="truncate">
              Đã khóa: {repo.user_locked_fields.join(', ')}
            </span>
            <button
              type="button"
              onClick={() => void onUnlockAll()}
              className="inline-flex shrink-0 items-center gap-0.5 rounded border border-emerald-700/70 px-1.5 py-0.5 hover:bg-emerald-900/50"
            >
              <Unlock className="h-2.5 w-2.5" />
              Mở khóa
            </button>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            Hủy
          </button>
          <button
            type="submit"
            className="rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            Lưu thay đổi
          </button>
        </div>
      </form>
    </div>
  );
}
