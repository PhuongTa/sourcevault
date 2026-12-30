import type { AutoClassified, CategoryId, GithubMeta, Priority, RepoEntry } from '../types/vault';
import type { GithubApiResult } from './githubApi';

interface CategoryRule {
  category: CategoryId;
  keywords: string[];
  topics: string[];
  vcoTarget: string;
  goalTemplate: string;
  subcategories: string[];
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    category: 'agent-skills',
    keywords: [
      'agent-skills',
      'agent skills',
      'claude-skills',
      'codex-skills',
      'cursor-rules',
      '.cursorrules',
      'agents.md',
      'claude.md',
      'skill.md',
      'skills',
      'awesome-claude',
      'awesome-prompts',
      'playbook',
    ],
    topics: [
      'agent-skills',
      'ai-skills',
      'claude-skills',
      'skills',
      'claude-code',
      'cursor-rules',
      'agents-md',
      'codex',
    ],
    vcoTarget: 'vco-skills',
    goalTemplate: 'Kho skill / playbook tái sử dụng cho AI agent',
    subcategories: ['skills', 'playbooks'],
  },
  {
    category: 'agent-orchestration',
    keywords: [
      'multi-agent',
      'multiagent',
      'orchestrat',
      'swarm',
      'subagent',
      'agentic',
      'crewai',
      'langgraph',
      'autogen',
      'handoff',
      'workflow-engine',
      'ai-agent',
    ],
    topics: ['ai-agents', 'multi-agent', 'agent-orchestration', 'agentic-ai', 'llm-agents', 'agents', 'swarm'],
    vcoTarget: 'vco-delegate',
    goalTemplate: 'Kiến trúc điều phối đa agent & workflow',
    subcategories: ['multi-agent', 'orchestration'],
  },
  {
    category: 'coding-agents',
    keywords: [
      'coding-agent',
      'coding agent',
      'code-assistant',
      'ai-coding',
      'swe-agent',
      'aider',
      'opencode',
      'cline',
      'roo-code',
      'codex-cli',
      'claude-code',
      'gemini-cli',
    ],
    topics: ['coding-agent', 'coding-agents', 'ai-coding', 'code-generation', 'developer-tools', 'gemini-cli'],
    vcoTarget: 'vco-coder',
    goalTemplate: 'Công cụ / agent hỗ trợ lập trình tự động',
    subcategories: ['coding', 'cli-agent'],
  },
  {
    category: 'context-engineering',
    keywords: [
      'context-engineering',
      'context window',
      'prompt-engineering',
      'system-prompt',
      'rag',
      'llm-memory',
      'memory',
      'embedding',
      'vector',
      'token-optimization',
      'repomix',
    ],
    topics: ['context-engineering', 'prompt-engineering', 'rag', 'llm-memory', 'prompts', 'vector-database'],
    vcoTarget: 'vco-context',
    goalTemplate: 'Quản lý ngữ cảnh, RAG hoặc bộ nhớ cho LLM',
    subcategories: ['context', 'memory'],
  },
  {
    category: 'mcp-tools',
    keywords: [
      'mcp',
      'model-context-protocol',
      'mcp-server',
      'tool-use',
      'function-calling',
      'fastmcp',
    ],
    topics: ['mcp', 'mcp-server', 'model-context-protocol', 'tool-use'],
    vcoTarget: 'vco-mcp',
    goalTemplate: 'MCP server / công cụ mở rộng cho AI agent',
    subcategories: ['mcp-server', 'tooling'],
  },
  {
    category: 'chrome-extension',
    keywords: [
      'chrome-extension',
      'browser-extension',
      'manifest-v3',
      'mv3',
      'webextension',
      'side-panel',
      'content-script',
      'crx',
    ],
    topics: ['chrome-extension', 'browser-extension', 'manifest-v3', 'webextension', 'chrome-extensions'],
    vcoTarget: 'chrome-extension',
    goalTemplate: 'Mẫu thiết kế / API cho Chrome Extension MV3',
    subcategories: ['browser-extension', 'mv3'],
  },
  {
    category: 'knowledge-management',
    keywords: [
      'notebooklm',
      'obsidian',
      'knowledge-base',
      'pkm',
      'second-brain',
      'markdown',
      'note-taking',
      'wiki',
      'vault',
      'zettelkasten',
    ],
    topics: ['notebooklm', 'obsidian', 'knowledge-management', 'pkm', 'second-brain', 'knowledge-graph'],
    vcoTarget: 'vco-knowledge',
    goalTemplate: 'Tổ chức & tổng hợp tri thức (PKM / NotebookLM)',
    subcategories: ['pkm', 'research'],
  },
  {
    category: 'automation',
    keywords: [
      'automation',
      'playwright',
      'puppeteer',
      'selenium',
      'scraper',
      'crawler',
      'cron',
      'scheduler',
      'cli',
      'workflow',
      'n8n',
      'github-actions',
    ],
    topics: ['automation', 'playwright', 'puppeteer', 'web-scraping', 'workflow-automation', 'cli'],
    vcoTarget: 'vco-automation',
    goalTemplate: 'Tự động hóa tác vụ, trình duyệt hoặc CLI',
    subcategories: ['workflow', 'automation'],
  },
  {
    category: 'ui-ux',
    keywords: [
      'tailwind',
      'shadcn',
      'radix',
      'component',
      'design-system',
      'ui-kit',
      'frontend',
      'accessibility',
      'wcag',
      'animation',
      'dashboard',
      'icon',
    ],
    topics: ['ui', 'ux', 'design-system', 'tailwindcss', 'shadcn-ui', 'components', 'accessibility'],
    vcoTarget: 'vco-ui',
    goalTemplate: 'Giao diện, design system & trải nghiệm người dùng',
    subcategories: ['design-system', 'components'],
  },
];

