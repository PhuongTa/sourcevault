export interface VaultSettings {
  githubPat: string;
  gistId: string;
  autoSyncGist: boolean;
  lastSyncedAt: string | null;
}

const SETTINGS_KEY = 'github_vault_settings_v1';

const DEFAULT_SETTINGS: VaultSettings = {
  githubPat: '',
  gistId: '',
  autoSyncGist: true,
  lastSyncedAt: null,
};

let memorySettings: VaultSettings = { ...DEFAULT_SETTINGS };

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

export async function loadSettings(): Promise<VaultSettings> {
  if (!hasChromeStorage()) {
    return { ...memorySettings };
  }
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  const raw = result[SETTINGS_KEY];
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  const rec = raw as Record<string, unknown>;
  return {
    githubPat: typeof rec.githubPat === 'string' ? rec.githubPat.trim() : '',
    gistId: typeof rec.gistId === 'string' ? rec.gistId.trim() : '',
    autoSyncGist: typeof rec.autoSyncGist === 'boolean' ? rec.autoSyncGist : true,
    lastSyncedAt: typeof rec.lastSyncedAt === 'string' ? rec.lastSyncedAt : null,
  };
}

export async function saveSettings(settings: VaultSettings): Promise<VaultSettings> {
  const normalized: VaultSettings = {
    githubPat: settings.githubPat.trim(),
    gistId: settings.gistId.trim(),
    autoSyncGist: Boolean(settings.autoSyncGist),
    lastSyncedAt: settings.lastSyncedAt ?? null,
  };
  if (!hasChromeStorage()) {
    memorySettings = normalized;
    return { ...normalized };
  }
  await chrome.storage.local.set({ [SETTINGS_KEY]: normalized });
  return normalized;
}

export function canAutoSyncGist(settings: VaultSettings): boolean {
  return Boolean(settings.autoSyncGist && settings.githubPat && settings.gistId);
}
