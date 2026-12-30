import { parseGithubRepoUrl, type ParsedGithubRepo } from '../capture/githubUrl';
import {
  CATEGORIES,
  PRIORITIES,
  SCHEMA_VERSION,
  type AddReposResult,
  type CategoryId,
  type MergeImportResult,
  type NotebookSyncRecord,
  type NotebookTarget,
  type Priority,
  type RepoEntry,
  type VaultData,
  type VaultExport,
} from '../types/vault';

const STORAGE_KEY = 'github_vault_v1';

const CATEGORY_SET = new Set<string>(CATEGORIES);
const PRIORITY_SET = new Set<string>(PRIORITIES);
const SYNC_STATUS_SET = new Set(['pending', 'inserting', 'inserted', 'failed', 'skipped']);

export function createEmptyVault(): VaultData {
  return {
    schema_version: SCHEMA_VERSION,
    notebooks: [],
    repos: [],
  };
}

export function createRepoEntry(
  parsed: ParsedGithubRepo,
  overrides: Partial<Pick<RepoEntry, 'title' | 'description' | 'goal' | 'category' | 'vco_target' | 'priority' | 'notes' | 'tags' | 'subcategories'>> = {},
  nowIso: string = new Date().toISOString(),
): RepoEntry {
  return {
    id: parsed.id,
    url: parsed.url,
    owner: parsed.owner,
    repo: parsed.repo,
    title: overrides.title?.trim() || parsed.repo,
    description: overrides.description?.trim() || '',
    goal: overrides.goal?.trim() || '',
    category: overrides.category && CATEGORY_SET.has(overrides.category) ? overrides.category : 'other',
    subcategories: overrides.subcategories ? normalizeStringList(overrides.subcategories) : [],
    tags: overrides.tags ? normalizeStringList(overrides.tags) : [],
    vco_target: overrides.vco_target?.trim() || '',
    priority: overrides.priority && PRIORITY_SET.has(overrides.priority) ? overrides.priority : 'medium',
    github_meta: {
      language: null,
      topics: [],
      stars: null,
      default_branch: null,
      license: null,
      pushed_at: null,
      archived: false,
    },
    auto_classified: null,
    user_locked_fields: [],
    notebooklm_sync: [],
    notes: overrides.notes?.trim() || '',
    created_at: nowIso,
    updated_at: nowIso,
  };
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

export function addReposToVault(
  vault: VaultData,
  parsedRepos: ParsedGithubRepo[],
  overrides: Partial<Pick<RepoEntry, 'goal' | 'category' | 'vco_target' | 'priority' | 'notes' | 'tags'>> = {},
  nowIso: string = new Date().toISOString(),
): AddReposResult {
  const existingIds = new Set(vault.repos.map((r) => r.id.toLowerCase()));
  const added: RepoEntry[] = [];
  const duplicates: string[] = [];

  for (const parsed of parsedRepos) {
    const id = parsed.id.toLowerCase();
    if (existingIds.has(id)) {
      duplicates.push(parsed.id);
      continue;
    }
    existingIds.add(id);
    added.push(createRepoEntry(parsed, overrides, nowIso));
  }

  return {
    vault: {
      ...vault,
      repos: [...added, ...vault.repos],
    },
    added,
    duplicates,
  };
}

export type EditableRepoFields = Partial<
  Pick<RepoEntry, 'title' | 'description' | 'goal' | 'category' | 'subcategories' | 'tags' | 'vco_target' | 'priority' | 'notes'>
>;

export function updateRepoEntry(
  vault: VaultData,
  repoId: string,
  patch: EditableRepoFields,
  lockPatchedFields = true,
  nowIso: string = new Date().toISOString(),
): VaultData {
  const targetId = repoId.toLowerCase();
  return {
    ...vault,
    repos: vault.repos.map((repo) => {
      if (repo.id.toLowerCase() !== targetId) return repo;
      const locked = new Set(repo.user_locked_fields);
      if (lockPatchedFields) {
        for (const key of Object.keys(patch)) {
          locked.add(key);
        }
      }
      return {
        ...repo,
        ...patch,
        subcategories: patch.subcategories ? normalizeStringList(patch.subcategories) : repo.subcategories,
        tags: patch.tags ? normalizeStringList(patch.tags) : repo.tags,
        user_locked_fields: Array.from(locked),
        updated_at: nowIso,
      };
    }),
  };
}

export function unlockRepoFields(
  vault: VaultData,
  repoId: string,
  fields?: string[],
  nowIso: string = new Date().toISOString(),
): VaultData {
  const targetId = repoId.toLowerCase();
  const fieldsToUnlock = fields ? new Set(fields) : null;
  return {
    ...vault,
    repos: vault.repos.map((repo) => {
      if (repo.id.toLowerCase() !== targetId) return repo;
      return {
        ...repo,
        user_locked_fields: fieldsToUnlock
          ? repo.user_locked_fields.filter((f) => !fieldsToUnlock.has(f))
          : [],
        updated_at: nowIso,
      };
    }),
  };
}

export function deleteReposFromVault(vault: VaultData, repoIds: string[]): VaultData {
  const idSet = new Set(repoIds.map((id) => id.toLowerCase()));
  return {
    ...vault,
    repos: vault.repos.filter((repo) => !idSet.has(repo.id.toLowerCase())),
  };
}

export function addNotebookTarget(
  vault: VaultData,
  notebook: NotebookTarget,
  nowIso: string = new Date().toISOString(),
): VaultData {
  const stamped: NotebookTarget = {
    ...notebook,
    updated_at: notebook.updated_at ?? nowIso,
  };
  const exists = vault.notebooks.some((nb) => nb.id === stamped.id);
  if (exists) {
    return {
      ...vault,
      notebooks: vault.notebooks.map((nb) => (nb.id === stamped.id ? stamped : nb)),
    };
  }
  return {
    ...vault,
    notebooks: [...vault.notebooks, stamped],
  };
}

export function deleteNotebookTarget(vault: VaultData, notebookId: string): VaultData {
  return {
    ...vault,
    notebooks: vault.notebooks.filter((nb) => nb.id !== notebookId),
  };
}

export function renameNotebookTarget(
  vault: VaultData,
  notebookId: string,
  newName: string,
  nowIso: string = new Date().toISOString(),
): VaultData {
  const trimmed = newName.trim();
  if (!trimmed) return vault;
  return {
    ...vault,
    notebooks: vault.notebooks.map((nb) =>
      nb.id === notebookId ? { ...nb, name: trimmed, updated_at: nowIso } : nb,
    ),
  };
}

export function upsertNotebookSyncRecord(
  vault: VaultData,
  repoId: string,
  record: NotebookSyncRecord,
  nowIso: string = new Date().toISOString(),
): VaultData {
  const targetId = repoId.toLowerCase();
  return {
    ...vault,
    repos: vault.repos.map((repo) => {
      if (repo.id.toLowerCase() !== targetId) return repo;
      const existingIdx = repo.notebooklm_sync.findIndex(
        (rec) => rec.notebook_id === record.notebook_id,
      );
      const nextSync =
        existingIdx >= 0
          ? repo.notebooklm_sync.map((rec, idx) => (idx === existingIdx ? record : rec))
          : [...repo.notebooklm_sync, record];
      return {
        ...repo,
        notebooklm_sync: nextSync,
        updated_at: nowIso,
      };
    }),
  };
}

export function buildVaultExport(
  vault: VaultData,
  selectedIds?: string[],
  nowIso: string = new Date().toISOString(),
): VaultExport {
  const repos =
    selectedIds && selectedIds.length > 0
      ? vault.repos.filter((r) => selectedIds.includes(r.id))
      : vault.repos;

  return {
    schema_version: SCHEMA_VERSION,
    exported_at: nowIso,
    notebooks: vault.notebooks,
    repos,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateNotebook(raw: unknown): NotebookTarget | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  if (typeof raw.url !== 'string' || !raw.url.trim()) return null;
  return {
    id: raw.id.trim(),
    name: raw.name.trim(),
    url: raw.url.trim(),
    ...(typeof raw.updated_at === 'string' && raw.updated_at.trim()
      ? { updated_at: raw.updated_at.trim() }
      : {}),
  };
}

function validateSyncRecords(raw: unknown): NotebookSyncRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: NotebookSyncRecord[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item.notebook_id !== 'string' || !item.notebook_id.trim()) continue;
    const status = typeof item.status === 'string' && SYNC_STATUS_SET.has(item.status)
      ? (item.status as NotebookSyncRecord['status'])
      : 'pending';
    out.push({
      notebook_id: item.notebook_id.trim(),
      status,
      synced_at: typeof item.synced_at === 'string' ? item.synced_at : null,
      error: typeof item.error === 'string' ? item.error : null,
    });
  }
  return out;
}

