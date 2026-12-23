import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowRight, Bookmark, Compass, Loader2, Sparkles, Wrench } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { AtlasMark, HeroConstellation, useSpotlightCard } from '@/components/common/PlaygroundMotion';
import { ThemeToggle } from '@/components/common/ThemeToggle';

export function AuthPage() {
  const { configured } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const spotPrimary = useSpotlightCard('var(--color-primary)');
  const spotMustard = useSpotlightCard('var(--color-mustard)');
  const spotTomato = useSpotlightCard('var(--color-tomato)');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      if (mode === 'signup') {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { display_name: displayName.trim() || email.split('@')[0] },
          },
        });
        if (signUpErr) throw signUpErr;
        if (!data.session) {
          setNotice(
            'Account created! Check your inbox to confirm your email, then sign in here.',
          );
          setMode('signin');
        }
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) throw signInErr;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh paper-bg flex flex-col">
      {/* Minimal Header Strip */}
      <div className="bg-surface/80 backdrop-blur-sm border-b border-outline px-4 py-2 font-mono text-mono-xs text-on-surface-muted">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          <span className="text-on-surface font-medium">DEVATLAS · PERSONAL EDITION</span>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline">PRIVATE DIGITAL ROOM</span>
            <ThemeToggle />
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Editorial Intro */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-7 flex flex-col gap-5"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <AtlasMark size={24} />
              <span className="font-display text-headline-serif tracking-tight text-on-surface">
                DEVATLAS
              </span>
              <span className="font-mono text-[11px] px-2.5 py-0.5 bg-mustard-container text-on-mustard-container rounded-full">
                playground
              </span>
            </div>
            <div className="hidden sm:block shrink-0 opacity-90">
              <HeroConstellation />
            </div>
          </div>

          <h1 className="font-display text-[38px] sm:text-[48px] leading-[1.08] text-on-background">
            Your personal corner of the developer internet.
          </h1>
          <p className="font-body text-body-md text-on-surface-muted max-w-xl">
            Collect GitHub repos, MCP servers, AI tools, papers, and UI gems in one personal
            developer workspace. Keep notes, organize collections, and track projects across phone
            and desktop.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2">
            <div
              onMouseMove={spotPrimary.onMouseMove}
              style={spotPrimary.spotlightStyle}
              className="spotlight-card bg-surface border border-outline rounded-md p-4 ink-shadow-sm ink-shadow-hover flex flex-col gap-2"
            >
              <span className="w-8 h-8 rounded-xs bg-primary-container text-primary flex items-center justify-center">
                <Bookmark className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="font-headline text-headline-sm text-on-surface">Library</span>
              <span className="font-mono text-mono-xs text-on-surface-muted">
                Auto GitHub metadata
              </span>
            </div>

            <div
              onMouseMove={spotMustard.onMouseMove}
              style={spotMustard.spotlightStyle}
              className="spotlight-card bg-surface border border-outline rounded-md p-4 ink-shadow-sm ink-shadow-hover flex flex-col gap-2"
            >
              <span className="w-8 h-8 rounded-xs bg-mustard-container text-on-mustard-container flex items-center justify-center">
                <Compass className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="font-headline text-headline-sm text-on-surface">Discover</span>
              <span className="font-mono text-mono-xs text-on-surface-muted">
                Multi-source repo &amp; paper search
              </span>
            </div>

            <div
              onMouseMove={spotTomato.onMouseMove}
              style={spotTomato.spotlightStyle}
              className="spotlight-card bg-surface border border-outline rounded-md p-4 ink-shadow-sm ink-shadow-hover flex flex-col gap-2"
            >
              <span className="w-8 h-8 rounded-xs bg-tomato-container text-tomato flex items-center justify-center">
                <Wrench className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="font-headline text-headline-sm text-on-surface">Projects</span>
              <span className="font-mono text-mono-xs text-on-surface-muted">
                Tasks &amp; linked resources
              </span>
            </div>
          </div>
        </motion.div>

        {/* Right: Clean Modern Auth Card */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.34, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-5 bg-surface border border-outline rounded-lg p-6 sm:p-8 ink-shadow flex flex-col gap-5"
        >
          {!configured && (
            <div className="p-3 rounded-xs bg-tomato-container font-mono text-mono-xs text-on-tomato-container flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Missing <code>VITE_SUPABASE_URL</code> or <code>VITE_SUPABASE_ANON_KEY</code> in{' '}
                <code>.env.local</code>.
              </span>
            </div>
          )}

          <div className="flex rounded-sm border border-outline bg-surface-muted p-1 gap-1">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError(null);
              }}
              className={`flex-1 py-2 rounded-xs font-label text-label-md transition-all ${
                mode === 'signin'
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-on-surface-muted hover:text-on-surface'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`flex-1 py-2 rounded-xs font-label text-label-md transition-all ${
                mode === 'signup'
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-on-surface-muted hover:text-on-surface'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {mode === 'signup' && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="auth-name" className="font-label text-label-md text-on-surface">
                  Display Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="How should we greet you?"
                  className="rounded-xs border border-outline bg-background/70 px-3.5 py-2.5 font-body text-body-md focus:border-primary focus:ring-primary"
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="auth-email" className="font-label text-label-md text-on-surface">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="rounded-xs border border-outline bg-background/70 px-3.5 py-2.5 font-mono text-mono-sm focus:border-primary focus:ring-primary"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="auth-password" className="font-label text-label-md text-on-surface">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="rounded-xs border border-outline bg-background/70 px-3.5 py-2.5 font-mono text-mono-sm focus:border-primary focus:ring-primary"
              />
            </div>

            {error && (
              <div className="p-3 rounded-xs bg-tomato-container font-mono text-mono-xs text-on-tomato-container flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="p-3 rounded-xs bg-primary-container font-mono text-mono-xs text-on-primary-container flex items-start gap-2">
                <Sparkles className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{notice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !configured}
              className="btn-tactile mt-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xs bg-tomato text-on-tomato ink-shadow-sm font-label text-label-lg disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{mode === 'signin' ? 'Sign In' : 'Create Account'}</span>
            </button>
          </form>

          <p className="font-mono text-mono-xs text-on-surface-muted text-center border-t border-outline pt-3.5">
            Secured with Supabase Auth &amp; PostgreSQL Row Level Security.
          </p>
        </motion.section>
      </main>
    </div>
  );
}
