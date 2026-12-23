import { z } from 'zod';
import { isSafeHttpUrl } from './url';

export const urlField = z
  .string()
  .trim()
  .min(1, 'Please paste a URL')
  .refine((v) => isSafeHttpUrl(v), 'Enter a valid http:// or https:// URL');

export const resourceSchema = z.object({
  url: urlField,
  title: z.string().trim().min(1, 'Title is required').max(180, 'Title is too long'),
  description: z.string().trim().max(2000).optional().nullable(),
  resource_type: z.enum([
    'repo',
    'tool',
    'ai_tool',
    'mcp',
    'skill',
    'framework',
    'paper',
    'docs',
    'dataset',
    'opensource',
    'ui_design',
    'tutorial',
    'article',
    'model',
    'space',
    'discussion',
    'other',
  ]),
  status: z.enum(['inbox', 'evaluating', 'active', 'reading', 'finished', 'archived']),
  category_id: z.string().uuid().optional().nullable(),
  next_experiment: z.string().trim().max(500).optional().nullable(),
  source_platform: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_-]{0,31}$/, 'Invalid source platform')
    .optional(),
  external_id: z.string().trim().min(1).max(300).optional().nullable(),
  source_verified_at: z.string().optional().nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  collection_ids: z.array(z.string().uuid()).optional(),
});

export const collectionSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(100),
  description: z.string().trim().max(500).optional().nullable(),
  accent_color: z.enum(['primary', 'secondary', 'tomato', 'mustard']).default('primary'),
  kind: z.enum(['collection', 'reading_list']).default('collection'),
  notes: z.string().trim().max(4000).optional().nullable(),
});

export const projectSchema = z.object({
  title: z.string().trim().min(1, 'Project title is required').max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(['idea', 'active', 'paused', 'completed', 'archived']).default('active'),
  accent_color: z.enum(['primary', 'secondary', 'tomato', 'mustard']).default('primary'),
  repo_url: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine((v) => !v || isSafeHttpUrl(v), 'Repository URL must start with http:// or https://'),
  notes: z.string().trim().max(5000).optional().nullable(),
});

export const noteSchema = z.object({
  content: z.string().trim().min(1, 'Note cannot be empty').max(4000),
  label: z.string().trim().max(40).optional().nullable(),
});

export const profileSchema = z.object({
  display_name: z.string().trim().min(1, 'Display name is required').max(80),
  username: z
    .string()
    .trim()
    .min(2, 'Username must be at least 2 characters')
    .max(40)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Only letters, numbers, underscores, and hyphens'),
  bio: z.string().trim().max(400).optional().nullable(),
  motion_pref: z.enum(['system', 'reduced', 'full']),
});

export const feedbackSchema = z.object({
  topic: z.enum(['bug', 'idea', 'question', 'other']),
  message: z.string().trim().min(5, 'Please write a few words so we can help').max(2000),
});