function validateRepoEntry(raw: unknown, nowIso: string): RepoEntry | null {
  if (!isRecord(raw) || typeof raw.url !== 'string') return null;
  const parsed = parseGithubRepoUrl(raw.url);
  if (!parsed) return null;

  const metaRaw = isRecord(raw.github_meta) ? raw.github_meta : {};
  const autoRaw = isRecord(raw.auto_classified) ? raw.auto_classified : null;

  const category: CategoryId =
    typeof raw.category === 'string' && CATEGORY_SET.has(raw.category)
      ? (raw.category as CategoryId)
      : 'other';

  const priority: Priority =
    typeof raw.priority === 'string' && PRIORITY_SET.has(raw.priority)
      ? (raw.priority as Priority)
      : 'medium';

  return {
    id: parsed.id,
    url: parsed.url,
    owner: parsed.owner,
    repo: parsed.repo,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : parsed.repo,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    goal: typeof raw.goal === 'string' ? raw.goal.trim() : '',
    category,
    subcategories: normalizeStringList(raw.subcategories),
    tags: normalizeStringList(raw.tags),
    vco_target: typeof raw.vco_target === 'string' ? raw.vco_target.trim() : '',
    priority,
    github_meta: {
      language: typeof metaRaw.language === 'string' ? metaRaw.language : null,
      topics: normalizeStringList(metaRaw.topics),
      stars: typeof metaRaw.stars === 'number' && Number.isFinite(metaRaw.stars) ? metaRaw.stars : null,
      default_branch: typeof metaRaw.default_branch === 'string' ? metaRaw.default_branch : null,
      license: typeof metaRaw.license === 'string' ? metaRaw.license : null,
      pushed_at: typeof metaRaw.pushed_at === 'string' ? metaRaw.pushed_at : null,
      archived: Boolean(metaRaw.archived),
    },
    auto_classified:
      autoRaw && typeof autoRaw.confidence === 'number' && typeof autoRaw.classified_at === 'string'
        ? {
            confidence: Math.max(0, Math.min(1, autoRaw.confidence)),
            rule_hits: normalizeStringList(autoRaw.rule_hits),
            classified_at: autoRaw.classified_at,
          }
        : null,
    user_locked_fields: normalizeStringList(raw.user_locked_fields),
    notebooklm_sync: validateSyncRecords(raw.notebooklm_sync),
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    created_at: typeof raw.created_at === 'string' ? raw.created_at : nowIso,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : nowIso,
  };
}

