import type { YoutubeKind } from '../types/youtube';

export interface YoutubeFetchedMeta {
  title: string | null;
  channelName: string | null;
  channelUrl: string | null;
  description: string | null;
  videoId: string | null;
  playlistId: string | null;
  channelId: string | null;
  handle: string | null;
  thumbnailUrl: string | null;
  durationText: string | null;
  viewCountText: string | null;
  subscriberCountText: string | null;
  videoCount: number | null;
  publishedAt: string | null;
  keywords: string[];
}

export class YoutubeFetchError extends Error {
  readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'YoutubeFetchError';
    this.status = status;
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function extractMetaTag(html: string, attrName: string, attrValue: string): string | null {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern1 = new RegExp(
    `<meta[^>]*${attrName}=["']${escaped}["'][^>]*content=["']([\\s\\S]*?)["'][^>]*>`,
    'i',
  );
  const pattern2 = new RegExp(
    `<meta[^>]*content=["']([\\s\\S]*?)["'][^>]*${attrName}=["']${escaped}["'][^>]*>`,
    'i',
  );
  const match = html.match(pattern1) ?? html.match(pattern2);
  if (!match?.[1]) return null;
  const decoded = decodeHtmlEntities(match[1]).trim();
  return decoded || null;
}

function extractBalancedJson(source: string, marker: string): Record<string, unknown> | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;

