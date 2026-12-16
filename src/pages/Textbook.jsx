import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen, Sparkles, Copy, Printer, Download, Info, AlertTriangle, CheckCircle2, FileUp, ScanText,
  GraduationCap, RefreshCw, ListChecks, Languages, ChevronDown, LibraryBig, UploadCloud,
} from 'lucide-react';
import { post } from '../api.js';
import { useApp } from '../context.jsx';
import UploadTray from '../components/Uploads.jsx';
import {
  Button, Card, Chip, EmptyState, Field, Input, Markdown, Notice, SectionTitle, Select, Spinner, Skeleton, Textarea,
} from '../components/ui.jsx';
import { BOARDS, LEVELS, STREAM_NAMES, subjectsFor } from '../../shared/curriculum.js';
import { cls, timeAgo } from '../lib/util.js';
import { mdToHtml } from '../lib/markdown.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function isPuc(level) {
  return level !== 'Class 10';
}

function buildPlainText(r) {
  const lines = [];
  lines.push('AI-GENERATED ANSWERS — NOT OFFICIALLY VERIFIED');
  lines.push([r.board, r.level, r.subject].filter(Boolean).join(' | '));
  const meta = [r.textbook && `Textbook: ${r.textbook}`, r.chapter && `Chapter: ${r.chapter}`, r.exercise && `Exercise: ${r.exercise}`].filter(Boolean);
  if (meta.length) lines.push(meta.join(' | '));
  lines.push('');
  for (const s of r.sections || []) {
    if (s.heading) lines.push(s.heading);
    if (s.instructions) lines.push(`(${s.instructions})`);
    lines.push('');
    for (const it of s.items || []) {
      lines.push(`${it.number ? `${it.number}. ` : ''}${it.question}`);
      lines.push(`Answer: ${it.answer}`);
      if (Array.isArray(it.steps) && it.steps.length) {
        lines.push('Steps:');
        it.steps.forEach((st, i) => lines.push(`  ${i + 1}. ${st}`));
      }
      if (Array.isArray(it.alternatives) && it.alternatives.length) {
        lines.push('Other acceptable answers:');
        it.alternatives.forEach((a) => lines.push(`  • ${a}`));
      }
      lines.push('');
    }
    lines.push('');
  }
  if (Array.isArray(r.notes) && r.notes.length) {
    lines.push('Notes:');
    r.notes.forEach((n) => lines.push(`• ${n}`));
    lines.push('');
  }
  if (r.disclaimer) lines.push(r.disclaimer);
  return lines.join('\n');
}

function buildPrintHtml(r) {
  const parts = [];
  parts.push(`<h1>${esc(r.subject || 'Textbook Solutions')}${r.chapter ? ` — ${esc(r.chapter)}` : ''}</h1>`);
  parts.push(`<div class="meta">${esc([r.board, r.level, r.subject].filter(Boolean).join(' · '))}${r.textbook ? ` · ${esc(r.textbook)}` : ''}${r.exercise ? ` · ${esc(r.exercise)}` : ''}</div>`);
  parts.push('<div class="meta" style="color:#b45309"><strong>AI-generated answers — not officially verified.</strong> Cross-check with your textbook.</div>');
  for (const s of r.sections || []) {
    if (s.heading) parts.push(`<h2>${esc(s.heading)}</h2>`);
    if (s.instructions) parts.push(`<p><em>${esc(s.instructions)}</em></p>`);
    for (const it of s.items || []) {
      parts.push(`<p><strong>${esc(it.number ? `${it.number}. ` : '')}</strong>${esc(it.question).replace(/\n/g, '<br>')}</p>`);
      parts.push(`<h3>Answer</h3>`);
      parts.push(mdToHtmlSafe(it.answer));
      if (Array.isArray(it.steps) && it.steps.length) {
        parts.push('<h3>Steps</h3><ol>');
        it.steps.forEach((st) => parts.push(`<li>${mdToHtmlInline(st)}</li>`));
        parts.push('</ol>');
      }
      if (Array.isArray(it.alternatives) && it.alternatives.length) {
        parts.push('<h3>Other acceptable answers</h3><ul>');
        it.alternatives.forEach((a) => parts.push(`<li>${mdToHtmlInline(a)}</li>`));
        parts.push('</ul>');
      }
    }
  }
  if (Array.isArray(r.notes) && r.notes.length) {
    parts.push('<h3>Notes</h3><ul>');
    r.notes.forEach((n) => parts.push(`<li>${esc(n)}</li>`));
    parts.push('</ul>');
  }
  if (r.disclaimer) parts.push(`<div class="meta">${esc(r.disclaimer)}</div>`);
  return parts.join('\n');
}

const mdToHtmlSafe = (s) => mdToHtml(s);
const mdToHtmlInline = (s) => mdToHtml(s).replace(/^<p>/, '').replace(/<\/p>\s*$/, '');

