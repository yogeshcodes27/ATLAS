import { useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Archive,
  BookOpen,
  Compass,
  FolderKanban,
  HelpCircle,
  Home,
  Layers,
  LogOut,
  MoreHorizontal,
  Plus,
  Settings,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useResources } from '@/hooks/useDevAtlasData';
import { DropLinkModal, type AddResourceModalOptions } from '@/components/resources/DropLinkModal';
import { AtlasMark } from '@/components/common/PlaygroundMotion';
import { SchemaSetupNotice } from '@/components/common/SchemaSetupNotice';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { isSchemaMissingError } from '@/lib/supabase';

const PRIMARY_NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/library', label: 'Library', icon: Archive, end: false },
  { to: '/collections', label: 'Collections', icon: Layers, end: false },
  { to: '/discover', label: 'Discover', icon: Compass, end: false },
  { to: '/projects', label: 'Projects', icon: FolderKanban, end: false },
  { to: '/reading', label: 'Reading', icon: BookOpen, end: false },
] as const;

const MOBILE_PRIMARY_TABS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/library', label: 'Library', icon: Archive, end: false },
  { to: '/discover', label: 'Discover', icon: Compass, end: false },
  { to: '/projects', label: 'Projects', icon: FolderKanban, end: false },
] as const;

const MORE_DRAWER_PRIMARY = [
  { to: '/collections', label: 'Collections', icon: Layers },
  { to: '/reading', label: 'Reading', icon: BookOpen },
] as const;

const SECONDARY_NAV = [
  { to: '/profile', label: 'Profile', icon: User },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/help', label: 'Help', icon: HelpCircle },
] as const;

