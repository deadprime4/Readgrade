import { useCallback, useEffect, useMemo, useState } from 'react';
import { Settings as SettingsIcon, Sun, Moon, Monitor, Bot, Bell, Database, Trash2, LogOut, User, ShieldCheck, RefreshCw, Search, CheckCircle2, AlertTriangle, ChevronDown } from 'lucide-react';
import { get, del, post } from '../api.js';
import { useApp } from '../context.jsx';
import ProfileEditor from '../components/ProfileEditor.jsx';
import { Button, Card, Chip, Field, Input, Notice, SectionTitle, Select, Skeleton } from '../components/ui.jsx';
import { cls } from '../lib/util.js';

const THEMES = [
  { id: 'light', label: 'Light', icon: Sun, hint: 'Bright and clean' },
  { id: 'dark', label: 'Dark', icon: Moon, hint: 'Easy on the eyes' },
  { id: 'system', label: 'System', icon: Monitor, hint: 'Match your device' },
];

const CLEAR_SCOPES = [
  { id: 'chats', label: 'AI conversations', desc: 'Deletes chat messages from Tutor, Voice, Lock In and Animated follow-ups. Uploads, notes, scores and progress stay.' },
  { id: 'uploads', label: 'Uploads & extracted text', desc: 'Deletes uploaded files and OCR text. Notes, chats, quiz history and XP stay.' },
  { id: 'notes', label: 'Notes', desc: 'Deletes all saved notes. Everything else stays.' },
  { id: 'quizzes', label: 'Quiz history & weak topics', desc: 'Deletes quiz sessions, boss battles and weak-topic records. XP, achievements and streaks stay.' },
  { id: 'videos', label: 'YouTube saves & history', desc: 'Deletes saved videos/playlists and your video search history.' },
];

