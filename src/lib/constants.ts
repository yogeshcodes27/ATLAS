import type {
  AccentColor,
  ProjectStatus,
  ResourceStatus,
  ResourceType,
  SourceContentKind,
  SourcePlatform,
} from '@/types/database';

export const RESOURCE_TYPES: { value: ResourceType; label: string; shortLabel: string; accent: AccentColor }[] = [
  { value: 'repo', label: 'GitHub Repo', shortLabel: 'REPO', accent: 'primary' },
  { value: 'tool', label: 'Developer Tool', shortLabel: 'TOOL', accent: 'mustard' },
  { value: 'ai_tool', label: 'AI Tool', shortLabel: 'AI', accent: 'tomato' },
  { value: 'mcp', label: 'MCP Server', shortLabel: 'MCP', accent: 'primary' },
  { value: 'skill', label: 'Agent Skill', shortLabel: 'SKILL', accent: 'mustard' },
  { value: 'framework', label: 'Framework / Lib', shortLabel: 'FRAMEWORK', accent: 'primary' },
  { value: 'paper', label: 'Research Paper', shortLabel: 'PAPER', accent: 'secondary' },
  { value: 'docs', label: 'Documentation', shortLabel: 'DOCS', accent: 'secondary' },
  { value: 'dataset', label: 'Dataset', shortLabel: 'DATASET', accent: 'secondary' },
  { value: 'opensource', label: 'Open Source', shortLabel: 'OSS', accent: 'primary' },
  { value: 'ui_design', label: 'UI & Design', shortLabel: 'UI & TYPE', accent: 'tomato' },
  { value: 'tutorial', label: 'Tutorial', shortLabel: 'TUTORIAL', accent: 'mustard' },
  { value: 'article', label: 'Article', shortLabel: 'ARTICLE', accent: 'secondary' },
  { value: 'model', label: 'AI Model', shortLabel: 'MODEL', accent: 'tomato' },
  { value: 'space', label: 'AI Space / App', shortLabel: 'SPACE', accent: 'tomato' },
  { value: 'discussion', label: 'Discussion', shortLabel: 'Q&A', accent: 'mustard' },
  { value: 'other', label: 'Link', shortLabel: 'LINK', accent: 'mustard' },
];

export const SOURCE_PLATFORM_LABELS: Record<SourcePlatform, string> = {
  web: 'Web',
  github: 'GitHub',
  huggingface: 'Hugging Face',
  openalex: 'OpenAlex',
  crossref: 'Crossref',
  stackexchange: 'Stack Exchange',
  producthunt: 'Product Hunt',
};

export const CONTENT_KIND_LABELS: Record<SourceContentKind, string> = {
  abstract: 'Abstract',
  model_card: 'Model Card',
  dataset_card: 'Dataset Card',
  space_card: 'Space Card',
  question_body: 'Question',
  product_summary: 'Product Summary',
};

export function getSourcePlatformLabel(platform: string | null | undefined): string {
  if (!platform) return 'Web';
  return SOURCE_PLATFORM_LABELS[platform as SourcePlatform] ?? platform;
}

export const RESOURCE_STATUSES: { value: ResourceStatus; label: string; chipClass: string }[] = [
  { value: 'inbox', label: 'Inbox', chipClass: 'bg-surface-muted text-on-surface border-outline-strong' },
  { value: 'evaluating', label: 'To Explore', chipClass: 'bg-mustard-container text-on-mustard-container border-outline-strong' },
  { value: 'active', label: 'Active', chipClass: 'bg-primary-container text-on-primary-container border-outline-strong' },
  { value: 'reading', label: 'Reading', chipClass: 'bg-secondary-container text-on-secondary-container border-outline-strong' },
  { value: 'finished', label: 'Finished', chipClass: 'bg-primary text-on-primary border-outline-strong' },
  { value: 'archived', label: 'Archived', chipClass: 'bg-surface-muted text-on-surface-muted border-outline' },
];

export const PROJECT_STATUSES: { value: ProjectStatus; label: string; chipClass: string }[] = [
  { value: 'idea', label: 'Idea', chipClass: 'bg-mustard-container text-on-mustard-container border-outline-strong' },
  { value: 'active', label: 'In Progress', chipClass: 'bg-tomato text-on-tomato border-outline-strong' },
  { value: 'paused', label: 'Paused', chipClass: 'bg-secondary-container text-on-secondary-container border-outline-strong' },
  { value: 'completed', label: 'Shipped', chipClass: 'bg-primary-container text-on-primary-container border-outline-strong' },
  { value: 'archived', label: 'Archived', chipClass: 'bg-surface-muted text-on-surface-muted border-outline' },
];

export const ACCENT_SPINE_CLASS: Record<AccentColor, string> = {
  primary: 'border-l-primary',
  secondary: 'border-l-secondary',
  tomato: 'border-l-tomato',
  mustard: 'border-l-mustard',
};

export const ACCENT_TOP_CLASS: Record<AccentColor, string> = {
  primary: 'border-t-primary',
  secondary: 'border-t-secondary',
  tomato: 'border-t-tomato',
  mustard: 'border-t-mustard',
};

export const ACCENT_BADGE_CLASS: Record<AccentColor, string> = {
  primary: 'bg-primary-container text-on-primary-container',
  secondary: 'bg-secondary-container text-on-secondary-container',
  tomato: 'bg-tomato-container text-on-tomato-container',
  mustard: 'bg-mustard-container text-on-mustard-container',
};

export const ACCENT_TEXT_CLASS: Record<AccentColor, string> = {
  primary: 'text-primary',
  secondary: 'text-secondary',
  tomato: 'text-tomato',
  mustard: 'text-on-mustard-container',
};

export const READING_TYPES: ResourceType[] = ['paper', 'docs', 'article', 'tutorial'];

export const DISCOVERY_TOPICS = [
  { label: 'MCP Servers', query: 'model context protocol mcp server' },
  { label: 'AI Coding', query: 'ai coding agent developer tool' },
  { label: 'Local-First', query: 'local-first database sync engine' },
  { label: 'Rust CLI', query: 'rust developer cli tool' },
  { label: 'UI Primitives', query: 'react accessible ui primitives' },
  { label: 'Web Graphics', query: 'webgl webgpu visualization' },
] as const;

export function getResourceTypeMeta(type: ResourceType) {
  return RESOURCE_TYPES.find((t) => t.value === type) ?? RESOURCE_TYPES[RESOURCE_TYPES.length - 1];
}

export function getResourceStatusMeta(status: ResourceStatus) {
  return RESOURCE_STATUSES.find((s) => s.value === status) ?? RESOURCE_STATUSES[0];
}

export function getProjectStatusMeta(status: ProjectStatus) {
  return PROJECT_STATUSES.find((s) => s.value === status) ?? PROJECT_STATUSES[0];
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}
