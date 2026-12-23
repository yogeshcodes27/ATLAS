export type AccentColor = 'primary' | 'secondary' | 'tomato' | 'mustard';

export type ResourceType =
  | 'repo'
  | 'tool'
  | 'ai_tool'
  | 'mcp'
  | 'skill'
  | 'framework'
  | 'paper'
  | 'docs'
  | 'dataset'
  | 'opensource'
  | 'ui_design'
  | 'tutorial'
  | 'article'
  | 'model'
  | 'space'
  | 'discussion'
  | 'other';

export type SourcePlatform =
  | 'web'
  | 'github'
  | 'huggingface'
  | 'openalex'
  | 'crossref'
  | 'stackexchange'
  | 'producthunt';

export type SourceContentKind =
  | 'abstract'
  | 'model_card'
  | 'dataset_card'
  | 'space_card'
  | 'question_body'
  | 'product_summary';

export type ResourceStatus =
  | 'inbox'
  | 'evaluating'
  | 'active'
  | 'reading'
  | 'finished'
  | 'archived';

export type ProjectStatus = 'idea' | 'active' | 'paused' | 'completed' | 'archived';

export type TaskType = 'task' | 'experiment' | 'learning';

export type CollectionKind = 'collection' | 'reading_list';

export type MotionPref = 'system' | 'reduced' | 'full';

export interface GitHubMetadata {
  repo_id?: number;
  owner?: string;
  repo?: string;
  full_name?: string;
  stars?: number;
  forks?: number;
  language?: string | null;
  topics?: string[];
  license?: string | null;
  pushed_at?: string | null;
  homepage?: string | null;
  open_issues?: number;
  archived?: boolean;
  default_branch?: string;
  is_private_or_unavailable?: boolean;
  fetched_at?: string;
}

export interface SourceMetadata extends GitHubMetadata {
  // Hugging Face
  hf_kind?: 'model' | 'dataset' | 'space';
  downloads?: number | null;
  likes?: number | null;
  pipeline_tag?: string | null;
  library_name?: string | null;
  // OpenAlex / Crossref
  citations?: number | null;
  doi?: string | null;
  venue?: string | null;
  is_open_access?: boolean | null;
  authors?: string[];
  published_at?: string | null;
  // Stack Exchange
  site?: string | null;
  score?: number | null;
  answer_count?: number | null;
  is_answered?: boolean | null;
  accepted_answer_id?: number | null;
  view_count?: number | null;
  // Product Hunt
  votes_count?: number | null;
  comments_count?: number | null;
  tagline?: string | null;
  // Provenance & transparency
  also_on?: SourcePlatform[];
  metric_availability?: Record<string, boolean>;
  last_verified_at?: string | null;
}

export interface Profile {
  id: string;
  username: string | null;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  motion_pref: MotionPref;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  user_id: string | null;
  slug: string;
  label: string;
  accent_color: AccentColor;
  created_at: string;
}

export interface Tag {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
}

export interface Resource {
  id: string;
  user_id: string;
  url: string;
  normalized_url: string;
  domain: string;
  title: string;
  description: string | null;
  resource_type: ResourceType;
  category_id: string | null;
  status: ResourceStatus;
  is_pinned: boolean;
  is_bookmarked: boolean;
  spark_rating: number | null;
  next_experiment: string | null;
  next_experiment_done: boolean;
  source_platform: string;
  external_id: string | null;
  source_verified_at: string | null;
  source_metadata: SourceMetadata;
  last_opened_at: string | null;
  created_at: string;
  updated_at: string;
  tags?: Tag[];
  collection_ids?: string[];
}

export interface Collection {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  accent_color: AccentColor;
  kind: CollectionKind;
  is_featured: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
  resource_count?: number;
  preview_resources?: Pick<Resource, 'id' | 'title' | 'domain'>[];
}

export interface Project {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  status: ProjectStatus;
  accent_color: AccentColor;
  repo_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  tasks?: ProjectTask[];
  resource_ids?: string[];
}

export interface ProjectTask {
  id: string;
  project_id: string;
  user_id: string;
  title: string;
  task_type: TaskType;
  is_done: boolean;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  user_id: string;
  resource_id: string | null;
  collection_id: string | null;
  project_id: string | null;
  label: string | null;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface ActivityLog {
  id: string;
  user_id: string;
  action: string;
  entity_type: 'resource' | 'collection' | 'project' | 'note' | 'task';
  entity_id: string | null;
  entity_title: string;
  details: Record<string, unknown>;
  created_at: string;
}

export type ReadmeStatus = 'available' | 'missing' | 'error';

export interface ResourceReadme {
  resource_id: string;
  user_id: string;
  content: string | null;
  source_url: string | null;
  html_url: string | null;
  sha: string | null;
  default_branch: string | null;
  byte_size: number;
  is_truncated: boolean;
  status: ReadmeStatus;
  error_message: string | null;
  fetched_at: string;
  updated_at: string;
}

export interface ResourceCategoryLink {
  resource_id: string;
  category_id: string;
  is_primary: boolean;
  source: 'auto' | 'user';
  created_at: string;
  category?: Category;
}

export interface ResourceClassification {
  resource_id: string;
  user_id: string;
  primary_category_slug: string | null;
  secondary_category_slugs: string[];
  suggested_tags: string[];
  explanation: string | null;
  /** Deterministic heuristic score between 0.00 and 1.00 */
  confidence: number | null;
  source_signals: Record<string, unknown>;
  is_user_override: boolean;
  analyzed_at: string;
  updated_at: string;
}

export interface ResourceSourceContent {
  id: string;
  resource_id: string;
  user_id: string;
  source_platform: string;
  content_kind: SourceContentKind;
  format: 'plain' | 'markdown';
  content: string;
  source_url: string | null;
  byte_size: number;
  is_truncated: boolean;
  fetched_at: string;
  updated_at: string;
}
