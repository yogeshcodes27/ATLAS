import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github.css';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  FileText,
  ImageOff,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { resolveGitHubAssetUrl } from '@/lib/github';
import { formatRelativeDate } from '@/lib/constants';
import type { ResourceReadme } from '@/types/database';

function SafeImage({ src, alt }: { src?: string; alt?: string }) {
  const [broken, setBroken] = useState(false);

  if (!src || broken) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 my-2 rounded-xs bg-surface-muted border border-outline font-mono text-mono-xs text-on-surface-muted">
        <ImageOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{alt ? `Image unavailable: ${alt}` : 'Image unavailable'}</span>
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt || ''}
      loading="lazy"
      onError={() => setBroken(true)}
      className="max-w-full h-auto rounded-xs border border-outline my-3 bg-surface"
    />
  );
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);

  const extractText = (node: ReactNode): string => {
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(extractText).join('');
    if (node && typeof node === 'object' && 'props' in node) {
      const props = (node as { props?: { children?: ReactNode } }).props;
      return extractText(props?.children);
    }
    return '';
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(extractText(children));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="relative group my-4">
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Copy code block"
        className="absolute top-2 right-2 z-10 inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-surface border border-outline-strong font-mono text-[11px] text-on-surface opacity-90 hover:opacity-100"
      >
        {copied ? <Check className="w-3 h-3 text-primary" /> : <Copy className="w-3 h-3" />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
      <pre className="overflow-x-auto rounded-sm border border-outline bg-[var(--code-bg)] p-4 pr-20 font-mono text-[12.5px] leading-relaxed">
        {children}
      </pre>
    </div>
  );
}

export function ReadmeViewer({
  readme,
  owner,
  repo,
  defaultBranch,
  loading,
  refreshing,
  migrationMissing,
  onRefresh,
}: {
  readme: ResourceReadme | null;
  owner: string;
  repo: string;
  defaultBranch: string;
  loading: boolean;
  refreshing: boolean;
  migrationMissing?: boolean;
  onRefresh: () => void;
}) {
  const urlTransform = (raw: string, key: string): string => {
    const kind = key === 'src' ? 'image' : 'link';
    return resolveGitHubAssetUrl(raw, owner, repo, defaultBranch, kind);
  };

  return (
    <section className="bg-surface border border-outline rounded-md overflow-hidden ink-shadow-sm flex flex-col min-w-0">
      {/* Header Bar */}
      <div className="px-4 py-3 border-b border-outline bg-surface-muted/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <h2 className="font-headline text-headline-md text-on-surface">README</h2>
          {readme?.fetched_at && (
            <span className="font-mono text-mono-xs text-on-surface-muted">
              · Fetched {formatRelativeDate(readme.fetched_at)}
            </span>
          )}
          {readme?.sha && (
            <span
              className="hidden sm:inline px-1.5 py-0.5 rounded-xs bg-surface border border-outline font-mono text-[11px] text-on-surface-muted"
              title={`SHA: ${readme.sha}`}
            >
              {readme.sha.slice(0, 7)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {readme?.html_url && (
            <a
              href={readme.html_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-surface border border-outline-strong font-mono text-mono-xs hover:bg-mustard-container"
            >
              <span>Original</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-surface border border-outline-strong font-mono text-mono-xs hover:bg-primary-container disabled:opacity-60"
          >
            {refreshing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{refreshing ? 'Refreshing...' : 'Refresh README'}</span>
          </button>
        </div>
      </div>

      {migrationMissing && (
        <div className="px-4 py-2.5 bg-mustard-container border-b border-outline-strong font-mono text-mono-xs text-on-mustard-container flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Showing live README preview — run{' '}
            <code>supabase/migrations/20261222000000_readme_and_classification.sql</code> in
            Supabase to enable persistent README caching.
          </span>
        </div>
      )}

      {loading ? (
        <div className="p-6 flex flex-col gap-3">
          <div className="h-6 w-1/3 skeleton-shimmer rounded-xs" />
          <div className="h-4 w-full skeleton-shimmer rounded-xs" />
          <div className="h-4 w-5/6 skeleton-shimmer rounded-xs" />
          <div className="h-24 w-full skeleton-shimmer rounded-xs mt-2" />
        </div>
      ) : !readme || readme.status !== 'available' || !readme.content ? (
        <div className="p-8 text-center flex flex-col items-center gap-3">
          <FileText className="w-8 h-8 text-on-surface-muted" aria-hidden="true" />
          <p className="font-headline text-headline-sm text-on-surface">
            {readme?.status === 'missing'
              ? 'No README found'
              : readme?.status === 'error'
                ? 'Could not load README'
                : 'README not fetched yet'}
          </p>
          <p className="font-body text-body-sm text-on-surface-muted max-w-md">
            {readme?.error_message ||
              'Click Refresh README above to pull the latest documentation directly from GitHub.'}
          </p>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-primary text-on-primary border border-outline-strong ink-shadow-sm font-label text-label-md"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Fetch README</span>
          </button>
        </div>
      ) : (
        <div className="p-5 sm:p-6 min-w-0">
          {readme.is_truncated && (
            <div className="mb-4 px-3 py-2 rounded-xs bg-mustard-container border border-outline-strong font-mono text-mono-xs text-on-mustard-container flex flex-wrap items-center justify-between gap-2">
              <span>README was truncated at 512 KB for fast display.</span>
              {readme.html_url && (
                <a
                  href={readme.html_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold"
                >
                  Read full file on GitHub &rarr;
                </a>
              )}
            </div>
          )}

          <div className="readme-prose min-w-0 break-words">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              // Security invariant: sanitize BEFORE highlight.js wraps safe code tokens
              rehypePlugins={[rehypeSanitize, rehypeHighlight]}
              urlTransform={urlTransform}
              components={{
                img: ({ src, alt }) => <SafeImage src={src} alt={alt} />,
                pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
                a: ({ href, children }) => (
                  <a
                    href={href}
                    target={href?.startsWith('#') ? undefined : '_blank'}
                    rel={href?.startsWith('#') ? undefined : 'noopener noreferrer'}
                    className="text-secondary underline hover:text-primary break-words"
                  >
                    {children}
                  </a>
                ),
                table: ({ children }) => (
                  <div className="overflow-x-auto my-4 border border-outline-strong rounded-xs">
                    <table className="w-full border-collapse text-left font-body text-body-sm">
                      {children}
                    </table>
                  </div>
                ),
              }}
            >
              {readme.content}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </section>
  );
}
