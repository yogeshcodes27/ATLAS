import type { ReactNode } from 'react';
import {
  BookOpen,
  Code2,
  Cpu,
  MessageSquare,
  Palette,
  Plug,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { getResourceTypeMeta } from '@/lib/constants';
import type { ResourceType } from '@/types/database';

export type SpecimenVariant =
  | 'terminal'
  | 'folio'
  | 'specimen'
  | 'cartridge'
  | 'blueprint'
  | 'swatch'
  | 'dispatch';

export function getSpecimenVariant(type: ResourceType): SpecimenVariant {
  switch (type) {
    case 'repo':
    case 'opensource':
      return 'terminal';
    case 'paper':
    case 'docs':
    case 'article':
    case 'tutorial':
      return 'folio';
    case 'ai_tool':
    case 'model':
    case 'dataset':
    case 'space':
      return 'specimen';
    case 'mcp':
    case 'skill':
      return 'cartridge';
    case 'tool':
    case 'framework':
      return 'blueprint';
    case 'ui_design':
      return 'swatch';
    case 'discussion':
    case 'other':
    default:
      return 'dispatch';
  }
}

const LANGUAGE_DOT_COLORS: Record<string, string> = {
  TypeScript: 'bg-secondary',
  JavaScript: 'bg-mustard',
  Python: 'bg-primary',
  Rust: 'bg-tomato',
  Go: 'bg-secondary',
  CSS: 'bg-tomato',
  HTML: 'bg-tomato',
  Shell: 'bg-primary',
  SQL: 'bg-mustard',
};

export function LanguagePill({ language }: { language: string }) {
  const dot = LANGUAGE_DOT_COLORS[language] ?? 'bg-on-surface-muted';
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-muted/85 border border-outline font-mono text-[10.5px] text-on-surface">
      <span className={`w-2 h-2 rounded-full ${dot}`} aria-hidden="true" />
      <span>{language}</span>
    </span>
  );
}

/**
 * Distinct per-category architectural & visual chrome (modern, airy, no heavy boxes).
 */
