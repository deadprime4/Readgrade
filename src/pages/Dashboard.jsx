import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Flame, Zap, Target, Trophy, Clock, BookOpen, Sparkles, Bot, Lock, NotebookPen, MonitorPlay, Timer as TimerIcon, Play,
  Pencil, TrendingUp, AlertTriangle, CheckCircle2, ChevronRight, Compass, RefreshCw, GraduationCap,
} from 'lucide-react';
import { get } from '../api.js';
import { useApp } from '../context.jsx';
import { Button, Card, Modal, Notice, Pill, ProgressBar, ProgressRing, SectionTitle, Skeleton, Stat } from '../components/ui.jsx';
import ProfileEditor from '../components/ProfileEditor.jsx';
import { cls, timeAgo } from '../lib/util.js';

const QUICK = [
  { to: '/practice', label: 'Practice', icon: Target, tone: 'bg-primary/12 text-primary' },
  { to: '/tutor', label: 'AI Tutor', icon: Bot, tone: 'bg-primary2/12 text-primary2' },
  { to: '/lockin', label: 'Lock In', icon: Lock, tone: 'bg-warn/15 text-warn' },
  { to: '/notes', label: 'Notes', icon: NotebookPen, tone: 'bg-accent/15 text-accent' },
  { to: '/textbook', label: 'Solutions', icon: BookOpen, tone: 'bg-primary/12 text-primary' },
  { to: '/youtube', label: 'Videos', icon: MonitorPlay, tone: 'bg-danger/12 text-danger' },
  { to: '/gamify', label: 'Gamify', icon: Trophy, tone: 'bg-warn/15 text-warn' },
  { to: '/focus', label: 'Focus', icon: TimerIcon, tone: 'bg-accent/15 text-accent' },
];

