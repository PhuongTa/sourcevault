import type { YoutubeEntry } from '../types/youtube';
import { fetchYoutubeMetadata } from './youtubeApi';
import {
  applyEnrichmentToYoutubeEntry,
  type ApplyYoutubeEnrichmentResult,
} from './youtubeClassifier';

export interface AutoEnrichYoutubeResult extends ApplyYoutubeEnrichmentResult {
  usedRemote: boolean;
  errorMessage: string | null;
}

export async function autoEnrichYoutubeEntry(
  entry: YoutubeEntry,
  nowIso: string = new Date().toISOString(),
  fetchImpl?: typeof fetch,
): Promise<AutoEnrichYoutubeResult> {
  try {
    const meta = await fetchYoutubeMetadata(entry.url, entry.kind, { fetchImpl });
    const enriched = applyEnrichmentToYoutubeEntry(entry, meta, nowIso);
    return {
      ...enriched,
      usedRemote: Boolean(meta.title || meta.description || meta.channelName),
      errorMessage: null,
    };
  } catch (err) {
    const fallback = applyEnrichmentToYoutubeEntry(entry, null, nowIso);
    const errorMessage =
      err instanceof Error ? err.message : 'Không thể lấy metadata từ YouTube.';
    return {
      ...fallback,
      usedRemote: false,
      errorMessage,
    };
  }
}
