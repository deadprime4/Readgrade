import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Trophy, Zap, Flame, Star, Target, ChevronRight, CheckCircle2, Lock, Swords, Brain, Timer, Play, RotateCcw, Clock, Award, Sparkles, ArrowLeft, Info, Gift,
} from 'lucide-react';
import { get, post } from '../api.js';
import { useApp } from '../context.jsx';
import QuizRunner, { DIFFICULTIES } from '../components/QuizRunner.jsx';
import { Button, Card, Chip, EmptyState, Field, Input, Notice, ProgressBar, SectionTitle, Select, Skeleton, Stat, Modal } from '../components/ui.jsx';
import { DIFFICULTY_LABELS, cls, formatDate, pct, timeAgo } from '../lib/util.js';

const TABS = [
  { id: 'overview', label: 'Rewards', icon: Trophy },
  { id: 'boss', label: 'Boss Battle', icon: Swords },
  { id: 'gym', label: 'Brain Gym', icon: Brain },
];

const GAME_INFO = [
  { id: 'memory', label: 'Memory', icon: Brain, desc: 'Remember a short symbol sequence and pick the symbol that appeared.', rule: '5 rounds · 3s memorise time' },
  { id: 'focus', label: 'Focus', icon: Target, desc: 'Stroop test — choose the INK colour of each word, not the word itself.', rule: '8 rounds' },
  { id: 'logic', label: 'Logic', icon: Sparkles, desc: 'Find the rule in a number series and pick the next number.', rule: '6 rounds' },
  { id: 'speed', label: 'Processing speed', icon: Timer, desc: 'Solve as many quick arithmetic questions as you can before the clock runs out.', rule: '45 seconds' },
  { id: 'pattern', label: 'Pattern recognition', icon: Star, desc: 'Spot the repeating symbol pattern and choose what comes next.', rule: '6 rounds' },
];

/* ------------------------------ mini-game engine ------------------------------ */
const rnd = (n) => Math.floor(Math.random() * n);
const pick = (arr) => arr[rnd(arr.length)];
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const uniqOptions = (correct, pool, n = 4) => {
  const set = new Set([String(correct)]);
  for (const p of shuffle(pool)) { if (set.size >= n) break; set.add(String(p)); }
  return shuffle([...set]);
};

const COLORS = [
  { name: 'Red', hex: '#ef4444' }, { name: 'Blue', hex: '#3b82f6' }, { name: 'Green', hex: '#22c55e' },
  { name: 'Yellow', hex: '#eab308' }, { name: 'Purple', hex: '#a855f7' }, { name: 'Orange', hex: '#f97316' },
];
const SHAPES = ['🔺', '🔵', '🟩', '⭐', '◆', '⬟', '🟣', '🔶'];

