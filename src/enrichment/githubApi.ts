import type { GithubMeta } from '../types/vault';

export interface GithubApiResult {
  description: string;
  github_meta: GithubMeta;
}

export type GithubApiErrorKind =
  | 'rate_limit'
  | 'unauthorized'
  | 'not_found'
  | 'network'
  | 'http_error';

export class GithubApiError extends Error {
  readonly kind: GithubApiErrorKind;
  readonly status: number | null;
  readonly resetAt: string | null;

  constructor(kind: GithubApiErrorKind, message: string, status: number | null = null, resetAt: string | null = null) {
    super(message);
    this.name = 'GithubApiError';
    this.kind = kind;
    this.status = status;
    this.resetAt = resetAt;
  }
}

export interface FetchGithubMetaOptions {
  pat?: string;
  fetchImpl?: typeof fetch;
}

interface GithubRepoResponse {
  description?: unknown;
  language?: unknown;
  topics?: unknown;
  stargazers_count?: unknown;
  default_branch?: unknown;
  license?: { spdx_id?: unknown; name?: unknown } | null;
  pushed_at?: unknown;
  archived?: unknown;
}

function parseRateLimitReset(headers: Headers): string | null {
  const reset = headers.get('x-ratelimit-reset');
  if (!reset) return null;
  const epoch = Number(reset);
  if (!Number.isFinite(epoch) || epoch <= 0) return null;
  return new Date(epoch * 1000).toISOString();
}

export async function fetchGithubRepoMeta(
  owner: string,
  repo: string,
  options: FetchGithubMetaOptions = {},
): Promise<GithubApiResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  const pat = options.pat?.trim();
  if (pat) {
    headers.Authorization = `Bearer ${pat}`;
  }

  let response: Response;
  try {
    response = await fetchFn(url, { headers });
  } catch (err) {
    throw new GithubApiError(
      'network',
      err instanceof Error ? `Lỗi kết nối GitHub API: ${err.message}` : 'Lỗi kết nối GitHub API.',
    );
  }

  if (!response.ok) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    const resetAt = parseRateLimitReset(response.headers);

    if (response.status === 429 || (response.status === 403 && remaining === '0')) {
      throw new GithubApiError(
        'rate_limit',
        pat
          ? 'Đã chạm giới hạn GitHub API (rate limit) với PAT hiện tại.'
          : 'Đã chạm giới hạn GitHub API (60 req/giờ). Thêm GitHub PAT trong Settings để tăng lên 5000 req/giờ.',
        response.status,
        resetAt,
      );
    }
    if (response.status === 401) {
      throw new GithubApiError('unauthorized', 'GitHub PAT không hợp lệ hoặc đã hết hạn.', 401);
    }
    if (response.status === 404) {
      throw new GithubApiError('not_found', `Không tìm thấy repo ${owner}/${repo} (hoặc là private).`, 404);
    }
    throw new GithubApiError(
      'http_error',
      `GitHub API trả về mã lỗi ${response.status} cho ${owner}/${repo}.`,
      response.status,
    );
  }

  const data = (await response.json()) as GithubRepoResponse;
  const licenseObj = data.license && typeof data.license === 'object' ? data.license : null;
  const rawSpdx = licenseObj && typeof licenseObj.spdx_id === 'string' ? licenseObj.spdx_id : null;
  const rawLicenseName = licenseObj && typeof licenseObj.name === 'string' ? licenseObj.name : null;
  const license = rawSpdx && rawSpdx !== 'NOASSERTION' ? rawSpdx : rawLicenseName;

  const topics = Array.isArray(data.topics)
    ? data.topics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())
    : [];

  return {
    description: typeof data.description === 'string' ? data.description.trim() : '',
    github_meta: {
      language: typeof data.language === 'string' && data.language.trim() ? data.language.trim() : null,
      topics,
      stars: typeof data.stargazers_count === 'number' && Number.isFinite(data.stargazers_count)
        ? data.stargazers_count
        : null,
      default_branch: typeof data.default_branch === 'string' && data.default_branch.trim()
        ? data.default_branch.trim()
        : null,
      license,
      pushed_at: typeof data.pushed_at === 'string' ? data.pushed_at : null,
      archived: Boolean(data.archived),
    },
  };
}
