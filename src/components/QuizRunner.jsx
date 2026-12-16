import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, Check, CheckCircle2, CircleSlash, Clock, Eye, Flame, HelpCircle, ListChecks, Loader2, RefreshCw,
  RotateCcw, Sparkles, Square, Target, Trophy, X, XCircle, Brain, Flag, AlertTriangle,
} from 'lucide-react';
import { ApiError, post } from '../api.js';
import { useApp } from '../context.jsx';
import { Button, Card, Modal, Notice, Pill, ProgressBar, SectionTitle } from './ui.jsx';
import { cls, formatClock } from '../lib/util.js';

export const TYPE_LABELS = {
  mcq: 'MCQ',
  fill: 'Fill in the blank',
  truefalse: 'True / False',
  oneword: 'One word',
  short: 'Short answer',
  long: 'Long answer',
};

export const OBJECTIVE_TYPES = ['mcq', 'fill', 'truefalse', 'oneword'];

export const DIFFICULTIES = [
  { value: 'auto', label: 'Adaptive' },
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
];

export function difficultyLabel(d) {
  return DIFFICULTIES.find((x) => x.value === d)?.label || (d ? String(d) : 'Adaptive');
}

function AnswerBox({ q, value, onChange, disabled, revealed }) {
  const type = q.type;
  if (type === 'mcq') {
    return (
      <div className="grid gap-2">
        {(q.options || []).map((opt, i) => {
          const selected = value === opt;
          const correct = revealed && opt === q.answer;
          const wrongPick = revealed && selected && opt !== q.answer;
          return (
            <button
              key={`${i}-${opt}`}
              type="button"
              disabled={disabled}
              onClick={() => onChange(opt)}
              className={cls(
                'w-full text-left rounded-2xl border px-4 py-3 text-sm sm:text-base flex items-start gap-3 transition',
                selected ? 'border-primary bg-primary/10 ring-2 ring-primary/30' : 'border-line bg-surface hover:border-primary/50',
                correct && 'border-accent bg-accent/10 ring-2 ring-accent/30',
                wrongPick && 'border-danger bg-danger/10',
                disabled && 'opacity-80 cursor-default',
              )}
            >
              <span className={cls(
                'mt-0.5 h-6 w-6 rounded-lg text-xs font-bold flex items-center justify-center shrink-0',
                correct ? 'bg-accent text-white' : wrongPick ? 'bg-danger text-white' : selected ? 'bg-primary text-white' : 'bg-surface2 text-muted',
              )}>
                {String.fromCharCode(65 + i)}
              </span>
              <span className="flex-1 min-w-0 break-words">{opt}</span>
            </button>
          );
        })}
      </div>
    );
  }
  if (type === 'truefalse') {
    const opts = ['True', 'False'];
    const cur = opts.find((o) => o.toLowerCase() === String(value || '').toLowerCase()) || '';
    return (
      <div className="grid grid-cols-2 gap-2">
        {opts.map((opt) => (
          <button
            key={opt}
            type="button"
            disabled={disabled}
            onClick={() => onChange(opt)}
            className={cls(
              'rounded-2xl border px-4 py-3 font-semibold text-sm sm:text-base transition',
              cur === opt ? 'border-primary bg-primary/10 ring-2 ring-primary/30 text-primary' : 'border-line bg-surface',
              disabled && 'opacity-80 cursor-default',
            )}
          >
            {opt}
          </button>
        ))}
      </div>
    );
  }
  if (type === 'long') {
    return (
      <textarea
        className="input min-h-[130px] leading-relaxed" rows={5} disabled={disabled}
        placeholder="Write your answer in full sentences…" value={value || ''} onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return (
    <input
      className="input" disabled={disabled}
      placeholder={type === 'fill' ? 'Type the missing word(s)…' : type === 'oneword' ? 'One word answer…' : 'Type your answer…'}
      value={value || ''} onChange={(e) => onChange(e.target.value)}
    />
  );
}

export default function QuizRunner({ setup, onExit, onRestart }) {
  const app = useApp();
  const { refresh, notify } = app;
  const mode = setup?.mode || 'random';
  const isBoss = mode === 'boss';
  const bossSeconds = Number(setup?.seconds) || 660;

  const [questions, setQuestions] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [revealed, setRevealed] = useState({});
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState('quiz'); // quiz | review | result
  const [finishing, setFinishing] = useState(false);
  const [result, setResult] = useState(null);
  const [finishError, setFinishError] = useState(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [timeLeft, setTimeLeft] = useState(isBoss ? bossSeconds : 0);
  const startedAt = useRef(Date.now());
  const seenRef = useRef(new Set(setup?.exclude || []));
  const autoSubmitted = useRef(false);

  const load = useCallback(async (isRetry = false) => {
    setLoading(true); setLoadError(null); setQuestions([]); setMeta(null);
    setIndex(0); setAnswers({}); setRevealed({}); setResult(null); setFinishError(null); setPhase('quiz');
    setTimeLeft(isBoss ? bossSeconds : 0); startedAt.current = Date.now(); autoSubmitted.current = false;
    try {
      const exclude = [...seenRef.current].slice(-60);
      const payload = mode === 'lockin'
        ? await post('/lockin/questions', {
            uploadIds: setup.uploadIds, subject: setup.subject, chapter: setup.chapter, difficulty: setup.difficulty,
            types: setup.types, count: setup.count, exclude,
          })
        : await post('/quiz/questions', {
            subject: setup.subject, chapter: setup.chapter, difficulty: setup.difficulty, types: setup.types,
            count: setup.count, mode, sourceText: setup.sourceText || undefined, exclude,
          });
      const list = Array.isArray(payload.questions) ? payload.questions : [];
      if (!list.length) throw new ApiError('The AI returned no usable questions. Try again.', { code: 'empty' });
      list.forEach((q) => q.id && seenRef.current.add(q.id));
      setQuestions(list);
      setMeta(payload.meta || null);
      if (isBoss) setTimeLeft(Math.min(bossSeconds, Math.max(0, Number(payload.timeLimitSeconds) || bossSeconds)));
    } catch (err) {
      if (isRetry) notify(err.message || 'Could not load questions.', 'error');
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [mode, isBoss, bossSeconds, setup, notify]);

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [attempt]);

  const current = questions[index];
  const answeredCount = questions.filter((q) => String(answers[q.id] ?? '').trim().length > 0 || revealed[q.id]).length;

  const finish = useCallback(async (finalAnswers, finalRevealed) => {
    if (finishing) return;
    setFinishing(true); setFinishError(null);
    const items = questions.map((q) => ({
      question: q.question,
      type: q.type,
      userAnswer: finalRevealed?.[q.id] && !String(finalAnswers?.[q.id] || '').trim() ? '' : String(finalAnswers?.[q.id] ?? ''),
      correctAnswer: q.answer,
      alternatives: q.alternatives || [],
      explanation: q.explanation || '',
      topic: q.topic || setup?.subject || '',
      options: q.options || null,
      marks: q.marks || 1,
    }));
    try {
      const res = await post('/quiz/finish', {
        items, mode, subject: setup?.subject || '', chapter: setup?.chapter || '', difficulty: setup?.difficulty || 'auto',
        durationSeconds: Math.round((Date.now() - startedAt.current) / 1000),
        quizId: setup?.quizId,
      });
      setResult(res);
      setPhase('result');
      refresh().catch(() => {});
      const unlocked = Array.isArray(res.unlocked) ? res.unlocked : [];
      if (unlocked.length) notify(`Achievement unlocked: ${unlocked.map((a) => a.title || a.name || a).join(', ')}`, 'success');
    } catch (err) {
      setFinishError(err);
      setPhase('result');
    } finally {
      setFinishing(false);
    }
  }, [questions, mode, setup, finishing, refresh, notify]);

  // Boss timer
  useEffect(() => {
    if (!isBoss || loading || phase !== 'quiz' || !questions.length) return undefined;
    const t = setInterval(() => {
      setTimeLeft((s) => {
        if (s <= 1) {
          clearInterval(t);
          if (!autoSubmitted.current) { autoSubmitted.current = true; finish(answers, revealed); }
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [isBoss, loading, phase, questions.length, answers, revealed, finish]);

  // Keyboard shortcuts: 1-4 select MCQ, Enter next
  useEffect(() => {
    if (phase !== 'quiz' || !current) return undefined;
    const onKey = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) next();
        return;
      }
      if (e.key === 'Enter' && current.type !== 'long' && current.type !== 'short') next();
      if (revealed[current.id]) return;
      if (current.type === 'mcq' && /^[1-9]$/.test(e.key)) {
        const opt = (current.options || [])[Number(e.key) - 1];
        if (opt) setAnswers((a) => ({ ...a, [current.id]: opt }));
      }
      if (current.type === 'truefalse' && (e.key === '1' || e.key === '2')) {
        setAnswers((a) => ({ ...a, [current.id]: e.key === '1' ? 'True' : 'False' }));
      }
      /* eslint-disable-next-line no-use-before-define */
      if (e.key === 'Enter') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, current, revealed, index, questions.length]);

  function revealAnswer() {
    if (!current || revealed[current.id]) return;
    setRevealed((r) => ({ ...r, [current.id]: true }));
  }

  function next() {
    if (index < questions.length - 1) { setIndex(index + 1); return; }
    if (isBoss) { finish(answers, revealed); return; }
    setPhase('review');
  }

  function prev() { if (index > 0) setIndex(index - 1); }

  /* ------------------------------- loading / error ------------------------------- */
  if (loading) {
    return (
      <Card className="text-center py-10">
        <div className="mx-auto h-14 w-14 rounded-2xl bg-primary/12 text-primary flex items-center justify-center mb-3">
          <Loader2 size={26} className="animate-spin-slow" />
        </div>
        <p className="font-bold text-lg">{isBoss ? 'Summoning the boss battle…' : 'Preparing your questions…'}</p>
        <p className="text-sm text-muted mt-1 max-w-md mx-auto">
          {setup?.subject || 'Your subject'} · {setup?.chapter || 'full syllabus'} — the AI is writing fresh questions just for you.
        </p>
        <div className="max-w-xs mx-auto mt-5 space-y-2">
          <div className="skeleton h-3 w-full" /><div className="skeleton h-3 w-4/5 mx-auto" /><div className="skeleton h-3 w-3/5 mx-auto" />
        </div>
      </Card>
    );
  }

  if (loadError) {
    const needsConfig = loadError.configMissing;
    return (
      <Card className="py-8">
        <Notice tone={needsConfig ? 'warn' : 'error'} title={needsConfig ? 'AI provider is not configured' : 'Could not generate questions'}>
          {loadError.message}
          {needsConfig && <p className="mt-2 text-xs">Add <code className="code-inline">OPENROUTER_API_KEY</code> in Settings → Environment variables on the host, then try again.</p>}
          {loadError.needsUpload && <p className="mt-2 text-xs">Upload the textbook pages in the Lock In material panel first.</p>}
        </Notice>
        <div className="flex flex-wrap gap-2 justify-center mt-4">
          <Button onClick={() => setAttempt((a) => a + 1)} icon={RefreshCw}>Try again</Button>
          <Button variant="secondary" onClick={onExit}>Back to setup</Button>
        </div>
      </Card>
    );
  }

  /* ---------------------------------- results ---------------------------------- */
  if (phase === 'result') {
    const r = result;
    const accuracyPct = r ? Math.round((Number(r.accuracy) || 0) * 100) : 0;
    const xp = Number(r?.xpEarned) || 0;
    return (
      <div className="space-y-4">
        {finishError ? (
          <Notice tone="error" title="Could not save your session">
            {finishError.message}
            <p className="mt-1 text-xs">Your answers are still on screen — you can retry saving or return and try again.</p>
            <div className="flex gap-2 mt-3">
              <Button size="sm" onClick={() => finish(answers, revealed)} loading={finishing} icon={RefreshCw}>Retry saving</Button>
            </div>
          </Notice>
        ) : null}
        {r ? (
          <>
            <Card className={cls('relative overflow-hidden', isBoss && 'border-warn/50')}>
              <div className="absolute inset-0 opacity-[0.08] bg-[radial-gradient(circle_at_top_right,var(--c-primary),transparent_60%)] pointer-events-none" />
              <div className="relative flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
                <div className={cls('h-24 w-24 rounded-3xl flex items-center justify-center shrink-0', accuracyPct >= 75 ? 'bg-accent/15 text-accent' : accuracyPct >= 45 ? 'bg-warn/15 text-warn' : 'bg-danger/12 text-danger')}>
                  {accuracyPct >= 75 ? <Trophy size={42} /> : accuracyPct >= 45 ? <Target size={42} /> : <Flame size={42} />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs uppercase tracking-wide font-semibold text-muted">{isBoss ? 'Boss battle complete' : 'Session complete'}</p>
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-1">{accuracyPct}% accuracy</h2>
                  <p className="text-sm text-muted mt-1">
                    {r.correct}/{r.total} fully correct · {Math.round(Number(r.scoreSum) || 0)} points · {formatClock(Number(r.durationSeconds) || 0)} spent
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-3 justify-center sm:justify-start">
                    <Pill tone="accent">+{xp} XP</Pill>
                    {(Number(r.xpEarned) || 0) > 0 && r.level?.level ? <Pill tone="primary">Level {r.level.level}</Pill> : null}
                    {r.level?.leveledUp ? <Pill tone="warn">Level up!</Pill> : null}
                    {isBoss ? <Pill tone="warn">{accuracyPct >= 80 ? 'Boss defeated' : accuracyPct >= 50 ? 'Boss weakened' : 'Boss escaped'}</Pill> : null}
                  </div>
                </div>
              </div>
            </Card>

            {isBoss && r.boss?.recommendation ? (
              <Card>
                <SectionTitle icon={Sparkles} title="Retry recommendation" />
                <p className="text-sm leading-relaxed">{r.boss.recommendation}</p>
                <div className="mt-4 grid sm:grid-cols-3 gap-2 text-sm">
                  <div className="rounded-2xl bg-surface2 p-3"><p className="text-muted text-xs">Boss</p><p className="font-bold mt-1">{r.boss.title || (isBoss ? 'Final Boss' : '')}</p></div>
                  <div className="rounded-2xl bg-surface2 p-3"><p className="text-muted text-xs">Damage dealt</p><p className="font-bold mt-1">{Math.round(Number(r.boss.damage) ?? accuracyPct)}%</p></div>
                  <div className="rounded-2xl bg-surface2 p-3"><p className="text-muted text-xs">Suggested retry</p><p className="font-bold mt-1">{r.boss.retryRecommended === false ? 'Not needed' : 'After revising weak topics'}</p></div>
                </div>
              </Card>
            ) : null}

            {Array.isArray(r.weakTopics) && r.weakTopics.length ? (
              <Card>
                <SectionTitle icon={Brain} title="Topics to revise" sub="Based on the questions you missed in this session" />
                <div className="flex flex-wrap gap-2">
                  {r.weakTopics.slice(0, 10).map((w) => (
                    <span key={w.topic || w} className="pill bg-danger/12 text-danger">
                      {w.topic || w}{w.missed ? ` · ${w.missed} missed` : ''}
                    </span>
                  ))}
                </div>
                <p className="text-xs text-muted mt-3">Tip: open AI Tutor and ask for a simple explanation of the weakest topic, then retry a fresh quiz.</p>
              </Card>
            ) : null}

            {Array.isArray(r.results) && r.results.length ? (
              <Card>
                <SectionTitle icon={ListChecks} title="Question review" sub="Corrections, answers and explanations" />
                <div className="space-y-3">
                  {r.results.map((it, i) => {
                    const ok = it.verdict === 'correct';
                    const partial = it.verdict === 'partial';
                    return (
                      <div key={i} className={cls('rounded-2xl border p-3.5', ok ? 'border-accent/40 bg-accent/5' : partial ? 'border-warn/40 bg-warn/5' : 'border-danger/40 bg-danger/5')}>
                        <div className="flex items-start gap-2.5">
                          {ok ? <CheckCircle2 size={18} className="text-accent mt-0.5 shrink-0" /> : partial ? <CircleSlash size={18} className="text-warn mt-0.5 shrink-0" /> : <XCircle size={18} className="text-danger mt-0.5 shrink-0" />}
                          <div className="flex-1 min-w-0">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted flex flex-wrap gap-x-2 gap-y-1">
                              <span>Q{i + 1} · {TYPE_LABELS[it.type] || it.type}</span>
                              {it.topic ? <span>· {it.topic}</span> : null}
                              {it.method === 'ai' ? <span className="text-primary">· graded by AI</span> : null}
                              {it.method === 'keyword' ? <span className="text-warn">· graded by keyword matching (AI unavailable)</span> : null}
                            </p>
                            <p className="font-semibold mt-1 whitespace-pre-wrap break-words">{it.question}</p>
                            {it.userAnswer ? (
                              <p className="text-sm mt-2"><span className="text-muted">Your answer:</span> <span className="break-words">{it.userAnswer}</span></p>
                            ) : <p className="text-sm mt-2 text-muted">You did not answer this question.</p>}
                            <p className="text-sm mt-1"><span className="text-muted">Correct answer:</span> <span className="font-semibold break-words">{it.correctAnswer}</span></p>
                            {it.feedback ? <p className="text-sm mt-1 text-muted">{it.feedback}</p> : null}
                            {it.explanation ? (
                              <div className="mt-2 rounded-xl bg-surface/70 border border-line p-2.5 text-sm leading-relaxed">
                                <span className="font-semibold">Explanation: </span>{it.explanation}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            ) : null}
          </>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => onRestart ? onRestart([...seenRef.current]) : setAttempt((a) => a + 1)} icon={RotateCcw} loading={finishing && !result}>
            {isBoss ? 'Rematch boss' : 'New session'}
          </Button>
          <Button variant="secondary" onClick={onExit} icon={X}>Back to setup</Button>
        </div>
      </div>
    );
  }

  /* --------------------------------- review --------------------------------- */
  if (phase === 'review') {
    const untouched = questions.filter((q) => !String(answers[q.id] ?? '').trim() && !revealed[q.id]).length;
    return (
      <div className="space-y-4">
        <Card>
          <SectionTitle icon={ListChecks} title="Review before submitting" sub={`${answeredCount} of ${questions.length} questions answered`} />
          <div className="grid gap-2">
            {questions.map((q, i) => {
              const has = String(answers[q.id] ?? '').trim().length > 0 || revealed[q.id];
              return (
                <button key={q.id} type="button" onClick={() => { setIndex(i); setPhase('quiz'); }} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-3 py-2.5 text-left hover:border-primary/50 transition">
                  <span className={cls('h-7 w-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0', has ? 'bg-primary/15 text-primary' : 'bg-surface2 text-muted')}>{i + 1}</span>
                  <span className="text-sm truncate flex-1 min-w-0">{q.question}</span>
                  <span className="text-[11px] text-muted shrink-0">{TYPE_LABELS[q.type] || q.type}</span>
                </button>
              );
            })}
          </div>
          {untouched > 0 ? <Notice tone="warn" className="mt-4" title={`${untouched} question${untouched > 1 ? 's' : ''} unanswered`}>Unanswered questions are marked incorrect. Tap a question to answer it before submitting.</Notice> : null}
          {finishError ? <Notice tone="error" className="mt-3" title="Submission failed">{finishError.message}</Notice> : null}
        </Card>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => finish(answers, revealed)} loading={finishing} icon={Check}>Submit &amp; evaluate</Button>
          <Button variant="secondary" onClick={() => { setPhase('quiz'); setIndex(0); }}>Keep practising</Button>
        </div>
      </div>
    );
  }

  /* ---------------------------------- quiz ---------------------------------- */
  const q = current;
  const isRevealed = !!revealed[q.id];
  const value = answers[q.id] ?? '';
  const setValue = (v) => setAnswers((a) => ({ ...a, [q.id]: v }));
  const progress = (index + 1) / questions.length;
  const last = index === questions.length - 1;

  return (
    <div className="space-y-3">
      {/* Status bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <Pill tone={isBoss ? 'warn' : 'primary'}>{isBoss ? <><Flame size={12} className="inline mr-1" />Boss {index + 1}/10</> : `Question ${index + 1} of ${questions.length}`}</Pill>
          <Pill tone="muted">{TYPE_LABELS[q.type] || q.type}</Pill>
          <Pill tone="muted">{difficultyLabel(q.difficulty)}</Pill>
          {q.topic ? <Pill tone="muted" className="hidden sm:inline-flex">{q.topic}</Pill> : null}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isBoss ? (
            <span className={cls('inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-bold tabular-nums', timeLeft <= 60 ? 'bg-danger/15 text-danger animate-pulse-soft' : 'bg-surface2')}>
              <Clock size={15} /> {formatClock(timeLeft)}
            </span>
          ) : null}
          <Button variant="danger" size="sm" onClick={() => (isBoss ? finish(answers, revealed) : (answeredCount ? setConfirmEnd(true) : setPhase('review')))} icon={Square}>
            End
          </Button>
        </div>
      </div>
      <ProgressBar value={progress} tone={isBoss ? 'warn' : 'primary'} />

      <Card>
        <div className="flex items-start justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
            {setup?.subject || q.subject || 'General'}{setup?.chapter ? ` · ${setup.chapter}` : ''}{q.marks ? ` · ${q.marks} mark${q.marks > 1 ? 's' : ''}` : ''}
          </p>
          {q.source === 'material' ? <Pill tone="accent">From your material</Pill> : null}
        </div>
        <p className="font-semibold text-base sm:text-lg leading-relaxed mt-2 whitespace-pre-wrap break-words">{q.question}</p>

        <div className="mt-4">
          <AnswerBox q={q} value={value} onChange={setValue} disabled={isRevealed} revealed={isRevealed} />
        </div>

        {isRevealed ? (
          <div className="mt-4 rounded-2xl border border-primary/35 bg-primary/8 p-3.5">
            <p className="text-xs font-bold uppercase tracking-wide text-primary">Answer revealed</p>
            <p className="font-semibold mt-1 break-words whitespace-pre-wrap">{q.answer}</p>
            {q.explanation ? (
              <div className="text-sm mt-2 leading-relaxed">
                <span className="font-semibold">Why: </span>{q.explanation}
              </div>
            ) : null}
          </div>
        ) : null}
      </Card>

      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="secondary" onClick={prev} disabled={index === 0}>Previous</Button>
        <Button variant="ghost" onClick={revealAnswer} disabled={isRevealed} icon={Eye}>IDK — show answer</Button>
        <div className="flex-1" />
        <Button onClick={next} icon={last ? (isBoss ? Flag : Check) : ArrowRight} loading={finishing && last && isBoss}>
          {last ? (isBoss ? 'Finish battle' : 'Review answers') : 'Next question'}
        </Button>
      </div>
      <p className="text-[11px] text-muted text-center">
        Tip: press <kbd className="kbd">1</kbd>–<kbd className="kbd">4</kbd> to pick an option and <kbd className="kbd">Enter</kbd> for next.
      </p>

      <Modal
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        title="End this session?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmEnd(false)}>Keep going</Button>
            <Button variant="danger" onClick={() => { setConfirmEnd(false); finish(answers, revealed); }} loading={finishing}>End &amp; score</Button>
          </>
        }
      >
        <p className="text-sm text-muted leading-relaxed">
          You have answered {answeredCount} of {questions.length} questions. Ending now scores what you have answered and saves the session to your progress.
        </p>
      </Modal>
    </div>
  );
}
