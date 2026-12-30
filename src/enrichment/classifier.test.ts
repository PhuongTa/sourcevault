import { describe, expect, it } from 'vitest';
import { createRepoEntry } from '../storage/vaultStorage';
import { applyEnrichmentToRepo, classifyRepo } from './classifier';

describe('classifyRepo', () => {
  it('classifies multi-agent orchestration repos with high confidence', () => {
    const result = classifyRepo(
      {
        owner: 'acme',
        repo: 'swarm-orchestrator',
        title: 'swarm-orchestrator',
        description: 'A multi-agent workflow engine for coding agents',
        github_meta: {
          language: 'TypeScript',
          topics: ['ai-agents', 'multi-agent'],
          stars: 2400,
          default_branch: 'main',
          license: 'MIT',
          pushed_at: '2026-12-01T00:00:00Z',
          archived: false,
        },
      },
      '2026-12-28T09:00:00Z',
    );

    expect(result.category).toBe('agent-orchestration');
    expect(result.vco_target).toBe('vco-delegate');
    expect(result.priority).toBe('high');
    expect(result.tags).toContain('typescript');
    expect(result.tags).toContain('ai-agents');
    expect(result.auto_classified.confidence).toBeGreaterThanOrEqual(0.75);
    expect(result.auto_classified.rule_hits.length).toBeGreaterThan(0);
  });

  it('classifies agent skill repos accurately into agent-skills', () => {
    const result = classifyRepo({
      owner: 'addyosmani',
      repo: 'agent-skills',
      title: 'agent-skills',
      description: 'Production-grade engineering skills for AI coding agents.',
      github_meta: {
        language: 'JavaScript',
        topics: ['agent-skills', 'ai-coding'],
        stars: 127035,
        default_branch: 'main',
        license: 'MIT',
        pushed_at: null,
        archived: false,
      },
    });

    expect(result.category).toBe('agent-skills');
    expect(result.vco_target).toBe('vco-skills');
    expect(result.priority).toBe('high');
  });

  it('classifies MCP servers into mcp-tools', () => {
    const result = classifyRepo({
      owner: 'modelcontextprotocol',
      repo: 'servers',
      title: 'servers',
      description: 'Official MCP server implementations',
      github_meta: {
        language: 'Python',
        topics: ['mcp-server'],
        stars: 500,
        default_branch: 'main',
        license: 'MIT',
        pushed_at: null,
        archived: false,
      },
    });

    expect(result.category).toBe('mcp-tools');
    expect(result.vco_target).toBe('vco-mcp');
  });

  it('falls back to other when no rules match', () => {
    const result = classifyRepo({
      owner: 'foo',
      repo: 'bar-baz',
      title: 'bar-baz',
      description: 'Simple utility script',
      github_meta: {
        language: 'Go',
        topics: [],
        stars: 5,
        default_branch: 'main',
        license: null,
        pushed_at: null,
        archived: false,
      },
    });

    expect(result.category).toBe('other');
    expect(result.priority).toBe('low');
    expect(result.tags).toEqual(['go']);
  });
});

describe('applyEnrichmentToRepo', () => {
  it('updates unlocked fields and preserves user_locked_fields', () => {
    const base = createRepoEntry({
      id: 'acme/chrome-mv3-starter',
      owner: 'acme',
      repo: 'chrome-mv3-starter',
      url: 'https://github.com/acme/chrome-mv3-starter',
    });
    const lockedRepo = {
      ...base,
      goal: 'Custom user goal',
      priority: 'high' as const,
      user_locked_fields: ['goal', 'priority'],
    };

    const { repo, skippedLockedFields, changedFields } = applyEnrichmentToRepo(
      lockedRepo,
      {
        description: 'Chrome Extension Manifest V3 template',
        github_meta: {
          language: 'TypeScript',
          topics: ['chrome-extension', 'manifest-v3'],
          stars: 3,
          default_branch: 'main',
          license: 'MIT',
          pushed_at: '2026-12-20T00:00:00Z',
          archived: true,
        },
      },
      '2026-12-28T09:10:00Z',
    );

    expect(repo.category).toBe('chrome-extension');
    expect(repo.description).toBe('Chrome Extension Manifest V3 template');
    expect(repo.goal).toBe('Custom user goal');
    expect(repo.priority).toBe('high');
    expect(repo.github_meta.archived).toBe(true);
    expect(skippedLockedFields).toContain('goal');
    expect(skippedLockedFields).toContain('priority');
    expect(changedFields).toContain('category');
    expect(changedFields).toContain('github_meta');
  });
});
