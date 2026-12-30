import { PRIORITIES, type AutoClassified, type NotebookSyncRecord, type Priority } from './vault';

export const YOUTUBE_SCHEMA_VERSION = '1.0.0' as const;

export const YOUTUBE_KINDS = ['video', 'channel', 'playlist'] as const;
export type YoutubeKind = (typeof YOUTUBE_KINDS)[number];

export const YOUTUBE_KIND_LABELS: Record<YoutubeKind, string> = {
  video: 'Video',
  channel: 'Channel',
  playlist: 'Playlist',
};

export const YOUTUBE_CATEGORIES = [
  'ai-agents',
  'coding-dev',
  'system-architecture',
  'tutorial-course',
  'podcast-talk',
  'product-business',
  'design-ux',
  'devtools-workflow',
  'research-science',
  'other',
] as const;

export type YoutubeCategoryId = (typeof YOUTUBE_CATEGORIES)[number];

export const YOUTUBE_CATEGORY_LABELS: Record<YoutubeCategoryId, string> = {
  'ai-agents': 'AI & Agents',
  'coding-dev': 'Coding & Dev',
  'system-architecture': 'System & Architecture',
  'tutorial-course': 'Tutorial & Course',
  'podcast-talk': 'Podcast & Talk',
  'product-business': 'Product & Business',
  'design-ux': 'Design & UX',
  'devtools-workflow': 'DevTools & Workflow',
  'research-science': 'Research & Science',
  other: 'Other',
};

export { PRIORITIES, type AutoClassified, type NotebookSyncRecord, type Priority };

export interface YoutubeMeta {
  video_id: string | null;
  playlist_id: string | null;
  channel_id: string | null;
  handle: string | null;
  thumbnail_url: string | null;
  duration_text: string | null;
  view_count_text: string | null;
  subscriber_count_text: string | null;
  video_count: number | null;
  published_at: string | null;
  keywords: string[];
}

export interface YoutubeEntry {
  id: string;
  kind: YoutubeKind;
  url: string;
  title: string;
  channel_name: string;
  channel_url: string;
  description: string;
  summary: string;
  category: YoutubeCategoryId;
  subcategories: string[];
  tags: string[];
  priority: Priority;
  youtube_meta: YoutubeMeta;
  auto_classified: AutoClassified | null;
  user_locked_fields: string[];
  notebooklm_sync: NotebookSyncRecord[];
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface YoutubeVaultData {
  schema_version: string;
  items: YoutubeEntry[];
}

export interface YoutubeVaultExport extends YoutubeVaultData {
  exported_at: string;
}

export interface AddYoutubeResult {
  vault: YoutubeVaultData;
  added: YoutubeEntry[];
  duplicates: string[];
}

export interface MergeYoutubeImportResult {
  vault: YoutubeVaultData;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
}