export function getCardSurfaceTreatment(
  type: ResourceType,
  meta?: { domain?: string; subtitle?: string },
): {
  variant: SpecimenVariant;
  spotRgbVar: string;
  topBanner: ReactNode;
  leftSpine: ReactNode;
  watermark: ReactNode;
  surfaceTintClass: string;
} {
  const variant = getSpecimenVariant(type);

  if (variant === 'terminal') {
    return {
      variant,
      spotRgbVar: 'var(--color-primary)',
      surfaceTintClass: 'bg-gradient-to-br from-primary/[0.04] via-transparent to-transparent',
      leftSpine: null,
      topBanner: (
        <div
          aria-hidden="true"
          className="px-5 py-2 border-b border-outline/60 bg-surface-muted/40 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-tomato/65" />
            <span className="w-2 h-2 rounded-full bg-mustard/65" />
            <span className="w-2 h-2 rounded-full bg-primary/65" />
            <span className="ml-1.5 font-mono text-[10px] text-on-surface-muted truncate">
              ~/{meta?.subtitle ?? meta?.domain ?? 'repo'}
            </span>
          </div>
          <span className="font-mono text-[9.5px] uppercase tracking-wider text-primary/80">
            git
          </span>
        </div>
      ),
      watermark: (
        <Code2
          aria-hidden="true"
          className="w-24 h-24 text-primary opacity-[0.045] group-hover:opacity-[0.09] transition-all duration-300 group-hover:scale-105 group-hover:-rotate-6 pointer-events-none select-none"
        />
      ),
    };
  }

  if (variant === 'folio') {
    return {
      variant,
      spotRgbVar: 'var(--color-secondary)',
      surfaceTintClass: 'bg-gradient-to-br from-secondary/[0.05] via-transparent to-transparent',
      leftSpine: (
        <span
          aria-hidden="true"
          className="absolute left-0 top-4 bottom-4 w-[3px] rounded-r-full bg-gradient-to-b from-secondary via-secondary/50 to-transparent"
        />
      ),
      topBanner: (
        <div
          aria-hidden="true"
          className="px-5 py-2 border-b border-outline/50 bg-secondary-container/25 flex items-center justify-between gap-2"
        >
          <span className="font-mono text-[10px] uppercase tracking-widest text-secondary">
            FOLIO // {meta?.domain ?? 'reference'}
          </span>
          <span className="w-12 h-[1px] bg-secondary/40" />
        </div>
      ),
      watermark: (
        <BookOpen
          aria-hidden="true"
          className="w-24 h-24 text-secondary opacity-[0.045] group-hover:opacity-[0.09] transition-all duration-300 group-hover:scale-105 group-hover:rotate-3 pointer-events-none select-none"
        />
      ),
    };
  }

  if (variant === 'specimen') {
    return {
      variant,
      spotRgbVar: 'var(--color-mustard)',
      surfaceTintClass: 'bg-gradient-to-br from-mustard/[0.06] via-transparent to-tomato/[0.03]',
      leftSpine: null,
      topBanner: (
        <div
          aria-hidden="true"
          className="px-5 py-2 border-b border-outline/60 bg-gradient-to-r from-mustard-container/50 via-tomato-container/25 to-transparent flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-on-mustard-container">
            <span className="w-1.5 h-1.5 rounded-full bg-mustard animate-pulse" />
            <span>AI Lab · Specimen</span>
          </span>
          <span className="font-mono text-[9.5px] text-on-surface-muted truncate">
            {meta?.domain ?? 'model'}
          </span>
        </div>
      ),
      watermark: (
        <Cpu
          aria-hidden="true"
          className="w-24 h-24 text-mustard opacity-[0.05] group-hover:opacity-[0.1] transition-all duration-300 group-hover:scale-105 pointer-events-none select-none"
        />
      ),
    };
  }

  if (variant === 'cartridge') {
    return {
      variant,
      spotRgbVar: 'var(--color-primary)',
      surfaceTintClass: 'bg-gradient-to-br from-primary/[0.06] via-transparent to-secondary/[0.03]',
      leftSpine: null,
      topBanner: (
        <div
          aria-hidden="true"
          className="px-5 py-2 border-b border-primary/20 bg-primary-container/35 flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-primary">
            <span className="inline-flex gap-0.5">
              <span className="w-1 h-2.5 rounded-full bg-primary/70" />
              <span className="w-1 h-2.5 rounded-full bg-primary/45" />
              <span className="w-1 h-2.5 rounded-full bg-primary/70" />
            </span>
            <span>Module // Connector</span>
          </span>
          <span className="font-mono text-[9.5px] text-primary/80">plug-in</span>
        </div>
      ),
      watermark: (
        <Plug
          aria-hidden="true"
          className="w-24 h-24 text-primary opacity-[0.05] group-hover:opacity-[0.1] transition-all duration-300 group-hover:rotate-12 pointer-events-none select-none"
        />
      ),
    };
  }

  if (variant === 'blueprint') {
    return {
      variant,
      spotRgbVar: 'var(--color-secondary)',
      surfaceTintClass: 'bg-gradient-to-br from-secondary/[0.04] via-transparent to-transparent',
      leftSpine: null,
      topBanner: (
        <div
          aria-hidden="true"
          className="px-5 py-2 border-b border-outline/60 blueprint-strip bg-secondary-container/20 flex items-center justify-between gap-2"
        >
          <span className="font-mono text-[10px] uppercase tracking-widest text-on-surface-muted">
            SPEC // TOOLKIT
          </span>
          <span className="font-mono text-[9.5px] text-on-surface-muted">v1.0</span>
        </div>
      ),
      watermark: (
        <Wrench
          aria-hidden="true"
          className="w-24 h-24 text-secondary opacity-[0.045] group-hover:opacity-[0.09] transition-all duration-300 group-hover:-rotate-12 pointer-events-none select-none"
        />
      ),
    };
  }

  if (variant === 'swatch') {
    return {
      variant,
      spotRgbVar: 'var(--color-tomato)',
      surfaceTintClass: 'bg-gradient-to-br from-tomato/[0.05] via-transparent to-mustard/[0.04]',
      leftSpine: null,
      topBanner: (
        <div
          aria-hidden="true"
          className="px-5 py-2 border-b border-outline/60 bg-gradient-to-r from-tomato-container/40 via-mustard-container/30 to-primary-container/30 flex items-center justify-between gap-2"
        >
          <span className="font-mono text-[10px] uppercase tracking-wider text-on-surface-muted">
            STUDIO // SWATCH
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-tomato" />
            <span className="w-2.5 h-2.5 rounded-full bg-mustard" />
            <span className="w-2.5 h-2.5 rounded-full bg-primary" />
            <span className="w-2.5 h-2.5 rounded-full bg-secondary" />
          </span>
        </div>
      ),
      watermark: (
        <Palette
          aria-hidden="true"
          className="w-24 h-24 text-tomato opacity-[0.05] group-hover:opacity-[0.1] transition-all duration-300 group-hover:rotate-6 pointer-events-none select-none"
        />
      ),
    };
  }

  return {
    variant,
    spotRgbVar: 'var(--color-on-surface-muted)',
    surfaceTintClass: '',
    leftSpine: null,
    topBanner: (
      <div
        aria-hidden="true"
        className="px-5 py-1.5 border-b border-outline/50 bg-surface-muted/30 flex items-center justify-between gap-2"
      >
        <span className="font-mono text-[10px] uppercase tracking-wider text-on-surface-muted">
          DISPATCH // {meta?.domain ?? 'web'}
        </span>
      </div>
    ),
    watermark: (
      <MessageSquare
        aria-hidden="true"
        className="w-20 h-20 text-on-surface-muted opacity-[0.04] group-hover:opacity-[0.08] transition-all duration-300 pointer-events-none select-none"
      />
    ),
  };
}

