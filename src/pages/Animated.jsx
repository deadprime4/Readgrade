import { useCallback, useMemo, useState } from 'react';
import { Sparkles, Play, Layers, MessageCircleQuestion, Info, Lightbulb } from 'lucide-react';
import { post } from '../api.js';
import { useApp } from '../context.jsx';
import Chat from '../components/Chat.jsx';
import LessonStage from '../components/Visual.jsx';
import { Button, Card, Chip, Field, Input, Notice, SectionTitle, Select, Spinner } from '../components/ui.jsx';

const LEVELS = [
  { id: 'simple', label: 'Simple', hint: 'For first understanding' },
  { id: 'standard', label: 'Standard', hint: 'Exam-ready explanation' },
  { id: 'detailed', label: 'Detailed', hint: 'Deep dive with examples' },
];

export default function Animated() {
  const { profile, config, refresh, notify } = useApp();
  const subjects = profile?.subjects?.length ? profile.subjects : ['Science'];
  const [subject, setSubject] = useState(subjects[0]);
  const [topic, setTopic] = useState('');
  const [chapter, setChapter] = useState('');
  const [difficulty, setDifficulty] = useState('standard');
  const [lesson, setLesson] = useState(null);
  const [meta, setMeta] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const aiReady = config?.openrouter !== false;

  const explain = useCallback(async (e) => {
    e.preventDefault();
    setError('');
    if (!topic.trim()) { setError('Enter a topic to explain.'); return; }
    setBusy(true);
    try {
      const data = await post('/ai/explain', {
        topic: topic.trim(),
        subject,
        chapter: chapter.trim(),
        difficulty,
      });
      setLesson(data.lesson);
      setMeta({ model: data.model, subject: data.subject, difficulty: data.difficulty });
      refresh();
      notify('Animated explanation ready.', 'success', 1600);
    } catch (err) {
      setError(err?.message || 'Could not generate the explanation right now.');
    } finally {
      setBusy(false);
    }
  }, [topic, subject, chapter, difficulty, refresh, notify]);

  const followUps = useMemo(() => {
    if (!lesson) return [];
    const steps = lesson.steps || [];
    const base = steps.slice(0, 3).map((s) => `Explain "${s.title}" again in simpler words.`);
    return [...(lesson.followUps || []), ...base, `Give me a quick 3-question check on ${lesson.title}.`].slice(0, 7);
  }, [lesson]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2"><Sparkles size={22} className="text-primary" /> Animated Learning</h1>
        <p className="text-sm text-muted mt-1">Turn any topic into a step-by-step animated explainer with diagrams, flowcharts, timelines, charts and formulas. Pause, replay, change difficulty and ask follow-ups.</p>
      </div>

      {!aiReady && (
        <Notice tone="warn" title="OpenRouter API key is not configured">
          Animated explanations need <code className="font-mono text-[12px]">OPENROUTER_API_KEY</code>. Add it in Settings → Environment variables and reload.
        </Notice>
      )}

      <Card>
        <form onSubmit={explain} className="space-y-4">
          <SectionTitle title="What should we animate?" icon={Lightbulb} />
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Subject">
              <Select value={subject} onChange={(e) => setSubject(e.target.value)} options={subjects} />
            </Field>
            <Field label="Chapter (optional)">
              <Input value={chapter} onChange={(e) => setChapter(e.target.value)} placeholder="e.g. Life Processes" maxLength={160} />
            </Field>
          </div>
          <Field label="Topic" hint="Be specific — e.g. “Mitosis vs Meiosis”, “Ohm’s law”, “Water cycle”, “Trigonometric ratios”.">
            <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Enter a topic to explain" maxLength={160} />
          </Field>
          <div>
            <p className="label mb-1.5">Explanation difficulty</p>
            <div className="flex flex-wrap gap-2">
              {LEVELS.map((l) => (
                <Chip key={l.id} active={difficulty === l.id} onClick={() => setDifficulty(l.id)}>
                  {l.label}
                </Chip>
              ))}
            </div>
            <p className="text-[11px] text-muted mt-1.5">{LEVELS.find((l) => l.id === difficulty)?.hint}</p>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="lg" icon={Play} loading={busy} disabled={!aiReady}>
              {busy ? 'Building your explainer…' : 'Animate this topic'}
            </Button>
            {lesson && !busy && <span className="text-xs text-muted">You can change difficulty above and press the button again to rebuild.</span>}
          </div>
        </form>
      </Card>

      {busy && !lesson && (
        <Card>
          <Spinner label="Designing steps, diagrams and visuals…" />
        </Card>
      )}

      {lesson && (
        <div className="space-y-2">
          {meta?.model && (
            <p className="text-[11px] text-muted">
              Animated explainer generated by AI ({meta.subject} · {LEVELS.find((l) => l.id === meta.difficulty)?.label || meta.difficulty}) — check with your textbook.
            </p>
          )}
          <LessonStage lesson={lesson} />
        </div>
      )}

      {lesson && (
        <Card>
          <SectionTitle
            title="Ask a follow-up"
            sub="Confused by a step? Ask about this lesson — pause, replay and re-explain."
            icon={MessageCircleQuestion}
          />
          <Chat
            thread="animated"
            subject={subject}
            disabled={!aiReady}
            disabledHint="Configure OPENROUTER_API_KEY to ask follow-up questions."
            emptyTitle={`Ask about “${lesson.title}”`}
            emptyText="Use a suggestion or type your own follow-up question. The lesson summary is included in your first question automatically."
            suggestions={followUps}
            minHeightClass="min-h-[36vh]"
          />
        </Card>
      )}

      {!lesson && !busy && (
        <Notice tone="info" icon={Info}>
          <span className="flex items-start gap-1.5"><Layers size={14} className="mt-0.5 shrink-0" /> Visual types include flowcharts, cycles, timelines, layered diagrams, bar charts, graphs and equation breakdowns — each shown as an animated, replayable stage.</span>
        </Notice>
      )}
    </div>
  );
}
