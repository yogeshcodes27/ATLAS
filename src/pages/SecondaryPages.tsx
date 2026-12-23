import { useEffect, useState, type FormEvent } from 'react';
import { Download, Loader2, LogOut, Monitor, Moon, Save, Send, Sun } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme, type ThemePreference } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import { useCollections, useProjects, useResources } from '@/hooks/useDevAtlasData';
import { submitFeedback, updateProfile } from '@/lib/api';
import { feedbackSchema, profileSchema } from '@/lib/validation';
import type { MotionPref } from '@/types/database';

export function ProfilePage() {
  const { profile, user, refreshProfile } = useAuth();
  const { data: resources = [] } = useResources();
  const { data: collections = [] } = useCollections();
  const { data: projects = [] } = useProjects();
  const { showToast } = useToast();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDisplayName(profile?.display_name ?? '');
    setUsername(profile?.username ?? '');
    setBio(profile?.bio ?? '');
  }, [profile]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = profileSchema.safeParse({
      display_name: displayName,
      username,
      bio: bio || null,
      motion_pref: profile?.motion_pref ?? 'system',
    });
    if (!parsed.success) {
      showToast(parsed.error.issues[0]?.message ?? 'Invalid profile fields.', 'error');
      return;
    }
    setBusy(true);
    try {
      await updateProfile(parsed.data);
      await refreshProfile();
      showToast('Profile saved!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update profile.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div className="border-b border-outline pb-4">
        <span className="font-mono text-mono-xs uppercase text-primary">PROFILE // IDENTITY</span>
        <h1 className="font-display text-headline-serif sm:text-display-editorial">
          Your Developer Room
        </h1>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Library', value: resources.length },
          { label: 'Collections', value: collections.length },
          { label: 'Projects', value: projects.length },
        ].map((s) => (
          <div key={s.label} className="bg-surface border border-outline rounded-md p-4 ink-shadow-sm text-center">
            <span className="font-headline text-headline-lg tabular-nums block">{s.value}</span>
            <span className="font-mono text-mono-xs text-on-surface-muted">{s.label}</span>
          </div>
        ))}
      </div>

      <form onSubmit={handleSave} className="bg-surface border border-outline rounded-md p-5 ink-shadow flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label className="font-label text-label-md">Account Email</label>
          <input
            type="email"
            disabled
            value={user?.email ?? ''}
            className="rounded-xs border border-outline bg-surface-muted px-3 py-2 font-mono text-mono-sm text-on-surface-muted"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="prof-name" className="font-label text-label-md">
            Display Name
          </label>
          <input
            id="prof-name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="rounded-xs border border-outline-strong bg-background px-3 py-2 font-body text-body-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="prof-username" className="font-label text-label-md">
            Handle
          </label>
          <input
            id="prof-username"
            type="text"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="rounded-xs border border-outline-strong bg-background px-3 py-2 font-mono text-mono-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="prof-bio" className="font-label text-label-md">
            Short Bio
          </label>
          <textarea
            id="prof-bio"
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="What are you curious about right now?"
            className="rounded-xs border border-outline-strong bg-background px-3 py-2 font-body text-body-sm"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="btn-tactile self-end inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-primary text-on-primary ink-shadow-sm font-label text-label-md disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>Save Profile</span>
        </button>
      </form>
    </div>
  );
}

