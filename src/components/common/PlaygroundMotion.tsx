import { useEffect, useState, type CSSProperties, type MouseEvent } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/**
 * Smoothly counts numbers up on mount/update while respecting reduced motion.
 */
export function AnimatedCounter({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(reduced ? value : 0);

  useEffect(() => {
    if (reduced) {
      setDisplay(value);
      return;
    }
    let frame = 0;
    const startVal = display;
    const diff = value - startVal;
    if (diff === 0) return;

    const duration = Math.min(480, 180 + Math.abs(diff) * 18);
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(startVal + diff * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduced]);

  return <>{display.toLocaleString()}</>;
}

/**
 * Zero-rerender pointer-tracking spotlight helper for interactive cards.
 */
export function useSpotlightCard(spotRgbVar = 'var(--color-primary)') {
  const handleMouseMove = (e: MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  };

  return {
    onMouseMove: handleMouseMove,
    spotlightStyle: { '--spot-rgb': spotRgbVar } as CSSProperties,
  };
}

/**
 * Bespoke miniature DevAtlas orbital compass mark for headers & brand lockups.
 */
export function AtlasMark({ size = 22 }: { size?: number }) {
  const reduced = useReducedMotion();

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0 overflow-visible"
    >
      <circle
        cx="14"
        cy="14"
        r="11.5"
        stroke="rgb(var(--color-outline-strong))"
        strokeWidth="1.25"
      />
      <motion.ellipse
        cx="14"
        cy="14"
        rx="10"
        ry="4.5"
        stroke="rgb(var(--color-primary) / 0.55)"
        strokeWidth="1.25"
        animate={reduced ? undefined : { rotate: 360 }}
        transition={{ duration: 16, repeat: Infinity, ease: 'linear' }}
        style={{ transformOrigin: '14px 14px' }}
      />
      <circle cx="14" cy="14" r="3.4" fill="rgb(var(--color-tomato))" />
      <motion.circle
        cx="23.5"
        cy="14"
        r="1.9"
        fill="rgb(var(--color-mustard))"
        animate={reduced ? undefined : { rotate: 360 }}
        transition={{ duration: 7, repeat: Infinity, ease: 'linear' }}
        style={{ transformOrigin: '14px 14px' }}
      />
    </svg>
  );
}

/**
 * Subtle decorative developer constellation illustration for hero sections.
 */
export function HeroConstellation() {
  const reduced = useReducedMotion();

  return (
    <svg
      viewBox="0 0 220 120"
      className="w-48 h-28 pointer-events-none select-none overflow-visible"
      fill="none"
      aria-hidden="true"
    >
      {/* Orbital arcs */}
      <path
        d="M22 92 C 55 24, 162 18, 198 76"
        stroke="rgb(var(--color-outline-strong))"
        strokeWidth="1"
        strokeDasharray="3 4"
      />
      <path
        d="M36 40 C 86 98, 148 92, 190 28"
        stroke="rgb(var(--color-primary) / 0.25)"
        strokeWidth="1.25"
      />

      {/* Node pills */}
      <motion.g
        animate={reduced ? undefined : { y: [0, -4, 0] }}
        transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
      >
        <rect
          x="18"
          y="22"
          width="54"
          height="22"
          rx="11"
          fill="rgb(var(--color-surface))"
          stroke="rgb(var(--color-outline-strong))"
        />
        <circle cx="30" cy="33" r="3" fill="rgb(var(--color-primary))" />
        <rect x="38" y="30.5" width="24" height="5" rx="2.5" fill="rgb(var(--color-outline-strong))" />
      </motion.g>

      <motion.g
        animate={reduced ? undefined : { y: [0, 5, 0] }}
        transition={{ duration: 5.2, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
      >
        <rect
          x="134"
          y="16"
          width="64"
          height="22"
          rx="11"
          fill="rgb(var(--color-surface))"
          stroke="rgb(var(--color-outline-strong))"
        />
        <circle cx="147" cy="27" r="3" fill="rgb(var(--color-tomato))" />
        <rect x="155" y="24.5" width="32" height="5" rx="2.5" fill="rgb(var(--color-outline-strong))" />
      </motion.g>

      <motion.g
        animate={reduced ? undefined : { y: [0, -3.5, 0] }}
        transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut', delay: 0.9 }}
      >
        <rect
          x="74"
          y="74"
          width="74"
          height="24"
          rx="12"
          fill="rgb(var(--color-primary-container))"
          stroke="rgb(var(--color-primary) / 0.35)"
        />
        <circle cx="88" cy="86" r="3.5" fill="rgb(var(--color-mustard))" />
        <rect x="97" y="83" width="38" height="6" rx="3" fill="rgb(var(--color-primary) / 0.55)" />
      </motion.g>

      {/* Beacon pulse dot */}
      <motion.circle
        cx="112"
        cy="48"
        r="4"
        fill="rgb(var(--color-tomato))"
        animate={reduced ? undefined : { scale: [1, 1.35, 1], opacity: [0.85, 0.35, 0.85] }}
        transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
        style={{ transformOrigin: '112px 48px' }}
      />
    </svg>
  );
}
