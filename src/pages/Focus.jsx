import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Timer as TimerIcon, Play, Pause, Square, Coffee, Brain, RotateCcw, Target, Clock, CalendarDays, CheckCircle2, Info } from 'lucide-react';
import { get, post } from '../api.js';
import { useApp } from '../context.jsx';
import { Button, Card, Chip, EmptyState, Field, Input, Notice, ProgressRing, SectionTitle, Select, Skeleton, Stat } from '../components/ui.jsx';
import { clock, fmtDuration, formatDate, pct, cls } from '../lib/util.js';

const MODES = [
  { id: 'focus', label: 'Focus', minutes: 25, icon: Brain, tone: 'text-primary' },
  { id: 'short', label: 'Short break', minutes: 5, icon: Coffee, tone: 'text-accent' },
  { id: 'long', label: 'Long break', minutes: 15, icon: Coffee, tone: 'text-accent' },
  { id: 'custom', label: 'Custom', minutes: 40, icon: TimerIcon, tone: 'text-primary' },
];

export default function Focus() {
  const { profile, notify, refresh, saveProfile } = useApp();
  const subjects = profile?.subjects?.length ? profile.subjects : ['General'];
  const [data, setData] = useState(null);
  const [mode, setMode] = useState('focus');
  const [customMinutes, setCustomMinutes] = useState(40);
  const [subject, setSubject] = useState(subjects[0]);
  const [goal, setGoal] = useState(profile?.dailyGoalMinutes || 60);
  const [savingGoal, setSavingGoal] = useState(false);

  // session runtime
  const [plannedSeconds, setPlannedSeconds] = useState(25 * 60);
  const [remaining, setRemaining] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [startedAt, setStartedAt] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [immersive, setImmersive] = useState(false);
  const [ended, setEnded] = useState(null); // { completed, seconds }
  const endRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const d = await get('/focus');
      setData(d);
      setGoal(d.stats?.goalMinutes || 60);
    } catch (err) {
      notify(err?.message || 'Could not load focus statistics.', 'error');
    }
  }, [notify]);

  useEffect(() => { load(); }, [load]);

  const modeInfo = MODES.find((m) => m.id === mode) || MODES[0];
  const targetMinutes = mode === 'custom' ? Math.max(1, Math.min(180, Number(customMinutes) || 25)) : modeInfo.minutes;

  // reset the countdown whenever the chosen configuration changes while idle
  useEffect(() => {
    if (!running && !ended) {
      const secs = targetMinutes * 60;
      setPlannedSeconds(secs);
      setRemaining(secs);
    }
  }, [mode, customMinutes, targetMinutes, running, ended]);

  // ticking
  useEffect(() => {
    if (!running || !endRef.current) return undefined;
    const id = setInterval(() => {
      const left = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) {
        clearInterval(id);
        finish(true);
      }
    }, 500);
    return () => clearInterval(id);
  }, [running]);

  const finish = useCallback(async (completed) => {
    if (!running && !endRef.current) return;
    const total = plannedSeconds || targetMinutes * 60;
    const left = completed ? 0 : Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
    const actual = completed ? total : Math.max(1, total - left);
    const wasMode = mode;
    endRef.current = null;
    setRunning(false);
    setRemaining(0);
    setElapsed(actual);
    setImmersive(false);
    try {
      const res = await post('/focus/sessions', {
        mode: wasMode === 'focus' || wasMode === 'custom' ? 'focus' : wasMode,
        subject: wasMode === 'focus' || wasMode === 'custom' ? subject : '',
        plannedMinutes: Math.round(total / 60),
        actualSeconds: actual,
        completed: !!completed,
      });
      setEnded({ completed: !!completed, seconds: actual, xp: res.xp });
      notify(completed ? `Session complete — +${res.xp || 0} XP` : 'Session ended and saved.', completed ? 'success' : 'info');
      refresh();
      load();
    } catch (err) {
      setEnded({ completed: !!completed, seconds: actual, error: err?.message || 'Could not save this session.' });
      notify(err?.message || 'Session finished but could not be saved.', 'error');
    }
  }, [running, plannedSeconds, targetMinutes, mode, subject, refresh, load, notify]);

  const startSession = () => {
    const secs = targetMinutes * 60;
    setEnded(null);
    setPlannedSeconds(secs);
    setRemaining(secs);
    setElapsed(0);
    setStartedAt(new Date().toISOString());
    endRef.current = Date.now() + secs * 1000;
    setRunning(true);
    setImmersive(true);
  };

  const pause = () => {
    if (!running) return;
    const left = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
    endRef.current = null;
    setRemaining(left);
    setRunning(false);
  };

  const resume = () => {
    if (running || remaining <= 0) return;
    endRef.current = Date.now() + remaining * 1000;
    setRunning(true);
  };

  const abandon = () => { finish(false); };

  const saveGoal = async () => {
    setSavingGoal(true);
    try {
      await saveProfile({ dailyGoalMinutes: Math.max(5, Math.min(720, Number(goal) || 60)) });
      await load();
      notify('Daily focus goal saved.', 'success');
    } catch (err) {
      notify(err?.message || 'Could not save your goal.', 'error');
    } finally {
      setSavingGoal(false);
    }
  };

  const stats = data?.stats;
  const total = plannedSeconds || targetMinutes * 60;
  const progress = total > 0 ? 1 - remaining / total : 0;
  const todayGoalPct = stats ? Math.min(1, stats.todayMinutes / Math.max(1, stats.goalMinutes || goal)) : 0;
  const modeLabel = (id) => ({ focus: 'Focus', short: 'Short break', long: 'Long break', custom: 'Focus' }[id] || id);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2"><TimerIcon size={22} className="text-primary" /> Focus Mode</h1>
        <p className="text-sm text-muted mt-1">Distraction-free Pomodoro sessions, custom timers, breaks, daily goals and focus statistics.</p>
      </div>

      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="Today" value={`${stats.todayMinutes} min`} icon={Clock} tone="primary" hint={`Goal ${stats.goalMinutes} min`} />
          <Stat label="This week" value={`${stats.weekMinutes} min`} icon={CalendarDays} tone="accent" />
          <Stat label="Total sessions" value={stats.sessions} icon={CheckCircle2} hint={`Avg ${stats.avgMinutes} min`} />
          <Stat label="Best session" value={`${stats.bestMinutes} min`} icon={Target} tone="amber" />
        </div>
      )}

      <div className="grid lg:grid-cols-[1fr_340px] gap-4 items-start">
        <Card className="space-y-5">
          {!running && !ended && (
            <>
              <SectionTitle title="Set up your session" icon={TimerIcon} />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {MODES.map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMode(m.id)}
                      className={cls(
                        'rounded-2xl border px-3 py-3 text-left transition active:scale-[0.98]',
                        mode === m.id ? 'border-primary bg-primary/10 shadow-sm' : 'border-line hover:border-primary/40',
                      )}
                    >
                      <Icon size={16} className={m.tone} />
                      <p className="font-bold text-sm mt-1.5">{m.label}</p>
                      <p className="text-[11px] text-muted">{m.id === 'custom' ? 'You choose' : `${m.minutes} min`}</p>
                    </button>
                  );
                })}
              </div>
              {mode === 'custom' && (
                <Field label="Custom length (minutes)" hint="Between 1 and 180 minutes.">
                  <Input type="number" min={1} max={180} value={customMinutes} onChange={(e) => setCustomMinutes(e.target.value)} className="w-32" />
                </Field>
              )}
              {(mode === 'focus' || mode === 'custom') && (
                <Field label="Subject">
                  <Select value={subject} onChange={(e) => setSubject(e.target.value)} options={subjects} />
                </Field>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button size="lg" icon={Play} onClick={startSession}>
                  {mode === 'short' || mode === 'long' ? `Start ${targetMinutes}-minute break` : `Start ${targetMinutes}-minute focus session`}
                </Button>
                <span className="text-xs text-muted">The session opens a distraction-free screen.</span>
              </div>
            </>
          )}

          {ended && (
            <div className="text-center py-6 space-y-3">
              <div className="mx-auto h-14 w-14 rounded-2xl bg-accent/15 text-accent flex items-center justify-center"><CheckCircle2 size={28} /></div>
              <h2 className="text-lg font-extrabold">{ended.completed ? 'Session complete!' : 'Session saved'}</h2>
              <p className="text-sm text-muted">
                You focused for <span className="font-bold text-ink">{fmtDuration(ended.seconds)}</span>
                {ended.xp ? <> · <span className="font-bold text-ink">+{ended.xp} XP</span></> : null}
              </p>
              {ended.error && <Notice tone="error">{ended.error}</Notice>}
              {!ended.completed && <p className="text-xs text-muted">Ended early — progress was still recorded for your statistics.</p>}
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <Button icon={Play} onClick={() => { setEnded(null); setMode('focus'); }}>Plan another session</Button>
                {(mode === 'focus' || mode === 'custom') && <Button variant="secondary" icon={Coffee} onClick={() => { setEnded(null); setMode('short'); }}>Take a 5-min break</Button>}
              </div>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="space-y-3">
            <SectionTitle title="Daily focus goal" icon={Target} />
            <div className="flex items-center gap-4">
              <ProgressRing value={todayGoalPct} size={84} label={pct(todayGoalPct)} sub="today" />
              <div className="text-sm">
                <p className="font-bold">{stats?.todayMinutes ?? 0} / {stats?.goalMinutes ?? goal} min</p>
                <p className="text-xs text-muted mt-1">{todayGoalPct >= 1 ? 'Daily goal reached — great work!' : 'Keep going to hit your goal.'}</p>
              </div>
            </div>
            <Field label="Goal (minutes per day)">
              <Input type="number" min={5} max={720} value={goal} onChange={(e) => setGoal(e.target.value)} />
            </Field>
            <Button variant="secondary" onClick={saveGoal} loading={savingGoal} disabled={Number(goal) === (stats?.goalMinutes || 0)}>Save goal</Button>
          </Card>

          <Card className="space-y-2">
            <SectionTitle title="Session history" icon={CalendarDays} />
            {!data && <Skeleton lines={3} />}
            {data && (data.sessions || []).length === 0 && (
              <EmptyState icon={TimerIcon} title="No focus sessions yet" text="Your completed and ended sessions will be listed here." />
            )}
            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {(data?.sessions || []).map((s) => (
                <div key={s.id} className="rounded-xl border border-line px-3 py-2 text-sm flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{modeLabel(s.mode)}{s.subject ? ` · ${s.subject}` : ''}</p>
                    <p className="text-[11px] text-muted">{formatDate(s.started_at, { dateStyle: 'medium', timeStyle: 'short' })}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold tabular-nums">{fmtDuration(s.actual_seconds)}</p>
                    <p className="text-[11px] text-muted">{s.completed ? 'Completed' : 'Ended early'}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {running && (
        <div className="fixed inset-0 z-[80] bg-bg/95 backdrop-blur-md flex flex-col items-center justify-center px-6 text-center animate-fade">
          <p className={cls('text-xs font-bold uppercase tracking-[0.2em]', modeInfo.tone)}>
            {mode === 'short' || mode === 'long' ? 'Break time' : `Focus · ${subject}`}
          </p>
          <div className="relative mt-7 mb-6">
            <ProgressRing value={progress} size={220} thickness={10} label={clock(remaining)} sub={pausedOrRunning(running)} />
          </div>
          <p className="text-sm text-muted max-w-xs">
            {running ? 'Stay with it. Put your phone away and work on one thing.' : 'Paused — take a breath, then resume when ready.'}
          </p>
          <div className="flex items-center gap-3 mt-8">
            {running ? (
              <Button size="lg" variant="secondary" icon={Pause} onClick={pause}>Pause</Button>
            ) : (
              <Button size="lg" icon={Play} onClick={resume}>Resume</Button>
            )}
            <Button size="lg" variant="danger" icon={Square} onClick={() => { if (window.confirm('End this session early? Your focused time will still be saved.')) abandon(); }}>
              End session
            </Button>
          </div>
          {!running && <p className="text-xs text-muted mt-6">Tip: keep this tab open — the timer runs in your browser.</p>}
        </div>
      )}

      <Notice tone="info" icon={Info}>
        Focus sessions run entirely in your browser. Keep this tab open while studying; each finished or ended session is saved to your history and counts toward your daily goal and XP.
      </Notice>
    </div>
  );
}

function pausedOrRunning(running) {
  return running ? 'remaining' : 'paused';
}
