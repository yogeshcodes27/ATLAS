import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { ToastProvider } from '@/context/ToastContext';
import { BrandedLoader, CardSkeleton } from '@/components/common/BrandedLoader';
import { AppShell } from '@/components/layout/AppShell';
import type { AddResourceModalOptions } from '@/components/resources/DropLinkModal';
import { AuthPage } from '@/pages/AuthPage';

const MySpacePage = lazy(() => import('@/pages/MySpacePage').then((m) => ({ default: m.MySpacePage })));
const StashPage = lazy(() => import('@/pages/StashPage').then((m) => ({ default: m.StashPage })));
const ResourceDetailPage = lazy(() => import('@/pages/ResourceDetailPage').then((m) => ({ default: m.ResourceDetailPage })));
const CollectionsPage = lazy(() => import('@/pages/CollectionsPage').then((m) => ({ default: m.CollectionsPage })));
const CollectionDetailPage = lazy(() => import('@/pages/CollectionDetailPage').then((m) => ({ default: m.CollectionDetailPage })));
const DiscoverPage = lazy(() => import('@/pages/DiscoverPage').then((m) => ({ default: m.DiscoverPage })));
const WorkshopPage = lazy(() => import('@/pages/WorkshopPage').then((m) => ({ default: m.WorkshopPage })));
const ReadingCornerPage = lazy(() => import('@/pages/ReadingCornerPage').then((m) => ({ default: m.ReadingCornerPage })));
const ProfilePage = lazy(() => import('@/pages/SecondaryPages').then((m) => ({ default: m.ProfilePage })));
const SettingsPage = lazy(() => import('@/pages/SecondaryPages').then((m) => ({ default: m.SettingsPage })));
const HelpPage = lazy(() => import('@/pages/SecondaryPages').then((m) => ({ default: m.HelpPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RedirectWithId({ toPrefix }: { toPrefix: string }) {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={id ? `${toPrefix}/${id}` : toPrefix} replace />;
}

function AuthenticatedRoutes() {
  const { user, profile, loading } = useAuth();
  const [addOpen, setAddOpen] = useState(false);
  const [addOptions, setAddOptions] = useState<AddResourceModalOptions | undefined>(undefined);

  const motionMode =
    profile?.motion_pref === 'reduced'
      ? 'always'
      : profile?.motion_pref === 'full'
        ? 'never'
        : 'user';

  useEffect(() => {
    document.documentElement.dataset.motion = profile?.motion_pref ?? 'system';
  }, [profile?.motion_pref]);

  if (loading) {
    return <BrandedLoader />;
  }

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="*" element={<Navigate to="/auth" replace />} />
        </Routes>
      </MotionConfig>
    );
  }

  const openAdd = (opts?: AddResourceModalOptions) => {
    setAddOptions(opts);
    setAddOpen(true);
  };

  return (
    <MotionConfig reducedMotion={motionMode}>
      <AppShell
        onOpenAdd={openAdd}
        addOpen={addOpen}
        addOptions={addOptions}
        onCloseAdd={() => setAddOpen(false)}
      >
        <Suspense fallback={<CardSkeleton count={3} />}>
          <Routes>
            {/* Canonical routes */}
            <Route path="/" element={<MySpacePage onOpenDrop={(url) => openAdd(url ? { url } : undefined)} />} />
            <Route path="/library" element={<StashPage onOpenDrop={(url) => openAdd(url ? { url } : undefined)} />} />
            <Route path="/library/:id" element={<ResourceDetailPage />} />
            <Route path="/collections" element={<CollectionsPage />} />
            <Route path="/collections/:id" element={<CollectionDetailPage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/projects" element={<WorkshopPage />} />
            <Route
              path="/reading"
              element={
                <ReadingCornerPage
                  onOpenDrop={() =>
                    openAdd({
                      defaultType: 'paper',
                      defaultStatus: 'reading',
                      title: 'Add to Reading',
                    })
                  }
                />
              }
            />
            <Route path="/reading/lists/:id" element={<CollectionDetailPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/help" element={<HelpPage />} />

            {/* Backward-compatible redirects for legacy URLs */}
            <Route path="/stash" element={<Navigate to="/library" replace />} />
            <Route path="/stash/:id" element={<RedirectWithId toPrefix="/library" />} />
            <Route path="/rabbit-holes" element={<Navigate to="/collections" replace />} />
            <Route path="/rabbit-holes/:id" element={<RedirectWithId toPrefix="/collections" />} />
            <Route path="/workshop" element={<Navigate to="/projects" replace />} />

            <Route path="/auth" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AppShell>
    </MotionConfig>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <BrowserRouter>
              <AuthenticatedRoutes />
            </BrowserRouter>
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