function buildMemory() {
  return Array.from({ length: 5 }, () => {
    const seq = shuffle(SHAPES).slice(0, 5);
    return { prompt: 'Memorise this sequence', seq, options: shuffle(seq), answer: pick(seq) };
  });
}
function buildFocus() {
  return Array.from({ length: 8 }, () => {
    const word = pick(COLORS);
    let ink = pick(COLORS);
    while (ink.name === word.name) ink = pick(COLORS);
    return { word: word.name, ink: ink.hex, answer: ink.name, options: shuffle(COLORS.map((c) => c.name)).slice(0, 4).includes(ink.name) ? null : null, palette: COLORS };
  }).map((r) => ({ ...r, options: uniqOptions(r.answer, COLORS.map((c) => c.name), 4), palette: COLORS, prompt: 'Choose the INK colour of this word' }));
}
function buildLogic() {
  const rounds = [];
  for (let i = 0; i < 6; i++) {
    const kind = i % 3;
    let seq = [], next = 0, distract = [];
    if (kind === 0) {
      const a = 2 + rnd(9), d = 2 + rnd(9);
      for (let k = 0; k < 4; k++) seq.push(a + d * k);
      next = a + d * 4; distract = [next + d, next - 1, next + d + 1, next - d, a + d * 5 + 1];
    } else if (kind === 1) {
      const a = 2 + rnd(4), r = 2 + rnd(2);
      for (let k = 0; k < 4; k++) seq.push(a * r ** k);
      next = a * r ** 4; distract = [next - r, next + r, next / 2, next * 2, next + a];
    } else {
      const a = 3 + rnd(10), d = 2 + rnd(6);
      seq = [a, a + d, a + d + (d + 2), a + d + (d + 2) + (d + 4)];
      next = seq[3] + (d + 6); distract = [next - 1, next + 2, next - d, next + d, seq[3] + d];
    }
    rounds.push({ prompt: 'What comes next?', seq, answer: String(next), options: uniqOptions(next, distract, 4) });
  }
  return rounds;
}
function buildSpeed() {
  const pool = [];
  for (let i = 0; i < 40; i++) {
    const op = rnd(3);
    let a, b, ans, text;
    if (op === 0) { a = 11 + rnd(60); b = 11 + rnd(60); ans = a + b; text = `${a} + ${b}`; }
    else if (op === 1) { a = 30 + rnd(60); b = 5 + rnd(a - 4); ans = a - b; text = `${a} − ${b}`; }
    else { a = 3 + rnd(11); b = 3 + rnd(11); ans = a * b; text = `${a} × ${b}`; }
    const distract = [ans + 1, ans - 1, ans + 10, ans - 10, ans + 2, Math.max(1, ans - 2)];
    pool.push({ prompt: text, answer: String(ans), options: uniqOptions(ans, distract, 4) });
  }
  return pool;
}
function buildPattern() {
  return Array.from({ length: 6 }, () => {
    const a = pick(SHAPES); let b = pick(SHAPES); while (b === a) b = pick(SHAPES);
    const c = pick(SHAPES);
    const kind = rnd(3);
    let seq, answer;
    if (kind === 0) { seq = [a, b, a, b, a]; answer = b; }
    else if (kind === 1) { seq = [a, b, c, a, b]; answer = c; }
    else { seq = [a, a, b, a, a]; answer = b; }
    return { prompt: 'Which symbol comes next?', seq, answer, options: uniqOptions(answer, [...SHAPES, ...SHAPES], 4) };
  });
}

