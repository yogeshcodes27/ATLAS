import { motion } from 'framer-motion';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { resolved, toggleTheme } = useTheme();
  const isDark = resolved === 'dark';

  if (compact) {
    return (
      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        className="btn-tactile relative w-9 h-9 rounded-full border border-outline bg-surface-muted/85 hover:bg-surface text-on-surface flex items-center justify-center overflow-hidden shadow-sm"
      >
        <motion.span
          key={resolved}
          initial={{ rotate: isDark ? -65 : 65, scale: 0.5, opacity: 0 }}
          animate={{ rotate: 0, scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          className="inline-flex"
        >
          {isDark ? (
            <Moon className="w-4 h-4 text-mustard fill-mustard/25" aria-hidden="true" />
          ) : (
            <Sun className="w-4 h-4 text-tomato" aria-hidden="true" />
          )}
        </motion.span>
      </motion.button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      className="btn-tactile relative inline-flex items-center p-1 rounded-full border border-outline bg-surface-muted/90 shadow-sm gap-1"
    >
      <span
        className={`relative z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-mono text-[10.5px] transition-colors ${
          !isDark ? 'text-on-surface font-semibold' : 'text-on-surface-muted'
        }`}
      >
        {!isDark && (
          <motion.span
            layoutId="theme-toggle-thumb"
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            className="absolute inset-0 rounded-full bg-surface border border-outline/80 shadow-sm -z-10"
          />
        )}
        <Sun className={`w-3 h-3 ${!isDark ? 'text-tomato' : ''}`} aria-hidden="true" />
        <span>Light</span>
      </span>
      <span
        className={`relative z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-mono text-[10.5px] transition-colors ${
          isDark ? 'text-on-surface font-semibold' : 'text-on-surface-muted'
        }`}
      >
        {isDark && (
          <motion.span
            layoutId="theme-toggle-thumb"
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            className="absolute inset-0 rounded-full bg-surface border border-outline/80 shadow-sm -z-10"
          />
        )}
        <Moon className={`w-3 h-3 ${isDark ? 'text-mustard fill-mustard/25' : ''}`} aria-hidden="true" />
        <span>Dark</span>
      </span>
    </button>
  );
}
