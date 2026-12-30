import { describe, expect, it, vi } from 'vitest';
import { createRepoEntry, upsertNotebookSyncRecord } from '../storage/vaultStorage';
import { createBatchQueueRunner } from './batchQueue';

function makeRepo(owner: string, repo: string) {
  return createRepoEntry({
    id: `${owner}/${repo}`.toLowerCase(),
    owner,
    repo,
    url: `https://github.com/${owner}/${repo}`,
  });
}

describe('createBatchQueueRunner', () => {
  it('skips already inserted repos and processes pending repos with delay', async () => {
    const repoA = makeRepo('acme', 'alpha');
    const repoB = makeRepo('acme', 'beta');
    const syncedVault = upsertNotebookSyncRecord(
      { schema_version: '1.0.0', notebooks: [], repos: [repoA, repoB] },
      repoA.id,
      { notebook_id: 'nb_1', status: 'inserted', synced_at: '2026-12-28T00:00:00Z', error: null },
    );

    const insertFn = vi.fn(async (url: string) => ({ ok: true, url }));
    const sleepFn = vi.fn(async () => {});

    const { promise } = createBatchQueueRunner({
      notebookId: 'nb_1',
      repos: syncedVault.repos,
      delayMs: 500,
      skipAlreadyInserted: true,
      insertFn,
      sleepFn,
    });

    const finalState = await promise;
    expect(insertFn).toHaveBeenCalledTimes(1);
    expect(insertFn).toHaveBeenCalledWith(repoB.url, repoB.id);
    expect(finalState.items.find((i) => i.repoId === repoA.id)?.status).toBe('skipped');
    expect(finalState.items.find((i) => i.repoId === repoB.id)?.status).toBe('inserted');
    expect(finalState.fatalError).toBeNull();
  });

  it('stops safely on fatal error such as NOT_LOGGED_IN or CAPTCHA_DETECTED', async () => {
    const repos = [makeRepo('acme', 'one'), makeRepo('acme', 'two')];
    const insertFn = vi.fn(async (url: string) => ({
      ok: false,
      url,
      errorCode: 'CAPTCHA_DETECTED' as const,
      message: 'Phát hiện CAPTCHA',
    }));

    const { promise } = createBatchQueueRunner({
      notebookId: 'nb_1',
      repos,
      delayMs: 0,
      insertFn,
      sleepFn: async () => {},
    });

    const finalState = await promise;
    expect(insertFn).toHaveBeenCalledTimes(1);
    expect(finalState.fatalError).toBe('Phát hiện CAPTCHA');
    expect(finalState.running).toBe(false);
    expect(finalState.items[0].status).toBe('failed');
    expect(finalState.items[1].status).toBe('pending');
  });

  it('supports cancel mid-queue', async () => {
    const repos = [makeRepo('acme', 'one'), makeRepo('acme', 'two')];
    let controllerRef: { cancel: () => void } | null = null;
    const insertFn = vi.fn(async (url: string) => {
      controllerRef?.cancel();
      return { ok: true, url };
    });

    const { controller, promise } = createBatchQueueRunner({
      notebookId: 'nb_1',
      repos,
      delayMs: 0,
      insertFn,
      sleepFn: async () => {},
    });
    controllerRef = controller;

    const finalState = await promise;
    expect(insertFn).toHaveBeenCalledTimes(1);
    expect(finalState.cancelled).toBe(true);
    expect(finalState.items[0].status).toBe('inserted');
    expect(finalState.items[1].status).toBe('pending');
  });
});
