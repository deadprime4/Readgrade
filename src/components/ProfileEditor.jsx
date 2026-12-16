import { useEffect, useMemo, useState } from 'react';
import { Save, Check } from 'lucide-react';
import { BOARDS, LEVELS, STREAM_NAMES, subjectsFor, normalizeProfile } from '../../shared/curriculum.js';
import { useApp } from '../context.jsx';
import { Button, Chip, Field, Input, Select } from './ui.jsx';
import { cls } from '../lib/util.js';

/**
 * Edits the student's study setup: board, academic level, stream and actual subjects.
 * `compact` renders a tighter layout for modals.
 */
export default function ProfileEditor({ initial, onSaved, compact = false, showName = false }) {
  const { notify, saveProfile } = useApp();
  const base = normalizeProfile(initial || {});
  const [board, setBoard] = useState(base.board);
  const [level, setLevel] = useState(base.level);
  const [stream, setStream] = useState(base.stream || 'Science');
  const [subjects, setSubjects] = useState(base.subjects || []);
  const [name, setName] = useState(base.name || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const isPuc = level !== 'Class 10';
  const available = useMemo(() => subjectsFor(level, stream), [level, stream]);

  // When level/stream changes, keep only subjects that still exist in the new list.
  useEffect(() => {
    setSubjects((prev) => {
      const kept = prev.filter((s) => available.includes(s));
      return kept.length ? kept : available.slice(0, Math.min(4, available.length));
    });
  }, [available]);

  const toggle = (s) => {
    setSubjects((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  async function save() {
    setError('');
    if (!subjects.length) { setError('Select at least one subject.'); return; }
    if (showName && name.trim().length < 2) { setError('Please enter your name.'); return; }
    setSaving(true);
    try {
      const payload = { board, level, stream: isPuc ? stream : null, subjects };
      if (showName) payload.name = name.trim();
      const data = await saveProfile(payload);
      notify('Study setup saved.', 'success', 1800);
      onSaved?.(data);
    } catch (err) {
      setError(err?.message || 'Could not save your study setup.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={cls('space-y-4', compact && 'space-y-3.5')}>
      {showName && (
        <Field label="Full name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" maxLength={80} />
        </Field>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Education board">
          <Select value={board} onChange={(e) => setBoard(e.target.value)} options={BOARDS} />
        </Field>
        <Field label="Academic level">
          <Select value={level} onChange={(e) => setLevel(e.target.value)} options={LEVELS} />
        </Field>
      </div>

      {isPuc && (
        <Field label="Stream">
          <div className="flex flex-wrap gap-2">
            {STREAM_NAMES.map((s) => (
              <Chip key={s} active={stream === s} onClick={() => setStream(s)}>{s}</Chip>
            ))}
          </div>
        </Field>
      )}

      <Field
        label="Your subjects"
        hint={`${subjects.length} selected · tap to add or remove. These power Practice, Tutor, Notes and Textbook Solutions.`}
      >
        <div className="flex flex-wrap gap-2">
          {available.map((s) => (
            <Chip key={s} active={subjects.includes(s)} onClick={() => toggle(s)}>
              {subjects.includes(s) ? <Check size={13} /> : null} {s}
            </Chip>
          ))}
        </div>
      </Field>

      {error && <p className="text-xs text-danger">{error}</p>}
      <div className="flex justify-end">
        <Button onClick={save} loading={saving} icon={Save}>Save study setup</Button>
      </div>
    </div>
  );
}
