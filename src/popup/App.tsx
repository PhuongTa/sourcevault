import { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  Loader2,
  PanelRightOpen,
  ScanSearch,
  Sparkles,
  Star,
  X,
  Youtube,
} from 'lucide-react';
import {
  extractGithubReposFromUrls,
  parseGithubRepoUrl,
  type ParsedGithubRepo,
} from '../capture/githubUrl';
import { parseYoutubeUrl } from '../capture/youtubeUrl';
import { autoEnrichRepo } from '../enrichment/enrichHelper';
import { mergeAndPushVaultToGist } from '../storage/gistSync';
import { canAutoSyncGist, loadSettings, saveSettings } from '../storage/settingsStorage';
import { addReposToVault, loadVault, saveVault } from '../storage/vaultStorage';
import { CATEGORY_LABELS, type RepoEntry } from '../types/vault';
import { YoutubePopupView } from './YoutubePopupView';

export function PopupApp() {
  const [sourceMode, setSourceMode] = useState<'github' | 'youtube'>('github');
  const [detected, setDetected] = useState<ParsedGithubRepo | null>(null);
  const [savedEntry, setSavedEntry] = useState<RepoEntry | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scannedRepos, setScannedRepos] = useState<ParsedGithubRepo[] | null>(null);
  const [existingIds, setExistingIds] = useState<Set<string>>(new Set());
  const [selectedScanIds, setSelectedScanIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      const vault = await loadVault();
      if (!active) return;
      setTotalCount(vault.repos.length);

      if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!active) return;
        const tabUrl = tab?.url ?? '';
        const parsedYt = tabUrl ? parseYoutubeUrl(tabUrl) : null;
        if (parsedYt) {
          setSourceMode('youtube');
        }
        const parsed = tabUrl ? parseGithubRepoUrl(tabUrl) : null;
        setDetected(parsed);
        if (parsed) {
          const existing = vault.repos.find((r) => r.id.toLowerCase() === parsed.id.toLowerCase()) ?? null;
          setSavedEntry(existing);
        }
      }
    }
    init().catch(() => {
      if (active) setStatusMessage({ kind: 'err', text: 'Không thể đọc tab hiện tại.' });
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave() {
    if (!detected || saving) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      const [vault, settings] = await Promise.all([loadVault(), loadSettings()]);
      const existing = vault.repos.find((r) => r.id.toLowerCase() === detected.id.toLowerCase());
      if (existing) {
        setSavedEntry(existing);
        setStatusMessage({ kind: 'warn', text: 'Repo này đã có trong Vault.' });
        return;
      }

      const addedResult = addReposToVault(vault, [detected]);
      const baseEntry = addedResult.added[0];
      const enriched = await autoEnrichRepo(baseEntry, settings.githubPat);

      const nextVault = {
        ...addedResult.vault,
        repos: addedResult.vault.repos.map((r) => (r.id === baseEntry.id ? enriched.repo : r)),
      };
      await saveVault(nextVault);
      if (canAutoSyncGist(settings)) {
        try {
          const synced = await mergeAndPushVaultToGist({
            pat: settings.githubPat,
            gistId: settings.gistId,
            localVault: nextVault,
          });
          if (synced.addedFromRemote > 0 || synced.updatedFromRemote > 0) {
            await saveVault(synced.vault);
          }
          await saveSettings({ ...settings, lastSyncedAt: new Date().toISOString() });
        } catch {
          // Local save already succeeded; Side Panel can retry sync later
        }
      }
      setSavedEntry(enriched.repo);
      setTotalCount(nextVault.repos.length);

      if (enriched.usedApi) {
        setStatusMessage({
          kind: 'ok',
          text: `Đã lưu & tự phân loại: ${CATEGORY_LABELS[enriched.repo.category]}.`,
        });
      } else {
        setStatusMessage({
          kind: 'warn',
          text: `Đã lưu (phân loại rule-only): ${CATEGORY_LABELS[enriched.repo.category]}.`,
        });
      }
    } catch {
      setStatusMessage({ kind: 'err', text: 'Lưu thất bại. Vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleOpenSidePanel() {
    if (typeof chrome === 'undefined' || !chrome.sidePanel?.open) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId !== undefined) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    }
  }

  async function handleScanTabs() {
    if (scanning || saving) return;
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
      setStatusMessage({ kind: 'err', text: 'Không thể truy cập danh sách tab.' });
      return;
    }
    setScanning(true);
    setStatusMessage(null);
    try {
      const [vault, tabs] = await Promise.all([
        loadVault(),
        chrome.tabs.query({ currentWindow: true }),
      ]);
      const found = extractGithubReposFromUrls(tabs.map((t) => t.url));
      const existing = new Set(vault.repos.map((r) => r.id.toLowerCase()));
      const newIds = new Set(
        found.filter((r) => !existing.has(r.id.toLowerCase())).map((r) => r.id),
      );
      setTotalCount(vault.repos.length);
      setExistingIds(existing);
      setScannedRepos(found);
      setSelectedScanIds(newIds);
      if (found.length === 0) {
        setStatusMessage({
          kind: 'warn',
          text: 'Không tìm thấy tab GitHub repo nào trong cửa sổ này.',
        });
      }
    } catch {
      setStatusMessage({ kind: 'err', text: 'Quét các tab thất bại. Vui lòng thử lại.' });
    } finally {
      setScanning(false);
    }
  }

  function toggleScanSelect(id: string) {
    setSelectedScanIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllNew() {
    if (!scannedRepos) return;
    const newItems = scannedRepos.filter((r) => !existingIds.has(r.id.toLowerCase()));
    const allSelected = newItems.length > 0 && newItems.every((r) => selectedScanIds.has(r.id));
    setSelectedScanIds(allSelected ? new Set() : new Set(newItems.map((r) => r.id)));
  }

  async function handleAddScanned() {
    if (!scannedRepos || saving) return;
    const targets = scannedRepos.filter(
      (r) => selectedScanIds.has(r.id) && !existingIds.has(r.id.toLowerCase()),
    );
    if (targets.length === 0) {
      setStatusMessage({ kind: 'warn', text: 'Hãy chọn ít nhất 1 repo mới để thêm.' });
      return;
    }

    setSaving(true);
    setBatchProgress({ done: 0, total: targets.length });
    setStatusMessage(null);
    try {
      const [vault, settings] = await Promise.all([loadVault(), loadSettings()]);
      const addedResult = addReposToVault(vault, targets);
      if (addedResult.added.length === 0) {
        setStatusMessage({ kind: 'warn', text: 'Tất cả repo đã chọn đều đã có trong Vault.' });
        return;
      }

      const enrichedMap = new Map<string, RepoEntry>();
      let okCount = 0;
      let fallbackCount = 0;

      for (let i = 0; i < addedResult.added.length; i += 1) {
        const entry = addedResult.added[i];
        const enriched = await autoEnrichRepo(entry, settings.githubPat);
        enrichedMap.set(entry.id.toLowerCase(), enriched.repo);
        if (enriched.usedApi) okCount += 1;
        else fallbackCount += 1;
        setBatchProgress({ done: i + 1, total: addedResult.added.length });
      }

      const nextVault = {
        ...addedResult.vault,
        repos: addedResult.vault.repos.map(
          (r) => enrichedMap.get(r.id.toLowerCase()) ?? r,
        ),
      };
      await saveVault(nextVault);
      if (canAutoSyncGist(settings)) {
        try {
          const synced = await mergeAndPushVaultToGist({
            pat: settings.githubPat,
            gistId: settings.gistId,
            localVault: nextVault,
          });
          if (synced.addedFromRemote > 0 || synced.updatedFromRemote > 0) {
            await saveVault(synced.vault);
          }
          await saveSettings({ ...settings, lastSyncedAt: new Date().toISOString() });
        } catch {
          // Local save already succeeded; Side Panel can retry sync later
        }
      }

      const nextExisting = new Set(nextVault.repos.map((r) => r.id.toLowerCase()));
      setExistingIds(nextExisting);
      setSelectedScanIds(new Set());
      setTotalCount(nextVault.repos.length);

      if (detected) {
        const matchedCurrent = nextVault.repos.find(
          (r) => r.id.toLowerCase() === detected.id.toLowerCase(),
        );
        if (matchedCurrent) setSavedEntry(matchedCurrent);
      }

      setStatusMessage({
        kind: fallbackCount > 0 ? 'warn' : 'ok',
        text: `Đã thêm ${addedResult.added.length} repo (API: ${okCount}, rule-only: ${fallbackCount}).`,
      });
    } catch {
      setStatusMessage({ kind: 'err', text: 'Thêm hàng loạt thất bại. Vui lòng thử lại.' });
    } finally {
      setSaving(false);
      setBatchProgress(null);
    }
  }

  const newScannedCount = scannedRepos
    ? scannedRepos.filter((r) => !existingIds.has(r.id.toLowerCase())).length
    : 0;
  const allNewSelected =
    scannedRepos !== null &&
    newScannedCount > 0 &&
    scannedRepos
      .filter((r) => !existingIds.has(r.id.toLowerCase()))
      .every((r) => selectedScanIds.has(r.id));

  return (
    <div className="w-[340px] bg-slate-950 p-4 text-slate-100">
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
        <button
          type="button"
          onClick={() => setSourceMode('github')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
            sourceMode === 'github'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <FolderGit2 className="h-3.5 w-3.5" />
          GitHub
        </button>
        <button
          type="button"
          onClick={() => setSourceMode('youtube')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
            sourceMode === 'youtube'
              ? 'bg-rose-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Youtube className="h-3.5 w-3.5" />
          YouTube
        </button>
      </div>

      {sourceMode === 'youtube' ? (
        <YoutubePopupView onOpenSidePanel={handleOpenSidePanel} />
      ) : (
        <>
      <header className="mb-3 flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <FolderGit2 className="h-5 w-5 text-sky-400" />
          <div>
            <h1 className="text-sm font-semibold leading-tight">GitHub Vault</h1>
            <p className="text-[11px] text-slate-400">{totalCount} repo trong Vault</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleOpenSidePanel}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
        >
          <PanelRightOpen className="h-3.5 w-3.5" />
          Side Panel
        </button>
      </header>

      {detected ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-medium text-sky-300">
                {detected.owner}/{detected.repo}
              </span>
              <a
                href={detected.url}
                target="_blank"
                rel="noreferrer"
                className="text-slate-400 hover:text-slate-200"
                title="Mở repo"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-400">{detected.url}</p>
          </div>

          {savedEntry ? (
            <div className="space-y-2 rounded-lg border border-emerald-800/60 bg-emerald-950/20 p-2.5 text-[11px]">
              <div className="flex items-center gap-1.5 font-medium text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Đã lưu & tự phân loại
              </div>
              {savedEntry.description && (
                <p className="line-clamp-2 text-slate-300">{savedEntry.description}</p>
              )}
              {savedEntry.goal && <p className="text-sky-200/90">{savedEntry.goal}</p>}
              <div className="flex flex-wrap gap-1 text-[10px]">
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-100">
                  {CATEGORY_LABELS[savedEntry.category]}
                </span>
                <span className="rounded bg-amber-950/80 px-1.5 py-0.5 capitalize text-amber-300">
                  {savedEntry.priority}
                </span>
                {savedEntry.vco_target && (
                  <span className="rounded bg-sky-950/80 px-1.5 py-0.5 text-sky-300">
                    VCO: {savedEntry.vco_target}
                  </span>
                )}
                {savedEntry.github_meta.language && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                    {savedEntry.github_meta.language}
                  </span>
                )}
                {savedEntry.github_meta.stars !== null && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 text-amber-300">
                    <Star className="h-2.5 w-2.5" />
                    {savedEntry.github_meta.stars.toLocaleString()}
                  </span>
                )}
              </div>
              {savedEntry.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 text-[10px] text-slate-400">
                  {savedEntry.tags.map((tag) => (
                    <span key={tag} className="rounded border border-slate-700 px-1 py-0.5">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                Tự động lấy metadata GitHub và phân loại Category, Priority, VCO Target, Tags.
              </p>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-300"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang lấy metadata & phân loại...
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="h-4 w-4" />
                    Lưu & Tự phân loại
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-700 bg-slate-900/40 p-4 text-center">
          <p className="text-xs text-slate-300">Tab hiện tại không phải là GitHub repository.</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Mở Side Panel để dán nhiều link hoặc quản lý danh sách JSON.
          </p>
        </div>
      )}

      {statusMessage && (
        <p
          className={`mt-3 rounded-md px-2.5 py-1.5 text-xs ${
            statusMessage.kind === 'ok'
              ? 'bg-emerald-950/70 text-emerald-300'
              : statusMessage.kind === 'warn'
                ? 'bg-amber-950/70 text-amber-300'
                : 'bg-rose-950/70 text-rose-300'
          }`}
        >
          {statusMessage.text}
        </p>
      )}

      <div className="mt-3 border-t border-slate-800 pt-3">
        <button
          type="button"
          disabled={scanning || saving}
          onClick={() => void handleScanTabs()}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {scanning ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Đang quét các tab...
            </>
          ) : (
            <>
              <ScanSearch className="h-3.5 w-3.5 text-sky-400" />
              Quét tất cả tab GitHub trong cửa sổ
            </>
          )}
        </button>

        {scannedRepos && scannedRepos.length > 0 && (
          <div className="mt-2.5 space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-200">
                Tìm thấy {scannedRepos.length} repo ({newScannedCount} mới)
              </span>
              <div className="flex items-center gap-2">
                {newScannedCount > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllNew}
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
                  title="Đóng danh sách quét"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <ul className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
              {scannedRepos.map((repo) => {
                const isExisting = existingIds.has(repo.id.toLowerCase());
                const checked = selectedScanIds.has(repo.id);
                return (
                  <li
                    key={repo.id}
                    className={`flex items-center gap-2 rounded px-1.5 py-1 text-[11px] ${
                      isExisting ? 'opacity-50' : 'hover:bg-slate-800/70'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={isExisting || saving}
                      checked={!isExisting && checked}
                      onChange={() => toggleScanSelect(repo.id)}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-600 bg-slate-950 accent-sky-500"
                    />
                    <span className="min-w-0 flex-1 truncate text-sky-300">{repo.id}</span>
                    {isExisting && (
                      <span className="shrink-0 rounded bg-slate-800 px-1 py-0.5 text-[9px] text-slate-400">
                        đã có
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>

            <button
              type="button"
              disabled={selectedScanIds.size === 0 || saving}
              onClick={() => void handleAddScanned()}
              className="flex w-full items-center justify-center gap-1.5 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
            >
              {saving && batchProgress ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang xử lý {batchProgress.done}/{batchProgress.total}...
                </>
              ) : (
                <>
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Thêm & Phân loại ({selectedScanIds.size})
                </>
              )}
            </button>
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}
