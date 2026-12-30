import type { VaultData } from '../types/vault';
import {
  buildVaultExport,
  createEmptyVault,
  mergeVaultImport,
  parseAndValidateImport,
} from './vaultStorage';

export const GIST_FILENAME = 'github-vault.json';
const GITHUB_API_BASE = 'https://api.github.com';

export type GistSyncErrorKind =
  | 'missing_config'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'invalid_content'
  | 'network'
  | 'http_error';

export class GistSyncError extends Error {
  readonly kind: GistSyncErrorKind;
  readonly status?: number;

  constructor(kind: GistSyncErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'GistSyncError';
    this.kind = kind;
    this.status = status;
  }
}

export function extractGistId(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() === 'gist.github.com') {
      const segments = parsed.pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1] ?? '';
      return last.replace(/\.git$/i, '');
    }
  } catch {
    // Raw Gist ID, not a URL
  }
  return trimmed;
}

function buildHeaders(pat: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${pat.trim()}`,
    'Content-Type': 'application/json',
  };
}

function mapHttpError(status: number): GistSyncError {
  if (status === 401) {
    return new GistSyncError(
      'unauthorized',
      'GitHub Token không hợp lệ hoặc đã hết hạn.',
      status,
    );
  }
  if (status === 403) {
    return new GistSyncError(
      'forbidden',
      'Token thiếu quyền "gist" hoặc đã chạm giới hạn GitHub API.',
      status,
    );
  }
  if (status === 404) {
    return new GistSyncError(
      'not_found',
      'Không tìm thấy Secret Gist (kiểm tra lại Gist ID hoặc quyền token).',
      status,
    );
  }
  return new GistSyncError('http_error', `Lỗi GitHub Gist API (HTTP ${status}).`, status);
}

interface GistFilePayload {
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GistResponsePayload {
  id?: string;
  html_url?: string;
  files?: Record<string, GistFilePayload | undefined>;
}

function vaultComparableKey(vault: VaultData): string {
  const notebooks = [...vault.notebooks]
    .map((nb) => ({ id: nb.id, name: nb.name, url: nb.url }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const repos = [...vault.repos]
    .map((r) => ({ ...r }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify({ notebooks, repos });
}

export async function createVaultGist(options: {
  pat: string;
  vault: VaultData;
  description?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ gistId: string; htmlUrl: string }> {
  const pat = options.pat.trim();
  if (!pat) {
    throw new GistSyncError('missing_config', 'Vui lòng nhập GitHub Token có quyền "gist" trước.');
  }
  const fetchFn = options.fetchImpl ?? fetch;
  const payload = buildVaultExport(options.vault);

  let res: Response;
  try {
    res = await fetchFn(`${GITHUB_API_BASE}/gists`, {
      method: 'POST',
      headers: buildHeaders(pat),
      body: JSON.stringify({
        description: options.description ?? 'SourceVault for NotebookLM (Sync)',
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(payload, null, 2),
          },
        },
      }),
    });
  } catch {
    throw new GistSyncError('network', 'Không thể kết nối GitHub Gist API.');
  }

  if (!res.ok) throw mapHttpError(res.status);
  const data = (await res.json()) as GistResponsePayload;
  if (!data.id) {
    throw new GistSyncError('invalid_content', 'GitHub không trả về Gist ID hợp lệ.');
  }
  return { gistId: data.id, htmlUrl: data.html_url ?? `https://gist.github.com/${data.id}` };
}

export async function fetchVaultFromGist(options: {
  pat: string;
  gistId: string;
  fetchImpl?: typeof fetch;
}): Promise<VaultData> {
  const pat = options.pat.trim();
  const gistId = extractGistId(options.gistId);
  if (!pat || !gistId) {
    throw new GistSyncError('missing_config', 'Thiếu GitHub Token hoặc Gist ID.');
  }

  const fetchFn = options.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchFn(`${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId)}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildHeaders(pat),
    });
  } catch {
    throw new GistSyncError('network', 'Không thể kết nối GitHub Gist API.');
  }

  if (!res.ok) throw mapHttpError(res.status);
  const data = (await res.json()) as GistResponsePayload;
  const file = data.files?.[GIST_FILENAME];
  if (!file) {
    return createEmptyVault();
  }

  let content = file.content ?? '';
  if (file.truncated && file.raw_url) {
    let rawRes: Response;
    try {
      rawRes = await fetchFn(file.raw_url, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${pat}` },
      });
    } catch {
      throw new GistSyncError('network', 'Không thể tải đầy đủ nội dung Gist.');
    }
    if (!rawRes.ok) throw mapHttpError(rawRes.status);
    content = await rawRes.text();
  }

  if (!content.trim()) return createEmptyVault();
  try {
    return parseAndValidateImport(content);
  } catch {
    throw new GistSyncError('invalid_content', 'File github-vault.json trong Gist không đúng định dạng.');
  }
}

export async function updateVaultGist(options: {
  pat: string;
  gistId: string;
  vault: VaultData;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const pat = options.pat.trim();
  const gistId = extractGistId(options.gistId);
  if (!pat || !gistId) {
    throw new GistSyncError('missing_config', 'Thiếu GitHub Token hoặc Gist ID.');
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const payload = buildVaultExport(options.vault);
  let res: Response;
  try {
    res = await fetchFn(`${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId)}`, {
      method: 'PATCH',
      headers: buildHeaders(pat),
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(payload, null, 2),
          },
        },
      }),
    });
  } catch {
    throw new GistSyncError('network', 'Không thể kết nối GitHub Gist API để cập nhật.');
  }

  if (!res.ok) throw mapHttpError(res.status);
}

export interface GistSyncResult {
  vault: VaultData;
  addedFromRemote: number;
  updatedFromRemote: number;
  pushed: boolean;
}

export async function pullAndMergeFromGist(options: {
  pat: string;
  gistId: string;
  localVault: VaultData;
  fetchImpl?: typeof fetch;
  nowIso?: string;
}): Promise<Omit<GistSyncResult, 'pushed'>> {
  const remoteVault = await fetchVaultFromGist({
    pat: options.pat,
    gistId: options.gistId,
    fetchImpl: options.fetchImpl,
  });
  const merged = mergeVaultImport(options.localVault, remoteVault, options.nowIso);
  return {
    vault: merged.vault,
    addedFromRemote: merged.addedCount,
    updatedFromRemote: merged.updatedCount,
  };
}

export async function mergeAndPushVaultToGist(options: {
  pat: string;
  gistId: string;
  localVault: VaultData;
  fetchImpl?: typeof fetch;
  nowIso?: string;
}): Promise<GistSyncResult> {
  const remoteVault = await fetchVaultFromGist({
    pat: options.pat,
    gistId: options.gistId,
    fetchImpl: options.fetchImpl,
  });
  const merged = mergeVaultImport(options.localVault, remoteVault, options.nowIso);
  const remoteChanged = vaultComparableKey(merged.vault) !== vaultComparableKey(remoteVault);

  if (remoteChanged) {
    await updateVaultGist({
      pat: options.pat,
      gistId: options.gistId,
      vault: merged.vault,
      fetchImpl: options.fetchImpl,
    });
  }

  return {
    vault: merged.vault,
    addedFromRemote: merged.addedCount,
    updatedFromRemote: merged.updatedCount,
    pushed: remoteChanged,
  };
}