function GameRunner({ game, onDone, onExit }) {
  const info = GAME_INFO.find((g) => g.id === game);
  const [rounds] = useState(() => {
    if (game === 'memory') return buildMemory();
    if (game === 'focus') return buildFocus();
    if (game === 'logic') return buildLogic();
    if (game === 'pattern') return buildPattern();
    return buildSpeed();
  });
  const [index, setIndex] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [answered, setAnswered] = useState(null); // {value, ok}
  const [phase, setPhase] = useState(game === 'memory' ? 'show' : 'play');
  const [memLeft, setMemLeft] = useState(3);
  const [timeLeft, setTimeLeft] = useState(45);
  const startedAt = useRef(Date.now());
  const submitted = useRef(false);
  const scoreRef = useRef(0);
  const totalAsked = useRef(0);

  const submit = useCallback(async (correctCount, asked, durationOverride) => {
    if (submitted.current) return;
    submitted.current = true;
    const duration = durationOverride ?? Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
    const total = Math.max(1, asked);
    try {
      const res = await post('/exercises', {
        game,
        score: Math.round((correctCount / total) * 100),
        accuracy: Number((correctCount / total).toFixed(3)),
        durationSeconds: duration,
        duration_s: duration,
        meta: { correct: correctCount, asked: total, rounds: rounds.length },
      });
      onDone({ correct: correctCount, asked: total, duration, result: res });
    } catch (err) {
      onDone({ correct: correctCount, asked: total, duration, error: err?.message || 'Could not save your score.' });
    }
  }, [game, rounds.length, onDone]);

  // memory "show" phase countdown
  useEffect(() => {
    if (phase !== 'show') return undefined;
    setMemLeft(3);
    const id = setInterval(() => setMemLeft((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => clearInterval(id);
  }, [phase, index]);
  useEffect(() => { if (phase === 'show' && memLeft === 0) setPhase('play'); }, [phase, memLeft]);

  // speed countdown
  useEffect(() => {
    if (game !== 'speed') return undefined;
    const id = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          clearInterval(id);
          submit(scoreRef.current, totalAsked.current || 1, Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)));
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [game, submit]);

  const round = rounds[index];

  const choose = (value) => {
    if (answered || phase !== 'play') return;
    const ok = String(value) === String(round.answer);
    const nextCorrect = correct + (ok ? 1 : 0);
    const nextAsked = totalAsked.current + 1;
    totalAsked.current = nextAsked;
    if (ok) { scoreRef.current += 1; setCorrect(nextCorrect); }
    setAnswered({ value: String(value), ok });
    const isLast = game === 'speed' ? false : index >= rounds.length - 1;
    setTimeout(() => {
      if (game === 'speed') {
        if (index >= rounds.length - 1) {
          submit(scoreRef.current, nextAsked, Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)));
        } else {
          setIndex(index + 1);
          setAnswered(null);
        }
      } else if (isLast) {
        submit(nextCorrect, nextAsked);
      } else {
        setIndex(index + 1);
        setAnswered(null);
        if (game === 'memory') setPhase('show');
      }
    }, ok ? 450 : 900);
  };

  if (!round && game !== 'speed') return null;

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-primary">{info?.label}</p>
          <p className="text-sm text-muted">{game === 'speed' ? `Question ${index + 1}` : `Round ${index + 1} of ${rounds.length}`}</p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {game === 'speed' && (
            <span className={cls('font-bold tabular-nums flex items-center gap-1', timeLeft <= 10 ? 'text-danger' : 'text-ink')}><Clock size={15} /> {timeLeft}s</span>
          )}
          <span className="font-bold text-accent">Score {correct}/{game === 'speed' ? totalAsked.current : index}</span>
        </div>
      </div>

      <ProgressBar value={game === 'speed' ? Math.min(1, index / Math.max(1, rounds.length)) : index / rounds.length} />

      {phase === 'show' ? (
        <div className="text-center py-8">
          <p className="text-sm font-semibold text-muted">{round.prompt}</p>
          <div className="flex flex-wrap justify-center gap-3 my-5 min-h-[64px]">
            {round.seq.map((s, i) => (
              <span key={i} className="h-14 w-14 rounded-2xl bg-surface2 border border-line flex items-center justify-center text-3xl animate-pop">{s}</span>
            ))}
          </div>
          <p className="text-xs text-muted">Hiding in <span className="font-bold text-primary">{memLeft}</span>s…</p>
        </div>
      ) : (
        <>
          {game === 'focus' && (
            <div className="text-center py-4">
              <p className="text-sm font-semibold text-muted mb-3">{round.prompt}</p>
              <p className="text-5xl sm:text-6xl font-black tracking-tight" style={{ color: round.ink }}>{round.word}</p>
            </div>
          )}
          {game === 'memory' && <p className="text-center text-sm sm:text-base font-bold py-3">{round.prompt}</p>}
          {game === 'logic' && (
            <div className="text-center py-3">
              <p className="text-sm font-semibold text-muted mb-2">{round.prompt}</p>
              <p className="text-2xl sm:text-3xl font-extrabold tracking-wide">{round.seq.join(', ')}, <span className="text-primary">?</span></p>
            </div>
          )}
          {game === 'speed' && (
            <div className="text-center py-4">
              <p className="text-4xl sm:text-5xl font-black tracking-tight">{round.prompt} = <span className="text-primary">?</span></p>
            </div>
          )}
          {game === 'pattern' && (
            <div className="text-center py-3">
              <p className="text-sm font-semibold text-muted mb-3">{round.prompt}</p>
              <div className="flex flex-wrap justify-center gap-2">
                {round.seq.map((s, i) => <span key={i} className="h-12 w-12 rounded-xl bg-surface2 border border-line flex items-center justify-center text-2xl">{s}</span>)}
                <span className="h-12 w-12 rounded-xl border-2 border-dashed border-primary/50 flex items-center justify-center text-primary font-bold">?</span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-center gap-2">
            {round.options.map((opt) => {
              const isAns = answered && String(opt) === String(round.answer);
              const isPickedWrong = answered && String(opt) === answered.value && !answered.ok;
              return (
                <button
                  key={String(opt)}
                  type="button"
                  onClick={() => choose(opt)}
                  disabled={!!answered}
                  className={cls(
                    'min-w-[86px] rounded-2xl border-2 px-4 py-3 text-lg font-extrabold transition active:scale-95',
                    isAns ? 'border-accent bg-accent/20 text-accent' :
                    isPickedWrong ? 'border-danger bg-danger/15 text-danger' :
                    'border-line hover:border-primary/60 disabled:opacity-70',
                    game === 'focus' && 'text-sm sm:text-base',
                    game === 'speed' && 'text-base',
                  )}
                >
                  {opt}
                </button>
              );
            })}
          </div>
          {answered && (
            <p className={cls('text-center text-sm font-bold', answered.ok ? 'text-accent' : 'text-danger')}>
              {answered.ok ? 'Correct!' : `Not quite — the answer was ${round.answer}`}
            </p>
          )}
        </>
      )}

      <div className="flex justify-between items-center pt-1">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => { submitted.current = true; onExit(); }}>Quit exercise</Button>
        <span className="text-[11px] text-muted">Results are saved only when you finish all rounds{game === 'speed' ? ' or time runs out' : ''}.</span>
      </div>
    </Card>
  );
}

