import { describe, expect, it } from 'vitest';
import {
  extractGithubReposFromText,
  extractGithubReposFromUrls,
  parseGithubRepoUrl,
} from './githubUrl';

describe('parseGithubRepoUrl', () => {
  it('normalizes standard and nested repo URLs', () => {
    expect(parseGithubRepoUrl('https://github.com/OpenAI/Codex/tree/main/src?tab=readme#top')).toEqual({
      id: 'openai/codex',
      owner: 'OpenAI',
      repo: 'Codex',
      url: 'https://github.com/OpenAI/Codex',
    });
  });

  it('strips trailing .git and supports missing scheme', () => {
    expect(parseGithubRepoUrl('github.com/vitejs/vite.git')).toEqual({
      id: 'vitejs/vite',
      owner: 'vitejs',
      repo: 'vite',
      url: 'https://github.com/vitejs/vite',
    });
  });

  it('rejects reserved non-repo routes and invalid URLs', () => {
    expect(parseGithubRepoUrl('https://github.com/settings/profile')).toBeNull();
    expect(parseGithubRepoUrl('https://github.com/explore')).toBeNull();
    expect(parseGithubRepoUrl('https://github.com/only-owner')).toBeNull();
    expect(parseGithubRepoUrl('https://example.com/owner/repo')).toBeNull();
    expect(parseGithubRepoUrl('')).toBeNull();
  });
});

describe('extractGithubReposFromText', () => {
  it('extracts unique repos from multi-line mixed text', () => {
    const text = `
      Check https://github.com/OwnerA/RepoOne.
      Duplicate: https://github.com/ownera/repoone/issues/12
      Also: github.com/OwnerB/RepoTwo,
    `;
    const repos = extractGithubReposFromText(text);
    expect(repos.map((r) => r.id)).toEqual(['ownera/repoone', 'ownerb/repotwo']);
  });
});

describe('extractGithubReposFromUrls', () => {
  it('extracts unique GitHub repos from tab URLs while skipping non-repo URLs', () => {
    const urls = [
      'https://github.com/google/skills',
      'https://notebook.google.com/notebook/abc',
      'https://github.com/google/skills/tree/main/docs',
      'https://github.com/settings/tokens',
      undefined,
      null,
      '',
      'https://github.com/addyosmani/agent-skills',
      'chrome://extensions/',
    ];
    const repos = extractGithubReposFromUrls(urls);
    expect(repos.map((r) => r.id)).toEqual(['google/skills', 'addyosmani/agent-skills']);
  });
});
