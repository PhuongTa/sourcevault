export type NlmErrorCode =
  | 'NOT_LOGGED_IN'
  | 'NOT_ON_NOTEBOOK_PAGE'
  | 'DOM_SELECTOR_MISSING'
  | 'DIALOG_TIMEOUT'
  | 'CAPTCHA_DETECTED'
  | 'INSERT_FAILED'
  | 'NO_ACTIVE_TAB'
  | 'CONTENT_SCRIPT_UNAVAILABLE';

export type NlmRequest =
  | { type: 'NLM_PING' }
  | { type: 'NLM_INSERT_URL'; url: string };

export interface NlmPingResponse {
  ok: boolean;
  ready: boolean;
  currentUrl: string;
  errorCode?: NlmErrorCode;
  message?: string;
}

export interface NlmInsertResponse {
  ok: boolean;
  url: string;
  errorCode?: NlmErrorCode;
  message?: string;
}