export function AppShell({
  children,
  onOpenAdd,
  addOpen,
  addOptions,
  onCloseAdd,
}: {
  children: ReactNode;
  onOpenAdd: (opts?: AddResourceModalOptions) => void;
  addOpen: boolean;
  addOptions?: AddResourceModalOptions;
  onCloseAdd: () => void;
}) {
  const { profile, user, signOut, schemaMissing, refreshProfile } = useAuth();
  const { data: resources = [], error: resError, refetch: refetchResources } = useResources();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);

  const totalCount = resources.length;
  const pinnedCount = resources.filter((r) => r.is_pinned).length;
  const displayHandle = profile?.username
    ? `@${profile.username}`
    : user?.email?.split('@')[0] ?? '@dev';
  const todayLabel = new Date()
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    .toUpperCase();

  const showSchemaBanner = schemaMissing || isSchemaMissingError(resError);
  const isMoreRouteActive = ['/collections', '/reading', '/profile', '/settings', '/help'].some(
    (p) => location.pathname === p || location.pathname.startsWith(`${p}/`),
  );

  return (
    <div className="min-h-dvh flex flex-col bg-transparent">
      {/* Editorial Issue Strip (decorative flavor, live counts) */}
      <div className="bg-surface/80 backdrop-blur-sm border-b border-outline px-4 lg:px-6 py-1.5 safe-pt z-20">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 font-mono text-mono-xs text-on-surface-muted">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-on-surface font-medium whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" aria-hidden="true" />
              ISSUE NO. {Math.max(1, totalCount)} · {todayLabel}
            </span>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline truncate">
              {(profile?.display_name || 'DEVATLAS').toUpperCase()}&apos;S WORKSPACE
            </span>
          </div>
          <div className="flex items-center gap-2.5 tabular-nums whitespace-nowrap">
            <Link to="/library" className="hover:text-primary transition-colors">
              {totalCount} IN LIBRARY
            </Link>
            <span>·</span>
            <Link to="/library?view=pinned" className="text-tomato font-medium hover:underline">
              {pinnedCount} PINNED
            </Link>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">{displayHandle}</span>
          </div>
        </div>
      </div>

      <div className="flex-1 flex min-w-0">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Primary sidebar navigation"
          className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-surface-sidebar/95 backdrop-blur-md border-r border-outline sticky top-0 h-[calc(100dvh-31px)]"
        >
          <div className="p-5 border-b border-outline bg-surface/60 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <Link to="/" className="flex items-center gap-2 group min-w-0">
                <AtlasMark size={22} />
                <span className="font-display text-headline-serif text-on-surface tracking-tight truncate">
                  DEVATLAS
                </span>
              </Link>
              <ThemeToggle compact />
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => onOpenAdd()}
              className="group btn-tactile btn-cta-glow w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full bg-tomato text-on-tomato ink-shadow-sm ink-shadow-hover font-label text-label-lg"
            >
              <Plus className="w-4 h-4 transition-transform duration-150 group-hover:rotate-90" aria-hidden="true" />
              <span>Add Resource</span>
            </motion.button>
          </div>

          <nav aria-label="Main navigation" className="flex-1 overflow-y-auto p-3 flex flex-col gap-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className="relative px-3.5 py-2.5 rounded-xs flex items-center gap-2.5 font-label text-label-lg transition-transform duration-150 hover:translate-x-0.5"
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 bg-primary rounded-xs ink-shadow-sm"
                        />
                      )}
                      <Icon
                        className={`relative z-10 w-4 h-4 shrink-0 ${
                          isActive ? 'text-on-primary' : 'text-on-surface-muted'
                        }`}
                        aria-hidden="true"
                      />
                      <span
                        className={`relative z-10 ${
                          isActive ? 'text-on-primary' : 'text-on-surface'
                        }`}
                      >
                        {item.label}
                      </span>
                    </>
                  )}
                </NavLink>
              );
            })}

            <div className="mt-6 pt-4 border-t border-outline flex flex-col gap-1">
              <span className="px-3 pb-1 font-mono text-mono-xs uppercase text-on-surface-muted">
                Account
              </span>
              {SECONDARY_NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `px-3.5 py-2 rounded-xs flex items-center gap-2.5 font-label text-label-md border transition-colors ${
                        isActive
                          ? 'bg-surface border-outline text-on-surface ink-shadow-sm'
                          : 'border-transparent text-on-surface-muted hover:bg-surface/70 hover:text-on-surface'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </nav>

          <div className="p-3.5 border-t border-outline bg-surface/60 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-label text-label-md text-on-surface truncate">
                {profile?.display_name || user?.email?.split('@')[0] || 'Developer'}
              </p>
              <p className="font-mono text-mono-xs text-on-surface-muted truncate">
                {displayHandle}
              </p>
            </div>
            <button
              type="button"
              onClick={signOut}
              aria-label="Sign out"
              title="Sign out"
              className="btn-tactile p-2 rounded-full bg-surface-muted border border-outline text-on-surface hover:bg-tomato-container hover:text-tomato shrink-0"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Mobile / Tablet Sticky Masthead */}
          <header className="lg:hidden bg-surface/90 backdrop-blur-md border-b border-outline sticky top-0 z-30">
            <div className="px-4 h-14 flex items-center justify-between gap-2">
              <Link to="/" className="flex items-center gap-2 shrink-0">
                <AtlasMark size={20} />
                <span className="font-display text-headline-lg text-on-surface tracking-tight">
                  DEVATLAS
                </span>
              </Link>
              <div className="flex items-center gap-2 shrink-0">
                <ThemeToggle compact />
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => onOpenAdd()}
                  className="btn-tactile btn-cta-glow inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-tomato text-on-tomato ink-shadow-sm font-label text-label-md"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add</span>
                </motion.button>
              </div>
            </div>
          </header>

          {/* Main Content */}
          <main className="flex-1 w-full max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 lg:pb-12 flex flex-col gap-6 min-w-0">
            {showSchemaBanner && (
              <SchemaSetupNotice
                onRetry={() => {
                  refreshProfile();
                  refetchResources();
                }}
              />
            )}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="flex flex-col gap-6 min-w-0"
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>

      {/* Mobile Persistent Bottom Navigation Bar: Home, Library, Discover, Projects, More */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/90 backdrop-blur-md border-t border-outline safe-pb"
      >
        <div className="grid grid-cols-5 h-16">
          {MOBILE_PRIMARY_TABS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className="relative flex flex-col items-center justify-center gap-0.5 px-1 min-h-[48px] select-none"
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="bottom-nav-indicator"
                        transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                        className="absolute top-0 inset-x-3 h-[2.5px] bg-primary rounded-b-full"
                      />
                    )}
                    <motion.span
                      animate={{ scale: isActive ? 1.08 : 1, y: isActive ? -1 : 0 }}
                      transition={{ duration: 0.15 }}
                      className={`p-1 rounded-full ${isActive ? 'text-primary bg-primary-container/60' : 'text-on-surface-muted'}`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </motion.span>
                    <span
                      className={`font-mono text-[10px] leading-tight truncate max-w-full ${
                        isActive ? 'text-primary font-semibold' : 'text-on-surface-muted'
                      }`}
                    >
                      {item.label}
                    </span>
                  </>
                )}
              </NavLink>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label="Open More menu"
            aria-expanded={moreOpen}
            className="relative flex flex-col items-center justify-center gap-0.5 px-1 min-h-[48px] select-none"
          >
            {isMoreRouteActive && (
              <motion.span
                layoutId="bottom-nav-indicator"
                transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                className="absolute top-0 inset-x-3 h-[2.5px] bg-primary rounded-b-full"
              />
            )}
            <span className={`p-1 rounded-full ${isMoreRouteActive ? 'text-primary bg-primary-container/60' : 'text-on-surface-muted'}`}>
              <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
            </span>
            <span
              className={`font-mono text-[10px] leading-tight ${
                isMoreRouteActive ? 'text-primary font-semibold' : 'text-on-surface-muted'
              }`}
            >
              More
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Sheet (Collections, Reading, Profile, Settings, Help, Sign Out) */}
      <AnimatePresence>
        {moreOpen && (
          <div
            className="lg:hidden fixed inset-0 z-50 flex items-end"
            role="dialog"
            aria-modal="true"
            aria-label="More navigation"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMoreOpen(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              className="relative w-full bg-surface border-t border-outline rounded-t-xl p-5 safe-pb flex flex-col gap-4 ink-shadow"
            >
              <div className="w-10 h-1 rounded-full bg-outline-strong/50 mx-auto -mt-1" aria-hidden="true" />
              <div className="flex items-center justify-between border-b border-outline pb-3">
                <div className="min-w-0">
                  <p className="font-headline text-headline-sm text-on-surface truncate">
                    {profile?.display_name || user?.email?.split('@')[0] || 'Developer'}
                  </p>
                  <p className="font-mono text-mono-xs text-on-surface-muted truncate">
                    {displayHandle}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <ThemeToggle />
                  <button
                    type="button"
                    onClick={() => setMoreOpen(false)}
                    aria-label="Close menu"
                    className="w-9 h-9 rounded-full bg-surface-muted border border-outline flex items-center justify-center"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {MORE_DRAWER_PRIMARY.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMoreOpen(false)}
                      className={({ isActive }) =>
                        `btn-tactile px-3.5 py-3 rounded-sm border flex items-center gap-2.5 font-label text-label-lg ${
                          isActive
                            ? 'bg-primary text-on-primary border-transparent ink-shadow-sm'
                            : 'bg-surface-muted/50 border-outline text-on-surface'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>

              <div className="flex flex-col gap-1.5 border-t border-outline pt-3">
                <span className="font-mono text-mono-xs uppercase text-on-surface-muted px-1">
                  Account
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {SECONDARY_NAV.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        onClick={() => setMoreOpen(false)}
                        className={({ isActive }) =>
                          `btn-tactile px-2 py-2.5 rounded-sm border flex flex-col items-center justify-center gap-1 font-mono text-mono-xs ${
                            isActive
                              ? 'bg-primary-container border-primary/30 text-primary font-semibold'
                              : 'bg-surface-muted/40 border-outline text-on-surface'
                          }`
                        }
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                        <span>{item.label}</span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  signOut();
                }}
                className="btn-tactile w-full px-3 py-2.5 rounded-sm bg-tomato-container text-on-tomato-container flex items-center justify-center gap-2 font-label text-label-md"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Global Add Resource Modal */}
      <DropLinkModal open={addOpen} options={addOptions} onClose={onCloseAdd} />
    </div>
  );
}
