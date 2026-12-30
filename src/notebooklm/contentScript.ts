import type { NlmInsertResponse, NlmPingResponse, NlmRequest } from './messages';
import {
  NOTEBOOKLM_SELECTORS,
  findClickableByText,
  queryFirstVisible,
  runPreflightCheck,
} from './selectors';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(fn: () => T | null, timeoutMs = 4000, intervalMs = 150): Promise<T | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = fn();
    if (found) return found;
    await sleep(intervalMs);
  }
  return null;
}

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
  if (descriptor?.set) {
    descriptor.set.call(input, value);
  } else {
    input.value = value;
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function findDialogRoot(): ParentNode {
  const dialogs = document.querySelectorAll('[role="dialog"], mat-dialog-container');
  for (let i = dialogs.length - 1; i >= 0; i -= 1) {
    const d = dialogs[i];
    if (d instanceof HTMLElement && d.getBoundingClientRect().width > 0) {
      return d;
    }
  }
  return document;
}

async function handleInsertUrl(url: string): Promise<NlmInsertResponse> {
  const preflight = runPreflightCheck(document, window.location.href);
  if (!preflight.ok) {
    return {
      ok: false,
      url,
      errorCode: preflight.errorCode,
      message: preflight.message,
    };
  }

  try {
    let urlInput = queryFirstVisible(findDialogRoot(), NOTEBOOKLM_SELECTORS.urlInput) as
      | HTMLInputElement
      | HTMLTextAreaElement
      | null;

    if (!urlInput) {
      const addSourceBtn =
        queryFirstVisible(document, NOTEBOOKLM_SELECTORS.addSourceButton) ??
        findClickableByText(document, NOTEBOOKLM_SELECTORS.addSourceButtonTexts);
      if (!addSourceBtn) {
        return {
          ok: false,
          url,
          errorCode: 'DOM_SELECTOR_MISSING',
          message: 'Không tìm thấy nút "Add source".',
        };
      }
      addSourceBtn.click();
      await sleep(350);

      const websiteOption = await waitFor(
        () => {
          const scope = findDialogRoot();
          return (
            queryFirstVisible(scope, NOTEBOOKLM_SELECTORS.websiteOption) ??
            findClickableByText(scope, NOTEBOOKLM_SELECTORS.websiteOptionTexts)
          );
        },
        3000,
      );

      if (websiteOption) {
        websiteOption.click();
        await sleep(250);
      }

      urlInput = (await waitFor(
        () => queryFirstVisible(findDialogRoot(), NOTEBOOKLM_SELECTORS.urlInput),
        4000,
      )) as HTMLInputElement | HTMLTextAreaElement | null;
    }

    if (!urlInput) {
      return {
        ok: false,
        url,
        errorCode: 'DIALOG_TIMEOUT',
        message: 'Không mở được ô nhập URL Website trong NotebookLM.',
      };
    }

    urlInput.focus();
    setNativeInputValue(urlInput, url);
    await sleep(200);

    const scope = findDialogRoot();
    const insertBtn = await waitFor(
      () => {
        const direct = queryFirstVisible(scope, NOTEBOOKLM_SELECTORS.insertConfirmButton);
        if (direct && !direct.hasAttribute('disabled')) return direct;
        const byText = findClickableByText(scope, NOTEBOOKLM_SELECTORS.insertConfirmButtonTexts);
        if (byText && !byText.hasAttribute('disabled')) return byText;
        return null;
      },
      2500,
    );

    if (!insertBtn) {
      return {
        ok: false,
        url,
        errorCode: 'DOM_SELECTOR_MISSING',
        message: 'Đã điền URL nhưng không tìm thấy nút "Insert" khả dụng.',
      };
    }

    insertBtn.click();
    await sleep(500);

    return { ok: true, url };
  } catch (err) {
    return {
      ok: false,
      url,
      errorCode: 'INSERT_FAILED',
      message: err instanceof Error ? err.message : 'Lỗi không xác định khi chèn URL.',
    };
  }
}

const LOADED_FLAG = '__githubVaultNlmContentScriptLoaded';
const globalRef = globalThis as Record<string, unknown>;

if (!globalRef[LOADED_FLAG]) {
  globalRef[LOADED_FLAG] = true;

  chrome.runtime.onMessage.addListener((rawMessage: unknown, _sender, sendResponse) => {
    const message = rawMessage as NlmRequest | null;
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return false;
    }

    if (message.type === 'NLM_PING') {
      const check = runPreflightCheck(document, window.location.href);
      const resp: NlmPingResponse = {
        ok: true,
        ready: check.ok,
        currentUrl: window.location.href,
        errorCode: check.errorCode,
        message: check.message,
      };
      sendResponse(resp);
      return false;
    }

    if (message.type === 'NLM_INSERT_URL') {
      handleInsertUrl(message.url)
        .then((res) => sendResponse(res))
        .catch((err) => {
          sendResponse({
            ok: false,
            url: message.url,
            errorCode: 'INSERT_FAILED',
            message: err instanceof Error ? err.message : 'Lỗi thực thi content script.',
          } satisfies NlmInsertResponse);
        });
      return true;
    }

    return false;
  });
}
