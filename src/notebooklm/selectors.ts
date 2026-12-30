/**
 * Isolated DOM selectors for NotebookLM UI automation.
 * All selectors live here so UI updates only require changing one file.
 */
export const NOTEBOOKLM_SELECTORS = {
  addSourceButton: [
    'button[aria-label*="Add source" i]',
    'button[aria-label*="Thêm nguồn" i]',
    'button[data-test-id*="add-source" i]',
    'button.add-source-button',
  ],
  addSourceButtonTexts: ['add source', 'add sources', 'thêm nguồn', 'add'],

  websiteOption: [
    'button[aria-label*="Website" i]',
    'button[aria-label*="Trang web" i]',
    '[role="button"][aria-label*="Website" i]',
  ],
  websiteOptionTexts: ['website', 'trang web', 'web url', 'url'],

  urlInput: [
    'input[type="url"]',
    'textarea[placeholder*="url" i]',
    'input[placeholder*="url" i]',
    'input[placeholder*="https" i]',
    'textarea[placeholder*="https" i]',
    'textarea[aria-label*="url" i]',
    'input[aria-label*="url" i]',
    'input[placeholder*="paste" i]',
    'textarea[placeholder*="paste" i]',
  ],

  insertConfirmButton: [
    'button[aria-label*="Insert" i]',
    'button[aria-label*="Chèn" i]',
    'button[type="submit"]',
  ],
  insertConfirmButtonTexts: ['insert', 'chèn', 'add', 'thêm'],

  captchaMarkers: [
    'iframe[src*="recaptcha" i]',
    'iframe[src*="hcaptcha" i]',
    'iframe[src*="challenges.cloudflare.com" i]',
    '.g-recaptcha',
  ],
} as const;

export function isVisibleElement(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function queryFirstVisible(root: ParentNode, selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    const matches = root.querySelectorAll(selector);
    for (const node of matches) {
      if (isVisibleElement(node)) return node;
    }
  }
  return null;
}

export function findClickableByText(
  root: ParentNode,
  textCandidates: readonly string[],
): HTMLElement | null {
  const candidates = root.querySelectorAll('button, [role="button"], mat-chip, a[role="button"]');
  for (const el of candidates) {
    if (!isVisibleElement(el)) continue;
    const text = (el.textContent ?? '').trim().toLowerCase();
    const aria = (el.getAttribute('aria-label') ?? '').trim().toLowerCase();
    for (const target of textCandidates) {
      if (text === target || aria === target || text.includes(target)) {
        return el;
      }
    }
  }
  return null;
}

export function hasCaptchaChallenge(doc: Document): boolean {
  return Boolean(queryFirstVisible(doc, NOTEBOOKLM_SELECTORS.captchaMarkers));
}

export function isLoginRedirectUrl(url: string): boolean {
  return url.includes('accounts.google.com') || url.includes('/signin');
}

export interface PreflightResult {
  ok: boolean;
  errorCode?: 'NOT_LOGGED_IN' | 'NOT_ON_NOTEBOOK_PAGE' | 'CAPTCHA_DETECTED' | 'DOM_SELECTOR_MISSING';
  message?: string;
}

export function runPreflightCheck(doc: Document, href: string): PreflightResult {
  if (isLoginRedirectUrl(href)) {
    return {
      ok: false,
      errorCode: 'NOT_LOGGED_IN',
      message: 'Chưa đăng nhập NotebookLM. Vui lòng đăng nhập trong tab trình duyệt rồi thử lại.',
    };
  }
  if (
    !href.includes('notebooklm.google.com/notebook/') &&
    !href.includes('notebook.google.com/notebook/') &&
    !/https?:\/\/notebook(?:lm)?\.google\.com\/u\/\d+\/notebook\//.test(href)
  ) {
    return {
      ok: false,
      errorCode: 'NOT_ON_NOTEBOOK_PAGE',
      message: 'Tab hiện tại không phải trang chi tiết một NotebookLM.',
    };
  }
  if (hasCaptchaChallenge(doc)) {
    return {
      ok: false,
      errorCode: 'CAPTCHA_DETECTED',
      message: 'Phát hiện CAPTCHA/kiểm tra bảo mật trên trang. Queue đã dừng an toàn.',
    };
  }
  const hasAddSource =
    Boolean(queryFirstVisible(doc, NOTEBOOKLM_SELECTORS.addSourceButton)) ||
    Boolean(findClickableByText(doc, NOTEBOOKLM_SELECTORS.addSourceButtonTexts));
  const hasUrlInput = Boolean(queryFirstVisible(doc, NOTEBOOKLM_SELECTORS.urlInput));

  if (!hasAddSource && !hasUrlInput) {
    return {
      ok: false,
      errorCode: 'DOM_SELECTOR_MISSING',
      message: 'Không tìm thấy nút "Add source" trên NotebookLM (giao diện có thể đã thay đổi).',
    };
  }

  return { ok: true };
}