export interface ClassificationOutput {
  category: CategoryId;
  subcategories: string[];
  tags: string[];
  vco_target: string;
  goal: string;
  priority: Priority;
  auto_classified: AutoClassified;
}

function normalizeTag(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._+-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function dedupeTags(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const tag = normalizeTag(val);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

function computePriority(meta: GithubMeta, confidence: number): Priority {
  if (meta.archived) return 'low';
  if ((meta.stars !== null && meta.stars >= 1000) || (confidence >= 0.75 && (meta.stars ?? 0) >= 200)) {
    return 'high';
  }
  if (meta.stars !== null && meta.stars < 10) {
    return 'low';
  }
  return 'medium';
}

export function classifyRepo(
  input: Pick<RepoEntry, 'owner' | 'repo' | 'title' | 'description' | 'github_meta'>,
  nowIso: string = new Date().toISOString(),
): ClassificationOutput {
  const haystack = `${input.owner} ${input.repo} ${input.title} ${input.description}`.toLowerCase();
  const topicSet = new Set(input.github_meta.topics.map((t) => t.toLowerCase().trim()));

  let bestRule: CategoryRule | null = null;
  let bestScore = 0;
  let bestHits: string[] = [];

  for (const rule of CATEGORY_RULES) {
    let score = 0;
    const hits: string[] = [];

    for (const topic of rule.topics) {
      if (topicSet.has(topic)) {
        score += 3;
        hits.push(`topic:${topic}`);
      }
    }

    for (const kw of rule.keywords) {
      if (haystack.includes(kw)) {
        score += 2;
        hits.push(`keyword:${kw}`);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestRule = rule;
      bestHits = hits;
    }
  }

  const confidence = bestScore === 0 ? 0.1 : Math.min(0.95, Number((0.35 + bestScore * 0.12).toFixed(2)));
  const category: CategoryId = bestRule ? bestRule.category : 'other';
  const subcategories = bestRule ? [...bestRule.subcategories] : [];
  const vcoTarget = bestRule ? bestRule.vcoTarget : '';
  const goal = bestRule ? bestRule.goalTemplate : '';

  const tagCandidates: string[] = [];
  if (input.github_meta.language) tagCandidates.push(input.github_meta.language);
  tagCandidates.push(...input.github_meta.topics.slice(0, 6));
  if (bestRule) tagCandidates.push(bestRule.category);

  return {
    category,
    subcategories,
    tags: dedupeTags(tagCandidates).slice(0, 10),
    vco_target: vcoTarget,
    goal,
    priority: computePriority(input.github_meta, confidence),
    auto_classified: {
      confidence,
      rule_hits: bestHits.slice(0, 8),
      classified_at: nowIso,
    },
  };
}

export interface ApplyEnrichmentResult {
  repo: RepoEntry;
  changedFields: string[];
  skippedLockedFields: string[];
}

export function applyEnrichmentToRepo(
  repo: RepoEntry,
  apiResult: GithubApiResult | null,
  nowIso: string = new Date().toISOString(),
): ApplyEnrichmentResult {
  const locked = new Set(repo.user_locked_fields);
  const changedFields: string[] = [];
  const skippedLockedFields: string[] = [];

  const next: RepoEntry = {
    ...repo,
    github_meta: apiResult ? { ...apiResult.github_meta } : { ...repo.github_meta },
  };

  if (apiResult) {
    if (JSON.stringify(repo.github_meta) !== JSON.stringify(apiResult.github_meta)) {
      changedFields.push('github_meta');
    }
    if (apiResult.description && !locked.has('description') && repo.description !== apiResult.description) {
      next.description = apiResult.description;
      changedFields.push('description');
    } else if (apiResult.description && locked.has('description')) {
      skippedLockedFields.push('description');
    }
  }

  const classified = classifyRepo(next, nowIso);
  next.auto_classified = classified.auto_classified;

  const setIfUnlocked = <K extends keyof RepoEntry>(field: K, value: RepoEntry[K]) => {
    if (locked.has(field)) {
      skippedLockedFields.push(field);
      return;
    }
    if (JSON.stringify(next[field]) !== JSON.stringify(value)) {
      next[field] = value;
      changedFields.push(field);
    }
  };

  setIfUnlocked('category', classified.category);
  if (classified.subcategories.length > 0) {
    setIfUnlocked('subcategories', classified.subcategories);
  }
  if (classified.tags.length > 0) {
    setIfUnlocked('tags', classified.tags);
  }
  if (classified.vco_target) {
    setIfUnlocked('vco_target', classified.vco_target);
  }
  if (classified.goal) {
    setIfUnlocked('goal', classified.goal);
  }
  setIfUnlocked('priority', classified.priority);

  next.updated_at = nowIso;

  return {
    repo: next,
    changedFields,
    skippedLockedFields,
  };
}