export function SettingsPage() {
  const { profile, refreshProfile, signOut } = useAuth();
  const { preference: themePref, setPreference: setThemePref } = useTheme();
  const { data: resources = [] } = useResources();
  const { data: collections = [] } = useCollections();
  const { data: projects = [] } = useProjects();
  const { showToast } = useToast();

  const motionPref: MotionPref = profile?.motion_pref ?? 'system';

  const handleMotionChange = async (next: MotionPref) => {
    try {
      await updateProfile({ motion_pref: next });
      await refreshProfile();
      showToast('Motion preference updated.');
    } catch {
      showToast('Could not save preference.', 'error');
    }
  };

  const handleExport = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      resources,
      collections,
      projects,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `devatlas-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported your DevAtlas archive as JSON.');
  };

  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div className="border-b border-outline pb-4">
        <span className="font-mono text-mono-xs uppercase text-primary">SETTINGS // PREFERENCES</span>
        <h1 className="font-display text-headline-serif sm:text-display-editorial">
          Settings &amp; Account
        </h1>
      </div>

      <section className="bg-surface border border-outline rounded-md p-5 ink-shadow-sm flex flex-col gap-3">
        <h2 className="font-headline text-headline-md">Appearance &amp; Theme</h2>
        <p className="font-body text-body-sm text-on-surface-muted">
          Switch between Warm Paper (Light), Midnight Slate (Dark), or match your operating system.
        </p>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'system', label: 'Match System', icon: Monitor },
            { id: 'light', label: 'Warm Paper (Light)', icon: Sun },
            { id: 'dark', label: 'Midnight Slate (Dark)', icon: Moon },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = themePref === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setThemePref(opt.id as ThemePreference);
                  showToast(`Theme set to ${opt.label}.`);
                }}
                className={`btn-tactile inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border font-mono text-mono-xs ${
                  active ? 'bg-primary text-on-primary border-transparent shadow-sm' : 'bg-surface-muted border-outline text-on-surface'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="bg-surface border border-outline rounded-md p-5 ink-shadow-sm flex flex-col gap-3">
        <h2 className="font-headline text-headline-md">Motion &amp; Animations</h2>
        <p className="font-body text-body-sm text-on-surface-muted">
          DevAtlas automatically respects your device&apos;s reduced-motion setting.
        </p>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'system', label: 'Match System' },
            { id: 'full', label: 'Full Playground Motion' },
            { id: 'reduced', label: 'Reduced Motion' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleMotionChange(opt.id as MotionPref)}
              className={`btn-tactile px-3.5 py-1.5 rounded-full border font-mono text-mono-xs ${
                motionPref === opt.id ? 'bg-primary text-on-primary border-transparent shadow-sm' : 'bg-surface-muted border-outline text-on-surface'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      <section className="bg-surface border border-outline rounded-md p-5 ink-shadow-sm flex flex-col gap-3">
        <h2 className="font-headline text-headline-md">Export Your Archive</h2>
        <p className="font-body text-body-sm text-on-surface-muted">
          Download a complete JSON backup of your Library, collections, and projects.
        </p>
        <button
          type="button"
          onClick={handleExport}
          className="btn-tactile self-start inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-mustard-container text-on-mustard-container ink-shadow-sm font-label text-label-md"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>Download JSON Export</span>
        </button>
      </section>

      <section className="bg-surface border border-outline rounded-md p-5 ink-shadow-sm flex items-center justify-between gap-4">
        <div>
          <h2 className="font-headline text-headline-md">Sign Out</h2>
          <p className="font-body text-body-sm text-on-surface-muted">
            End your active Supabase session on this device.
          </p>
        </div>
        <button
          type="button"
          onClick={signOut}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-tomato text-on-tomato border border-outline-strong font-label text-label-md shrink-0"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span>Sign Out</span>
        </button>
      </section>
    </div>
  );
}

export function HelpPage() {
  const { showToast } = useToast();
  const [topic, setTopic] = useState<'bug' | 'idea' | 'question' | 'other'>('idea');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = feedbackSchema.safeParse({ topic, message });
    if (!parsed.success) {
      showToast(parsed.error.issues[0]?.message ?? 'Please write a message.', 'error');
      return;
    }
    setBusy(true);
    try {
      await submitFeedback(parsed.data);
      setMessage('');
      showToast('Feedback saved to your workspace. Thanks!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send feedback.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div className="border-b border-outline pb-4">
        <span className="font-mono text-mono-xs uppercase text-primary">HELP</span>
        <h1 className="font-display text-headline-serif sm:text-display-editorial">
          Help &amp; Quick Guide
        </h1>
      </div>

      <section className="bg-surface border border-outline rounded-md p-5 ink-shadow-sm flex flex-col gap-2 font-body text-body-sm">
        <p>
          <strong>GitHub Metadata:</strong> Public GitHub repository URLs automatically fetch real
          stars, forks, language, license, topics, and last-pushed date via the public GitHub REST
          API. Private repos or rate-limited requests fall back cleanly without fabricating data.
        </p>
        <p>
          <strong>Duplicate Detection:</strong> URLs are normalized (stripping tracking params and
          trailing slashes) and enforced unique per user at the PostgreSQL level.
        </p>
        <p>
          <strong>Keyboard Tip:</strong> Press <code>Tab</code> through any card or drawer — all
          interactive controls expose clear focus rings.
        </p>
      </section>

      <form onSubmit={handleSubmit} className="bg-surface border border-outline rounded-md p-5 ink-shadow flex flex-col gap-3">
        <h2 className="font-headline text-headline-md">Send a Note or Bug Report</h2>
        <select
          value={topic}
          onChange={(e) => setTopic(e.target.value as typeof topic)}
          className="rounded-xs border border-outline bg-background/70 px-3 py-2 font-body text-body-sm"
        >
          <option value="idea">Idea / Suggestion</option>
          <option value="bug">Bug Report</option>
          <option value="question">Question</option>
          <option value="other">Other</option>
        </select>
        <textarea
          rows={4}
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Tell us what worked well or what felt clunky..."
          className="rounded-xs border border-outline bg-background/70 px-3 py-2 font-body text-body-sm"
        />
        <button
          type="submit"
          disabled={busy}
          className="btn-tactile self-end inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-primary text-on-primary ink-shadow-sm font-label text-label-md disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Submit Feedback</span>
        </button>
      </form>
    </div>
  );
}
