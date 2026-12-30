import { describe, expect, it, vi } from 'vitest';
import {
  GIST_FILENAME,
  GistSyncError,
  createVaultGist,
  extractGistId,
  fetchVaultFromGist,
  mergeAndPushVaultToGist,
} from './gistSync';
import { addReposToVault, createEmptyVault } from './vaultStorage';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('extractGistId', () => {
  it('accepts raw id or full gist URL', () => {
    expect(extractGistId('abc123def456')).toBe('abc123def456');
    expect(extractGistId('https://gist.github.com/user/abc123def456')).toBe('abc123def456');
    expect(extractGistId('https://gist.github.com/user/abc123def456.git')).toBe('abc123def456');
  });
});

describe('createVaultGist', () => {
  it('creates a private gist with github-vault.json', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ id: 'gist-999', html_url: 'https://gist.github.com/u/gist-999' }),
    );
    const result = await createVaultGist({
      pat: 'ghp_test',
      vault: createEmptyVault(),
      fetchImpl: fetchMock,
    });
    expect(result.gistId).toBe('gist-999');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.github.com/gists');
    expect(init?.method).toBe('POST');
    const parsedBody = JSON.parse(String(init?.body));
    expect(parsedBody.public).toBe(false);
    expect(parsedBody.files[GIST_FILENAME]).toBeDefined();
  });
});

describe('fetchVaultFromGist', () => {
  it('maps 403 error to friendly GistSyncError', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({}, 403));
    await expect(
      fetchVaultFromGist({ pat: 'ghp_test', gistId: 'g1', fetchImpl: fetchMock }),
    ).rejects.toBeInstanceOf(GistSyncError);
  });
});

describe('mergeAndPushVaultToGist', () => {
  it('merges remote and local repos and pushes only when remote differs', async () => {
    const localVault = addReposToVault(createEmptyVault(), [
      {
        id: 'local/one',
        owner: 'local',
        repo: 'one',
        url: 'https://github.com/local/one',
      },
    ]).vault;

    const remoteVault = addReposToVault(createEmptyVault(), [
      {
        id: 'remote/two',
        owner: 'remote',
        repo: 'two',
        url: 'https://github.com/remote/two',
      },
    ]).vault;

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'g1',
          files: {
            [GIST_FILENAME]: { content: JSON.stringify(remoteVault) },
          },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ id: 'g1' }));

    const result = await mergeAndPushVaultToGist({
      pat: 'ghp_test',
      gistId: 'g1',
      localVault,
      fetchImpl: fetchMock,
    });

    expect(result.pushed).toBe(true);
    expect(result.addedFromRemote).toBe(1);
    expect(result.vault.repos.map((r) => r.id).sort()).toEqual(['local/one', 'remote/two']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]?.method).toBe('PATCH');
  });

  it('skips PATCH when local and remote match', async () => {
    const sharedVault = addReposToVault(createEmptyVault(), [
      {
        id: 'same/repo',
        owner: 'same',
        repo: 'repo',
        url: 'https://github.com/same/repo',
      },
    ]).vault;

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        id: 'g1',
        files: {
          [GIST_FILENAME]: { content: JSON.stringify(sharedVault) },
        },
      }),
    );

    const result = await mergeAndPushVaultToGist({
      pat: 'ghp_test',
      gistId: 'g1',
      localVault: sharedVault,
      fetchImpl: fetchMock,
    });

    expect(result.pushed).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