function openPrintWindow(title, bodyHtml) {
  const w = window.open('', '_blank', 'noopener,width=900,height=1000');
  if (!w) return false;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font-family:system-ui,-apple-system,'Segoe UI','Noto Sans','Noto Sans Kannada','Noto Sans Devanagari','Noto Sans Tamil','Noto Sans Telugu',sans-serif;line-height:1.7;color:#111;padding:28px;max-width:840px;margin:0 auto}
    h1{font-size:22px;margin:0 0 6px} h2{font-size:18px;margin:22px 0 6px;border-bottom:1px solid #ddd;padding-bottom:4px} h3{font-size:14px;margin:14px 0 4px;text-transform:uppercase;letter-spacing:.04em;color:#555}
    p{margin:8px 0} li{margin:4px 0} .meta{color:#555;font-size:13px;margin-bottom:10px}
    blockquote{border-left:3px solid #bbb;margin:8px 0;padding-left:10px;color:#444} pre{white-space:pre-wrap;background:#f4f5f7;padding:10px;border-radius:8px}
    @media print{body{padding:0}}
  </style></head><body>${bodyHtml}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch { /* ignore */ } }, 350);
  return true;
}

async function copyText(text, notify, msg) {
  try {
    await navigator.clipboard.writeText(text || '');
    notify(msg || 'Copied to clipboard.', 'success');
  } catch {
    notify('Clipboard is not available in this browser.', 'warn');
  }
}

export default function Textbook() {
  const { profile, config, notify } = useApp();
  const puc = isPuc(profile?.level || LEVELS[0]);

  const [form, setForm] = useState(() => {
    const lvl = profile?.level || LEVELS[0];
    return {
      board: profile?.board || BOARDS[0],
      level: lvl,
      stream: profile?.stream || STREAM_NAMES[0],
      subject: subjectsFor(lvl, profile?.stream)[0] || '',
      customSubject: '',
      textbook: '',
      chapter: '',
      exercise: '',
      questions: '',
    };
  });

  const subjectList = useMemo(
    () => subjectsFor(form.level, form.stream),
    [form.level, form.stream],
  );

  useEffect(() => {
    if (!subjectList.includes(form.subject)) {
      setForm((f) => ({ ...f, subject: subjectList[0] || '' }));
    }
  }, [subjectList, form.subject]);

  const [uploads, setUploads] = useState([]);
  const [selectedUploads, setSelectedUploads] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [completedAt, setCompletedAt] = useState(null);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const sourceText = useMemo(() => {
    return (Array.isArray(uploads) ? uploads : [])
      .filter((u) => selectedUploads.includes(u.id) && (u.extracted_text || '').trim())
      .map((u) => u.extracted_text)
      .join('\n\n')
      .slice(0, 48000);
  }, [uploads, selectedUploads]);

  const subject = form.customSubject.trim() || form.subject;

  const submit = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    setError('');
    if (!form.questions.trim()) {
      setError('Paste or type the exercise questions exactly as they appear in your textbook (with their numbering). This keeps the original question text and structure intact.');
      return;
    }
    if (!subject) {
      setError('Select or enter a subject.');
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const d = await post('/textbook/solutions', {
        board: form.board,
        level: form.level,
        stream: form.level !== 'Class 10' ? form.stream : undefined,
        subject,
        textbook: form.textbook.trim(),
        chapter: form.chapter.trim(),
        exercise: form.exercise.trim(),
        questions: form.questions,
        sourceText,
      });
      setResult(d);
      setCompletedAt(Date.now());
    } catch (err) {
      setError(err.message || 'Could not generate solutions right now.');
    } finally {
      setBusy(false);
    }
  };

  const copyAll = () => {
    if (!result) return;
    copyText(buildPlainText(result), notify, 'All answers copied.');
  };

  const printResult = () => {
    if (!result) return;
    const ok = openPrintWindow(`${result.subject || 'Solutions'} — ${result.chapter || result.exercise || 'Answers'}`, buildPrintHtml(result));
    if (!ok) notify('Allow pop-ups to print or save answers as PDF.', 'warn');
  };

  const totalItems = useMemo(
    () => (result?.sections || []).reduce((n, s) => n + (s.items?.length || 0), 0),
    [result],
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <BookOpen className="h-6 w-6 text-brand-600" /> Textbook Solutions
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Exercise-wise answers for Karnataka State Board, CBSE and NCERT — Class 10, 1st PUC and 2nd PUC, including Kannada, Hindi, Sanskrit and other language exercises.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[380px,minmax(0,1fr)]">
        {/* ------------------------------- setup form ------------------------------ */}
        <form onSubmit={submit} className="space-y-4">
          <Card className="p-4 sm:p-5 space-y-3">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <GraduationCap className="h-4 w-4 text-brand-600" /> Choose your textbook
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Board">
                <Select value={form.board} onChange={set('board')}>
                  {BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}
                </Select>
              </Field>
              <Field label="Academic level">
                <Select value={form.level} onChange={set('level')}>
                  {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                </Select>
              </Field>
              {isPuc(form.level) && (
                <Field label="Stream">
                  <Select value={form.stream} onChange={set('stream')}>
                    {STREAM_NAMES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </Select>
                </Field>
              )}
              <Field label="Subject">
                <Select value={form.subject} onChange={set('subject')}>
                  {subjectList.map((s) => <option key={s} value={s}>{s}</option>)}
                </Select>
              </Field>
              <div className={isPuc(form.level) ? 'col-span-2' : ''}>
                <Field label="Other subject (optional)" hint="e.g. Sanskrit, Kannada, Hindi for PUC">
                  <Input value={form.customSubject} onChange={set('customSubject')} placeholder="Leave blank to use the selected subject" />
                </Field>
              </div>
              <Field label="Textbook name">
                <Input value={form.textbook} onChange={set('textbook')} placeholder="e.g. NCERT Science" />
              </Field>
              <Field label="Chapter">
                <Input value={form.chapter} onChange={set('chapter')} placeholder="e.g. Chapter 6 – Life Processes" />
              </Field>
              <div className="col-span-2">
                <Field label="Exercise">
                  <Input value={form.exercise} onChange={set('exercise')} placeholder="e.g. Exercise 6.1 / अभ्यासः" />
                </Field>
              </div>
            </div>

            <Field
              label="Questions from the textbook"
              hint="Keep original numbering and wording. Heading lines like अभ्यासः, एकवाक्येन उत्तरं लिखत, पूर्णवाक्येन उत्तरं लिखत, रिक्तस्थानानि पूरयत, सन्धिं कुरुत are recognized automatically."
            >
              <Textarea
                value={form.questions}
                onChange={set('questions')}
                rows={9}
                placeholder={'Paste the exercise here, e.g.\n\nअभ्यासः\n1. एकवाक्येन उत्तरं लिखत —\n   (क) संस्कृतेन कति स्वराः सन्ति?\n2. रिक्तस्थानानि पूरयत —\n   (क) ________ पठामः।'}
                className="font-mono text-[13px]"
              />
            </Field>

            <div className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
              <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <UploadCloud className="h-4 w-4 text-brand-600" /> Textbook / exercise pages (optional)
              </p>
              <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
                Upload photos or PDFs of the exercise. OCR extracts the text, then select which uploads the AI may use to read the exact questions and textbook content. If no verified answer is available, the AI is instructed to ask for an upload rather than invent one.
              </p>
              <UploadTray
                context="textbook"
                selectable
                selected={selectedUploads}
                onSelectedChange={setSelectedUploads}
                onChange={setUploads}
                compact
                emptyHint="Upload textbook pages or photos of the exercise."
              />
              {sourceText && (
                <p className="mt-2 flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Using {sourceText.length.toLocaleString()} characters of extracted text from {selectedUploads.length} upload(s)
                </p>
              )}
            </div>

            {error && <Notice tone="error" title="Could not complete this request">{error}</Notice>}

            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {config?.openrouter === false
                  ? 'AI answers need OPENROUTER_API_KEY on the server.'
                  : 'Answers are generated with AI and labelled as AI-generated.'}
              </p>
              <Button type="submit" loading={busy}>
                <Sparkles className="h-4 w-4" /> {busy ? 'Preparing answers…' : 'Get solutions'}
              </Button>
            </div>
          </Card>

          <Notice tone="info" title="How answers are handled">
            The app does not contain a built-in verified answer bank for every textbook, so answers produced here are AI-generated and clearly marked “not officially verified”. Original question text, numbering, headings and language are kept exactly as you provide them. For questions that depend on textbook-specific details, upload the relevant page for best accuracy and always cross-check with your textbook.
          </Notice>
        </form>

        {/* ------------------------------- results pane ----------------------------- */}
        <div className="space-y-4">
          {busy && (
            <Card className="space-y-3 p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300">
                <Spinner /> Reading the exercise and drafting answers…
              </div>
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-full" />
            </Card>
          )}

          {!busy && !result && (
            <Card className="flex min-h-[360px] flex-col items-center justify-center p-8 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-300">
                <LibraryBig className="h-7 w-7" />
              </div>
              <h2 className="text-lg font-semibold">Your exercise solutions will appear here</h2>
              <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
                Select your board, level, subject, textbook, chapter and exercise, paste the questions with their original numbering, and press “Get solutions”. You can then copy single answers, copy all, print, or download as PDF.
              </p>
            </Card>
          )}

          {!busy && result && (
            <>
              <Card className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold break-words">
                      {result.subject}
                      {result.chapter ? ` — ${result.chapter}` : ''}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {[result.board, result.level, result.textbook, result.exercise].filter(Boolean).join(' · ')}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {result.language && <Chip><Languages className="h-3 w-3" /> {result.language}</Chip>}
                      <Chip><ListChecks className="h-3 w-3" /> {totalItems} answer{totalItems === 1 ? '' : 's'}</Chip>
                      {result.cached && <Chip><RefreshCw className="h-3 w-3" /> Previously generated for this exact exercise</Chip>}
                      {completedAt && <span className="text-[11px] text-slate-400">Generated {timeAgo(new Date(completedAt).toISOString())}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={copyAll} disabled={!totalItems}>
                      <Copy className="h-3.5 w-3.5" /> Copy all
                    </Button>
                    <Button size="sm" variant="secondary" onClick={printResult} disabled={!totalItems}>
                      <Printer className="h-3.5 w-3.5" /> Print
                    </Button>
                    <Button size="sm" onClick={printResult} disabled={!totalItems}>
                      <Download className="h-3.5 w-3.5" /> Download PDF
                    </Button>
                  </div>
                </div>

                <div className="mt-3 space-y-2">
                  <Notice tone="warn" title="AI-generated answers — not officially verified">
                    {result.disclaimer || 'These answers were generated by AI. Cross-check with your textbook and your teacher before relying on them.'}
                    {result.model ? <span className="ml-1 text-[11px] opacity-80">(Model: {result.model})</span> : null}
                  </Notice>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    PDF download opens the print dialog — choose “Save as PDF” as the destination. Kannada, Sanskrit, Hindi and other Unicode text is kept intact when copying, printing and saving.
                  </p>
                </div>
              </Card>

              {result.needsUpload && (
                <Notice tone="info" title="The AI asked for the textbook page">
                  {result.uploadPrompt || 'This exercise depends on textbook content that was not provided. Upload the textbook page(s) or photo of the exercise on the left, select the upload, and press “Get solutions” again. Missing answers were not invented.'}
                </Notice>
              )}

              {Array.isArray(result.notes) && result.notes.length > 0 && (
                <Card className="p-4">
                  <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                    <Info className="h-4 w-4 text-brand-600" /> Notes about this exercise
                  </h3>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
                    {result.notes.map((n, i) => <li key={i}>{n}</li>)}
                  </ul>
                </Card>
              )}

              {(result.sections || []).length === 0 && !result.needsUpload && (
                <EmptyState
                  icon={AlertTriangle}
                  title="No answers were returned"
                  text="The AI response did not contain any answerable items. Make sure the questions are pasted completely, or upload the textbook page and try again."
                />
              )}

              {(result.sections || []).map((sec, si) => (
                <Card key={si} className="overflow-hidden p-0">
                  {(sec.heading || sec.instructions) && (
                    <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/50">
                      {sec.heading && <h3 className="text-base font-bold leading-relaxed" lang="auto">{sec.heading}</h3>}
                      {sec.instructions && <p className="mt-1 text-sm italic text-slate-600 dark:text-slate-300" lang="auto">{sec.instructions}</p>}
                    </div>
                  )}
                  <ol className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(sec.items || []).map((it, ii) => (
                      <li key={ii} className="p-4">
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 px-1.5 text-xs font-bold text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">
                            {it.number || ii + 1}
                          </span>
                          <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm font-semibold leading-relaxed text-slate-800 dark:text-slate-100" lang="auto">
                            {it.question}
                          </p>
                        </div>

                        <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/40 p-3 dark:border-emerald-900/50 dark:bg-emerald-900/10">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                              Answer <span className="font-normal normal-case opacity-70">(AI-generated)</span>
                            </span>
                            <Button size="sm" variant="ghost" onClick={() => copyText(`${it.number ? `${it.number}. ` : ''}${it.question}\nAnswer: ${it.answer}`, notify, 'Answer copied.')}>
                              <Copy className="h-3.5 w-3.5" /> Copy answer
                            </Button>
                          </div>
                          <Markdown text={it.answer || ''} className="text-sm" />

                          {Array.isArray(it.steps) && it.steps.length > 0 && (
                            <div className="mt-3">
                              <p className="mb-1 text-xs font-semibold text-slate-600 dark:text-slate-300">Step-by-step</p>
                              <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-200">
                                {it.steps.map((st, k) => <li key={k}>{st}</li>)}
                              </ol>
                            </div>
                          )}

                          {Array.isArray(it.alternatives) && it.alternatives.length > 0 && (
                            <div className="mt-3">
                              <p className="mb-1 text-xs font-semibold text-slate-600 dark:text-slate-300">Other acceptable answers</p>
                              <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-200">
                                {it.alternatives.map((a, k) => <li key={k}>{a}</li>)}
                              </ul>
                            </div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                </Card>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