/**
 * Clean, lightweight category pill + domain row with distinct iconography per archetype.
 */
export function SpecimenCardHeader({
  resourceType,
  domain,
  isPinned = false,
  rightSlot,
}: {
  resourceType: ResourceType;
  domain?: string;
  isPinned?: boolean;
  rightSlot?: ReactNode;
}) {
  const variant = getSpecimenVariant(resourceType);
  const typeMeta = getResourceTypeMeta(resourceType);

  let chipIcon: ReactNode = <Sparkles className="w-3 h-3" aria-hidden="true" />;
  let chipClass = 'bg-surface-muted text-on-surface border border-outline';

  if (isPinned) {
    chipClass = 'bg-tomato text-on-tomato shadow-sm';
    chipIcon = null;
  } else if (variant === 'terminal') {
    chipClass = 'bg-primary-container/80 text-on-primary-container';
    chipIcon = <Code2 className="w-3 h-3" aria-hidden="true" />;
  } else if (variant === 'folio') {
    chipClass = 'bg-secondary-container/85 text-on-secondary-container';
    chipIcon = <BookOpen className="w-3 h-3" aria-hidden="true" />;
  } else if (variant === 'specimen') {
    chipClass = 'bg-mustard-container/85 text-on-mustard-container';
    chipIcon = <Cpu className="w-3 h-3" aria-hidden="true" />;
  } else if (variant === 'cartridge') {
    chipClass = 'bg-primary-container text-on-primary-container border border-primary/25';
    chipIcon = <Plug className="w-3 h-3" aria-hidden="true" />;
  } else if (variant === 'blueprint') {
    chipClass = 'bg-surface-muted text-on-surface border border-outline/80';
    chipIcon = <Wrench className="w-3 h-3" aria-hidden="true" />;
  } else if (variant === 'swatch') {
    chipClass = 'bg-tomato-container/80 text-on-tomato-container';
    chipIcon = <Palette className="w-3 h-3" aria-hidden="true" />;
  } else {
    chipClass = 'bg-surface-muted text-on-surface-muted';
    chipIcon = <MessageSquare className="w-3 h-3" aria-hidden="true" />;
  }

  return (
    <div className="flex items-center justify-between gap-2 min-w-0">
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-mono text-[10.5px] font-medium shrink-0 ${chipClass}`}
        >
          {chipIcon}
          <span>{isPinned ? 'Pinned ★' : typeMeta.shortLabel}</span>
        </span>
        {rightSlot}
      </div>

      {domain && (
        <span className="font-mono text-[11px] text-on-surface-muted truncate">
          {domain}
        </span>
      )}
    </div>
  );
}