/* --------------------------------- page --------------------------------- */
export default function Gamify() {
  const { profile, notify, refresh, level, streak } = useApp();
  const subjects = profile?.subjects?.length ? profile.subjects : ['General'];
  const [tab, setTab] = useState('overview');
  const [data, setData] = useState(null);
  const [claiming, setClaiming] = useState(null);

  // boss battle setup
  const [bossSubject, setBossSubject] = useState(subjects[0]);
  const [bossChapter, setBossChapter] = useState('');
  const [bossDifficulty, setBossDifficulty] = useState('medium');
  const [bossSetup, setBossSetup] = useState(null);

  // brain gym
  const [game, setGame] = useState(null);
  const [running, setRunning] = useState(null);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState(null);

  const load = useCallback(async () => {
    try {
      const d = await get('/gamify');
      setData(d);
    } catch (err) {
      notify(err?.message || 'Could not load your rewards.', 'error');
    }
  }, [notify]);

  const loadHistory = useCallback(async () => {
    try {
      const d = await get('/exercises');
      setHistory(d.recent || []);
    } catch { /* non-fatal */ }
  }, []);

  useEffect(() => { load(); loadHistory(); }, [load, loadHistory]);

  const claim = async (id) => {
    setClaiming(id);
    try {
      const res = await post('/gamify/challenge/claim', { id });
      setData((prev) => (prev ? { ...prev, challenges: res.challenges || prev.challenges, level: res.level || prev.level } : prev));
      notify(`Challenge reward claimed — +${res.xp || 0} XP`, 'success');
      refresh();
      load();
    } catch (err) {
      notify(err?.message || 'Could not claim this challenge.', 'error');
    } finally {
      setClaiming(null);
    }
  };

  const finishGame = useCallback((outcome) => {
    setRunning(null);
    setResult({ game, ...outcome });
    if (!outcome.error) {
      notify(`Exercise saved — +${outcome.result?.xp || 0} XP`, 'success');
      refresh();
      load();
      loadHistory();
    } else {
      notify(outcome.error, 'error');
    }
  }, [game, notify, refresh, load, loadHistory]);

  const lvl = data?.level || level;
  const xp = lvl?.xp ?? lvl?.totalXp ?? 0;
  const nextXp = data?.nextLevelXp || 0;
  const curLevelXp = lvl?.xpForLevel || lvl?.levelStartXp || lvl?.currentLevelXp || lvl?.xpIntoLevel || lvl?.minXp || 0;
  const pctLevel = nextXp > curLevelXp ? Math.min(1, Math.max(0, (xp - curLevelXp) / (nextXp - curLevelXp))) : 0;
  const curStreak = data?.streak?.current ?? data?.streak?.count ?? data?.streak ?? streak?.current ?? streak?.count ?? 0;

  if (bossSetup) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold tracking-tight flex items-center gap-2"><Swords size={20} className="text-primary" /> Boss Battle</h1>
          <p className="text-xs text-muted mt-0.5">10 questions · timer running · increasing difficulty · explanations and retry advice at the end.</p>
        </div>
        <QuizRunner setup={bossSetup} onExit={() => { setBossSetup(null); refresh(); load(); }} onRestart={() => { setBossSetup(null); refresh(); load(); }} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2"><Trophy size={22} className="text-primary" /> Gamify</h1>
        <p className="text-sm text-muted mt-1">Earn XP, level up, keep your streak alive, unlock achievements, complete daily challenges, fight boss battles and train your brain.</p>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cls(
                'shrink-0 inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold border transition active:scale-[0.98]',
                tab === t.id ? 'bg-primary text-white border-primary shadow-sm' : 'border-line text-muted hover:text-ink hover:border-primary/40',
              )}
            >
              <Icon size={16} /> {t.label}
            </button>
          );
        })}
      </div>

      {!data && tab === 'overview' && (
        <div className="grid sm:grid-cols-2 gap-3"><Skeleton className="h-36" /><Skeleton className="h-36" /><Skeleton className="h-48 sm:col-span-2" /></div>
      )}

      {tab === 'overview' && data && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <Card className="sm:col-span-2 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-muted">Level progress</p>
                  <p className="text-2xl font-extrabold mt-0.5">Level {lvl?.level ?? '—'} <span className="text-sm font-semibold text-muted">· {lvl?.title || lvl?.name || lvl?.label || 'Learner'}</span></p>
                </div>
                <div className="h-12 w-12 rounded-2xl bg-primary/15 text-primary flex items-center justify-center"><Zap size={24} /></div>
              </div>
              <ProgressBar value={pctLevel} />
              <div className="flex flex-wrap justify-between gap-2 text-xs text-muted">
                <span><span className="font-bold text-ink">{xp}</span> total XP</span>
                <span>{nextXp ? `${Math.max(0, nextXp - xp)} XP to level ${(lvl?.level ?? 0) + 1}` : 'Keep earning XP to level up'}</span>
              </div>
            </Card>
            <div className="grid grid-cols-2 sm:grid-cols-1 gap-3">
              <Stat label="Study streak" value={`${curStreak} day${Number(curStreak) === 1 ? '' : 's'}`} icon={Flame} tone="amber" hint="Study anything today to extend it" />
              <Stat label="Achievements" value={`${data.achievements.filter((a) => a.unlocked).length} / ${data.achievements.length}`} icon={Award} tone="accent" />
            </div>
          </div>

          <Card className="space-y-3">
            <SectionTitle title="Daily challenges" sub="Progress updates automatically as you study. Claim XP once each challenge is complete." icon={Target} />
            <div className="grid sm:grid-cols-2 gap-3">
              {(data.challenges || []).map((c) => {
                const done = !!c.completed || c.progress >= c.target;
                return (
                  <div key={c.id} className={cls('rounded-2xl border px-3 py-3 space-y-2', done ? 'border-accent/50 bg-accent/5' : 'border-line')}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold">{c.label}</p>
                        <p className="text-[11px] text-muted">+{c.xp} XP</p>
                      </div>
                      {c.claimed ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-accent"><CheckCircle2 size={13} /> Claimed</span>
                      ) : done ? (
                        <Button size="sm" icon={Gift} loading={claiming === c.id} onClick={() => claim(c.id)}>Claim</Button>
                      ) : (
                        <span className="text-[11px] text-muted font-semibold">{c.progress}/{c.target}</span>
                      )}
                    </div>
                    <ProgressBar value={Math.min(1, (c.progress || 0) / Math.max(1, c.target))} tone={done ? 'accent' : 'primary'} />
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title="Achievements" sub="Badges unlock as you use StudySprint consistently." icon={Award} />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(data.achievements || []).map((a) => (
                <div key={a.key} className={cls('rounded-2xl border px-3 py-3 flex items-start gap-3', a.unlocked ? 'border-amber-400/60 bg-amber-400/10' : 'border-line opacity-75')}>
                  <div className={cls('h-10 w-10 rounded-xl flex items-center justify-center shrink-0', a.unlocked ? 'bg-amber-400/25 text-amber-500' : 'bg-surface2 text-muted')}>
                    {a.unlocked ? <Trophy size={18} /> : <Lock size={16} />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold">{a.label}</p>
                    <p className="text-[11px] text-muted mt-0.5">{a.desc}</p>
                    <p className="text-[10px] font-semibold text-muted mt-1">{a.unlocked ? `Unlocked ${a.unlockedAt ? timeAgo(a.unlockedAt) : ''}` : `+${a.xp} XP reward`}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <div className="grid lg:grid-cols-2 gap-4">
            <Card className="space-y-2">
              <SectionTitle title="Recent XP" icon={Zap} />
              {(data.xpHistory || []).length === 0 && <p className="text-sm text-muted">No XP earned yet — start with a practice quiz or a focus session.</p>}
              <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1">
                {(data.xpHistory || []).map((x, i) => (
                  <div key={i} className="flex items-center justify-between text-sm rounded-xl border border-line px-3 py-2">
                    <span className="capitalize truncate">{String(x.reason || 'xp').replace(/[:_]/g, ' ')}</span>
                    <span className="font-bold text-accent shrink-0 ml-2">+{x.amount} XP</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="space-y-2">
              <SectionTitle title="Boss battle history" icon={Swords} action={<Button size="sm" variant="secondary" onClick={() => setTab('boss')}>Enter arena</Button>} />
              {(data.bossBattles || []).length === 0 && <p className="text-sm text-muted">No boss battles fought yet. Beat the boss to earn big XP and see retry advice here.</p>}
              <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1">
                {(data.bossBattles || []).map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 text-sm rounded-xl border border-line px-3 py-2">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{b.subject}{b.chapter ? ` · ${b.chapter}` : ''}</p>
                      <p className="text-[11px] text-muted">{formatDate(b.created_at, { dateStyle: 'medium' })} · {DIFFICULTY_LABELS[b.difficulty] || b.difficulty}</p>
                    </div>
                    <span className="font-bold text-primary shrink-0">{b.score}/{b.total}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'boss' && (
        <div className="space-y-4">
          <Card className="space-y-4">
            <SectionTitle
              title="Boss Battle rules"
              sub="10 questions, increasing difficulty, a countdown timer and no hints. You get full explanations, your score, and retry recommendations at the end."
              icon={Swords}
            />
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Subject">
                <Select value={bossSubject} onChange={(e) => setBossSubject(e.target.value)} options={subjects} />
              </Field>
              <Field label="Chapter / topic (optional)">
                <Input value={bossChapter} onChange={(e) => setBossChapter(e.target.value)} placeholder="e.g. Electricity" maxLength={160} />
              </Field>
            </div>
            <div>
              <p className="label mb-1.5">Boss difficulty</p>
              <div className="flex flex-wrap gap-2">
                {DIFFICULTIES.map((d) => (
                  <Chip key={d} active={bossDifficulty === d} onClick={() => setBossDifficulty(d)}>{DIFFICULTY_LABELS[d] || d}</Chip>
                ))}
              </div>
              <p className="text-[11px] text-muted mt-1.5">Difficulty rises as the battle goes on, whatever starting level you pick.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="lg"
                icon={Play}
                onClick={() => setBossSetup({ mode: 'boss', subject: bossSubject, chapter: bossChapter.trim(), difficulty: bossDifficulty, count: 10, types: ['mcq', 'truefalse', 'fill', 'oneword', 'short'] })}
              >
                Start boss battle
              </Button>
              <span className="text-xs text-muted">The timer starts as soon as the questions load (~11 minutes).</span>
            </div>
          </Card>
          {(data?.bossBattles || []).length > 0 && (
            <Card className="space-y-2">
              <SectionTitle title="Past battles" icon={Clock} />
              <div className="space-y-1.5">
                {data.bossBattles.map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 text-sm rounded-xl border border-line px-3 py-2">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{b.subject}{b.chapter ? ` · ${b.chapter}` : ''}</p>
                      <p className="text-[11px] text-muted">{formatDate(b.created_at, { dateStyle: 'medium', timeStyle: 'short' })} · {DIFFICULTY_LABELS[b.difficulty] || b.difficulty} · {b.duration_s ? `${Math.round(b.duration_s)}s` : '—'}</p>
                    </div>
                    <span className="font-bold text-primary shrink-0">{b.score}/{b.total} · {pct(b.accuracy)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === 'gym' && (
        <div className="space-y-4">
          {running ? (
            <GameRunner game={running} onDone={finishGame} onExit={() => setRunning(null)} />
          ) : result ? (
            <Card className="text-center space-y-3 py-6">
              <div className="mx-auto h-14 w-14 rounded-2xl bg-accent/15 text-accent flex items-center justify-center"><CheckCircle2 size={28} /></div>
              <h2 className="text-lg font-extrabold">{GAME_INFO.find((g) => g.id === result.game)?.label} results</h2>
              <p className="text-sm text-muted">
                {result.correct} of {result.asked} correct · accuracy <span className="font-bold text-ink">{pct(result.correct / Math.max(1, result.asked))}</span> · score <span className="font-bold text-ink">{Math.round((result.correct / Math.max(1, result.asked)) * 100)}</span>
              </p>
              <p className="text-sm text-muted">Time: <span className="font-bold text-ink">{result.duration}s</span>{result.result?.xp ? <> · <span className="font-bold text-accent">+{result.result.xp} XP</span></> : null}</p>
              {result.error && <Notice tone="error">{result.error}</Notice>}
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <Button icon={RotateCcw} onClick={() => { const g = result.game; setResult(null); setGame(g); setRunning(g); }}>Play again</Button>
                <Button variant="secondary" onClick={() => setResult(null)}>Choose another exercise</Button>
              </div>
            </Card>
          ) : (
            <>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {GAME_INFO.map((g) => {
                  const Icon = g.icon;
                  const st = data?.exercises?.stats?.[g.id];
                  const selected = game === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setGame(g.id)}
                      className={cls(
                        'text-left rounded-3xl border-2 p-4 transition active:scale-[0.98] bg-card',
                        selected ? 'border-primary shadow-sm ring-2 ring-primary/20' : 'border-line hover:border-primary/40',
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="h-10 w-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center"><Icon size={19} /></span>
                        {st && <span className="text-[11px] text-muted font-semibold">Best {st.best}</span>}
                      </div>
                      <p className="font-extrabold mt-3">{g.label}</p>
                      <p className="text-xs text-muted mt-1 leading-relaxed">{g.desc}</p>
                      <p className="text-[11px] text-muted mt-2 font-semibold">{g.rule}{st ? ` · played ${st.plays}×` : ''}</p>
                    </button>
                  );
                })}
              </div>
              {game && (
                <Card className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold">{GAME_INFO.find((g) => g.id === game)?.label}</p>
                    <p className="text-xs text-muted">{GAME_INFO.find((g) => g.id === game)?.desc}</p>
                  </div>
                  <Button size="lg" icon={Play} onClick={() => { setResult(null); setRunning(game); }}>Start exercise</Button>
                </Card>
              )}
              {data?.exercises && (
                <Card className="space-y-2">
                  <SectionTitle title="Exercise history" sub={`${data.exercises.total} session${data.exercises.total === 1 ? '' : 's'} saved`} icon={Brain} />
                  {(!history || history.length === 0) && <p className="text-sm text-muted">Nothing yet — finish an exercise to save your first result.</p>}
                  <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                    {(history || []).map((h, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 text-sm rounded-xl border border-line px-3 py-2">
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{GAME_INFO.find((g) => g.id === h.game)?.label || h.game}</p>
                          <p className="text-[11px] text-muted">{formatDate(h.created_at, { dateStyle: 'medium', timeStyle: 'short' })} · {h.duration_s}s</p>
                        </div>
                        <span className="font-bold text-primary shrink-0">Score {h.score} · {pct(h.accuracy)}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
              <Notice tone="info" icon={Info}>
                These exercises train memory, focus, logic, processing speed and pattern recognition. Scores and accuracy are saved to your profile and earn XP.
              </Notice>
            </>
          )}
        </div>
      )}
    </div>
  );
}
