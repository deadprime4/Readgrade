import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SlidersHorizontal, Play, RotateCcw, Flame, AlertTriangle, CheckCircle2, Info, Lock } from 'lucide-react';
import { get } from '../api.js';
import { useApp } from '../context.jsx';
import { TYPE_LABELS, DIFFICULTIES } from '../components/QuizRunner.jsx';
import QuizRunner from '../components/QuizRunner.jsx';
import { Button, Card, Chip, Field, Input, Notice, SectionTitle, Select, Spinner } from '../components/ui.jsx';
import { DIFFICULTY_LABELS, cls } from '../lib/util.js';

export default function Practice() {
  const { profile, config, absorb, notify } = useApp();
  const navigate = useNavigate();
  const subjects = profile?.subjects?.length ? profile.subjects : ['Science'];

  const [subject, setSubject] = useState(subjects[0]);
  const [chapter, setChapter] = useState('');
  const [difficulty, setDifficulty] = useState('adaptive');
  const [types, setTypes] = useState(['mcq', 'fill', 'truefalse', 'oneword', 'short', 'long']);
  const [count, setCount] = useState(10);
  const [setup, setSetup] = useState(null);
  const [weakTopics, setWeakTopics] = useState([]);
  const [lastQuiz, setLastQuiz] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    get('/dashboard')
      .then((d) => {
        absorb(d);
        setWeakTopics(Array.isArray(d.weakTopics) ? d.weakTopics : []);
        setLastQuiz(d.quiz?.last || null);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [absorb]);

  // keep subject valid when profile changes
  useEffect(() => {
    if (!subjects.includes(subject)) setSubject(subjects[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjects.join('|')]);

  const subjectWeak = useMemo(
    () => weakTopics.filter((w) => !w.subject || w.subject === subject),
    [weakTopics, subject],
  );
  const chapterSuggestions = useMemo(() => {
    const set = new Set();
    subjectWeak.forEach((w) => { if (w.chapter) set.add(w.chapter); });
    if (lastQuiz?.subject === subject && lastQuiz?.chapter) set.add(lastQuiz.chapter);
    return [...set].slice(0, 8);
  }, [subjectWeak, lastQuiz, subject]);

  const toggleType = (id) => {
    setTypes((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));
  };

  const start = useCallback(() => {
    if (!types.length) { notify('Pick at least one question type.', 'warn'); return; }
    setSetup({
      mode: 'random',
      subject,
      chapter: chapter.trim(),
      difficulty,
      types,
      count: Math.max(3, Math.min(25, Number(count) || 10)),
    });
  }, [subject, chapter, difficulty, types, count, notify]);

  const exit = useCallback(() => { setSetup(null); get('/dashboard').then((d) => { absorb(d); setWeakTopics(d.weakTopics || []); setLastQuiz(d.quiz?.last || null); }).catch(() => {}); }, [absorb]);
  const restart = useCallback((exclude) => { setSetup((s) => ({ ...(s || {}), exclude })); }, []);

  if (loading && !setup) return <Spinner label="Loading your practice setup…" />;

  if (setup) {
    return (
      <div className="space-y-4">
        <QuizRunner key={JSON.stringify(setup)} setup={setup} onExit={exit} onRestart={restart} />
      </div>
    );
  }

  const allTypes = Object.entries(TYPE_LABELS);
  const aiReady = config?.openrouter !== false;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2"><SlidersHorizontal size={22} className="text-primary" /> Random Practice</h1>
        <p className="text-sm text-muted mt-1">Generate a fresh question set for {profile?.board} · {profile?.level}. Difficulty steps up as you answer correctly, and session repeats are avoided.</p>
      </div>

      {!aiReady && (
        <Notice tone="warn" title="OpenRouter API key is not configured on the server">
          Question generation needs <code className="font-mono text-[12px]">OPENROUTER_API_KEY</code>. Add it in Settings → Environment variables, then reload this page.
        </Notice>
      )}

      <Card className="space-y-5">
        <SectionTitle title="1. What do you want to practise?" icon={SlidersHorizontal} />
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Subject">
            <Select value={subject} onChange={(e) => { setSubject(e.target.value); setChapter(''); }} options={subjects} />
          </Field>
          <Field label="Chapter / topic" hint="Leave empty for a full-syllabus mix.">
            <Input value={chapter} onChange={(e) => setChapter(e.target.value)} placeholder="e.g. Chemical Reactions and Equations" maxLength={160} list="chapter-suggestions" />
          </Field>
          <datalist id="chapter-suggestions">
            {chapterSuggestions.map((c) => <option key={c} value={c} />)}
          </datalist>
        </div>

        {chapterSuggestions.length > 0 && (
          <div>
            <p className="label mb-1.5">Quick pick from your recent &amp; weak topics</p>
            <div className="flex flex-wrap gap-2">
              {chapterSuggestions.map((c) => (
                <Chip key={c} active={chapter === c} onClick={() => setChapter(chapter === c ? '' : c)}>{c}</Chip>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="label mb-1.5">Difficulty</p>
          <div className="flex flex-wrap gap-2">
            {DIFFICULTIES.map((d) => (
              <Chip key={d} active={difficulty === d} onClick={() => setDifficulty(d)}>
                {DIFFICULTY_LABELS[d] || d}
              </Chip>
            ))}
          </div>
          <p className="text-[11px] text-muted mt-1.5">
            {difficulty === 'adaptive' ? 'Starts at medium and gets harder as you get answers right.' : 'Questions stay at the selected level.'}
          </p>
        </div>

        <div>
          <p className="label mb-1.5">Question types <span className="text-muted font-normal">({types.length} of {allTypes.length})</span></p>
          <div className="flex flex-wrap gap-2">
            {allTypes.map(([id, label]) => (
              <Chip key={id} active={types.includes(id)} onClick={() => toggleType(id)}>{label}</Chip>
            ))}
          </div>
          {!types.length && <p className="text-[11px] text-danger mt-1.5">Select at least one type.</p>}
        </div>

        <div>
          <p className="label mb-1.5">Number of questions</p>
          <div className="flex flex-wrap gap-2 items-center">
            {[5, 10, 15, 20].map((n) => (
              <Chip key={n} active={Number(count) === n} onClick={() => setCount(n)}>{n}</Chip>
            ))}
            <Input type="number" min={3} max={25} value={count} onChange={(e) => setCount(e.target.value)} className="w-24" aria-label="Custom question count" />
          </div>
        </div>

        <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-2">
          <Button size="lg" icon={Play} onClick={start} disabled={!types.length || !aiReady} className="justify-center">
            Generate questions
          </Button>
          <p className="text-xs text-muted">AI-generated questions — always cross-check with your textbook.</p>
        </div>
      </Card>

      {subjectWeak.length > 0 && (
        <Card>
          <SectionTitle title="Your weak topics in this subject" sub="Practice these to raise your accuracy." icon={Flame} />
          <div className="flex flex-wrap gap-2">
            {subjectWeak.map((w, i) => (
              <button
                key={`${w.chapter || w.topic}-${i}`}
                type="button"
                onClick={() => { setChapter(w.chapter || w.topic || ''); }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-warn/40 bg-warn/10 px-3 py-1.5 text-xs font-semibold text-warn hover:bg-warn/20 transition-colors"
              >
                <AlertTriangle size={13} /> {w.chapter || w.topic}
                {typeof w.accuracy === 'number' && <span className="opacity-75">{Math.round(w.accuracy * 100)}%</span>}
              </button>
            ))}
          </div>
        </Card>
      )}

      <div className="grid sm:grid-cols-2 gap-3">
        <Card hover className="cursor-pointer" onClick={() => navigate('/lockin')}>
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-2xl bg-primary2/15 text-primary2 flex items-center justify-center shrink-0"><Lock size={19} /></div>
            <div className="min-w-0">
              <p className="font-bold">Have a textbook page or notes?</p>
              <p className="text-sm text-muted mt-0.5">Use Lock In to upload photos/PDFs and get questions from exactly that material.</p>
            </div>
          </div>
        </Card>
        <Card hover className="cursor-pointer" onClick={() => navigate('/gamify')}>
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-2xl bg-warn/15 text-warn flex items-center justify-center shrink-0"><CheckCircle2 size={19} /></div>
            <div className="min-w-0">
              <p className="font-bold">Ready for a Boss Battle?</p>
              <p className="text-sm text-muted mt-0.5">10 timed questions with increasing difficulty and bonus XP in Gamify.</p>
            </div>
          </div>
        </Card>
      </div>

      <Notice tone="info" icon={Info}>
        <span className="inline-flex items-center gap-1.5"><RotateCcw size={13} /> Every session is saved to quiz history with scores, accuracy and weak topics.</span>
      </Notice>
    </div>
  );
}
