import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

const LOADING_MESSAGES = [
  'Opening your developer playground…',
  'Syncing saved gems & collections…',
  'Mapping your workspace…',
  'Warming up multi-source discovery…',
];

/**
 * Sleek branded DevAtlas orbital loader — minimalist, tactile, non-generic.
 */
export function BrandedLoader({ label }: { label?: string }) {
  const [msgIdx, setMsgIdx] = useState(0);

  useEffect(() => {
    if (label) return;
    const id = window.setInterval(() => {
      setMsgIdx((prev) => (prev + 1) % LOADING_MESSAGES.length);
    }, 1700);
    return () => window.clearInterval(id);
  }, [label]);

  const activeText = label ?? LOADING_MESSAGES[msgIdx];

  return (
    <div
      className="min-h-dvh paper-bg flex flex-col items-center justify-center p-6"
      role="status"
      aria-live="polite"
    >
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col items-center gap-5 bg-surface/95 backdrop-blur-md border border-outline rounded-2xl px-10 py-8 ink-shadow max-w-xs w-full"
      >
        {/* Minimal Orbital Atlas Mark */}
        <div className="relative w-20 h-20 flex items-center justify-center" aria-hidden="true">
          <svg viewBox="0 0 80 80" className="w-full h-full overflow-visible" fill="none">
            {/* Soft outer track */}
            <circle
              cx="40"
              cy="40"
              r="34"
              stroke="rgb(var(--color-outline))"
              strokeWidth="1.25"
            />
            {/* Tilted inner orbital */}
            <motion.ellipse
              cx="40"
              cy="40"
              rx="28"
              ry="14"
              stroke="rgb(var(--color-primary) / 0.45)"
              strokeWidth="1.25"
              animate={{ rotate: 360 }}
              transition={{ duration: 7, repeat: Infinity, ease: 'linear' }}
              style={{ transformOrigin: '40px 40px' }}
            />
            {/* Satellite 1 */}
            <motion.g
              animate={{ rotate: 360 }}
              transition={{ duration: 3.4, repeat: Infinity, ease: 'linear' }}
              style={{ transformOrigin: '40px 40px' }}
            >
              <circle cx="40" cy="6" r="4" fill="rgb(var(--color-tomato))" />
            </motion.g>
            {/* Satellite 2 */}
            <motion.g
              animate={{ rotate: -360 }}
              transition={{ duration: 5.2, repeat: Infinity, ease: 'linear' }}
              style={{ transformOrigin: '40px 40px' }}
            >
              <circle cx="40" cy="74" r="3.2" fill="rgb(var(--color-mustard))" />
            </motion.g>
            {/* Breathing Atlas Core */}
            <motion.circle
              cx="40"
              cy="40"
              r="14"
              fill="rgb(var(--color-primary) / 0.16)"
              animate={{ scale: [1, 1.35, 1], opacity: [0.65, 0.2, 0.65] }}
              transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: '40px 40px' }}
            />
            <circle cx="40" cy="40" r="6.5" fill="rgb(var(--color-primary))" />
          </svg>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-display text-headline-serif tracking-tight text-on-surface">
            DEVATLAS
          </span>
          <span className="font-mono text-[10.5px] px-2 py-0.5 bg-mustard-container text-on-mustard-container rounded-full">
            playground
          </span>
        </div>

        {/* Sleek fluid sweep bar */}
        <div className="w-40 h-1 bg-surface-muted rounded-full overflow-hidden" aria-hidden="true">
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: '200%' }}
            transition={{ duration: 1.35, repeat: Infinity, ease: 'easeInOut' }}
            className="w-1/2 h-full rounded-full bg-gradient-to-r from-primary via-secondary to-tomato"
          />
        </div>

        <div className="h-5 flex items-center justify-center overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.p
              key={activeText}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="font-body text-body-sm text-on-surface-muted text-center"
            >
              {activeText}
            </motion.p>
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}

/**
 * Playful inline orbital dot loader for searches, saves, and metadata lookups.
 */
export function InlinePlaygroundLoader({ label }: { label: string }) {
  return (
    <div className="inline-flex items-center gap-2.5 font-mono text-mono-xs text-primary" role="status">
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <motion.span
          animate={{ y: [0, -3.5, 0], opacity: [0.6, 1, 0.6] }}
          transition={{ duration: 0.7, repeat: Infinity, delay: 0 }}
          className="w-1.5 h-1.5 rounded-full bg-tomato inline-block"
        />
        <motion.span
          animate={{ y: [0, -3.5, 0], opacity: [0.6, 1, 0.6] }}
          transition={{ duration: 0.7, repeat: Infinity, delay: 0.14 }}
          className="w-1.5 h-1.5 rounded-full bg-mustard inline-block"
        />
        <motion.span
          animate={{ y: [0, -3.5, 0], opacity: [0.6, 1, 0.6] }}
          transition={{ duration: 0.7, repeat: Infinity, delay: 0.28 }}
          className="w-1.5 h-1.5 rounded-full bg-primary inline-block"
        />
      </span>
      <span>{label}</span>
    </div>
  );
}

/**
 * Airy rounded card skeletons matching our clean card proportions.
 */
export function CardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="bg-surface border border-outline rounded-md p-5 flex flex-col gap-3.5 ink-shadow-sm"
        >
          <div className="flex justify-between items-center">
            <div className="h-5 w-24 skeleton-shimmer rounded-full" />
            <div className="h-4 w-20 skeleton-shimmer rounded-full" />
          </div>
          <div className="h-6 w-4/5 skeleton-shimmer rounded-xs" />
          <div className="h-4 w-full skeleton-shimmer rounded-xs" />
          <div className="h-4 w-2/3 skeleton-shimmer rounded-xs" />
          <div className="flex gap-1.5 pt-1">
            <div className="h-5 w-14 skeleton-shimmer rounded-full" />
            <div className="h-5 w-16 skeleton-shimmer rounded-full" />
          </div>
          <div className="pt-3 border-t border-outline/70 flex justify-between items-center">
            <div className="h-6 w-20 skeleton-shimmer rounded-full" />
            <div className="flex gap-1.5">
              <div className="h-6 w-6 skeleton-shimmer rounded-xs" />
              <div className="h-6 w-6 skeleton-shimmer rounded-xs" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
