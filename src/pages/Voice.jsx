import { useCallback, useState } from 'react';
import { Mic, Volume2, Keyboard, Info, Languages, UploadCloud } from 'lucide-react';
import { useApp } from '../context.jsx';
import Chat from '../components/Chat.jsx';
import UploadTray from '../components/Uploads.jsx';
import { Card, Notice, SectionTitle, Select, Chip } from '../components/ui.jsx';
import { ttsSupported, sttSupported, langForSubject } from '../speech.js';
import { UNICODE_SUBJECTS } from '../../shared/curriculum.js';

export default function Voice() {
  const { profile, config } = useApp();
  const subjects = profile?.subjects?.length ? profile.subjects : ['English'];
  const [subject, setSubject] = useState(subjects[0]);
  const [selected, setSelected] = useState([]);
  const [uploadCount, setUploadCount] = useState(0);

  const onUploadsChange = useCallback((uploads) => {
    const ids = new Set(uploads.map((u) => u.id));
    setSelected((prev) => prev.filter((id) => ids.has(id)));
    setUploadCount(uploads.length);
  }, []);

  const aiReady = config?.openrouter !== false;
  const canSpeak = ttsSupported();
  const canListen = sttSupported();
  const lang = langForSubject(subject);

  const suggestions = [
    `Ask me a viva question from my ${subject} syllabus and check my spoken answer.`,
    subject === 'Mathematics' ? 'Teach me how to solve a quadratic equation and explain each step aloud.' : `Explain the most important concept in ${subject} in simple words.`,
    `Quiz me: ask one question at a time, wait for my answer, then correct me.`,
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2"><Mic size={22} className="text-primary" /> Voice Learning</h1>
        <p className="text-sm text-muted mt-1">Speak your doubts, hear answers read aloud, edit the transcript before sending, and keep the conversation going.</p>
      </div>

      {!aiReady && (
        <Notice tone="warn" title="OpenRouter API key is not configured">
          Voice responses need <code className="font-mono text-[12px]">OPENROUTER_API_KEY</code>. Add it in Settings → Environment variables and reload.
        </Notice>
      )}

      <div className="grid lg:grid-cols-[300px_1fr] gap-4 items-start">
        <div className="space-y-4">
          <Card className="space-y-3">
            <SectionTitle title="Voice setup" icon={Languages} />
            <div>
              <p className="label mb-1.5">Subject / language</p>
              <Select value={subject} onChange={(e) => setSubject(e.target.value)} options={subjects} />
              <p className="text-[11px] text-muted mt-1.5">Speech recognition &amp; read-aloud use <span className="font-semibold">{lang}</span>{UNICODE_SUBJECTS.includes(subject) ? ' for this language subject.' : '.'}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className={`rounded-xl border px-3 py-2.5 ${canListen ? 'border-accent/40 bg-accent/10' : 'border-line bg-surface2'}`}>
                <p className="font-bold flex items-center gap-1.5"><Mic size={13} /> Microphone</p>
                <p className="text-muted mt-0.5">{canListen ? 'Speech-to-text ready' : 'Not supported in this browser'}</p>
              </div>
              <div className={`rounded-xl border px-3 py-2.5 ${canSpeak ? 'border-accent/40 bg-accent/10' : 'border-line bg-surface2'}`}>
                <p className="font-bold flex items-center gap-1.5"><Volume2 size={13} /> Read aloud</p>
                <p className="text-muted mt-0.5">{canSpeak ? 'Text-to-speech ready' : 'Not supported in this browser'}</p>
              </div>
            </div>
            {!canListen && (
              <Notice tone="info" title="Voice input unavailable">
                Your browser doesn’t support the Web Speech microphone API. You can still type questions below and use read-aloud where available. Chrome or Edge on Android/desktop works best.
              </Notice>
            )}
          </Card>

          <Card className="space-y-2.5">
            <SectionTitle title="Study material" sub="Attach pages or notes to question the AI about." icon={UploadCloud} />
            <UploadTray
              context="voice"
              selectable
              selected={selected}
              onSelectedChange={setSelected}
              onChange={onUploadsChange}
              compact
            />
            {uploadCount > 0 && <p className="text-xs text-muted">{selected.length} of {uploadCount} attached.</p>}
          </Card>

          <Card className="text-xs text-muted space-y-2">
            <p className="font-bold text-ink flex items-center gap-1.5 text-sm"><Keyboard size={15} className="text-primary" /> How voice mode works</p>
            <p>1. Tap the mic in the chat box and speak — your words appear in the text box.</p>
            <p>2. Check or correct the transcript, then press send.</p>
            <p>3. Answers are read aloud automatically; tap the speaker on any message to replay.</p>
            <p>4. Follow-up questions keep the full conversation context.</p>
          </Card>
        </div>

        <div className="min-w-0">
          <Chat
            thread="voice"
            uploadIds={selected}
            uploadCount={uploadCount}
            subject={subject}
            autoSpeak
            disabled={!aiReady}
            disabledHint="Configure OPENROUTER_API_KEY to chat with the tutor."
            emptyTitle="Start a voice study session"
            emptyText="Tap the microphone and ask your question, or type it in the box. You can edit the transcript before sending."
            suggestions={suggestions}
            minHeightClass="min-h-[58vh]"
          />
        </div>
      </div>

      <Notice tone="info" icon={Info}>
        Voice features depend on your browser. If the microphone is blocked, allow microphone permission for this site and try again.
      </Notice>
    </div>
  );
}
