export interface ParsedGithubRepo {
  id: string;
  owner: string;
  repo: string;
  url: string;
}

const RESERVED_OWNER_SEGMENTS = new Set([
  'about',
  'account',
  'apps',
  'blog',
  'collections',
  'contact',
  'customer-stories',
  'dashboard',
  'enterprise',
  'events',
  'explore',
  'features',
  'issues',
  'login',
  'logout',
  'marketplace',
  'new',
  'notifications',
  'orgs',
  'pricing',
  'pulls',
  'search',
  'security',
  'settings',
  'signup',
  'sponsors',
  'stars',
  'topics',
  'trending',
  'watching',
]);

const VALID_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;
const GITHUB_URL_CANDIDATE_RE = /(?:https?:\/\/)?(?:www\.)?github\.com\/[^\s<>"'`)\]]+/gi;

export function parseGithubRepoUrl(rawInput: string): ParsedGithubRepo | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (/^(?:www\.)?github\.com\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;

  const owner = segments[0];
  let repo = segments[1];
  if (repo.toLowerCase().endsWith('.git')) {
    repo = repo.slice(0, -4);
  }

  if (RESERVED_OWNER_SEGMENTS.has(owner.toLowerCase())) return null;
  if (!VALID_SEGMENT_RE.test(owner) || !VALID_SEGMENT_RE.test(repo)) return null;
  if (owner === '.' || owner === '..' || repo === '.' || repo === '..') return null;

  const id = `${owner}/${repo}`.toLowerCase();
  const url = `https://github.com/${owner}/${repo}`;
  return { id, owner, repo, url };
}

export function extractGithubReposFromText(text: string): ParsedGithubRepo[] {
  if (!text.trim()) return [];

  const matches = text.match(GITHUB_URL_CANDIDATE_RE) ?? [];
  const seen = new Set<string>();
  const results: ParsedGithubRepo[] = [];

  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?]+$/, '');
    const parsed = parseGithubRepoUrl(cleaned);
    if (!parsed || seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    results.push(parsed);
  }

  return results;
}

export function extractGithubReposFromUrls(
  urls: Array<string | undefined | null>,
): ParsedGithubRepo[] {
  const seen = new Set<string>();
  const results: ParsedGithubRepo[] = [];

  for (const raw of urls) {
    if (!raw) continue;
    const parsed = parseGithubRepoUrl(raw);
    if (!parsed || seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    results.push(parsed);
  }

  return results;
}
