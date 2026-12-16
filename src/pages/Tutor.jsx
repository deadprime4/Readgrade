import { useCallback, useMemo, useState } from 'react';
import { Bot, Paperclip, Volume2, VolumeX, Lightbulb, GraduationCap } from 'lucide-react';
import { useApp } from '../context.jsx';
import Chat from '../components/Chat.jsx';
import UploadTray from '../components/Uploads.jsx';
import { Card, Chip, Notice, SectionTitle, Select } from '../components/ui.jsx';

const MODES = [
  { id: 'simple', label: 'Explain simply', prompt: 'Explain the topic in simple words with an everyday example.' },
  { id: 'detailed', label: 'In detail', prompt: 'Explain the topic in detail with definitions, key points and examples.' },
  { id: 'steps', label: 'Solve step by step', prompt: 'Solve this step by step and show each step clearly: ' },
  { id: 'examples', label: 'Give examples', prompt: 'Give 3 clear examples of the topic and explain each one.' },
  { id: 'quiz', label: 'Generate questions', prompt: 'Generate 5 practice questions on the topic with answers.' },
  { id: 'revise', label: 'Revision plan', prompt: 'Give me a quick revision plan and the most important points for the topic.' },
];

export default function Tutor() {
  const { profile, config } = useApp();
  const subjects = profile?.subjects?.length ? profile.subjects : ['English'];
  const [subject, setSubject] = useState(subjects[0]);
  const [mode, setMode] = useState('simple');
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [selected, setSelected] = useState([]);
  const [uploadCount, setUploadCount] = useState(0);

  const onUploadsChange = useCallback((uploads) => {
    const ids = new Set(uploads.map((u) => u.id));
    setSelected((prev) => prev.filter((id) => ids.has(id)));
    setUploadCount(uploads.length);
  }, []);

  const activeMode = MODES.find((m) => m.id === mode);
  const suggestions = useMemo(() => {
    const s = [
      `${activeMode.prompt} ${subject === 'Sanskrit' || subject === 'Kannada' || subject === 'Hindi' ? '(answer in the same language when the question is in it)' : ''}`.trim() + ` [${subject}]`,
      `Teach me the most important concepts in my ${profile?.level || ''} ${subject} syllabus.`,
      `Solve this step by step: `,
      `I got this question wrong in practice — help me understand it: `,
    ];
    return s;
  }, [activeMode, subject, profile]);

  const aiReady = config?.openrouter !== false;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2"><Bot size={22} className="text-primary" /> AI Tutor</h1>
        <p className="text-sm text-muted mt-1">Ask doubts, learn topics simply or in detail, solve maths step by step, generate questions or revise — with your uploaded textbooks as context.</p>
      </div>

      {!aiReady && (
        <Notice tone="warn" title="OpenRouter API key is not configured on the server">
          The tutor needs <code className="font-mono text-[12px]">OPENROUTER_API_KEY</code>. Add it in Settings → Environment variables, then reload.
        </Notice>
      )}

      <div className="grid lg:grid-cols-[320px_1fr] gap-4 items-start">
        <div className="space-y-4">
          <Card className="space-y-3.5">
            <SectionTitle title="Tutor settings" icon={Lightbulb} />
            <div>
              <p className="label mb-1.5">Subject</p>
              <Select value={subject} onChange={(e) => setSubject(e.target.value)} options={subjects} />
            </div>
            <div>
              <p className="label mb-1.5">Teaching style</p>
              <div className="flex flex-wrap gap-2">
                {MODES.map((m) => (
                  <Chip key={m.id} active={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</Chip>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAutoSpeak((v) => !v)}
              className="flex items-center justify-between w-full rounded-xl border border-line bg-surface2 px-3 py-2.5 text-sm font-semibold"
            >
              <span className="flex items-center gap-2">{autoSpeak ? <Volume2 size={16} className="text-primary" /> : <VolumeX size={16} className="text-muted" />} Read answers aloud</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${autoSpeak ? 'bg-primary/15 text-primary' : 'bg-surface text-muted'}`}>{autoSpeak ? 'On' : 'Off'}</span>
            </button>
          </Card>

          <Card className="space-y-2.5">
            <SectionTitle title="Textbook context" sub="Select uploads the tutor should read." icon={Paperclip} />
            <UploadTray
              context="tutor"
              selectable
              selected={selected}
              onSelectedChange={setSelected}
              onChange={onUploadsChange}
              compact
              emptyHint="Upload textbook pages, question papers or notes (images/PDF). OCR extracts the text; you can fix it before selecting."
            />
            {uploadCount > 0 && (
              <p className="text-xs text-muted">{selected.length} of {uploadCount} upload{uploadCount > 1 ? 's' : ''} attached to your next question. Images and PDFs are sent with the message.</p>
            )}
          </Card>

          <Notice tone="ai" title="Study support, not an official answer key">
            AI responses can make mistakes. Use them to understand concepts, then confirm with your textbook or teacher.
          </Notice>
        </div>

        <div className="min-w-0">
          <Chat
            thread="tutor"
            uploadIds={selected}
            uploadCount={uploadCount}
            subject={subject}
            autoSpeak={autoSpeak}
            disabled={!aiReady}
            disabledHint="Configure OPENROUTER_API_KEY to chat with the tutor."
            emptyTitle="What would you like to learn?"
            emptyText="Type a question, pick a suggestion below, or use the mic button to speak. Follow-ups keep full context."
            suggestions={suggestions}
            minHeightClass="min-h-[58vh]"
          />
          <p className="text-[11px] text-muted mt-2 flex items-center gap-1.5"><GraduationCap size={13} /> Chat history is saved privately to your account. Clearing chat keeps your uploads and progress.</p>
        </div>
      </div>
    </div>
  );
}
