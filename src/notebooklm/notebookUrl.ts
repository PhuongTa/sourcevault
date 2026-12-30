const NOTEBOOKLM_HOSTS = new Set(['notebooklm.google.com', 'notebook.google.com']);

export interface ParsedNotebookTarget {
  id: string;
  url: string;
}

export function parseNotebookLmUrl(rawUrl: string): ParsedNotebookTarget | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!NOTEBOOKLM_HOSTS.has(host)) {
    return null;
  }

  const match = parsed.pathname.match(/^(?:\/u\/\d+)?\/notebook\/([A-Za-z0-9_-]+)/);
  if (!match) {
    return null;
  }

  const notebookId = match[1];
  return {
    id: notebookId,
    url: `https://${host}/notebook/${notebookId}`,
  };
}

export function isSameNotebookTab(tabUrl: string | undefined, targetNotebookUrl: string): boolean {
  if (!tabUrl) return false;
  const tabParsed = parseNotebookLmUrl(tabUrl);
  const targetParsed = parseNotebookLmUrl(targetNotebookUrl);
  if (!tabParsed || !targetParsed) return false;
  return tabParsed.id === targetParsed.id;
}
