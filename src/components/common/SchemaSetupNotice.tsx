import { Database, RefreshCw } from 'lucide-react';

export function SchemaSetupNotice({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="bg-mustard-container border border-mustard/40 rounded-md p-6 ink-shadow-sm flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-sm bg-surface border border-outline flex items-center justify-center shrink-0">
          <Database className="w-5 h-5 text-tomato" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-1">
          <span className="font-mono text-mono-xs uppercase text-on-mustard-container">
            DATABASE MIGRATION REQUIRED
          </span>
          <h2 className="font-headline text-headline-md text-on-mustard-container">
            Connected to Supabase — tables are not initialized yet
          </h2>
          <p className="font-body text-body-sm text-on-mustard-container">
            Your Supabase project is connected cleanly, but the DevAtlas tables haven&apos;t been
            applied yet. Open your Supabase Dashboard &rarr; <strong>SQL Editor</strong> and run the
            migration file at{' '}
            <code className="font-mono text-mono-xs bg-surface px-1.5 py-0.5 border border-outline rounded-xs">
              supabase/migrations/20261221000000_initial_schema.sql
            </code>
            .
          </p>
        </div>
      </div>
      {onRetry && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onRetry}
            className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary text-on-primary border border-primary/20 ink-shadow-sm font-label text-label-md"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Check Again</span>
          </button>
        </div>
      )}
    </div>
  );
}
