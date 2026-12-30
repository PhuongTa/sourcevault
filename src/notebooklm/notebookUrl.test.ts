import { describe, expect, it } from 'vitest';
import { isSameNotebookTab, parseNotebookLmUrl } from './notebookUrl';

describe('parseNotebookLmUrl', () => {
  it('normalizes valid NotebookLM URLs including /u/<n>/ paths and extracts ID', () => {
    const parsed = parseNotebookLmUrl(
      'https://notebooklm.google.com/notebook/abc123_def-456?tab=sources#top',
    );
    expect(parsed).toEqual({
      id: 'abc123_def-456',
      url: 'https://notebooklm.google.com/notebook/abc123_def-456',
    });

    const multiAccount = parseNotebookLmUrl(
      'https://notebooklm.google.com/u/1/notebook/xyz-789?authuser=1',
    );
    expect(multiAccount).toEqual({
      id: 'xyz-789',
      url: 'https://notebooklm.google.com/notebook/xyz-789',
    });

    const newDomain = parseNotebookLmUrl(
      'https://notebook.google.com/notebook/a77d05d3-3d18-4446-9f65-b19ea63843be',
    );
    expect(newDomain).toEqual({
      id: 'a77d05d3-3d18-4446-9f65-b19ea63843be',
      url: 'https://notebook.google.com/notebook/a77d05d3-3d18-4446-9f65-b19ea63843be',
    });
  });

  it('rejects non-NotebookLM URLs or root pages without notebook ID', () => {
    expect(parseNotebookLmUrl('https://github.com/owner/repo')).toBeNull();
    expect(parseNotebookLmUrl('https://notebooklm.google.com/')).toBeNull();
    expect(parseNotebookLmUrl('not a url')).toBeNull();
  });

  it('matches tabs pointing to the same notebook regardless of query params', () => {
    expect(
      isSameNotebookTab(
        'https://notebooklm.google.com/notebook/nb_01?pli=1',
        'https://notebooklm.google.com/notebook/nb_01',
      ),
    ).toBe(true);
    expect(
      isSameNotebookTab(
        'https://notebooklm.google.com/notebook/nb_02',
        'https://notebooklm.google.com/notebook/nb_01',
      ),
    ).toBe(false);
  });
});
