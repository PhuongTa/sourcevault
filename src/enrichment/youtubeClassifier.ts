import type {
  AutoClassified,
  Priority,
  YoutubeCategoryId,
  YoutubeEntry,
} from '../types/youtube';
import type { YoutubeFetchedMeta } from './youtubeApi';

interface YoutubeRule {
  category: YoutubeCategoryId;
  subcategories: string[];
  tags: string[];
  keywords: string[];
  weight: number;
}

const YOUTUBE_RULES: YoutubeRule[] = [
  {
    category: 'ai-agents',
    subcategories: ['agents', 'llm-workflow'],
    tags: ['ai-agents', 'llm'],
    keywords: [
      'agent',
      'agents',
      'multi-agent',
      'mcp',
      'model context protocol',
      'claude',
      'gemini',
      'openai',
      'codex',
      'langgraph',
      'autogen',
      'crewai',
      'rag',
      'prompt engineering',
      'agentic',
      'ai coding',
      'cursor',
      'copilot',
    ],
    weight: 4,
  },
  {
    category: 'coding-dev',
    subcategories: ['programming', 'software-engineering'],
    tags: ['coding', 'development'],
    keywords: [
      'typescript',
      'javascript',
      'python',
      'rust',
      'golang',
      'react',
      'nextjs',
      'node.js',
      'api',
      'backend',
      'frontend',
      'fullstack',
      'coding',
      'programming',
      'refactor',
      'clean code',
      'testing',
    ],
    weight: 3,
  },
  {
    category: 'system-architecture',
    subcategories: ['architecture', 'scalability'],
    tags: ['architecture', 'system-design'],
    keywords: [
      'system design',
      'architecture',
      'microservices',
      'distributed',
      'database',
      'postgres',
      'redis',
      'kafka',
      'kubernetes',
      'scalability',
      'infrastructure',
      'cloud',
    ],
    weight: 3,
  },
  {
    category: 'tutorial-course',
    subcategories: ['hands-on', 'course'],
    tags: ['tutorial', 'guide'],
    keywords: [
      'tutorial',
      'course',
      'crash course',
      'step by step',
      'from scratch',
      'full course',
      'walkthrough',
      'beginner',
      'how to build',
      'hướng dẫn',
      'tự học',
      'lập trình',
    ],
    weight: 2.5,
  },
  {
    category: 'devtools-workflow',
    subcategories: ['productivity', 'cli'],
    tags: ['devtools', 'workflow'],
    keywords: [
      'chrome extension',
      'cli',
      'terminal',
      'neovim',
      'vscode',
      'git',
      'github',
      'docker',
      'automation',
      'workflow',
      'n8n',
      'zapier',
      'ci/cd',
    ],
    weight: 3,
  },
  {
    category: 'podcast-talk',
    subcategories: ['interview', 'discussion'],
    tags: ['podcast', 'talk'],
    keywords: [
      'podcast',
      'interview',
      'keynote',
      'conference',
      'fireside',
      'lex fridman',
      'y combinator',
      'panel',
      'talk',
      'episode',
    ],
    weight: 3,
  },
  {
    category: 'product-business',
    subcategories: ['startup', 'strategy'],
    tags: ['product', 'startup'],
    keywords: [
      'startup',
      'saas',
      'product',
      'founder',
      'growth',
      'marketing',
      'monetize',
      'pricing',
      'business',
      'indie hacker',
    ],
    weight: 2.5,
  },
  {
    category: 'design-ux',
    subcategories: ['ui-ux', 'design-system'],
    tags: ['design', 'ui-ux'],
    keywords: [
      'ui',
      'ux',
      'figma',
      'tailwind',
      'css',
      'design system',
      'animation',
      'typography',
      'interface',
    ],
    weight: 2.5,
  },
  {
    category: 'research-science',
    subcategories: ['papers', 'deep-dive'],
    tags: ['research', 'paper'],
    keywords: [
      'paper',
      'arxiv',
      'research',
      'benchmark',
      'transformer',
      'neural network',
      'mathematics',
      'fine-tuning',
      'reinforcement learning',
    ],
    weight: 3,
  },
];