export function parseAndValidateImport(jsonText: string, nowIso: string = new Date().toISOString()): VaultData {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('File JSON không hợp lệ (không thể parse).');
  }

  if (!isRecord(raw)) {
    throw new Error('Cấu trúc JSON phải là một object chứa mảng "repos".');
  }
  if (!Array.isArray(raw.repos)) {
    throw new Error('Thiếu mảng "repos" hợp lệ trong JSON.');
  }

  const notebooks: NotebookTarget[] = [];
  if (Array.isArray(raw.notebooks)) {
    for (const item of raw.notebooks) {
      const valid = validateNotebook(item);
      if (valid) notebooks.push(valid);
    }
  }

  const seenRepoIds = new Set<string>();
  const repos: RepoEntry[] = [];
  for (const item of raw.repos) {
    const valid = validateRepoEntry(item, nowIso);
    if (!valid || seenRepoIds.has(valid.id)) continue;
    seenRepoIds.add(valid.id);
    repos.push(valid);
  }

  return {
    schema_version: typeof raw.schema_version === 'string' ? raw.schema_version : SCHEMA_VERSION,
    notebooks,
    repos,
  };
}

export function mergeVaultImport(
  existing: VaultData,
  incoming: VaultData,
  nowIso: string = new Date().toISOString(),
): MergeImportResult {
  const notebookMap = new Map(existing.notebooks.map((nb) => [nb.id, nb]));
  for (const nb of incoming.notebooks) {
    const existingNb = notebookMap.get(nb.id);
    if (!existingNb) {
      notebookMap.set(nb.id, nb);
      continue;
    }
    if (nb.updated_at && (!existingNb.updated_at || nb.updated_at > existingNb.updated_at)) {
      notebookMap.set(nb.id, nb);
    }
  }

  const repoMap = new Map(existing.repos.map((r) => [r.id.toLowerCase(), r]));
  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const inc of incoming.repos) {
    const key = inc.id.toLowerCase();
    const cur = repoMap.get(key);
    if (!cur) {
      repoMap.set(key, inc);
      addedCount += 1;
      continue;
    }

    const locked = new Set(cur.user_locked_fields);
    const merged: RepoEntry = { ...cur };
    let changed = false;

    const mergeField = <K extends keyof RepoEntry>(field: K, value: RepoEntry[K]) => {
      if (locked.has(field)) return;
      if (JSON.stringify(merged[field]) !== JSON.stringify(value)) {
        merged[field] = value;
        changed = true;
      }
    };

    mergeField('title', inc.title || cur.title);
    mergeField('description', inc.description || cur.description);
    mergeField('goal', inc.goal || cur.goal);
    mergeField('category', inc.category !== 'other' ? inc.category : cur.category);
    mergeField('subcategories', inc.subcategories.length > 0 ? inc.subcategories : cur.subcategories);
    mergeField('tags', inc.tags.length > 0 ? inc.tags : cur.tags);
    mergeField('vco_target', inc.vco_target || cur.vco_target);
    mergeField('priority', inc.priority);
    mergeField('notes', inc.notes || cur.notes);

    if (changed) {
      merged.updated_at = nowIso;
      repoMap.set(key, merged);
      updatedCount += 1;
    } else {
      skippedCount += 1;
    }
  }

  return {
    vault: {
      schema_version: SCHEMA_VERSION,
      notebooks: Array.from(notebookMap.values()),
      repos: Array.from(repoMap.values()),
    },
    addedCount,
    updatedCount,
    skippedCount,
  };
}

let memoryFallback: VaultData | null = null;

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

export async function loadVault(): Promise<VaultData> {
  if (!hasChromeStorage()) {
    return memoryFallback ?? createEmptyVault();
  }
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const raw = result[STORAGE_KEY];
  if (!raw) return createEmptyVault();
  try {
    return parseAndValidateImport(typeof raw === 'string' ? raw : JSON.stringify(raw));
  } catch {
    return createEmptyVault();
  }
}

export async function saveVault(vault: VaultData): Promise<void> {
  if (!hasChromeStorage()) {
    memoryFallback = vault;
    return;
  }
  await chrome.storage.local.set({ [STORAGE_KEY]: vault });
}

export function subscribeVaultChanges(onChange: (vault: VaultData) => void): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => {};
  }
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    const raw = changes[STORAGE_KEY].newValue;
    if (!raw) {
      onChange(createEmptyVault());
      return;
    }
    try {
      onChange(parseAndValidateImport(typeof raw === 'string' ? raw : JSON.stringify(raw)));
    } catch {
      // Ignore malformed external updates
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
