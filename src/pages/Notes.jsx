import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus, Search, Pin, PinOff, Trash2, Copy, Download, Printer, Sparkles, NotebookPen, X, Eye, Save,
  UploadCloud, ChevronLeft, FileText, Tag, ScanText, Pencil, Check, RefreshCw, Lightbulb,
} from 'lucide-react';
import { get, post, patch, del } from '../api.js';
import { useApp } from '../context.jsx';
import UploadTray from '../components/Uploads.jsx';
import {
  Button, Card, Chip, EmptyState, Field, Input, Markdown, Notice, SectionTitle, Select, Spinner, Skeleton, Textarea,
} from '../components/ui.jsx';
import { mdToHtml } from '../lib/markdown.js';
import { cls, timeAgo, truncate } from '../lib/util.js';

const AI_MODES = [
  { id: 'chapter', label: 'Chapter notes' },
  { id: 'revision', label: 'Quick revision sheet' },
  { id: 'detailed', label: 'Detailed explanation' },
  { id: 'important_questions', label: 'Important questions' },
  { id: 'simplified', label: 'Simplified summary' },
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function draftToContent(d) {
  let content = d?.content || '';
  if (Array.isArray(d?.keyFormulas) && d.keyFormulas.length) {
    content += '\n\n## Key formulas and facts\n' + d.keyFormulas.map((f) => `- ${f}`).join('\n');
  }
  if (Array.isArray(d?.questions) && d.questions.length) {
    content += '\n\n## Important questions\n' + d.questions.map((x, i) => `${i + 1}. ${x}`).join('\n');
  }
  return content.trim();
}

function printHtml(title, bodyHtml) {
  const w = window.open('', '_blank', 'noopener,width=900,height=1000');
  if (!w) return false;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font-family:system-ui,-apple-system,'Segoe UI','Noto Sans','Noto Sans Kannada','Noto Sans Devanagari',sans-serif;line-height:1.6;color:#111;padding:28px;max-width:820px;margin:0 auto}
    h1{font-size:22px;margin:0 0 6px} h2{font-size:17px;margin:20px 0 6px} h3{font-size:15px;margin:16px 0 4px}
    p{margin:8px 0} li{margin:4px 0} pre{white-space:pre-wrap;background:#f4f5f7;padding:10px;border-radius:8px}
    blockquote{border-left:3px solid #bbb;margin:8px 0;padding-left:10px;color:#444} .meta{color:#555;font-size:13px;margin-bottom:12px}
  </style></head><body>${bodyHtml}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch { /* ignore */ } }, 350);
  return true;
}

function downloadText(filename, text, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function Notes() {
  const { profile, notify } = useApp();
  const subjects = useMemo(() => {
    const list = Array.isArray(profile?.subjects) ? profile.subjects : [];
    return list.length ? list : ['General'];
  }, [profile]);

  const [q, setQ] = useState('');
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listErr, setListErr] = useState('');

  const [activeId, setActiveId] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState({ title: '', subject: subjects[0], chapter: '', tags: '', content: '' });
  const [pane, setPane] = useState('write');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(0);
  const contentRef = useRef(null);

  const [aiOpen, setAiOpen] = useState(false);
  const [ai, setAi] = useState({ mode: 'chapter', subject: subjects[0], chapter: '', topic: '' });
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiDraft, setAiDraft] = useState(null);
  const [aiModel, setAiModel] = useState('');
  const [aiUploads, setAiUploads] = useState([]);
  const [uploads, setUploads] = useState([]);

  const subjectOptions = useMemo(() => {
    const set = new Set(subjects);
    if (draft.subject) set.add(draft.subject);
    if (ai.subject) set.add(ai.subject);
    return [...set];
  }, [subjects, draft.subject, ai.subject]);

  const load = useCallback(async (search) => {
    setLoading(true);
    setListErr('');
    try {
      const d = await get(`/notes?q=${encodeURIComponent(search || '')}`);
      setNotes(Array.isArray(d.notes) ? d.notes : []);
    } catch (e) {
      setListErr(e.message || 'Could not load your notes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(q), q ? 280 : 0);
    return () => clearTimeout(t);
  }, [q, load]);

  useEffect(() => {
    if (!subjectOptions.includes(ai.subject)) setAi((a) => ({ ...a, subject: subjectOptions[0] || '' }));
  }, [subjectOptions, ai.subject]);

  const resetAi = () => {
    setAiDraft(null);
    setAiError('');
  };

  const openNote = (n) => {
    setActiveId(n.id);
    setDraft({
      title: n.title || '',
      subject: n.subject || subjects[0] || '',
      chapter: n.chapter || '',
      tags: Array.isArray(n.tags) ? n.tags.join(', ') : '',
      content: n.content || '',
    });
    setEditorOpen(true);
    setPane('write');
    setSavedAt(0);
    resetAi();
  };

  const newNote = () => {
    setActiveId(null);
    setDraft({ title: '', subject: subjects[0] || '', chapter: '', tags: '', content: '' });
    setEditorOpen(true);
    setPane('write');
    setSavedAt(0);
    setAiUploads([]);
    resetAi();
    setAi((a) => ({ ...a, subject: subjects[0] || '' }));
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setActiveId(null);
    resetAi();
  };

  const save = async () => {
    if (!draft.title.trim() && !draft.content.trim()) {
      notify('Add a title or some content before saving.', 'warn');
      return;
    }
    const payload = {
      title: draft.title.trim() || 'Untitled note',
      subject: draft.subject.trim(),
      chapter: draft.chapter.trim(),
      tags: draft.tags.split(',').map((t) => t.trim()).filter(Boolean),
      content: draft.content,
    };
    setSaving(true);
    try {
      const wasNew = !activeId;
      const d = activeId ? await patch(`/notes/${activeId}`, payload) : await post('/notes', payload);
      const note = d.note || d;
      if (note?.id) setActiveId(note.id);
      setSavedAt(Date.now());
      notify(wasNew ? 'Note created.' : 'Note saved.', 'ok');
      await load(q);
    } catch (e) {
      notify(e.message || 'Could not save the note. Your text is still here — try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const removeNote = async (n) => {
    if (!window.confirm(`Delete "${n.title || 'Untitled note'}"? This cannot be undone.`)) return;
    try {
      await del(`/notes/${n.id}`);
      if (activeId === n.id) {
        setActiveId(null);
        setEditorOpen(false);
      }
      notify('Note deleted.', 'ok');
      await load(q);
    } catch (e) {
      notify(e.message || 'Could not delete the note.', 'error');
    }
  };

  const togglePin = async (n) => {
    try {
      await patch(`/notes/${n.id}`, { pinned: !n.pinned });
      setNotes((prev) => prev.map((x) => (x.id === n.id ? { ...x, pinned: n.pinned ? 0 : 1 } : x)));
      await load(q);
    } catch (e) {
      notify(e.message || 'Could not update the note.', 'error');
    }
  };

  const copyText = async (text, msg) => {
    try {
      await navigator.clipboard.writeText(text || '');
      notify(msg || 'Copied to clipboard.', 'ok');
    } catch {
      notify('Clipboard is not available in this browser.', 'warn');
    }
  };

  const exportMd = (n) => {
    const meta = [n.subject, n.chapter].filter(Boolean).join(' · ');
    const md = `# ${n.title || 'Untitled note'}\n${meta ? `_${meta}_\n` : ''}\n${n.content || ''}\n`;
    const safe = (n.title || 'note').replace(/[^\p{L}\p{N}\-_ ]+/gu, '').trim() || 'note';
    downloadText(`${safe}.md`, md);
  };

  const printNote = (n) => {
    const meta = [n.subject, n.chapter].filter(Boolean).join(' · ');
    const ok = printHtml(
      n.title || 'StudySprint note',
      `<h1>${esc(n.title || 'Untitled note')}</h1>${meta ? `<div class="meta">${esc(meta)}</div>` : ''}${mdToHtml(n.content || '')}`,
    );
    if (!ok) notify('Allow pop-ups to print or save this note as PDF.', 'warn');
  };

  const selectedSource = useMemo(() => {
    return uploads
      .filter((u) => aiUploads.includes(u.id) && u.extracted_text)
      .map((u) => u.extracted_text)
      .join('\n\n')
      .slice(0, 48000);
  }, [uploads, aiUploads]);

  const generate = async () => {
    if (!ai.chapter.trim() && !ai.topic.trim() && !selectedSource) {
      setAiError('Enter a chapter or topic name (or attach uploaded pages) first.');
      return;
    }
    setAiBusy(true);
    setAiError('');
    setAiDraft(null);
    try {
      const d = await post('/ai/notes', {
        mode: ai.mode,
        subject: ai.subject,
        chapter: ai.chapter.trim(),
        topic: ai.topic.trim(),
        sourceText: selectedSource,
        save: false,
      });
      if (!d?.draft) throw new Error('The AI response did not include a note draft.');
      setAiDraft(d.draft);
      setAiModel(d.model || '');
    } catch (e) {
      setAiError(e.message || 'Could not generate notes right now.');
    } finally {
      setAiBusy(false);
    }
  };

  const insertDraft = (replace) => {
    if (!aiDraft) return;
    const content = draftToContent(aiDraft);
    setDraft((d) => ({
      ...d,
      title: d.title || aiDraft.title || '',
      chapter: d.chapter || ai.chapter.trim() || '',
      subject: d.subject || ai.subject || '',
      content: replace ? content : [d.content, content].filter(Boolean).join('\n\n'),
    }));
    setPane('write');
    resetAi();
    notify('AI draft added to the editor. Review it before saving.', 'ok');
  };

  const saveDraftAsNote = async () => {
    if (!aiDraft) return;
    setAiBusy(true);
    try {
      const content = draftToContent(aiDraft);
      const d = await post('/notes', {
        title: aiDraft.title || `${ai.subject || 'Study'} notes`,
        subject: ai.subject || '',
        chapter: ai.chapter.trim() || ai.topic.trim() || '',
        tags: Array.isArray(aiDraft.tags) ? aiDraft.tags : [],
        content,
      });
      const note = d.note || d;
      notify('Saved as a new note.', 'ok');
      await load(q);
      if (note?.id) {
        setActiveId(note.id);
        setDraft({
          title: note.title || '', subject: note.subject || '', chapter: note.chapter || '',
          tags: Array.isArray(note.tags) ? note.tags.join(', ') : '', content: note.content || '',
        });
        resetAi();
      }
    } catch (e) {
      notify(e.message || 'Could not save the draft as a note.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const insertOcrText = (u) => {
    const text = (u.extracted_text || '').trim();
    if (!text) return;
    setDraft((d) => ({
      ...d,
      title: d.title || (u.filename || u.name || 'Imported notes').replace(/\.[a-z0-9]+$/i, ''),
      content: [d.content, text].filter(Boolean).join('\n\n'),
    }));
    setPane('write');
    notify(`Inserted ${text.length.toLocaleString()} characters of extracted text.`, 'ok');
  };

  const aiDraftContent = useMemo(() => draftToContent(aiDraft), [aiDraft]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <NotebookPen className="h-6 w-6 text-brand-600" /> Notes
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Write, organize, search, revise and export your study notes.
          </p>
        </div>
        <Button onClick={newNote}><Plus className="h-4 w-4" /> New note</Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[340px,minmax(0,1fr)]">
        {/* ------------------------------- list pane ------------------------------- */}
        <div className={cls('space-y-3', editorOpen && 'hidden lg:block')}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search notes, subjects, tags…"
              className="pl-9"
              aria-label="Search notes"
            />
          </div>

          {listErr && (
            <Notice tone="error" title="Could not load notes">
              {listErr}
              <div className="mt-2">
                <Button size="sm" variant="secondary" onClick={() => load(q)}><RefreshCw className="h-3.5 w-3.5" /> Retry</Button>
              </div>
            </Notice>
          )}

          {loading ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full" />)}
            </div>
          ) : notes.length === 0 ? (
            <EmptyState
              icon={NotebookPen}
              title={q ? 'No notes match your search' : 'No notes yet'}
              text={q ? 'Try a different keyword or clear the search.' : 'Create your first note, or let AI draft chapter notes for you.'}
              action={!q ? <Button onClick={newNote}><Plus className="h-4 w-4" /> Create a note</Button> : null}
            />
          ) : (
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n.id}>
                  <div
                    className={cls(
                      'group rounded-2xl border bg-white p-3 shadow-sm transition hover:shadow-md dark:bg-slate-900',
                      activeId === n.id
                        ? 'border-brand-400 ring-2 ring-brand-100 dark:border-brand-500 dark:ring-brand-900/40'
                        : 'border-slate-200/80 dark:border-slate-800',
                    )}
                  >
                    <button type="button" onClick={() => openNote(n)} className="w-full text-left">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold leading-snug text-slate-800 dark:text-slate-100 line-clamp-2">
                          {n.title || 'Untitled note'}
                        </p>
                        {n.pinned ? <Pin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500" /> : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {[n.subject, n.chapter].filter(Boolean).join(' · ') || 'General'}
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400 line-clamp-2">
                        {truncate((n.content || '').replace(/[#*>\-`]/g, ' ').replace(/\s+/g, ' ').trim(), 140) || 'No content yet'}
                      </p>
                      {Array.isArray(n.tags) && n.tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {n.tags.slice(0, 4).map((t, i) => <Chip key={i}>{t}</Chip>)}
                        </div>
                      )}
                      <p className="mt-1.5 text-[11px] text-slate-400">
                        Updated {timeAgo(n.updated_at || n.created_at)}
                      </p>
                    </button>
                    <div className="mt-2 flex items-center gap-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                      <Button size="sm" variant="ghost" onClick={() => togglePin(n)} title={n.pinned ? 'Unpin note' : 'Pin note'} aria-label={n.pinned ? 'Unpin note' : 'Pin note'}>
                        {n.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => copyText(n.content, 'Note copied.')} title="Copy note" aria-label="Copy note">
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => exportMd(n)} title="Export as Markdown" aria-label="Export note as Markdown">
                        <Download className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => printNote(n)} title="Print or save as PDF" aria-label="Print or save note as PDF">
                        <Printer className="h-3.5 w-3.5" />
                      </Button>
                      <span className="flex-1" />
                      <Button size="sm" variant="ghost" onClick={() => removeNote(n)} title="Delete note" aria-label="Delete note" className="text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-900/20">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* ------------------------------ editor pane ------------------------------ */}
        <div className={cls(!editorOpen && 'hidden lg:block')}>
          {!editorOpen ? (
            <Card className="flex h-full min-h-[420px] flex-col items-center justify-center p-8 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-300">
                <FileText className="h-7 w-7" />
              </div>
              <h2 className="text-lg font-semibold">Select a note or start a new one</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
                Your notes are saved to your account and stay available across devices. Use AI to draft chapter notes, revision sheets and important questions.
              </p>
              <div className="mt-4">
                <Button onClick={newNote}><Plus className="h-4 w-4" /> New note</Button>
              </div>
            </Card>
          ) : (
            <Card className="p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={closeEditor}
                  className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-700 lg:hidden dark:text-slate-400 dark:hover:text-slate-200"
                >
                  <ChevronLeft className="h-4 w-4" /> Back to list
                </button>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold flex items-center gap-2">
                    <Pencil className="h-4 w-4 text-brand-600" />
                    {activeId ? 'Edit note' : 'New note'}
                  </h2>
                  {savedAt > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <Check className="h-3.5 w-3.5" /> Saved
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setAiOpen((v) => !v)}>
                    <Sparkles className="h-4 w-4" /> AI generate
                  </Button>
                  <Button onClick={save} loading={saving} size="sm">
                    <Save className="h-4 w-4" /> {activeId ? 'Save changes' : 'Save note'}
                  </Button>
                </div>
              </div>

              {aiOpen && (
                <div className="mb-4 rounded-2xl border border-brand-200 bg-brand-50/50 p-3 dark:border-brand-900/60 dark:bg-brand-900/10 sm:p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-brand-800 dark:text-brand-200">
                      <Sparkles className="h-4 w-4" /> Generate study notes with AI
                    </h3>
                    <button type="button" onClick={() => setAiOpen(false)} className="rounded-full p-1 text-slate-500 hover:bg-white/60 dark:hover:bg-slate-800" aria-label="Close AI panel">
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="What should AI write?">
                      <Select value={ai.mode} onChange={(e) => setAi((a) => ({ ...a, mode: e.target.value }))}>
                        {AI_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                      </Select>
                    </Field>
                    <Field label="Subject">
                      <Select value={ai.subject} onChange={(e) => setAi((a) => ({ ...a, subject: e.target.value }))}>
                        {subjectOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                      </Select>
                    </Field>
                    <Field label="Chapter">
                      <Input value={ai.chapter} onChange={(e) => setAi((a) => ({ ...a, chapter: e.target.value }))} placeholder="e.g. Chemical Reactions and Equations" />
                    </Field>
                    <Field label="Topic or focus (optional)">
                      <Input value={ai.topic} onChange={(e) => setAi((a) => ({ ...a, topic: e.target.value }))} placeholder="e.g. balancing equations, types of reactions" />
                    </Field>
                  </div>

                  <div className="mt-3">
                    <p className="mb-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                      Optional: base the notes on uploaded textbook pages, handwritten notes or PDFs (OCR text). Select the uploads to use:
                    </p>
                    <UploadTray
                      context="notes"
                      selectable
                      selected={aiUploads}
                      onSelectedChange={setAiUploads}
                      onChange={setUploads}
                      compact
                      emptyHint="Add images or PDFs to extract text with OCR."
                    />
                  </div>

                  {aiError && (
                    <div className="mt-3">
                      <Notice tone="error" title="AI generation failed">{aiError}</Notice>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button onClick={generate} loading={aiBusy} size="sm">
                      <Sparkles className="h-4 w-4" /> {aiBusy ? 'Generating…' : 'Generate notes'}
                    </Button>
                    {aiModel && <span className="text-[11px] text-slate-500 dark:text-slate-400">Model: {aiModel}</span>}
                  </div>

                  {aiDraft && (
                    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold">{aiDraft.title || 'Generated draft'}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button size="sm" variant="secondary" onClick={() => copyText(aiDraftContent, 'AI draft copied.')}>
                            <Copy className="h-3.5 w-3.5" /> Copy
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => insertDraft(true)}>
                            <Download className="h-3.5 w-3.5" /> Replace editor content
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => insertDraft(false)}>
                            <Plus className="h-3.5 w-3.5" /> Add to editor
                          </Button>
                          <Button size="sm" onClick={saveDraftAsNote} loading={aiBusy}>
                            <Save className="h-3.5 w-3.5" /> Save as new note
                          </Button>
                        </div>
                      </div>
                      <div className="max-h-72 overflow-y-auto rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950/50">
                        <Markdown text={aiDraftContent} />
                      </div>
                      {Array.isArray(aiDraft.tags) && aiDraft.tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {aiDraft.tags.map((t, i) => <Chip key={i}>{t}</Chip>)}
                        </div>
                      )}
                      <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                        AI-generated draft — review and correct it before relying on it for exams. Nothing is saved until you save or choose “Save as new note”.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field label="Title">
                    <Input value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} placeholder="e.g. The Human Eye – revision notes" />
                  </Field>
                </div>
                <Field label="Subject">
                  <Select value={draft.subject} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}>
                    {subjectOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                  </Select>
                </Field>
                <Field label="Chapter">
                  <Input value={draft.chapter} onChange={(e) => setDraft((d) => ({ ...d, chapter: e.target.value }))} placeholder="Chapter name" />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Tags (comma separated)">
                    <div className="relative">
                      <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input value={draft.tags} onChange={(e) => setDraft((d) => ({ ...d, tags: e.target.value }))} placeholder="formulas, exam, revision" className="pl-9" />
                    </div>
                  </Field>
                </div>
              </div>

              <div className="mt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800" role="tablist" aria-label="Editor mode">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={pane === 'write'}
                      onClick={() => setPane('write')}
                      className={cls('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                        pane === 'write' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400')}
                    >
                      <Pencil className="h-3.5 w-3.5" /> Write
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={pane === 'preview'}
                      onClick={() => setPane('preview')}
                      className={cls('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                        pane === 'preview' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400')}
                    >
                      <Eye className="h-3.5 w-3.5" /> Preview
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button size="sm" variant="ghost" onClick={() => copyText(draft.content, 'Note content copied.')}>
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => exportMd({ ...draft, title: draft.title || 'note' })}>
                      <Download className="h-3.5 w-3.5" /> .md
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => {
                      const meta = [draft.subject, draft.chapter].filter(Boolean).join(' · ');
                      const ok = printHtml(draft.title || 'StudySprint note', `<h1>${esc(draft.title || 'Untitled note')}</h1>${meta ? `<div class="meta">${esc(meta)}</div>` : ''}${mdToHtml(draft.content || '')}`);
                      if (!ok) notify('Allow pop-ups to print or save this note as PDF.', 'warn');
                    }}>
                      <Printer className="h-3.5 w-3.5" /> Print / PDF
                    </Button>
                  </div>
                </div>

                {pane === 'write' ? (
                  <Textarea
                    ref={contentRef}
                    value={draft.content}
                    onChange={(e) => setDraft((d) => ({ ...d, content: e.target.value }))}
                    rows={16}
                    placeholder={'Write your notes here…\n\nMarkdown works: # headings, **bold**, - bullet lists, 1. numbered lists, > quotes.'}
                    className="min-h-[320px] font-mono text-[13px] leading-relaxed"
                  />
                ) : (
                  <div className="min-h-[320px] rounded-2xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                    {draft.content.trim() ? <Markdown text={draft.content} /> : <p className="text-sm text-slate-400">Nothing to preview yet — write some content first.</p>}
                  </div>
                )}
              </div>

              <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <ScanText className="h-4 w-4 text-brand-600" /> Import text from handwritten or printed notes (OCR)
                </div>
                <UploadTray
                  context="notes"
                  onChange={setUploads}
                  compact
                  emptyHint="Upload photos of your notes or a PDF — OCR extracts the text, then insert it below."
                />
                {uploads.some((u) => (u.extracted_text || '').trim()) && (
                  <ul className="mt-2 space-y-1.5">
                    {uploads.filter((u) => (u.extracted_text || '').trim()).slice(0, 8).map((u) => (
                      <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {(u.filename || u.name || 'Upload')} · {(u.extracted_text || '').length.toLocaleString()} chars extracted
                        </span>
                        <Button size="sm" variant="secondary" onClick={() => insertOcrText(u)}>
                          <Plus className="h-3.5 w-3.5" /> Insert text
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {activeId && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Changes are saved only when you press Save.</p>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-900/20" onClick={() => {
                      const n = notes.find((x) => x.id === activeId) || { id: activeId, title: draft.title };
                      removeNote(n);
                    }}>
                      <Trash2 className="h-3.5 w-3.5" /> Delete note
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
