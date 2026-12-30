import type { NotebookSyncStatus, RepoEntry } from '../types/vault';
import type { NlmErrorCode, NlmInsertResponse } from './messages';

export interface BatchQueueItem {
  repoId: string;
  url: string;
  status: NotebookSyncStatus;
  error: string | null;
}

export interface BatchQueueState {
  notebookId: string;
  running: boolean;
  paused: boolean;
  cancelled: boolean;
  fatalError: string | null;
  items: BatchQueueItem[];
}

export interface BatchQueueController {
  pause: () => void;
  resume: () => void;
  cancel: () => void;
}

export type BatchQueueSource = Pick<RepoEntry, 'id' | 'url' | 'notebooklm_sync'>;

export interface RunBatchQueueOptions {
  notebookId: string;
  repos: BatchQueueSource[];
  delayMs?: number;
  skipAlreadyInserted?: boolean;
  insertFn: (url: string, repoId: string) => Promise<NlmInsertResponse>;
  onItemUpdate?: (item: BatchQueueItem, state: BatchQueueState) => void;
  onStateChange?: (state: BatchQueueState) => void;
  sleepFn?: (ms: number) => Promise<void>;
}

const FATAL_ERROR_CODES = new Set<NlmErrorCode>([
  'NOT_LOGGED_IN',
  'NOT_ON_NOTEBOOK_PAGE',
  'CAPTCHA_DETECTED',
  'CONTENT_SCRIPT_UNAVAILABLE',
]);

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRepoInsertedInNotebook(repo: BatchQueueSource, notebookId: string): boolean {
  return repo.notebooklm_sync.some(
    (rec) => rec.notebook_id === notebookId && rec.status === 'inserted',
  );
}

export function getRepoSyncStatus(repo: BatchQueueSource, notebookId: string): NotebookSyncStatus | null {
  const match = repo.notebooklm_sync.find((rec) => rec.notebook_id === notebookId);
  return match ? match.status : null;
}

export function createBatchQueueRunner(options: RunBatchQueueOptions): {
  controller: BatchQueueController;
  promise: Promise<BatchQueueState>;
} {
  const delayMs = options.delayMs ?? 1500;
  const skipAlreadyInserted = options.skipAlreadyInserted ?? true;
  const sleep = options.sleepFn ?? defaultSleep;

  const state: BatchQueueState = {
    notebookId: options.notebookId,
    running: true,
    paused: false,
    cancelled: false,
    fatalError: null,
    items: options.repos.map((repo) => ({
      repoId: repo.id,
      url: repo.url,
      status:
        skipAlreadyInserted && isRepoInsertedInNotebook(repo, options.notebookId)
          ? 'skipped'
          : 'pending',
      error: null,
    })),
  };

  let resumeWaiter: (() => void) | null = null;

  const emitState = () => {
    options.onStateChange?.({
      ...state,
      items: state.items.map((item) => ({ ...item })),
    });
  };

  const controller: BatchQueueController = {
    pause() {
      if (!state.running || state.cancelled) return;
      state.paused = true;
      emitState();
    },
    resume() {
      if (!state.paused) return;
      state.paused = false;
      const wake = resumeWaiter;
      resumeWaiter = null;
      emitState();
      wake?.();
    },
    cancel() {
      state.cancelled = true;
      state.paused = false;
      state.running = false;
      const wake = resumeWaiter;
      resumeWaiter = null;
      emitState();
      wake?.();
    },
  };

  const waitIfPaused = async () => {
    while (state.paused && !state.cancelled) {
      await new Promise<void>((resolve) => {
        resumeWaiter = resolve;
      });
    }
  };

  const promise = (async () => {
    emitState();

    for (let i = 0; i < state.items.length; i += 1) {
      await waitIfPaused();
      if (state.cancelled) break;

      const item = state.items[i];
      if (item.status === 'skipped') {
        options.onItemUpdate?.({ ...item }, { ...state, items: state.items.map((x) => ({ ...x })) });
        continue;
      }

      item.status = 'inserting';
      item.error = null;
      options.onItemUpdate?.({ ...item }, { ...state, items: state.items.map((x) => ({ ...x })) });
      emitState();

      let response: NlmInsertResponse;
      try {
        response = await options.insertFn(item.url, item.repoId);
      } catch (err) {
        response = {
          ok: false,
          url: item.url,
          errorCode: 'INSERT_FAILED',
          message: err instanceof Error ? err.message : 'Lỗi không xác định.',
        };
      }

      if (response.ok) {
        item.status = 'inserted';
        item.error = null;
      } else {
        item.status = 'failed';
        item.error = response.message ?? 'Không thể chèn URL vào NotebookLM.';
      }

      options.onItemUpdate?.({ ...item }, { ...state, items: state.items.map((x) => ({ ...x })) });
      emitState();

      if (!response.ok && response.errorCode && FATAL_ERROR_CODES.has(response.errorCode)) {
        state.fatalError = item.error;
        state.running = false;
        emitState();
        return {
          ...state,
          items: state.items.map((x) => ({ ...x })),
        };
      }

      const hasMorePending = state.items.slice(i + 1).some((x) => x.status === 'pending');
      if (hasMorePending && delayMs > 0 && !state.cancelled) {
        await sleep(delayMs);
      }
    }

    state.running = false;
    state.paused = false;
    emitState();
    return {
      ...state,
      items: state.items.map((x) => ({ ...x })),
    };
  })();

  return { controller, promise };
}
