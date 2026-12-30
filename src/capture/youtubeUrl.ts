import type { YoutubeKind } from '../types/youtube';

export interface ParsedYoutubeUrl {
  id: string;
  kind: YoutubeKind;
  url: string;
  videoId: string | null;
  playlistId: string | null;
  channelId: string | null;
  handle: string | null;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{6,20}$/;
const LIST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{10,40}$/;

function sanitizeUrlCandidate(raw: string): string {
  return raw.trim().replace(/[),.;!?'"`>\]]+$/, '');
}

export function isYoutubeUrl(rawUrl: string): boolean {
  return parseYoutubeUrl(rawUrl) !== null;
}

export function parseYoutubeUrl(rawUrl: string): ParsedYoutubeUrl | null {
  const cleaned = sanitizeUrlCandidate(rawUrl);
  if (!cleaned) return null;

  const withProtocol = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    const videoId = segments[0] ?? '';
    if (!VIDEO_ID_PATTERN.test(videoId)) return null;
    return {
      id: `video:${videoId}`,
      kind: 'video',
      url: `https://www.youtube.com/watch?v=${videoId}`,
      videoId,
      playlistId: null,
      channelId: null,
      handle: null,
    };
  }

  // /watch?v=...
  if (segments[0] === 'watch') {
    const videoId = parsed.searchParams.get('v')?.trim() ?? '';
    if (!VIDEO_ID_PATTERN.test(videoId)) return null;
    const listId = parsed.searchParams.get('list')?.trim() ?? null;
    return {
      id: `video:${videoId}`,
      kind: 'video',
      url: `https://www.youtube.com/watch?v=${videoId}`,
      videoId,
      playlistId: listId && LIST_ID_PATTERN.test(listId) ? listId : null,
      channelId: null,
      handle: null,
    };
  }

  // /shorts/<id>, /live/<id>, /embed/<id>
  if (
    (segments[0] === 'shorts' || segments[0] === 'live' || segments[0] === 'embed') &&
    segments[1] &&
    VIDEO_ID_PATTERN.test(segments[1])
  ) {
    const videoId = segments[1];
    return {
      id: `video:${videoId}`,
      kind: 'video',
      url: `https://www.youtube.com/watch?v=${videoId}`,
      videoId,
      playlistId: null,
      channelId: null,
      handle: null,
    };
  }

  // /playlist?list=...
  if (segments[0] === 'playlist') {
    const listId = parsed.searchParams.get('list')?.trim() ?? '';
    if (!LIST_ID_PATTERN.test(listId)) return null;
    return {
      id: `playlist:${listId}`,
      kind: 'playlist',
      url: `https://www.youtube.com/playlist?list=${listId}`,
      videoId: null,
      playlistId: listId,
      channelId: null,
      handle: null,
    };
  }

  // /@handle
  if (segments[0]?.startsWith('@') && segments[0].length > 1) {
    const handle = segments[0];
    return {
      id: `channel:${handle.toLowerCase()}`,
      kind: 'channel',
      url: `https://www.youtube.com/${handle}`,
      videoId: null,
      playlistId: null,
      channelId: null,
      handle,
    };
  }

  // /channel/UC...
  if (segments[0] === 'channel' && segments[1] && CHANNEL_ID_PATTERN.test(segments[1])) {
    const channelId = segments[1];
    return {
      id: `channel:${channelId}`,
      kind: 'channel',
      url: `https://www.youtube.com/channel/${channelId}`,
      videoId: null,
      playlistId: null,
      channelId,
      handle: null,
    };
  }

  // /c/<name> or /user/<name>
  if ((segments[0] === 'c' || segments[0] === 'user') && segments[1]) {
    const prefix = segments[0];
    const name = segments[1];
    return {
      id: `channel:${prefix}/${name.toLowerCase()}`,
      kind: 'channel',
      url: `https://www.youtube.com/${prefix}/${name}`,
      videoId: null,
      playlistId: null,
      channelId: null,
      handle: null,
    };
  }

  return null;
}

export function extractYoutubeItemsFromUrls(urls: string[]): ParsedYoutubeUrl[] {
  const seen = new Set<string>();
  const result: ParsedYoutubeUrl[] = [];
  for (const url of urls) {
    const parsed = parseYoutubeUrl(url);
    if (!parsed) continue;
    const key = parsed.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(parsed);
  }
  return result;
}

export function extractYoutubeItemsFromText(text: string): ParsedYoutubeUrl[] {
  const lines = text
    .split(/[\r\n\s,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return extractYoutubeItemsFromUrls(lines);
}