const BOILERPLATE_LINE_PATTERNS = [
  /^https?:\/\//i,
  /^(subscribe|follow|join|connect|support|sponsor|merch|discord|twitter|x\.com|instagram|linkedin|github|patreon|buy me a coffee)/i,
  /^(đăng ký|theo dõi|liên hệ|quảng cáo|tài trợ|link\s*:)/i,
  /^\d{1,2}:\d{2}(?::\d{2})?\s*[-–—]?\s*/,
  /^(#\S+\s*)+$/,
];

export function summarizeYoutubeDescription(
  description: string,
  title = '',
  maxLength = 220,
): string {
  const raw = description.trim();
  if (!raw) {
    return title.trim();
  }

  const cleanLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (BOILERPLATE_LINE_PATTERNS.some((pattern) => pattern.test(trimmed))) continue;
    // Strip inline URLs and excessive hashtags
    const withoutUrls = trimmed
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/#[A-Za-z0-9_À-ỹ]+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (withoutUrls.length >= 12) {
      cleanLines.push(withoutUrls);
    }
    if (cleanLines.join(' ').length >= maxLength * 1.5) break;
  }

  const candidate = (cleanLines.join(' ') || raw.replace(/https?:\/\/\S+/gi, '')).replace(/\s+/g, ' ').trim();
  if (!candidate) {
    return title.trim();
  }
  if (candidate.length <= maxLength) {
    return candidate;
  }

  const sliced = candidate.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(maxLength * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,:;.\-–—]+$/, '').trim()}...`;
}

export function extractHashtagsFromText(text: string): string[] {
  const matches = text.match(/#[A-Za-z0-9_-]{2,32}/g) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of matches) {
    const clean = tag.slice(1).toLowerCase();
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export interface YoutubeClassificationOutput {
  category: YoutubeCategoryId;
  subcategories: string[];
  tags: string[];
  priority: Priority;
  summary: string;
  auto_classified: AutoClassified;
}

export function classifyYoutubeEntry(
  input: {
    kind: YoutubeEntry['kind'];
    title: string;
    channelName: string;
    description: string;
    keywords?: string[];
  },
  nowIso: string = new Date().toISOString(),
): YoutubeClassificationOutput {
  const corpus = [
    input.title,
    input.channelName,
    input.description,
    ...(input.keywords ?? []),
  ]
    .join(' ')
    .toLowerCase();

  const scores = new Map<YoutubeCategoryId, number>();
  const ruleHits: string[] = [];
  const matchedTags: string[] = [];
  const matchedSubcategories: string[] = [];

  for (const rule of YOUTUBE_RULES) {
    let ruleScore = 0;
    for (const kw of rule.keywords) {
      if (corpus.includes(kw)) {
        ruleScore += rule.weight;
        ruleHits.push(`kw:${kw}`);
        matchedTags.push(kw.replace(/\s+/g, '-'));
      }
    }
    if (ruleScore > 0) {
      scores.set(rule.category, (scores.get(rule.category) ?? 0) + ruleScore);
      matchedSubcategories.push(...rule.subcategories);
      matchedTags.push(...rule.tags);
    }
  }

  let bestCategory: YoutubeCategoryId = 'other';
  let bestScore = 0;
  for (const [category, score] of scores.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestCategory = category;
    }
  }

  const hashtags = extractHashtagsFromText(input.description);
  const keywordTags = (input.keywords ?? [])
    .map((k) => k.trim().toLowerCase().replace(/\s+/g, '-'))
    .filter((k) => k.length >= 2 && k.length <= 28);

  const tagSet = new Set<string>([input.kind]);
  for (const t of [...matchedTags, ...hashtags, ...keywordTags]) {
    if (tagSet.size >= 10) break;
    tagSet.add(t);
  }

  const subSet = new Set<string>();
  for (const s of matchedSubcategories) {
    if (subSet.size >= 4) break;
    subSet.add(s);
  }

  const confidence =
    bestScore === 0 ? 0.25 : Math.min(0.95, Number((0.45 + bestScore * 0.06).toFixed(2)));

  const priority: Priority =
    bestCategory === 'ai-agents' || bestCategory === 'system-architecture'
      ? 'high'
      : bestCategory === 'other'
        ? 'low'
        : 'medium';

  const summary = summarizeYoutubeDescription(input.description, input.title);

  return {
    category: bestCategory,
    subcategories: [...subSet],
    tags: [...tagSet],
    priority,
    summary,
    auto_classified: {
      confidence,
      rule_hits: [...new Set(ruleHits)].slice(0, 12),
      classified_at: nowIso,
    },
  };
}

export interface ApplyYoutubeEnrichmentResult {
  entry: YoutubeEntry;
  skippedLockedFields: string[];
}

export function applyEnrichmentToYoutubeEntry(
  entry: YoutubeEntry,
  fetched: YoutubeFetchedMeta | null,
  nowIso: string = new Date().toISOString(),
): ApplyYoutubeEnrichmentResult {
  const locked = new Set(entry.user_locked_fields);
  const skippedLockedFields: string[] = [];

  const nextTitle = locked.has('title')
    ? (skippedLockedFields.push('title'), entry.title)
    : fetched?.title || entry.title;

  const nextChannelName = locked.has('channel_name')
    ? (skippedLockedFields.push('channel_name'), entry.channel_name)
    : fetched?.channelName || entry.channel_name;

  const nextChannelUrl = fetched?.channelUrl || entry.channel_url;

  const nextDescription = locked.has('description')
    ? (skippedLockedFields.push('description'), entry.description)
    : fetched?.description || entry.description;

  const keywords = fetched?.keywords?.length ? fetched.keywords : entry.youtube_meta.keywords;

  const classified = classifyYoutubeEntry(
    {
      kind: entry.kind,
      title: nextTitle,
      channelName: nextChannelName,
      description: nextDescription,
      keywords,
    },
    nowIso,
  );

  const nextSummary = locked.has('summary')
    ? (skippedLockedFields.push('summary'), entry.summary)
    : classified.summary;

  const nextCategory = locked.has('category')
    ? (skippedLockedFields.push('category'), entry.category)
    : classified.category;

  const nextSubcategories = locked.has('subcategories')
    ? (skippedLockedFields.push('subcategories'), entry.subcategories)
    : classified.subcategories;

  const nextTags = locked.has('tags')
    ? (skippedLockedFields.push('tags'), entry.tags)
    : classified.tags;

  const nextPriority = locked.has('priority')
    ? (skippedLockedFields.push('priority'), entry.priority)
    : classified.priority;

  return {
    entry: {
      ...entry,
      title: nextTitle,
      channel_name: nextChannelName,
      channel_url: nextChannelUrl,
      description: nextDescription,
      summary: nextSummary,
      category: nextCategory,
      subcategories: nextSubcategories,
      tags: nextTags,
      priority: nextPriority,
      youtube_meta: {
        video_id: fetched?.videoId ?? entry.youtube_meta.video_id,
        playlist_id: fetched?.playlistId ?? entry.youtube_meta.playlist_id,
        channel_id: fetched?.channelId ?? entry.youtube_meta.channel_id,
        handle: fetched?.handle ?? entry.youtube_meta.handle,
        thumbnail_url: fetched?.thumbnailUrl ?? entry.youtube_meta.thumbnail_url,
        duration_text: fetched?.durationText ?? entry.youtube_meta.duration_text,
        view_count_text: fetched?.viewCountText ?? entry.youtube_meta.view_count_text,
        subscriber_count_text:
          fetched?.subscriberCountText ?? entry.youtube_meta.subscriber_count_text,
        video_count: fetched?.videoCount ?? entry.youtube_meta.video_count,
        published_at: fetched?.publishedAt ?? entry.youtube_meta.published_at,
        keywords,
      },
      auto_classified: classified.auto_classified,
      updated_at: nowIso,
    },
    skippedLockedFields,
  };
}
