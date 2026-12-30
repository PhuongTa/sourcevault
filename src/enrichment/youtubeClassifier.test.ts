import { describe, expect, it } from 'vitest';
import { extractYoutubeMetadataFromHtml } from './youtubeApi';
import {
  applyEnrichmentToYoutubeEntry,
  classifyYoutubeEntry,
  summarizeYoutubeDescription,
} from './youtubeClassifier';
import { createYoutubeEntry } from '../storage/youtubeStorage';
import { parseYoutubeUrl } from '../capture/youtubeUrl';

describe('youtubeApi & youtubeClassifier', () => {
  it('extracts video metadata from ytInitialPlayerResponse HTML', () => {
    const html = `
      <html>
        <head>
          <meta property="og:title" content="Fallback Title" />
        </head>
        <body>
          <script>
            var ytInitialPlayerResponse = {"videoDetails":{"videoId":"abc123456","title":"Building Multi-Agent Systems with MCP","lengthSeconds":"754","keywords":["ai agents","mcp","typescript"],"channelId":"UC123456789012345","shortDescription":"Learn how to build multi-agent workflows using Model Context Protocol and TypeScript.\\n\\n00:00 Intro\\nhttps://example.com/sponsor\\nSubscribe for more!","viewCount":"15420","author":"AI Engineering Lab"},"microformat":{"playerMicroformatRenderer":{"publishDate":"2026-12-01","ownerProfileUrl":"https://www.youtube.com/@AIEngineeringLab"}}};
          </script>
        </body>
      </html>
    `;

    const meta = extractYoutubeMetadataFromHtml(html, 'video');
    expect(meta.title).toBe('Building Multi-Agent Systems with MCP');
    expect(meta.channelName).toBe('AI Engineering Lab');
    expect(meta.channelUrl).toBe('https://www.youtube.com/@AIEngineeringLab');
    expect(meta.durationText).toBe('12:34');
    expect(meta.viewCountText).toBe('15.4K');
    expect(meta.keywords).toEqual(['ai agents', 'mcp', 'typescript']);
  });

  it('summarizes description cleanly by stripping timestamps, URLs, and promo lines', () => {
    const desc = `
      00:00 Intro
      Subscribe to our channel!
      https://sponsor.example.com
      In this deep dive, we architect a local-first Chrome extension with deterministic classification and clean JSON export.
      #chrome #typescript
    `;
    const summary = summarizeYoutubeDescription(desc, 'Fallback');
    expect(summary).toContain('In this deep dive, we architect a local-first Chrome extension');
    expect(summary).not.toContain('Subscribe');
    expect(summary).not.toContain('https://');
  });

  it('classifies YouTube entry accurately and respects user_locked_fields', () => {
    const parsed = parseYoutubeUrl('https://www.youtube.com/watch?v=abc123456')!;
    const base = createYoutubeEntry(parsed, {
      category: 'tutorial-course',
    });
    base.user_locked_fields = ['category'];

    const result = applyEnrichmentToYoutubeEntry(base, {
      title: 'Multi-Agent MCP Orchestration',
      channelName: 'Dev Channel',
      channelUrl: 'https://www.youtube.com/@devchannel',
      description: 'Deep dive into AI agents and MCP tools.',
      videoId: 'abc123456',
      playlistId: null,
      channelId: 'UC123456789012345',
      handle: null,
      thumbnailUrl: null,
      durationText: '10:00',
      viewCountText: '1.2K',
      subscriberCountText: null,
      videoCount: null,
      publishedAt: '2026-12-01',
      keywords: ['ai-agents', 'mcp'],
    });

    expect(result.entry.category).toBe('tutorial-course');
    expect(result.skippedLockedFields).toContain('category');
    expect(result.entry.tags).toContain('ai-agents');
    expect(result.entry.summary).toContain('Deep dive into AI agents and MCP tools.');

    const direct = classifyYoutubeEntry({
      kind: 'video',
      title: 'Multi-Agent MCP Orchestration',
      channelName: 'Dev Channel',
      description: 'Deep dive into AI agents and MCP tools.',
      keywords: ['mcp'],
    });
    expect(direct.category).toBe('ai-agents');
    expect(direct.priority).toBe('high');
  });
});
