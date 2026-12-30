import type { NlmInsertResponse, NlmPingResponse, NlmRequest } from './messages';
import { isSameNotebookTab } from './notebookUrl';

export async function findOrFocusNotebookTab(notebookUrl: string): Promise<chrome.tabs.Tab | null> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
    return null;
  }

  const tabs = await chrome.tabs.query({
    url: ['https://notebooklm.google.com/*', 'https://notebook.google.com/*'],
  });
  const match = tabs.find((tab) => isSameNotebookTab(tab.url, notebookUrl));
  if (match && match.id !== undefined) {
    return match;
  }

  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab && isSameNotebookTab(activeTab.url, notebookUrl)) {
    return activeTab;
  }

  return null;
}

async function sendPing(tabId: number): Promise<NlmPingResponse | null> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, {
      type: 'NLM_PING',
    } satisfies NlmRequest)) as NlmPingResponse | undefined;
    return response ?? null;
  } catch {
    return null;
  }
}

export async function pingNotebookTab(tabId: number): Promise<NlmPingResponse> {
  const first = await sendPing(tabId);
  if (first) return first;

  // Auto-inject content script if the NotebookLM tab was opened before extension reload
  if (typeof chrome !== 'undefined' && chrome.scripting?.executeScript) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['contentScript.js'],
      });
      const retry = await sendPing(tabId);
      if (retry) return retry;
    } catch (err) {
      return {
        ok: false,
        ready: false,
        currentUrl: '',
        errorCode: 'CONTENT_SCRIPT_UNAVAILABLE',
        message:
          err instanceof Error
            ? `Không thể nạp script vào tab NotebookLM: ${err.message}`
            : 'Không thể nạp script vào tab NotebookLM. Hãy tải lại tab (F5).',
      };
    }
  }

  return {
    ok: false,
    ready: false,
    currentUrl: '',
    errorCode: 'CONTENT_SCRIPT_UNAVAILABLE',
    message: 'Content script chưa sẵn sàng trên tab NotebookLM. Hãy tải lại tab (F5).',
  };
}

export async function insertUrlIntoNotebookTab(
  tabId: number,
  url: string,
): Promise<NlmInsertResponse> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, {
      type: 'NLM_INSERT_URL',
      url,
    } satisfies NlmRequest)) as NlmInsertResponse | undefined;
    if (!response) {
      return {
        ok: false,
        url,
        errorCode: 'CONTENT_SCRIPT_UNAVAILABLE',
        message: 'Content script không phản hồi. Hãy tải lại tab NotebookLM (F5).',
      };
    }
    return response;
  } catch {
    return {
      ok: false,
      url,
      errorCode: 'CONTENT_SCRIPT_UNAVAILABLE',
      message: 'Mất kết nối tới tab NotebookLM. Hãy tải lại tab (F5).',
    };
  }
}
