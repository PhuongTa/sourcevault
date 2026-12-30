import { parseYoutubeUrl, type ParsedYoutubeUrl } from '../capture/youtubeUrl';
import {
  PRIORITIES,
  YOUTUBE_CATEGORIES,
  YOUTUBE_KINDS,
  YOUTUBE_SCHEMA_VERSION,
  type AddYoutubeResult,
  type MergeYoutubeImportResult,
  type NotebookSyncRecord,
  type Priority,
  type YoutubeCategoryId,
  type YoutubeEntry,
  type YoutubeKind,
  type YoutubeVaultData,
  type YoutubeVaultExport,
} from '../types/youtube';
import type { NotebookSyncStatus } from '../types/vault';

const YOUTUBE_STORAGE_KEY = 'youtube_vault_v1';

const KIND_SET = new Set<string>(YOUTUBE_KINDS);
const CATEGORY_SET = new Set<string>(YOUTUBE_CATEGORIES);
const PRIORITY_SET = new Set<string>(PRIORITIES);
const SYNC_STATUS_SET = new Set<string>([
  'pending',
  'inserting',
  'inserted',
  'failed',
  'skipped',
]);

let memoryYoutubeVault: YoutubeVaultData = createEmptyYoutubeVault();

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

function normalizeStringList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export function createEmptyYoutubeVault(): YoutubeVaultData {
  return {
    schema_version: YOUTUBE_SCHEMA_VERSION,
    items: [],
  };
}

export function createYoutubeEntry(
  parsed: ParsedYoutubeUrl,
  overrides: Partial<
    Pick<
      YoutubeEntry,
      | 'title'
      | 'channel_name'
      | 'channel_url'
      | 'description'
      | 'summary'
      | 'category'
      | 'subcategories'
      | 'tags'
      | 'priority'
      | 'notes'
    >
  > = {},
  nowIso: string = new Date().toISOString(),
): YoutubeEntry {
  const defaultTitle =
    parsed.handle ?? parsed.videoId ?? parsed.playlistId ?? parsed.channelId ?? parsed.url;

  return {
    id: parsed.id,
    kind: parsed.kind,
    url: parsed.url,
    title: overrides.title?.trim() || defaultTitle,
    channel_name: overrides.channel_name?.trim() || (parsed.kind === 'channel' ? defaultTitle : ''),
    channel_url: overrides.channel_url?.trim() || (parsed.kind === 'channel' ? parsed.url : ''),
    description: overrides.description?.trim() || '',
    summary: overrides.summary?.trim() || '',
    category:
      overrides.category && CATEGORY_SET.has(overrides.category) ? overrides.category : 'other',
    subcategories: overrides.subcategories ? normalizeStringList(overrides.subcategories) : [],
    tags: overrides.tags ? normalizeStringList(overrides.tags) : [parsed.kind],
    priority:
      overrides.priority && PRIORITY_SET.has(overrides.priority) ? overrides.priority : 'medium',
    youtube_meta: {
      video_id: parsed.videoId,
      playlist_id: parsed.playlistId,
      channel_id: parsed.channelId,
      handle: parsed.handle,
      thumbnail_url: null,
      duration_text: null,
      view_count_text: null,
      subscriber_count_text: null,
      video_count: null,
      published_at: null,
      keywords: [],
    },
    auto_classified: null,
    user_locked_fields: [],
    notebooklm_sync: [],
    notes: overrides.notes?.trim() || '',
    created_at: nowIso,
    updated_at: nowIso,
  };
}

function sanitizeSyncRecords(raw: unknown): NotebookSyncRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: NotebookSyncRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.notebook_id !== 'string' || !rec.notebook_id.trim()) continue;
    const status =
      typeof rec.status === 'string' && SYNC_STATUS_SET.has(rec.status)
        ? (rec.status as NotebookSyncStatus)
        : 'pending';
    out.push({
      notebook_id: rec.notebook_id.trim(),
      status,
      synced_at: typeof rec.synced_at === 'string' ? rec.synced_at : null,
      error: typeof rec.error === 'string' ? rec.error : null,
    });
  }
  return out;
}

