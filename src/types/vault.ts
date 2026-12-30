export const SCHEMA_VERSION = '1.0.0' as const;

export const CATEGORIES = [
  'agent-skills',
  'agent-orchestration',
  'coding-agents',
  'context-engineering',
  'mcp-tools',
  'chrome-extension',
  'knowledge-management',
  'automation',
  'ui-ux',
  'other',
] as const;

export type CategoryId = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<CategoryId, string> = {
  'agent-skills': 'Agent Skills',
  'agent-orchestration': 'Agent Orchestration',
  'coding-agents': 'Coding Agents',
  'context-engineering': 'Context & RAG',
  'mcp-tools': 'MCP & Tools',
  'chrome-extension': 'Chrome Extension',
  'knowledge-management': 'Knowledge / PKM',
  automation: 'Automation & CLI',
  'ui-ux': 'UI / UX',
  other: 'Other',
};

export const PRIORITIES = ['high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];

export type NotebookSyncStatus = 'pending' | 'inserting' | 'inserted' | 'failed' | 'skipped';

export interface NotebookTarget {
  id: string;
  name: string;
  url: string;
  updated_at?: string;
}

export interface GithubMeta {
  language: string | null;
  topics: string[];
  stars: number | null;
  default_branch: string | null;
  license: string | null;
  pushed_at: string | null;
  archived: boolean;
}

export interface AutoClassified {
  confidence: number;
  rule_hits: string[];
  classified_at: string;
}

export interface NotebookSyncRecord {
  notebook_id: string;
  status: NotebookSyncStatus;
  synced_at: string | null;
  error: string | null;
}

export interface RepoEntry {
  id: string;
  url: string;
  owner: string;
  repo: string;
  title: string;
  description: string;
  goal: string;
  category: CategoryId;
  subcategories: string[];
  tags: string[];
  vco_target: string;
  priority: Priority;
  github_meta: GithubMeta;
  auto_classified: AutoClassified | null;
  user_locked_fields: string[];
  notebooklm_sync: NotebookSyncRecord[];
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface VaultData {
  schema_version: string;
  notebooks: NotebookTarget[];
  repos: RepoEntry[];
}

export interface VaultExport extends VaultData {
  exported_at: string;
}

export interface AddReposResult {
  vault: VaultData;
  added: RepoEntry[];
  duplicates: string[];
}

export interface MergeImportResult {
  vault: VaultData;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
}
