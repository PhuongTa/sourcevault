import { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  ExternalLink,
  ListVideo,
  Loader2,
  PanelRightOpen,
  Radio,
  ScanSearch,
  Sparkles,
  Tv,
  X,
  Youtube,
} from 'lucide-react';
import {
  extractYoutubeItemsFromUrls,
  parseYoutubeUrl,
  type ParsedYoutubeUrl,
} from '../capture/youtubeUrl';
import { autoEnrichYoutubeEntry } from '../enrichment/youtubeEnrichHelper';
import {
  addYoutubeItemsToVault,
  loadYoutubeVault,
  saveYoutubeVault,
} from '../storage/youtubeStorage';
import {
  YOUTUBE_CATEGORY_LABELS,
  YOUTUBE_KIND_LABELS,
  type YoutubeEntry,
  type YoutubeKind,
} from '../types/youtube';

interface YoutubePopupViewProps {
  onOpenSidePanel: () => void;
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
      ? 'bg-rose-950/80 text-rose-300 border-rose-800/60'
      : kind === 'playlist'
        ? 'bg-violet-950/80 text-violet-300 border-violet-800/60'
        : 'bg-amber-950/80 text-amber-300 border-amber-800/60';
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${color}`}>
      {icon}
      {YOUTUBE_KIND_LABELS[kind]}
    </span>
  );
}

export function YoutubePopupView({ onOpenSidePanel }: YoutubePopupViewProps) {
  const [detected, setDetected] = useState<ParsedYoutubeUrl | null>(null);
  const [savedEntry, setSavedEntry] = useState<YoutubeEntry | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scannedItems, setScannedItems] = useState<ParsedYoutubeUrl[] | null>(null);
  const [existingIds, setExistingIds] = useState<Set<string>>(new Set());
  const [selectedScanIds, setSelectedScanIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      const vault = await loadYoutubeVault();
      if (!active) return;
      setTotalCount(vault.items.length);

      if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!active) return;
        const parsed = tab?.url ? parseYoutubeUrl(tab.url) : null;
        setDetected(parsed);
        if (parsed) {
          const existing =
            vault.items.find((item) => item.id.toLowerCase() === parsed.id.toLowerCase()) ?? null;
          setSavedEntry(existing);
        }
      }
    }
    init().catch(() => {
      if (active) setStatusMessage({ kind: 'err', text: 'Không thể đọc tab YouTube hiện tại.' });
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
      const vault = await loadYoutubeVault();
      const existing = vault.items.find((i) => i.id.toLowerCase() === detected.id.toLowerCase());
      if (existing) {
        setSavedEntry(existing);
        setStatusMessage({ kind: 'warn', text: 'Mục YouTube này đã có trong Vault.' });
        return;
      }

      const addedResult = addYoutubeItemsToVault(vault, [detected]);
      const baseEntry = addedResult.added[0];
      const enriched = await autoEnrichYoutubeEntry(baseEntry);

      const nextVault = {
        ...addedResult.vault,
        items: addedResult.vault.items.map((item) =>
          item.id === baseEntry.id ? enriched.entry : item,
        ),
      };
      await saveYoutubeVault(nextVault);
      setSavedEntry(enriched.entry);
      setTotalCount(nextVault.items.length);

      setStatusMessage({
        kind: enriched.usedRemote ? 'ok' : 'warn',
        text: enriched.usedRemote
          ? `Đã lưu & phân loại: ${YOUTUBE_CATEGORY_LABELS[enriched.entry.category]}.`
          : `Đã lưu (chưa lấy được metadata, phân loại cơ bản).`,
      });
    } catch {
      setStatusMessage({ kind: 'err', text: 'Lưu mục YouTube thất bại.' });
    } finally {
      setSaving(false);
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
        loadYoutubeVault(),
        chrome.tabs.query({ currentWindow: true }),
      ]);
      const urls = tabs.map((t) => t.url).filter((u): u is string => Boolean(u));
      const found = extractYoutubeItemsFromUrls(urls);
      const existing = new Set(vault.items.map((i) => i.id.toLowerCase()));
      const newIds = new Set(
        found.filter((i) => !existing.has(i.id.toLowerCase())).map((i) => i.id),
      );
      setTotalCount(vault.items.length);
      setExistingIds(existing);
      setScannedItems(found);
      setSelectedScanIds(newIds);
      if (found.length === 0) {
        setStatusMessage({
          kind: 'warn',
          text: 'Không tìm thấy tab YouTube (video/kênh/playlist) nào.',
        });
      }
    } catch {
      setStatusMessage({ kind: 'err', text: 'Quét tab YouTube thất bại.' });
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

  async function handleAddScanned() {
    if (!scannedItems || saving) return;
    const targets = scannedItems.filter(
      (i) => selectedScanIds.has(i.id) && !existingIds.has(i.id.toLowerCase()),
    );
    if (targets.length === 0) {
      setStatusMessage({ kind: 'warn', text: 'Hãy chọn ít nhất 1 mục YouTube mới để thêm.' });
      return;
    }
    setSaving(true);
    setBatchProgress({ done: 0, total: targets.length });
    setStatusMessage(null);
    try {
      const vault = await loadYoutubeVault();
      const addedResult = addYoutubeItemsToVault(vault, targets);
      const enrichedMap = new Map<string, YoutubeEntry>();

      for (let i = 0; i < addedResult.added.length; i += 1) {
        const entry = addedResult.added[i];
        const enriched = await autoEnrichYoutubeEntry(entry);
        enrichedMap.set(entry.id.toLowerCase(), enriched.entry);
        setBatchProgress({ done: i + 1, total: addedResult.added.length });
      }

      const nextVault = {
        ...addedResult.vault,
        items: addedResult.vault.items.map(
          (item) => enrichedMap.get(item.id.toLowerCase()) ?? item,
        ),
      };
      await saveYoutubeVault(nextVault);
      setExistingIds(new Set(nextVault.items.map((i) => i.id.toLowerCase())));
      setSelectedScanIds(new Set());
      setTotalCount(nextVault.items.length);
      if (detected) {
        const matched = nextVault.items.find((i) => i.id.toLowerCase() === detected.id.toLowerCase());
        if (matched) setSavedEntry(matched);
      }
      setStatusMessage({
        kind: 'ok',
        text: `Đã thêm ${addedResult.added.length} mục YouTube vào Vault.`,
      });
    } catch {
      setStatusMessage({ kind: 'err', text: 'Thêm hàng loạt thất bại.' });
    } finally {
      setSaving(false);
      setBatchProgress(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-rose-400" />
          <div>
            <h2 className="text-xs font-semibold leading-tight">YouTube Vault</h2>
            <p className="text-[11px] text-slate-400">{totalCount} mục (Video/Kênh/Playlist)</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSidePanel}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
        >
          <PanelRightOpen className="h-3.5 w-3.5" />
          Side Panel
        </button>
      </div>

      {detected ? (
        <div className="space-y-2.5">
          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <KindBadge kind={detected.kind} />
              <a
                href={detected.url}
                target="_blank"
                rel="noreferrer"
                className="text-slate-400 hover:text-slate-200"
                title="Mở trên YouTube"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <p className="mt-1.5 truncate text-xs font-medium text-slate-200">
              {savedEntry?.title || detected.handle || detected.videoId || detected.playlistId || detected.channelId}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-slate-400">{detected.url}</p>
          </div>

          {savedEntry ? (
            <div className="space-y-1.5 rounded-lg border border-emerald-800/60 bg-emerald-950/20 p-2.5 text-[11px]">
              <div className="flex items-center gap-1.5 font-medium text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Đã lưu & tóm tắt
              </div>
              {savedEntry.channel_name && (
                <p className="text-slate-300">Kênh: {savedEntry.channel_name}</p>
              )}
              {savedEntry.summary && (
                <p className="line-clamp-3 text-slate-300">{savedEntry.summary}</p>
              )}
              <div className="flex flex-wrap gap-1 text-[10px]">
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-100">
                  {YOUTUBE_CATEGORY_LABELS[savedEntry.category]}
                </span>
                <span className="rounded bg-amber-950/80 px-1.5 py-0.5 capitalize text-amber-300">
                  {savedEntry.priority}
                </span>
                {savedEntry.youtube_meta.duration_text && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                    {savedEntry.youtube_meta.duration_text}
                  </span>
                )}
              </div>
              {savedEntry.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 text-[10px] text-slate-400">
                  {savedEntry.tags.slice(0, 6).map((tag) => (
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
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                Tự lấy tên kênh, tiêu đề, mô tả, tóm tắt gọn, phân loại & gắn thẻ tags.
              </p>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <BookmarkPlus className="h-4 w-4" />
                )}
                {saving ? 'Đang lấy thông tin & phân loại...' : 'Lưu vào YouTube Vault'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-800 bg-slate-900/40 p-3 text-center">
          <p className="text-xs text-slate-300">Tab hiện tại không phải video, kênh hay playlist YouTube.</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Mở một trang YouTube hoặc quét tất cả tab đang mở bên dưới.
          </p>
        </div>
      )}

      <div className="border-t border-slate-800 pt-2.5">
        <button
          type="button"
          onClick={handleScanTabs}
          disabled={scanning || saving}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-60"
        >
          {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5 text-rose-400" />}
          {scanning ? 'Đang quét các tab...' : 'Quét tất cả tab YouTube'}
        </button>

        {scannedItems && scannedItems.length > 0 && (
          <div className="mt-2.5 space-y-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-200">
                Tìm thấy {scannedItems.length} mục
              </span>
              <button
                type="button"
                onClick={() => setScannedItems(null)}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
              {scannedItems.map((item) => {
                const already = existingIds.has(item.id.toLowerCase());
                const checked = selectedScanIds.has(item.id);
                return (
                  <label
                    key={item.id}
                    className={`flex items-center justify-between gap-2 rounded px-1.5 py-1 text-[11px] ${
                      already ? 'opacity-50' : 'cursor-pointer hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={already || checked}
                        disabled={already || saving}
                        onChange={() => toggleScanSelect(item.id)}
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-rose-500"
                      />
                      <KindBadge kind={item.kind} />
                      <span className="truncate text-slate-200">
                        {item.handle ?? item.videoId ?? item.playlistId ?? item.channelId}
                      </span>
                    </span>
                    {already && <span className="text-[10px] text-emerald-400">Đã lưu</span>}
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              onClick={handleAddScanned}
              disabled={saving || selectedScanIds.size === 0}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
            >
              {saving && batchProgress
                ? `Đang lưu ${batchProgress.done}/${batchProgress.total}...`
                : `Thêm ${selectedScanIds.size} mục đã chọn`}
            </button>
          </div>
        )}
      </div>

      {statusMessage && (
        <div
          className={`rounded-md px-2.5 py-2 text-xs ${
            statusMessage.kind === 'ok'
              ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-800/60'
              : statusMessage.kind === 'warn'
                ? 'bg-amber-950/70 text-amber-300 border border-amber-800/60'
                : 'bg-rose-950/70 text-rose-300 border border-rose-800/60'
          }`}
        >
          {statusMessage.text}
        </div>
      )}
    </div>
  );
}