function sanitizeYoutubeEntry(raw: unknown, nowIso: string): YoutubeEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const rawUrl = typeof rec.url === 'string' ? rec.url : '';
  const parsed = parseYoutubeUrl(rawUrl);
  if (!parsed) return null;

  const base = createYoutubeEntry(parsed, {}, nowIso);
  const rawMeta =
    rec.youtube_meta && typeof rec.youtube_meta === 'object'
      ? (rec.youtube_meta as Record<string, unknown>)
      : {};
  const rawAuto =
    rec.auto_classified && typeof rec.auto_classified === 'object'
      ? (rec.auto_classified as Record<string, unknown>)
      : null;

  const kind: YoutubeKind =
    typeof rec.kind === 'string' && KIND_SET.has(rec.kind)
      ? (rec.kind as YoutubeKind)
      : parsed.kind;

  return {
    ...base,
    kind,
    title: typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : base.title,
    channel_name: typeof rec.channel_name === 'string' ? rec.channel_name.trim() : base.channel_name,
    channel_url: typeof rec.channel_url === 'string' ? rec.channel_url.trim() : base.channel_url,
    description: typeof rec.description === 'string' ? rec.description.trim() : '',
    summary: typeof rec.summary === 'string' ? rec.summary.trim() : '',
    category:
      typeof rec.category === 'string' && CATEGORY_SET.has(rec.category)
        ? (rec.category as YoutubeCategoryId)
        : 'other',
    subcategories: normalizeStringList(rec.subcategories),
    tags: normalizeStringList(rec.tags),
    priority:
      typeof rec.priority === 'string' && PRIORITY_SET.has(rec.priority)
        ? (rec.priority as Priority)
        : 'medium',
    youtube_meta: {
      video_id: typeof rawMeta.video_id === 'string' ? rawMeta.video_id : parsed.videoId,
      playlist_id: typeof rawMeta.playlist_id === 'string' ? rawMeta.playlist_id : parsed.playlistId,
      channel_id: typeof rawMeta.channel_id === 'string' ? rawMeta.channel_id : parsed.channelId,
      handle: typeof rawMeta.handle === 'string' ? rawMeta.handle : parsed.handle,
      thumbnail_url: typeof rawMeta.thumbnail_url === 'string' ? rawMeta.thumbnail_url : null,
      duration_text: typeof rawMeta.duration_text === 'string' ? rawMeta.duration_text : null,
      view_count_text: typeof rawMeta.view_count_text === 'string' ? rawMeta.view_count_text : null,
      subscriber_count_text:
        typeof rawMeta.subscriber_count_text === 'string' ? rawMeta.subscriber_count_text : null,
      video_count: typeof rawMeta.video_count === 'number' ? rawMeta.video_count : null,
      published_at: typeof rawMeta.published_at === 'string' ? rawMeta.published_at : null,
      keywords: normalizeStringList(rawMeta.keywords),
    },
    auto_classified: rawAuto
      ? {
          confidence: typeof rawAuto.confidence === 'number' ? rawAuto.confidence : 0,
          rule_hits: normalizeStringList(rawAuto.rule_hits),
          classified_at:
            typeof rawAuto.classified_at === 'string' ? rawAuto.classified_at : nowIso,
        }
      : null,
    user_locked_fields: normalizeStringList(rec.user_locked_fields),
    notebooklm_sync: sanitizeSyncRecords(rec.notebooklm_sync),
    notes: typeof rec.notes === 'string' ? rec.notes : '',
    created_at: typeof rec.created_at === 'string' ? rec.created_at : nowIso,
    updated_at: typeof rec.updated_at === 'string' ? rec.updated_at : nowIso,
  };
}