const ACTIVITY_ICON = { quiz: Target, note: NotebookPen, focus: TimerIcon, video: MonitorPlay, boss: Trophy, game: Sparkles };

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function Dashboard() {
  const { profile, notify, absorb, config } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [reco, setReco] = useState(null);
  const [recoBusy, setRecoBusy] = useState(false);
  const [recoError, setRecoError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const d = await get('/dashboard');
      absorb(d);
      setData(d);
    } catch (err) {
      setError(err?.message || 'Could not load your dashboard.');
    }
  }, [absorb]);

  useEffect(() => { load(); }, [load]);

  const fetchReco = useCallback(async () => {
    setRecoBusy(true); setRecoError('');
    try {
      const d = await (await import('../api.js')).post('/ai/recommend', {});
      setReco(d.recommendation);
    } catch (err) {
      setRecoError(err?.message || 'Could not build a revision plan right now.');
    } finally {
      setRecoBusy(false);
    }
  }, []);

  if (!data && error) {
    return (
      <Card>
        <Notice tone="error" title="We couldn't load your dashboard" action={<Button size="sm" variant="secondary" icon={RefreshCw} onClick={load}>Retry</Button>}>
          {error}
        </Notice>
      </Card>
    );
  }
  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-2/3" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" />
        </div>
        <Skeleton className="h-44" /><Skeleton className="h-56" />
      </div>
    );
  }

  const { today, quiz, level, streak, weakTopics = [], recent = [], continueLearning, achievements, challenges = [], config: liveConfig } = data;
  const goal = Math.max(1, today.goalMinutes || 45);
  const goalRatio = today.minutes / goal;
  const openrouter = (liveConfig || config || {}).openrouter !== false;
  const youtubeReady = (liveConfig || config || {}).youtube !== false;
  const firstName = (data.user?.name || '').split(' ')[0];

  const continuePath = continueLearning.type === 'note' ? '/notes' : '/practice';
  const continueLabel = continueLearning.type === 'note' ? 'Open note' : continueLearning.type === 'quiz' ? 'Keep practising' : 'Start now';

  return (
    <div className="space-y-5">
      {/* Greeting */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-primary uppercase tracking-wide">{greeting()}</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-1">{firstName ? `Ready to sprint, ${firstName}?` : 'Ready to sprint?'}</h1>
          <p className="text-sm text-muted mt-1">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · {profile?.board} · {profile?.level}{profile?.stream ? ` · ${profile.stream}` : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          <Pill tone="warn" className="text-xs"><Flame size={13} /> {streak?.current ?? 0} day{(streak?.current ?? 0) === 1 ? '' : 's'}</Pill>
          <Pill tone="primary" className="text-xs"><Zap size={13} /> {level?.xp ?? 0} XP</Pill>
        </div>
      </div>

      {!openrouter && (
        <Notice tone="warn" title="OpenRouter API key is not configured">
          AI features (tutor, quizzes, notes, textbook solutions) are waiting for <code className="font-mono text-[12px]">OPENROUTER_API_KEY</code>. Add it in Settings → Environment variables and reload.
        </Notice>
      )}
      {!youtubeReady && (
        <Notice tone="warn" title="YouTube API key is not configured">
          Video learning is waiting for <code className="font-mono text-[12px]">YOUTUBE_API_KEY</code>. Add it in Settings → Environment variables and reload.
        </Notice>
      )}

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Today's study" value={`${today.minutes} min`} sub={`${today.questions} questions answered`} icon={Clock} tone="primary" />
        <Stat label="Accuracy" value={`${Math.round((quiz.accuracy || 0) * 100)}%`} sub={`${quiz.sessions} practice session${quiz.sessions === 1 ? '' : 's'}`} icon={Target} tone="accent" />
        <Stat label="Streak" value={`${streak?.current ?? 0} d`} sub={`Best: ${streak?.best ?? streak?.current ?? 0} days`} icon={Flame} tone="warn" />
        <Stat label="Badges" value={`${achievements?.unlocked ?? 0}/${achievements?.total ?? 0}`} sub={`Level ${level?.level ?? 1} · ${level?.title || 'Learner'}`} icon={Trophy} tone="violet" />
      </div>

      <div className="grid lg:grid-cols-[1.55fr_1fr] gap-4 items-start">
        <div className="space-y-4 min-w-0">
          {/* Continue learning + daily goal */}
          <div className="grid md:grid-cols-[1.25fr_1fr] gap-3">
            <Card className="relative overflow-hidden">
              <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-primary/10 blur-2xl" aria-hidden="true" />
              <p className="text-[11px] font-bold text-primary uppercase tracking-wide flex items-center gap-1.5"><Play size={13} /> Continue learning</p>
              <h2 className="text-lg font-bold mt-2 leading-snug">
                {continueLearning.title || 'A fresh practice set is waiting'}
              </h2>
              <p className="text-sm text-muted mt-1">
                {continueLearning.subject}{continueLearning.chapter ? ` · ${continueLearning.chapter}` : ''}
                {continueLearning.type === 'note' ? ' — pick up your latest note.' : continueLearning.type === 'quiz' ? ` — you last scored ${Math.round((quiz.last?.accuracy || 0) * 100)}%.` : ' — generate your first quiz.'}
              </p>
              <Button className="mt-4" icon={continueLearning.type === 'note' ? NotebookPen : Target} onClick={() => navigate(continuePath)}>
                {continueLabel}
              </Button>
            </Card>

            <Card className="flex items-center gap-4">
              <ProgressRing value={Math.min(1, goalRatio)} size={86} stroke={9} label={`${today.minutes}m`} sub="today" />
              <div className="min-w-0">
                <p className="font-bold text-sm">Daily study goal</p>
                <p className="text-xs text-muted mt-0.5">{Math.min(today.minutes, goal)} of {goal} minutes done</p>
                <p className="text-xs text-muted mt-1.5 flex items-center gap-1"><Zap size={12} className="text-warn" /> {today.xp} XP earned today</p>
                {goalRatio >= 1 ? (
                  <Pill tone="accent" className="mt-2 text-[11px]"><CheckCircle2 size={12} /> Goal complete</Pill>
                ) : (
                  <button type="button" className="text-[11px] font-semibold text-primary mt-2 hover:underline" onClick={() => navigate('/focus')}>
                    Focus now →
                  </button>
                )}
              </div>
            </Card>
          </div>

          {/* Quick actions */}
          <Card>
            <SectionTitle title="Jump back in" sub="Everything for your board and subjects." icon={Sparkles} />
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
              {QUICK.map((q) => (
                <button key={q.to} type="button" onClick={() => navigate(q.to)} className="flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-surface2/60 px-1 py-3 hover:border-primary/40 hover:bg-surface2 transition-colors">
                  <span className={cls('h-9 w-9 rounded-xl flex items-center justify-center', q.tone)}><q.icon size={18} /></span>
                  <span className="text-[11px] font-semibold leading-none">{q.label}</span>
                </button>
              ))}
            </div>
          </Card>

          {/* Weak topics */}
          <Card>
            <SectionTitle
              title="Weak topics"
              sub={weakTopics.length ? 'Focus here to lift your accuracy fast.' : 'Complete a few quizzes and weak topics will show up here.'}
              icon={AlertTriangle}
              action={weakTopics.length ? <Button size="sm" variant="secondary" onClick={() => navigate('/practice')}>Practice</Button> : null}
            />
            {weakTopics.length ? (
              <div className="grid sm:grid-cols-2 gap-2">
                {weakTopics.map((w, i) => (
                  <div key={`${w.subject}-${w.chapter || w.topic}-${i}`} className="rounded-2xl border border-line bg-surface2/50 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold truncate">{w.chapter || w.topic || 'General'}</p>
                      <span className={cls('text-xs font-bold shrink-0', (w.accuracy ?? 0) < 0.5 ? 'text-danger' : 'text-warn')}>{Math.round((w.accuracy || 0) * 100)}%</span>
                    </div>
                    <p className="text-[11px] text-muted mt-0.5 truncate">{w.subject}{w.mistakes ? ` · ${w.mistakes} mistake${w.mistakes > 1 ? 's' : ''}` : ''}</p>
                    <ProgressBar value={w.accuracy || 0} tone={(w.accuracy ?? 0) < 0.5 ? 'danger' : 'warn'} className="mt-2 h-1.5" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-line px-4 py-5 text-center">
                <p className="text-sm text-muted">No weak topics yet. Try a 10-question practice set to get personal recommendations.</p>
              </div>
            )}
          </Card>

          {/* AI revision plan */}
          <Card>
            <SectionTitle
              title="AI revision plan"
              sub="A short plan based on your weak topics and recent sessions."
              icon={Compass}
              action={<Button size="sm" variant="secondary" loading={recoBusy} onClick={fetchReco} disabled={!openrouter}>{reco ? 'Refresh plan' : 'Build my plan'}</Button>}
            />
            {!openrouter && <p className="text-sm text-muted">Needs OpenRouter to be configured.</p>}
            {recoError && <Notice tone="error" className="mb-2">{recoError}</Notice>}
            {reco ? (
              <div className="space-y-3">
                <div className="rounded-2xl bg-primary/8 border border-primary/25 px-3.5 py-3">
                  <p className="font-bold">{reco.headline}</p>
                  {reco.summary && <p className="text-sm text-muted mt-1 leading-relaxed">{reco.summary}</p>}
                </div>
                {reco.priorities?.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wide text-muted">Top priorities</p>
                    {reco.priorities.map((p, i) => (
                      <div key={i} className="flex items-start justify-between gap-3 rounded-xl border border-line px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{p.topic || p.subject}</p>
                          <p className="text-[11px] text-muted">{p.why}</p>
                        </div>
                        <Pill tone="muted" className="shrink-0">{p.minutes} min</Pill>
                      </div>
                    ))}
                  </div>
                )}
                {reco.tasks?.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wide text-muted">Today's steps</p>
                    {reco.tasks.map((t, i) => (
                      <div key={i} className="flex items-start gap-2.5 rounded-xl bg-surface2/60 px-3 py-2">
                        <span className="mt-0.5 h-5 w-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{t.title} <span className="text-muted font-normal">· {t.minutes} min</span></p>
                          <p className="text-[11px] text-muted mt-0.5">{t.detail}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {reco.suggestedQuiz?.subject && (
                  <Button size="sm" icon={Target} onClick={() => navigate('/practice')}>
                    Practise {reco.suggestedQuiz.subject}{reco.suggestedQuiz.chapter ? ` · ${reco.suggestedQuiz.chapter}` : ''}
                  </Button>
                )}
                <p className="text-[11px] text-muted">AI-generated suggestion — adjust it to your own study plan.</p>
              </div>
            ) : !recoError && openrouter ? (
              <p className="text-sm text-muted">Get a focused plan with priorities, time estimates and a suggested quiz.</p>
            ) : null}
          </Card>
        </div>

        {/* Side column */}
        <div className="space-y-4 min-w-0">
          {/* Study setup */}
          <Card>
            <SectionTitle title="Your study setup" icon={GraduationCap} action={<Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditOpen(true)}>Edit</Button>} />
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted">Board</dt><dd className="font-semibold text-right">{profile?.board}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Level</dt><dd className="font-semibold text-right">{profile?.level}</dd></div>
              {profile?.stream && <div className="flex justify-between gap-3"><dt className="text-muted">Stream</dt><dd className="font-semibold text-right">{profile.stream}</dd></div>}
              <div className="flex justify-between gap-3"><dt className="text-muted">Daily goal</dt><dd className="font-semibold text-right">{profile?.dailyGoalMinutes} min</dd></div>
            </dl>
            <div className="mt-3">
              <p className="label mb-1.5">Subjects</p>
              <div className="flex flex-wrap gap-1.5">
                {(profile?.subjects || []).map((s) => <Pill key={s} tone="primary" className="text-[11px]">{s}</Pill>)}
              </div>
            </div>
          </Card>

          {/* Daily challenges */}
          <Card>
            <SectionTitle title="Daily challenges" icon={Flame} action={<Button size="sm" variant="ghost" onClick={() => navigate('/gamify')}>All<ChevronRight size={14} /></Button>} />
            {challenges.length ? (
              <div className="space-y-2">
                {challenges.slice(0, 4).map((c) => {
                  const target = c.target || c.goal || 1;
                  const prog = Math.min(1, (c.progress || 0) / target);
                  return (
                    <div key={c.id || c.key} className="rounded-2xl border border-line px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold truncate">{c.title || c.label || c.key}</p>
                        <span className="text-[11px] font-bold text-warn shrink-0">+{c.xp} XP</span>
                      </div>
                      <ProgressBar value={prog} tone={c.completed ? 'accent' : 'primary'} className="mt-2 h-1.5" />
                      <p className="text-[11px] text-muted mt-1.5">{Math.min(c.progress || 0, target)} / {target}{c.claimed ? ' · reward claimed' : c.completed ? ' · reward ready!' : ''}</p>
                    </div>
                  );
                })}
              </div>
            ) : <p className="text-sm text-muted">New challenges arrive every day.</p>}
          </Card>

          {/* Recent activity */}
          <Card>
            <SectionTitle title="Recent activity" icon={TrendingUp} />
            {recent.length ? (
              <ul className="space-y-1.5">
                {recent.slice(0, 8).map((a, i) => {
                  const Icon = ACTIVITY_ICON[a.type] || Sparkles;
                  return (
                    <li key={`${a.type}-${a.id || i}`} className="flex items-start gap-2.5 rounded-xl px-2 py-2 hover:bg-surface2/60">
                      <span className="mt-0.5 h-7 w-7 rounded-lg bg-surface2 text-muted flex items-center justify-center shrink-0"><Icon size={14} /></span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold truncate">{a.title}</p>
                        <p className="text-[11px] text-muted truncate">{a.detail}{a.at ? ` · ${timeAgo(a.at)}` : ''}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted">Your quizzes, notes and focus sessions will appear here.</p>
            )}
          </Card>
        </div>
      </div>

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit study setup">
        <ProfileEditor
          initial={profile}
          compact
          onSaved={() => { setEditOpen(false); load(); }}
        />
      </Modal>
    </div>
  );
}
