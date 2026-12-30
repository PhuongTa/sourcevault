import { describe, expect, it } from 'vitest';
import {
  extractYoutubeItemsFromText,
  parseYoutubeUrl,
} from './youtubeUrl';

describe('parseYoutubeUrl', () => {
  it('parses standard watch, youtu.be, shorts, and live video URLs', () => {
    expect(parseYoutubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s')).toEqual({
      id: 'video:dQw4w9WgXcQ',
      kind: 'video',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      videoId: 'dQw4w9WgXcQ',
      playlistId: null,
      channelId: null,
      handle: null,
    });

    expect(parseYoutubeUrl('https://youtu.be/abcDEF12345?si=xyz')).toMatchObject({
      id: 'video:abcDEF12345',
      kind: 'video',
      url: 'https://www.youtube.com/watch?v=abcDEF12345',
    });

    expect(parseYoutubeUrl('https://www.youtube.com/shorts/shortVid123')).toMatchObject({
      id: 'video:shortVid123',
      kind: 'video',
    });

    expect(parseYoutubeUrl('https://www.youtube.com/live/liveVid1234')).toMatchObject({
      id: 'video:liveVid1234',
      kind: 'video',
    });
  });

  it('parses playlist URLs', () => {
    expect(
      parseYoutubeUrl('https://www.youtube.com/playlist?list=PL1234567890ABCDEF'),
    ).toEqual({
      id: 'playlist:PL1234567890ABCDEF',
      kind: 'playlist',
      url: 'https://www.youtube.com/playlist?list=PL1234567890ABCDEF',
      videoId: null,
      playlistId: 'PL1234567890ABCDEF',
      channelId: null,
      handle: null,
    });
  });

  it('parses channel handles, channel IDs, and legacy /c/ or /user/ URLs', () => {
    expect(parseYoutubeUrl('https://www.youtube.com/@AndrejKarpathy/videos')).toEqual({
      id: 'channel:@andrejkarpathy',
      kind: 'channel',
      url: 'https://www.youtube.com/@AndrejKarpathy',
      videoId: null,
      playlistId: null,
      channelId: null,
      handle: '@AndrejKarpathy',
    });

    expect(
      parseYoutubeUrl('https://www.youtube.com/channel/UCXUPKJO5MZQN11PqgIvyuvQ/featured'),
    ).toEqual({
      id: 'channel:UCXUPKJO5MZQN11PqgIvyuvQ',
      kind: 'channel',
      url: 'https://www.youtube.com/channel/UCXUPKJO5MZQN11PqgIvyuvQ',
      videoId: null,
      playlistId: null,
      channelId: 'UCXUPKJO5MZQN11PqgIvyuvQ',
      handle: null,
    });
  });

  it('rejects non-content YouTube pages and non-YouTube URLs', () => {
    expect(parseYoutubeUrl('https://www.youtube.com/results?search_query=agents')).toBeNull();
    expect(parseYoutubeUrl('https://github.com/owner/repo')).toBeNull();
    expect(parseYoutubeUrl('not a url')).toBeNull();
  });

  it('extracts and deduplicates mixed YouTube URLs from text', () => {
    const text = `
      https://www.youtube.com/watch?v=vidOne12345
      https://youtu.be/vidOne12345
      https://www.youtube.com/@fireship
      https://www.youtube.com/playlist?list=PLabcdef123456
    `;
    const items = extractYoutubeItemsFromText(text);
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.id)).toEqual([
      'video:vidOne12345',
      'channel:@fireship',
      'playlist:PLabcdef123456',
    ]);
  });
});