export async function loadYoutubeVault(): Promise<YoutubeVaultData> {
  if (!hasChromeStorage()) {
    return structuredClone(memoryYoutubeVault);
  }
  const result = await chrome.storage.local.get(YOUTUBE_STORAGE_KEY);
  const raw = result[YOUTUBE_STORAGE_KEY];
  if (!raw || typeof raw !== 'object') {
    return createEmptyYoutubeVault();
  }
  const nowIso = new Date().toISOString();
  const rec = raw as Record<string, unknown>;
  const rawItems = Array.isArray(rec.items) ? rec.items : [];
  const items: YoutubeEntry[] = [];
  const seen = new Set<string>();
  for (const item of rawItems) {
    const clean = sanitizeYoutubeEntry(item, nowIso);
    if (!clean) continue;
    const key = clean.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(clean);
  }
  return {
    schema_version: YOUTUBE_SCHEMA_VERSION,
    items,
  };
}

export async function saveYoutubeVault(vault: YoutubeVaultData): Promise<void> {
  const normalized: YoutubeVaultData = {
    schema_version: YOUTUBE_SCHEMA_VERSION,
    items: vault.items,
  };
  if (!hasChromeStorage()) {
    memoryYoutubeVault = structuredClone(normalized);
    return;
  }
  await chrome.storage.local.set({ [YOUTUBE_STORAGE_KEY]: normalized });
}

export function subscribeYoutubeVaultChanges(
  listener: (nextVault: YoutubeVaultData) => void,
): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => {};
  }
  const handler = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[YOUTUBE_STORAGE_KEY]) return;
    void loadYoutubeVault().then((next) => listener(next));
  };
  chrome.storage.onChanged.addListener(handler);
  return () => {
    chrome.storage.onChanged.removeListener(handler);
  };
}

export function addYoutubeItemsToVault(
  vault: YoutubeVaultData,
  parsedItems: ParsedYoutubeUrl[],
  nowIso: string = new Date().toISOString(),
): AddYoutubeResult {
  const existingKeys = new Set(vault.items.map((item) => item.id.toLowerCase()));
  const added: YoutubeEntry[] = [];
  const duplicates: string[] = [];

  for (const parsed of parsedItems) {
    const key = parsed.id.toLowerCase();
    if (existingKeys.has(key)) {
      duplicates.push(parsed.id);
      continue;
    }
    existingKeys.add(key);
    added.push(createYoutubeEntry(parsed, {}, nowIso));
  }

  return {
    vault: {
      ...vault,
      items: [...added, ...vault.items],
    },
    added,
    duplicates,
  };
}

export function updateYoutubeEntry(
  vault: YoutubeVaultData,
  itemId: string,
  patch: Partial<
    Pick<
      YoutubeEntry,
      | 'title'
      | 'channel_name'
      | 'channel_url'
      | 'description'
      | 'summary'
      | 'category'
      | 'subcategories'
      | 'tags'
      | 'priority'
      | 'notes'
    >
  >,
  lockModifiedFields = true,
  nowIso: string = new Date().toISOString(),
): YoutubeVaultData {
  const targetKey = itemId.toLowerCase();
  const lockable = new Set([
    'title',
    'channel_name',
    'description',
    'summary',
    'category',
    'subcategories',
    'tags',
    'priority',
  ]);

  return {
    ...vault,
    items: vault.items.map((item) => {
      if (item.id.toLowerCase() !== targetKey) return item;
      const locked = new Set(item.user_locked_fields);
      if (lockModifiedFields) {
        for (const key of Object.keys(patch)) {
          if (lockable.has(key)) locked.add(key);
        }
      }
      return {
        ...item,
        ...patch,
        subcategories:
          patch.subcategories !== undefined
            ? normalizeStringList(patch.subcategories)
            : item.subcategories,
        tags: patch.tags !== undefined ? normalizeStringList(patch.tags) : item.tags,
        user_locked_fields: [...locked],
        updated_at: nowIso,
      };
    }),
  };
}

export function unlockYoutubeFields(
  vault: YoutubeVaultData,
  itemId: string,
  fields?: string[],
  nowIso: string = new Date().toISOString(),
): YoutubeVaultData {
  const targetKey = itemId.toLowerCase();
  const toRemove = fields ? new Set(fields) : null;
  return {
    ...vault,
    items: vault.items.map((item) => {
      if (item.id.toLowerCase() !== targetKey) return item;
      const nextLocked = toRemove
        ? item.user_locked_fields.filter((f) => !toRemove.has(f))
        : [];
      return {
        ...item,
        user_locked_fields: nextLocked,
        updated_at: nowIso,
      };
    }),
  };
}

