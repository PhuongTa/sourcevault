import type { RepoEntry } from '../types/vault';
import { applyEnrichmentToRepo, type ApplyEnrichmentResult } from './classifier';
import { fetchGithubRepoMeta, GithubApiError } from './githubApi';

export interface AutoEnrichResult extends ApplyEnrichmentResult {
  usedApi: boolean;
  rateLimited: boolean;
  errorMessage: string | null;
}

export async function autoEnrichRepo(
  repo: RepoEntry,
  pat?: string,
  nowIso: string = new Date().toISOString(),
  fetchImpl?: typeof fetch,
): Promise<AutoEnrichResult> {
  try {
    const apiResult = await fetchGithubRepoMeta(repo.owner, repo.repo, { pat, fetchImpl });
    const enriched = applyEnrichmentToRepo(repo, apiResult, nowIso);
    return {
      ...enriched,
      usedApi: true,
      rateLimited: false,
      errorMessage: null,
    };
  } catch (err) {
    const fallback = applyEnrichmentToRepo(repo, null, nowIso);
    const rateLimited =
      err instanceof GithubApiError && (err.kind === 'rate_limit' || err.kind === 'unauthorized');
    const errorMessage = err instanceof Error ? err.message : 'Không thể lấy metadata GitHub.';
    return {
      ...fallback,
      usedApi: false,
      rateLimited,
      errorMessage,
    };
  }
}
