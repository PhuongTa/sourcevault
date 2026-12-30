import { describe, expect, it } from 'vitest';
import { parseGithubRepoUrl } from '../capture/githubUrl';
import {
  addReposToVault,
  buildVaultExport,
  createEmptyVault,
  deleteReposFromVault,
  mergeVaultImport,
  parseAndValidateImport,
  updateRepoEntry,
} from './vaultStorage';

describe('vaultStorage', () => {
  it('adds repos and prevents duplicates case-insensitively', () => {
    const r1 = parseGithubRepoUrl('https://github.com/Acme/ToolOne')!;
    const r1Dup = parseGithubRepoUrl('https://github.com/acme/toolone/tree/dev')!;
    const r2 = parseGithubRepoUrl('https://github.com/Acme/ToolTwo')!;

    const res1 = addReposToVault(createEmptyVault(), [r1, r1Dup, r2], { category: 'mcp-tools' }, '2026-01-01T00:00:00Z');
    expect(res1.added).toHaveLength(2);
    expect(res1.duplicates).toEqual(['acme/toolone']);
    expect(res1.vault.repos[0].category).toBe('mcp-tools');
  });

  it('locks manually edited fields and preserves them during import merge', () => {
    const r1 = parseGithubRepoUrl('https://github.com/Acme/Core')!;
    const initial = addReposToVault(createEmptyVault(), [r1], {}, '2026-01-01T00:00:00Z').vault;
    const edited = updateRepoEntry(
      initial,
      r1.id,
      { goal: 'Keep this goal', priority: 'high' },
      true,
      '2026-01-02T00:00:00Z',
    );
    expect(edited.repos[0].user_locked_fields).toEqual(expect.arrayContaining(['goal', 'priority']));

    const incomingJson = JSON.stringify({
      schema_version: '1.0.0',
      notebooks: [{ id: 'nb_1', name: 'VCO', url: 'https://notebooklm.google.com/notebook/abc' }],
      repos: [
        {
          url: 'https://github.com/Acme/Core',
          goal: 'Overwrite attempt',
          priority: 'low',
          category: 'agent-orchestration',
          vco_target: 'vco-delegate',
        },
        {
          url: 'https://github.com/Acme/NewOne',
          category: 'automation',
        },
      ],
    });

    const parsed = parseAndValidateImport(incomingJson, '2026-01-03T00:00:00Z');
    const merged = mergeVaultImport(edited, parsed, '2026-01-03T00:00:00Z');
    expect(merged.addedCount).toBe(1);
    expect(merged.updatedCount).toBe(1);
    expect(merged.vault.notebooks).toHaveLength(1);

    const core = merged.vault.repos.find((r) => r.id === 'acme/core')!;
    expect(core.goal).toBe('Keep this goal');
    expect(core.priority).toBe('high');
    expect(core.category).toBe('agent-orchestration');
    expect(core.vco_target).toBe('vco-delegate');
  });

  it('exports selected subset and deletes by id', () => {
    const r1 = parseGithubRepoUrl('https://github.com/A/One')!;
    const r2 = parseGithubRepoUrl('https://github.com/B/Two')!;
    const vault = addReposToVault(createEmptyVault(), [r1, r2]).vault;

    const exported = buildVaultExport(vault, ['a/one'], '2026-01-01T00:00:00Z');
    expect(exported.repos.map((r) => r.id)).toEqual(['a/one']);

    const afterDelete = deleteReposFromVault(vault, ['a/one']);
    expect(afterDelete.repos.map((r) => r.id)).toEqual(['b/two']);
  });

  it('throws on invalid JSON import', () => {
    expect(() => parseAndValidateImport('{broken')).toThrow();
    expect(() => parseAndValidateImport('{"notebooks":[]}')).toThrow();
  });
});
