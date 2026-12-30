import { describe, expect, it } from 'vitest';
import { parseYoutubeUrl } from '../capture/youtubeUrl';
import {
  addYoutubeItemsToVault,
  createEmptyYoutubeVault,
  deleteYoutubeItemsFromVault,
  mergeYoutubeVaultImport,
  parseAndValidateYoutubeImport,
  updateYoutubeEntry,
} from './youtubeStorage';

describe('youtubeStorage', () => {
  it('adds videos, channels, and playlists with deduplication', () => {
    const empty = createEmptyYoutubeVault();
    const parsed = [
      parseYoutubeUrl('https://www.youtube.com/watch?v=vid123456')!,
      parseYoutubeUrl('https://youtu.be/vid123456')!,
      parseYoutubeUrl('https://www.youtube.com/@fireship')!,
      parseYoutubeUrl('https://www.youtube.com/playlist?list=PL1234567890')!,
    ];

    const res = addYoutubeItemsToVault(empty, parsed);
    expect(res.added).toHaveLength(3);
    expect(res.duplicates).toEqual(['video:vid123456']);
    expect(res.vault.items).toHaveLength(3);
  });

  it('locks manually edited fields and preserves them on merge import', () => {
    const parsed = parseYoutubeUrl('https://www.youtube.com/watch?v=vid123456')!;
    const v1 = addYoutubeItemsToVault(createEmptyYoutubeVault(), [parsed]).vault;
    const v2 = updateYoutubeEntry(v1, parsed.id, {
      category: 'ai-agents',
      summary: 'Custom manual summary',
    });

    const incoming = parseAndValidateYoutubeImport(
      JSON.stringify({
        schema_version: '1.0.0',
        items: [
          {
            url: 'https://www.youtube.com/watch?v=vid123456',
            title: 'Updated Video Title',
            category: 'other',
            summary: 'Overwritten summary',
          },
        ],
      }),
    );

    const merged = mergeYoutubeVaultImport(v2, incoming);
    expect(merged.updatedCount).toBe(1);
    expect(merged.vault.items[0].category).toBe('ai-agents');
    expect(merged.vault.items[0].summary).toBe('Custom manual summary');
    expect(merged.vault.items[0].title).toBe('Updated Video Title');
  });

  it('deletes items cleanly', () => {
    const parsed = parseYoutubeUrl('https://www.youtube.com/@fireship')!;
    const v1 = addYoutubeItemsToVault(createEmptyYoutubeVault(), [parsed]).vault;
    const v2 = deleteYoutubeItemsFromVault(v1, [parsed.id]);
    expect(v2.items).toHaveLength(0);
  });
});
