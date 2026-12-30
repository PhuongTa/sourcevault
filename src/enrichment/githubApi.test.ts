import { describe, expect, it, vi } from 'vitest';
import { fetchGithubRepoMeta, GithubApiError } from './githubApi';

describe('fetchGithubRepoMeta', () => {
  it('maps GitHub REST API response and sends Authorization header when PAT is provided', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          description: 'Multi-agent orchestration framework',
          language: 'TypeScript',
          topics: ['ai-agents', 'orchestration'],
          stargazers_count: 1520,
          default_branch: 'main',
          license: { spdx_id: 'MIT', name: 'MIT License' },
          pushed_at: '2026-12-01T10:00:00Z',
          archived: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await fetchGithubRepoMeta('acme', 'agent-hub', {
      pat: 'ghp_test_token',
      fetchImpl: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.github.com/repos/acme/agent-hub',
      expect.objectContaining({
        headers: expect.objectContaining({
          Accept: 'application/vnd.github+json',
          Authorization: 'Bearer ghp_test_token',
        }),
      }),
    );
    expect(result.description).toBe('Multi-agent orchestration framework');
    expect(result.github_meta).toEqual({
      language: 'TypeScript',
      topics: ['ai-agents', 'orchestration'],
      stars: 1520,
      default_branch: 'main',
      license: 'MIT',
      pushed_at: '2026-12-01T10:00:00Z',
      archived: false,
    });
  });

  it('throws rate_limit error when GitHub returns 403 with x-ratelimit-remaining: 0', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('rate limit exceeded', {
        status: 403,
        headers: {
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': '1800000000',
        },
      }),
    );

    await expect(fetchGithubRepoMeta('acme', 'repo', { fetchImpl: mockFetch })).rejects.toMatchObject({
      name: 'GithubApiError',
      kind: 'rate_limit',
      status: 403,
    });
  });

  it('throws not_found error on 404', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response('not found', { status: 404 }));

    try {
      await fetchGithubRepoMeta('acme', 'missing', { fetchImpl: mockFetch });
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(GithubApiError);
      expect((err as GithubApiError).kind).toBe('not_found');
    }
  });
});
