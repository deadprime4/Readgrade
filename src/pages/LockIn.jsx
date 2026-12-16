import { useCallback, useState } from 'react';
import { Lock, Play, MessageCircle, FileScan, Compass, Info } from 'lucide-react';
import { post } from '../api.js';
import { useApp } from '../context.jsx';
import UploadTray from '../components/Uploads.jsx';
import QuizRunner, { TYPE_LABELS, DIFFICULTIES } from '../components/QuizRunner.jsx';
import Chat from '../components/Chat.jsx';
import { Button, Card, Chip, Field, Input, Notice, SectionTitle, Select, Spinner } from '../components/ui.jsx';
import { DIFFICULTY_LABELS } from '../lib/util.js';

export default function LockIn() {
  const { profile, config, notify, refresh } = useApp();
  const subjects = profile?.subjects?.length ? profile.subjects : ['Science'];

  const [subject, setSubject] = useState(subjects[0]);
  const [chapter, setChapter] = useState('');
  const [difficulty, setDifficulty] = useState('adaptive');
  const [types, setTypes] = useState(['mcq', 'fill', 'truefalse', 'oneword', 'short']);
  const [count, setCount] = useState(5);
  const [selected, setSelected] = useState([]);
  const [uploads, setUploads] = useState([]);
  const [setup, setSetup] = useState(null);
  const [reco, setReco] = useState(null);
  const [recoBusy, setRecoBusy] = useState(false);
  const [recoError, setRecoError] = useState('');

  const aiReady = config?.openrouter !== false;

  const onUploadsChange = useCallback((list) => {
    setUploads(list);
    const ids = new Set(list.map((u) => u.id));
    setSelected((prev) => prev.filter((id) => ids.has(id)));
  }, []);

  const readyUploads = selected.filter((id) => {
    const u = uploads.find((x) => x.id === id);
    return (u?.extracted_text || '').trim().length >= 20;
  });

  const toggleType = (id) => setTypes((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));

  const start = () => {
    if (!selected.length) { notify('Select at least one uploaded item first.', 'warn'); return; }
    if (!readyUploads.length) { notify('The selected uploads have no usable extracted text. Review or correct the text, then try again.', 'warn'); return; }
    if (!types.length) { notify('Pick at least one question type.', 'warn'); return; }
    setSetup({
      mode: 'lockin',
      uploadIds: selected,
      subject,
      chapter: chapter.trim(),
      difficulty,
      types,
      count: Math.max(1, Math.min(12, Number(count) || 5)),
    });
  };

  const exit = useCallback(() => { setSetup(null); refresh(); }, [refresh]);

  const fetchReco = useCallback(async () => {
    setRecoBusy(true); setRecoError('');
    try {
      const d = await post('/ai/recommend', {});
      setReco(d.recommendation);
    } catch (err) {
      setRecoError(err?.message || 'Could not build revision suggestions right now.');
    } finally {
      setRecoBusy(false);
    }
  }, []);

  if (setup) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight flex items-center gap-2"><Lock size={20} className="text-primary" /> Lock In session</h1>
            <p className="text-xs text-muted mt-0.5">Questions generated only from your selected material ({readyUploads.length} source{readyUploads.length === 1 ? '' : 's'}).</p>
          </div>
        </div>
        <QuizRunner setup={setup} onExit={exit} onRestart={exit} />
        <p className="text-[11px] text-muted">Your uploads stay saved — ending the session doesn’t delete material, extracted text or scores.</p>
      </div>
    );
  }

  const allTypes = Object.entries(TYPE_LABELS);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2"><Lock size={22} className="text-primary" /> Lock In</h1>
        <p className="text-sm text-muted mt-1">Upload textbook photographs, handwritten notes or PDFs. OCR extracts the text, you correct it, and StudySprint builds questions directly from that material.</p>
      </div>

      {!aiReady && (
        <Notice tone="warn" title="OpenRouter API key is not configured">
          Lock In needs <code className="font-mono text-[12px]">OPENROUTER_API_KEY</code> for OCR and question generation. Add it in Settings → Environment variables and reload.
        </Notice>
      )}

      <Card className="space-y-3">
        <SectionTitle title="1. Add your material" sub="Tap an upload to include it. Click Review/Edit to fix OCR text — better text means better questions." icon={FileScan} />
        <UploadTray
          context="lockin"
          selectable
          selected={selected}
          onSelectedChange={setSelected}
          onChange={onUploadsChange}
        />
        {uploads.length > 0 && (
          <p className="text-xs text-muted">
            {selected.length} of {uploads.length} selected{selected.length > 0 && readyUploads.length < selected.length ? ` · ${selected.length - readyUploads.length} have little/no extracted text` : ''}.
          </p>
        )}
      </Card>

      <Card className="space-y-4">
        <SectionTitle title="2. Set up your question set" icon={Lock} />
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Subject">
            <Select value={subject} onChange={(e) => setSubject(e.target.value)} options={subjects} />
          </Field>
          <Field label="Chapter / topic (optional)" hint="Used to label questions and explain answers in context.">
            <Input value={chapter} onChange={(e) => setChapter(e.target.value)} placeholder="e.g. The Rise of Nationalism in Europe" maxLength={160} />
          </Field>
        </div>
        <div>
          <p className="label mb-1.5">Difficulty</p>
          <div className="flex flex-wrap gap-2">
            {DIFFICULTIES.map((d) => (
              <Chip key={d} active={difficulty === d} onClick={() => setDifficulty(d)}>{DIFFICULTY_LABELS[d] || d}</Chip>
            ))}
          </div>
        </div>
        <div>
          <p className="label mb-1.5">Question types</p>
          <div className="flex flex-wrap gap-2">
            {allTypes.map(([id, label]) => (
              <Chip key={id} active={types.includes(id)} onClick={() => toggleType(id)}>{label}</Chip>
            ))}
          </div>
        </div>
        <div>
          <p className="label mb-1.5">Number of questions</p>
          <div className="flex flex-wrap gap-2 items-center">
            {[5, 8, 10, 12].map((n) => (
              <Chip key={n} active={Number(count) === n} onClick={() => setCount(n)}>{n}</Chip>
            ))}
            <Input type="number" min={1} max={12} value={count} onChange={(e) => setCount(e.target.value)} className="w-24" aria-label="Question count" />
          </div>
        </div>
        {selected.length > 0 && readyUploads.length === 0 && (
          <Notice tone="warn" title="No usable extracted text in the selected uploads">
            Open Review/Edit on each upload and make sure the extracted text is filled in (OCR may fail on blurry photos). Then select it again.
          </Notice>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button size="lg" icon={Play} onClick={start} disabled={!aiReady || !selected.length || !readyUploads.length || !types.length}>
            Generate questions from my material
          </Button>
          <span className="text-xs text-muted">Answer evaluation is adaptive; weak topics are tracked automatically.</span>
        </div>
      </Card>

      {recoError && <Notice tone="error">{recoError}</Notice>}
      {reco && (
        <Card>
          <SectionTitle title="Revision suggestions" sub="Based on your weak topics and recent scores." icon={Compass} action={<Button size="sm" variant="secondary" loading={recoBusy} onClick={fetchReco}>Refresh</Button>} />
          <p className="font-bold">{reco.headline}</p>
          {reco.summary && <p className="text-sm text-muted mt-1">{reco.summary}</p>}
          <div className="mt-3 grid sm:grid-cols-2 gap-2">
            {(reco.priorities || []).map((p, i) => (
              <div key={i} className="rounded-xl border border-line px-3 py-2">
                <p className="text-sm font-semibold">{p.topic || p.subject} <span className="text-muted font-normal">· {p.minutes} min</span></p>
                <p className="text-[11px] text-muted mt-0.5">{p.why}</p>
              </div>
            ))}
          </div>
          {(reco.tasks || []).length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {reco.tasks.map((t, i) => (
                <li key={i} className="text-sm flex items-start gap-2">
                  <span className="mt-0.5 h-5 w-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                  <span><span className="font-semibold">{t.title}</span> <span className="text-muted">· {t.minutes} min</span><br /><span className="text-xs text-muted">{t.detail}</span></span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-muted mt-3">AI revision suggestion — adapt it to your own plan.</p>
        </Card>
      )}

      <Card>
        <SectionTitle
          title="Ask AI about your material"
          sub="Chat is grounded in the uploads you selected above. Clearing chat never deletes uploads, extracted text, scores or progress."
          icon={MessageCircle}
          action={<Button size="sm" variant="secondary" loading={recoBusy} onClick={fetchReco} disabled={!aiReady}>Get revision suggestions</Button>}
        />
        <Chat
          thread="lockin"
          uploadIds={selected}
          uploadCount={uploads.length}
          subject={subject}
          disabled={!aiReady}
          disabledHint="Configure OPENROUTER_API_KEY to chat about your material."
          emptyTitle="Ask a question about your uploaded pages"
          emptyText="Select uploads above, then ask for explanations, summaries, likely exam questions or corrections."
          suggestions={[
            'Summarise my uploaded material into 8 key points.',
            'What are the most likely exam questions from this material?',
            'Explain the hardest concept in my uploads in simple words.',
          ]}
          minHeightClass="min-h-[40vh]"
        />
      </Card>

      {uploads.length === 0 && (
        <Notice tone="info" icon={Info}>
          Start by uploading a photo of a textbook page or a PDF. StudySprint extracts text with OCR, detects the subject/chapter context from your selection, and lets you edit the text before generating questions.
        </Notice>
      )}
    </div>
  );
}