export default function Settings() {
  const { user, profile, config, theme, setTheme, saveProfile, logout, notify, refresh } = useApp();
  const [name, setName] = useState(profile?.name || '');
  const [notifications, setNotifications] = useState(profile?.notifications !== false);
  const [goal, setGoal] = useState(profile?.dailyGoalMinutes || 60);
  const [savingBasics, setSavingBasics] = useState(false);

  const [models, setModels] = useState(null);
  const [modelsError, setModelsError] = useState('');
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelQuery, setModelQuery] = useState('');
  const [aiModel, setAiModel] = useState(profile?.aiModel || '');
  const [aiVisionModel, setAiVisionModel] = useState(profile?.aiVisionModel || '');
  const [savingAi, setSavingAi] = useState(false);

  const [busyScope, setBusyScope] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletePw, setDeletePw] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(profile?.name || '');
    setNotifications(profile?.notifications !== false);
    setGoal(profile?.dailyGoalMinutes || 60);
    setAiModel(profile?.aiModel || '');
    setAiVisionModel(profile?.aiVisionModel || '');
  }, [profile]);

  const loadModels = useCallback(async () => {
    setModelsLoading(true); setModelsError('');
    try {
      const d = await get('/ai/models');
      setModels(d.models || []);
    } catch (err) {
      setModelsError(err?.message || 'Could not load the OpenRouter model list.');
      setModels([]);
    } finally {
      setModelsLoading(false);
    }
  }, []);

  useEffect(() => { loadModels(); }, [loadModels]);

  const visionModels = useMemo(() => (models || []).filter((m) => (m.inputModalities || []).includes('image')), [models]);
  const filtered = useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    const list = models || [];
    return (q ? list.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(q)) : list).slice(0, 120);
  }, [models, modelQuery]);

  const saveBasics = async (e) => {
    e.preventDefault();
    setSavingBasics(true);
    try {
      await saveProfile({
        name: name.trim(),
        notifications,
        dailyGoalMinutes: Math.max(5, Math.min(720, Number(goal) || 60)),
      });
      notify('Profile settings saved.', 'success');
    } catch (err) {
      notify(err?.message || 'Could not save settings.', 'error');
    } finally {
      setSavingBasics(false);
    }
  };

  const saveAi = async () => {
    setSavingAi(true);
    try {
      await saveProfile({ aiModel: aiModel.trim(), aiVisionModel: aiVisionModel.trim() });
      notify('AI model preferences saved.', 'success');
    } catch (err) {
      notify(err?.message || 'Could not save model preferences.', 'error');
    } finally {
      setSavingAi(false);
    }
  };

  const clearScope = async (scope) => {
    const def = CLEAR_SCOPES.find((s) => s.id === scope);
    if (!window.confirm(`Delete ${def?.label.toLowerCase()}? This cannot be undone.`)) return;
    setBusyScope(scope);
    try {
      await post('/data/clear', { scope });
      notify(`${def?.label} cleared.`, 'success');
      refresh();
    } catch (err) {
      notify(err?.message || 'Could not clear this data.', 'error');
    } finally {
      setBusyScope('');
    }
  };

  const deleteAccount = async () => {
    if (!deletePw) { notify('Enter your password to confirm account deletion.', 'warn'); return; }
    setDeleting(true);
    try {
      await del('/account', { password: deletePw });
      notify('Your account and all study data were deleted.', 'info');
      await logout();
    } catch (err) {
      notify(err?.message || 'Could not delete the account.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const defaultModel = config?.model || config?.defaultModel || '';
  const openrouterReady = config?.openrouter !== false;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2"><SettingsIcon size={22} className="text-primary" /> Settings</h1>
        <p className="text-sm text-muted mt-1">Manage your study profile, appearance, AI models, notifications and data.</p>
      </div>

      {/* Appearance */}
      <Card className="space-y-3">
        <SectionTitle title="Appearance" sub="Saved to your profile and restored on every device." icon={Sun} />
        <div className="grid grid-cols-3 gap-2 max-w-md">
          {THEMES.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={cls(
                  'rounded-2xl border px-3 py-3 text-left transition active:scale-[0.98]',
                  theme === t.id ? 'border-primary bg-primary/10 shadow-sm' : 'border-line hover:border-primary/40',
                )}
              >
                <Icon size={16} className="text-primary" />
                <p className="font-bold text-sm mt-1.5">{t.label}</p>
                <p className="text-[11px] text-muted">{t.hint}</p>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted">Current theme: <span className="font-semibold text-ink">{THEMES.find((t) => t.id === theme)?.label || 'Light'}</span></p>
      </Card>

      {/* Study setup */}
      <ProfileEditor title="Study setup" subtitle="Board, class, stream and subjects used across Practice, Tutor, Textbook Solutions and recommendations." />

      {/* Profile & notifications */}
      <Card>
        <form onSubmit={saveBasics} className="space-y-4">
          <SectionTitle title="Profile & notifications" icon={User} />
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Display name">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Your name" />
            </Field>
            <Field label="Email">
              <Input value={user?.email || ''} disabled readOnly />
            </Field>
            <Field label="Daily focus goal (minutes)" hint="Used in Focus Mode and on your dashboard.">
              <Input type="number" min={5} max={720} value={goal} onChange={(e) => setGoal(e.target.value)} />
            </Field>
          </div>
          <label className="flex items-start gap-3 rounded-2xl border border-line px-3 py-3 cursor-pointer">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--primary)]" checked={notifications} onChange={(e) => setNotifications(e.target.checked)} />
            <span>
              <span className="flex items-center gap-1.5 text-sm font-semibold"><Bell size={14} /> In-app notifications</span>
              <span className="block text-xs text-muted mt-0.5">Show reminders for streaks, daily challenges and session completions inside StudySprint. No emails are sent.</span>
            </span>
          </label>
          <Button type="submit" loading={savingBasics}>Save profile</Button>
        </form>
      </Card>

      {/* AI models */}
      <Card className="space-y-4">
        <SectionTitle
          title="AI models (OpenRouter)"
          sub="Choose which OpenRouter model powers tutoring, quizzes, notes and explanations. Image understanding needs an image-capable model."
          icon={Bot}
          action={<Button size="sm" variant="secondary" icon={RefreshCw} loading={modelsLoading} onClick={loadModels}>Refresh list</Button>}
        />
        {!openrouterReady && (
          <Notice tone="warn" title="OPENROUTER_API_KEY is not configured">
            Add <code className="font-mono text-[12px]">OPENROUTER_API_KEY</code> in Settings → Environment variables (AppJet hosting) and restart. Until then AI features are disabled rather than faked. The model list below is public and can still be browsed.
          </Notice>
        )}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Default text model" hint={`Leave empty for the server default${defaultModel ? ` (${defaultModel})` : ''}.`}>
            <Input value={aiModel} onChange={(e) => setAiModel(e.target.value)} placeholder={defaultModel || 'Server default model'} list="or-model-list" />
          </Field>
          <Field label="Image-capable model (OCR & image questions)" hint="Used when you upload images. Leave empty to use the server's vision default.">
            <Input value={aiVisionModel} onChange={(e) => setAiVisionModel(e.target.value)} placeholder="e.g. an image-capable model id" list="or-vision-list" />
          </Field>
        </div>
        <datalist id="or-model-list">{filtered.slice(0, 60).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>
        <datalist id="or-vision-list">{visionModels.slice(0, 60).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => { setAiModel(''); setAiVisionModel(''); notify('Fields cleared — press Save model preferences to use server defaults.', 'info'); }}>Use server defaults</Button>
          <Button size="sm" loading={savingAi} onClick={saveAi} disabled={aiModel === (profile?.aiModel || '') && aiVisionModel === (profile?.aiVisionModel || '')}>Save model preferences</Button>
        </div>
        {modelsError && <Notice tone="error" title="Could not load models">{modelsError} You can still type a model id manually.</Notice>}
        {modelsLoading && !models && <Skeleton lines={3} />}
        {models && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <Input value={modelQuery} onChange={(e) => setModelQuery(e.target.value)} placeholder={`Search ${models.length} OpenRouter models…`} className="pl-9" />
              </div>
              <Chip active={false} onClick={() => setAiModel('')}>Clear</Chip>
            </div>
            <div className="max-h-[300px] overflow-y-auto rounded-2xl border border-line divide-y divide-line">
              {filtered.length === 0 && <p className="p-4 text-sm text-muted text-center">No models match your search.</p>}
              {filtered.map((m) => {
                const active = m.id === aiModel;
                const vision = (m.inputModalities || []).includes('image');
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAiModel(active ? '' : m.id)}
                    className={cls('w-full text-left px-3 py-2.5 flex items-center gap-3 transition hover:bg-surface2', active && 'bg-primary/10')}
                  >
                    <span className={cls('h-4 w-4 rounded-full border-2 shrink-0 flex items-center justify-center', active ? 'border-primary bg-primary' : 'border-line')}>
                      {active && <CheckCircle2 size={11} className="text-white" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold truncate">{m.name}</span>
                      <span className="block text-[11px] text-muted truncate font-mono">{m.id}</span>
                    </span>
                    {vision && <span className="text-[10px] font-bold rounded-full bg-accent/15 text-accent px-2 py-0.5 shrink-0">images</span>}
                    {m.id === defaultModel && <span className="text-[10px] font-bold rounded-full bg-primary/15 text-primary px-2 py-0.5 shrink-0">default</span>}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted">Model availability, context limits and pricing are set by OpenRouter. If your chosen model is unavailable or your credits run out, StudySprint shows the provider error instead of substituting another model.</p>
          </>
        )}
      </Card>

      {/* Data management */}
      <Card className="space-y-3">
        <SectionTitle title="Data management" icon={Database} sub="Clearing one category never deletes the others." />
        <div className="space-y-2">
          {CLEAR_SCOPES.map((s) => (
            <div key={s.id} className="rounded-2xl border border-line px-3 py-3 flex items-start justify-between gap-3 flex-col sm:flex-row sm:items-center">
              <div className="min-w-0">
                <p className="text-sm font-bold">{s.label}</p>
                <p className="text-xs text-muted mt-0.5">{s.desc}</p>
              </div>
              <Button size="sm" variant="secondary" icon={Trash2} loading={busyScope === s.id} onClick={() => clearScope(s.id)} className="shrink-0">Clear</Button>
            </div>
          ))}
        </div>
      </Card>

      {/* Account */}
      <Card className="space-y-3">
        <SectionTitle title="Account" icon={ShieldCheck} />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" icon={LogOut} onClick={logout}>Sign out</Button>
        </div>
        <div className="rounded-2xl border border-danger/40 bg-danger/5 px-3 py-3 space-y-2">
          <p className="text-sm font-bold text-danger flex items-center gap-1.5"><AlertTriangle size={15} /> Delete account</p>
          <p className="text-xs text-muted">Permanently deletes your profile, notes, uploads, quiz history, chats, XP, achievements and focus sessions. This cannot be undone.</p>
          {!confirmDelete ? (
            <Button size="sm" variant="danger" icon={Trash2} onClick={() => setConfirmDelete(true)}>Delete my account…</Button>
          ) : (
            <div className="space-y-2">
              <Field label="Confirm with your password">
                <Input type="password" value={deletePw} onChange={(e) => setDeletePw(e.target.value)} placeholder="Account password" autoComplete="current-password" />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="danger" icon={Trash2} loading={deleting} onClick={deleteAccount}>Permanently delete account</Button>
                <Button size="sm" variant="ghost" onClick={() => { setConfirmDelete(false); setDeletePw(''); }}>Cancel</Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Notice tone="info" icon={ShieldCheck}>
        API keys are stored only on the server as environment variables and are never sent to your browser. Uploaded files are stored privately for your account only.
      </Notice>
    </div>
  );
}