export function deleteYoutubeItemsFromVault(
  vault: YoutubeVaultData,
  itemIds: string[],
): YoutubeVaultData {
  const removeSet = new Set(itemIds.map((id) => id.toLowerCase()));
  return {
    ...vault,
    items: vault.items.filter((item) => !removeSet.has(item.id.toLowerCase())),
  };
}

export function upsertYoutubeNotebookSyncRecord(
  vault: YoutubeVaultData,
  itemId: string,
  record: NotebookSyncRecord,
  nowIso: string = new Date().toISOString(),
): YoutubeVaultData {
  const targetKey = itemId.toLowerCase();
  return {
    ...vault,
    items: vault.items.map((item) => {
      if (item.id.toLowerCase() !== targetKey) return item;
      const rest = item.notebooklm_sync.filter((r) => r.notebook_id !== record.notebook_id);
      return {
        ...item,
        notebooklm_sync: [...rest, record],
        updated_at: nowIso,
      };
    }),
  };
}

export function buildYoutubeVaultExport(
  vault: YoutubeVaultData,
  nowIso: string = new Date().toISOString(),
): YoutubeVaultExport {
  return {
    schema_version: YOUTUBE_SCHEMA_VERSION,
    exported_at: nowIso,
    items: vault.items,
  };
}

export function parseAndValidateYoutubeImport(jsonText: string): YoutubeVaultData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('File JSON YouTube không hợp lệ.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Cấu trúc JSON YouTube không đúng định dạng object.');
  }
  const rec = parsed as Record<string, unknown>;
  if (!Array.isArray(rec.items)) {
    throw new Error('JSON YouTube thiếu mảng "items".');
  }
  const nowIso = new Date().toISOString();
  const items: YoutubeEntry[] = [];
  const seen = new Set<string>();
  for (const item of rec.items) {
    const clean = sanitizeYoutubeEntry(item, nowIso);
    if (!clean) continue;
    const key = clean.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(clean);
  }
  return {
    schema_version: YOUTUBE_SCHEMA_VERSION,
    items,
  };
}

export function mergeYoutubeVaultImport(
  current: YoutubeVaultData,
  incoming: YoutubeVaultData,
  nowIso: string = new Date().toISOString(),
): MergeYoutubeImportResult {
  const byId = new Map<string, YoutubeEntry>();
  for (const item of current.items) {
    byId.set(item.id.toLowerCase(), item);
  }

  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const inc of incoming.items) {
    const key = inc.id.toLowerCase();
    const existing = byId.get(key);
    if (!existing) {
      byId.set(key, inc);
      addedCount += 1;
      continue;
    }

    const locked = new Set(existing.user_locked_fields);
    const merged: YoutubeEntry = {
      ...existing,
      title: locked.has('title') ? existing.title : inc.title || existing.title,
      channel_name: locked.has('channel_name')
        ? existing.channel_name
        : inc.channel_name || existing.channel_name,
      channel_url: inc.channel_url || existing.channel_url,
      description: locked.has('description')
        ? existing.description
        : inc.description || existing.description,
      summary: locked.has('summary') ? existing.summary : inc.summary || existing.summary,
      category: locked.has('category') ? existing.category : inc.category,
      subcategories: locked.has('subcategories') ? existing.subcategories : inc.subcategories,
      tags: locked.has('tags') ? existing.tags : inc.tags,
      priority: locked.has('priority') ? existing.priority : inc.priority,
      youtube_meta: inc.youtube_meta,
      notes: existing.notes || inc.notes,
      updated_at: nowIso,
    };
    byId.set(key, merged);
    updatedCount += 1;
  }

  return {
    vault: {
      schema_version: YOUTUBE_SCHEMA_VERSION,
      items: [...byId.values()],
    },
    addedCount,
    updatedCount,
    skippedCount,
  };
}