  const start = source.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const jsonText = source.slice(start, i + 1);
        try {
          const parsed = JSON.parse(jsonText);
          return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function formatDurationSeconds(secondsRaw: unknown): string | null {
  const seconds = Number(secondsRaw);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatCompactCount(raw: unknown): string | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.floor(n));
}

function extractTextFromRuns(node: unknown): string | null {
  const rec = asRecord(node);
  if (!rec) return null;
  const simple = asString(rec.simpleText);
  if (simple) return simple;
  if (Array.isArray(rec.runs)) {
    const joined = rec.runs
      .map((r) => asString(asRecord(r)?.text) ?? '')
      .join('')
      .trim();
    return joined || null;
  }
  return null;
}

function parseKeywordsList(rawKeywords: unknown): string[] {
  if (Array.isArray(rawKeywords)) {
    return rawKeywords
      .filter((k): k is string => typeof k === 'string')
      .map((k) => k.trim())
      .filter(Boolean);
  }
  if (typeof rawKeywords === 'string') {
    return rawKeywords
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
  }
  return [];
}

export function extractYoutubeMetadataFromHtml(
  html: string,
  kind: YoutubeKind,
): YoutubeFetchedMeta {
  const ogTitle = extractMetaTag(html, 'property', 'og:title');
  const ogDescription = extractMetaTag(html, 'property', 'og:description');
  const metaDescription = extractMetaTag(html, 'name', 'description');
  const metaKeywords = extractMetaTag(html, 'name', 'keywords');
  const ogImage = extractMetaTag(html, 'property', 'og:image');

  const playerResponse =
    extractBalancedJson(html, 'var ytInitialPlayerResponse =') ??
    extractBalancedJson(html, 'ytInitialPlayerResponse =');
  const initialData =
    extractBalancedJson(html, 'var ytInitialData =') ??
    extractBalancedJson(html, 'ytInitialData =');

  let title = ogTitle;
  let description = metaDescription ?? ogDescription;
  let channelName: string | null = null;
  let channelUrl: string | null = null;
  let videoId: string | null = null;
  let playlistId: string | null = null;
  let channelId: string | null = null;
  let handle: string | null = null;
  let thumbnailUrl = ogImage;
  let durationText: string | null = null;
  let viewCountText: string | null = null;
  let subscriberCountText: string | null = null;
  let videoCount: number | null = null;
  let publishedAt: string | null = null;
  let keywords = parseKeywordsList(metaKeywords);

  if (kind === 'video' && playerResponse) {
    const videoDetails = asRecord(playerResponse.videoDetails);
    if (videoDetails) {
      title = asString(videoDetails.title) ?? title;
      channelName = asString(videoDetails.author) ?? channelName;
      channelId = asString(videoDetails.channelId) ?? channelId;
      videoId = asString(videoDetails.videoId) ?? videoId;
      description = asString(videoDetails.shortDescription) ?? description;
      durationText = formatDurationSeconds(videoDetails.lengthSeconds) ?? durationText;
      viewCountText = formatCompactCount(videoDetails.viewCount) ?? viewCountText;
      const kw = parseKeywordsList(videoDetails.keywords);
      if (kw.length > 0) keywords = kw;
      const thumbObj = asRecord(videoDetails.thumbnail);
      const thumbs = Array.isArray(thumbObj?.thumbnails) ? thumbObj.thumbnails : [];
      const lastThumb = asRecord(thumbs[thumbs.length - 1]);
      thumbnailUrl = asString(lastThumb?.url) ?? thumbnailUrl;
    }

    const microformat = asRecord(playerResponse.microformat);
    const playerMicro = asRecord(microformat?.playerMicroformatRenderer);
    if (playerMicro) {
      channelUrl = asString(playerMicro.ownerProfileUrl) ?? channelUrl;
      publishedAt = asString(playerMicro.publishDate) ?? publishedAt;
    }
    if (!channelUrl && channelId) {
      channelUrl = `https://www.youtube.com/channel/${channelId}`;
    }
  }

  if (kind === 'channel' && initialData) {
    const metadata = asRecord(initialData.metadata);
    const channelMeta = asRecord(metadata?.channelMetadataRenderer);
    if (channelMeta) {
      title = asString(channelMeta.title) ?? title;
      channelName = asString(channelMeta.title) ?? channelName;
      description = asString(channelMeta.description) ?? description;
      channelId = asString(channelMeta.externalId) ?? channelId;
      channelUrl = asString(channelMeta.vanityChannelUrl) ?? asString(channelMeta.channelUrl) ?? channelUrl;
      const kw = parseKeywordsList(channelMeta.keywords);
      if (kw.length > 0) keywords = kw;
      const avatar = asRecord(channelMeta.avatar);
      const thumbs = Array.isArray(avatar?.thumbnails) ? avatar.thumbnails : [];
      const lastThumb = asRecord(thumbs[thumbs.length - 1]);
      thumbnailUrl = asString(lastThumb?.url) ?? thumbnailUrl;
    }

    const header = asRecord(initialData.header);
    const c4Header = asRecord(header?.c4TabbedHeaderRenderer);
    if (c4Header) {
      subscriberCountText =
        extractTextFromRuns(c4Header.subscriberCountText) ?? subscriberCountText;
      handle = asString(c4Header.channelHandleText) ?? handle;
    }
  }

  if (kind === 'playlist' && initialData) {
    const metadata = asRecord(initialData.metadata);
    const playlistMeta = asRecord(metadata?.playlistMetadataRenderer);
    if (playlistMeta) {
      title = asString(playlistMeta.title) ?? title;
      description = asString(playlistMeta.description) ?? description;
    }
    const header = asRecord(initialData.header);
    const plHeader = asRecord(header?.playlistHeaderRenderer);
    if (plHeader) {
      playlistId = asString(plHeader.playlistId) ?? playlistId;
      channelName = extractTextFromRuns(plHeader.ownerText) ?? channelName;
      const numVideos = extractTextFromRuns(plHeader.numVideosText);
      if (numVideos) {
        const digits = Number(numVideos.replace(/[^\d]/g, ''));
        if (Number.isFinite(digits) && digits > 0) {
          videoCount = digits;
        }
      }
      viewCountText = extractTextFromRuns(plHeader.viewCountText) ?? viewCountText;
    }
  }

  return {
    title,
    channelName,
    channelUrl,
    description,
    videoId,
    playlistId,
    channelId,
    handle,
    thumbnailUrl,
    durationText,
    viewCountText,
    subscriberCountText,
    videoCount,
    publishedAt,
    keywords,
  };
}

export async function fetchYoutubeOEmbed(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Partial<YoutubeFetchedMeta> | null> {
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
  const response = await fetchImpl(endpoint, { method: 'GET' });
  if (!response.ok) return null;
  const data = (await response.json()) as Record<string, unknown>;
  return {
    title: asString(data.title),
    channelName: asString(data.author_name),
    channelUrl: asString(data.author_url),
    thumbnailUrl: asString(data.thumbnail_url),
  };
}

export async function fetchYoutubeMetadata(
  url: string,
  kind: YoutubeKind,
  options: { fetchImpl?: typeof fetch } = {},
): Promise<YoutubeFetchedMeta> {
  const fetchImpl = options.fetchImpl ?? fetch;

  const response = await fetchImpl(url, {
    method: 'GET',
    headers: {
      Accept: 'text/html,application/xhtml+xml',
    },
  });

  if (!response.ok) {
    throw new YoutubeFetchError(
      `Không thể tải trang YouTube (HTTP ${response.status}).`,
      response.status,
    );
  }

  const html = await response.text();
  const extracted = extractYoutubeMetadataFromHtml(html, kind);

  if (!extracted.title && (kind === 'video' || kind === 'playlist')) {
    try {
      const oembed = await fetchYoutubeOEmbed(url, fetchImpl);
      if (oembed) {
        extracted.title = extracted.title ?? oembed.title ?? null;
        extracted.channelName = extracted.channelName ?? oembed.channelName ?? null;
        extracted.channelUrl = extracted.channelUrl ?? oembed.channelUrl ?? null;
        extracted.thumbnailUrl = extracted.thumbnailUrl ?? oembed.thumbnailUrl ?? null;
      }
    } catch {
      // Ignore oEmbed fallback failure
    }
  }

  return extracted;
}
