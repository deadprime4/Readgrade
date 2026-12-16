import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera, Check, FileText, Image as ImageIcon, Loader2, RefreshCw, Save, Trash2, UploadCloud, AlertTriangle, ScanText,
} from 'lucide-react';
import { api, del, get, patch, uploadFile } from '../api.js';
import { useApp } from '../context.jsx';
import { Button, Modal, Notice, Pill } from './ui.jsx';
import { cls, timeAgo } from '../lib/util.js';

const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf,text/plain,text/markdown';
const MAX_BYTES = 15 * 1024 * 1024;

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function sourceInfo(u) {
  const mime = String(u.mime || '');
  const meta = u.meta || {};
  if (mime.startsWith('image/')) {
    if (meta.extraction === 'vision_ocr') return { label: 'OCR (AI vision)', tone: 'accent', icon: ScanText };
    if (meta.extraction === 'unavailable') return { label: 'OCR failed', tone: 'danger', icon: AlertTriangle };
    return { label: 'Image', tone: 'primary', icon: ImageIcon };
  }
  if (mime === 'application/pdf') return { label: 'PDF text', tone: 'primary', icon: FileText };
  return { label: 'Text file', tone: 'primary', icon: FileText };
}

export function useUploads(context = 'lockin') {
  const { notify } = useApp();
  const [uploads, setUploads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const reload = useCallback(async () => {
    setError('');
    try {
      const data = await get(`/uploads?context=${encodeURIComponent(context)}`);
      if (alive.current) setUploads(data.uploads || []);
    } catch (err) {
      if (alive.current) setError(err.message);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [context]);

  useEffect(() => { setLoading(true); reload(); }, [reload]);

  const uploadFiles = useCallback(async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setError('');
    for (const file of files) {
      if (file.size > MAX_BYTES) {
        const msg = `"${file.name}" is ${fmtSize(file.size)}. The limit is 15 MB.`;
        setError(msg);
        notify(msg, 'error');
        continue;
      }
      if (!ACCEPT.split(',').includes(file.type) && !/\.(txt|md)$/i.test(file.name)) {
        const msg = `"${file.name}" is not a supported file type. Use PNG, JPG, WEBP, PDF, TXT or MD.`;
        setError(msg);
        notify(msg, 'error');
        continue;
      }
      setBusy({ name: file.name, text: file.type.startsWith('image/') ? 'Running OCR on image…' : 'Extracting text…' });
      try {
        const data = await uploadFile(file, { context });
        if (alive.current) setUploads((prev) => [data.upload, ...prev.filter((u) => u.id !== data.upload.id)]);
        const ext = data.upload?.meta?.extraction;
        if (ext === 'unavailable') {
          notify(`"${file.name}" was saved, but no text could be extracted automatically. You can type the text manually.`, 'warning');
        } else {
          notify(`"${file.name}" added${data.upload?.extracted_text ? ` · ${data.upload.extracted_text.length.toLocaleString()} characters extracted` : ''}.`, 'success');
        }
      } catch (err) {
        setError(err.message);
        notify(err.message, 'error');
      } finally {
        if (alive.current) setBusy(null);
      }
    }
  }, [context, notify]);

  const updateText = useCallback(async (id, extracted_text) => {
    const data = await patch(`/uploads/${id}`, { extracted_text });
    setUploads((prev) => prev.map((u) => (u.id === id ? data.upload : u)));
    return data.upload;
  }, []);

  const remove = useCallback(async (id) => {
    await del(`/uploads/${id}`);
    setUploads((prev) => prev.filter((u) => u.id !== id));
  }, []);

  return { uploads, loading, busy, error, setError, reload, uploadFiles, updateText, remove };
}

function UploadCard({ u, selectable, selected, onToggle, onSave, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(u.extracted_text || '');
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState('');
  const info = sourceInfo(u);
  const Icon = info.icon;
  useEffect(() => { setText(u.extracted_text || ''); }, [u.extracted_text, u.id]);

  const save = async () => {
    setSaving(true); setErr('');
    try { await onSave(u.id, text); setEditing(false); } catch (e) { setErr(e.message); } finally { setSaving(false); }
  };
  const confirmDelete = async () => {
    try { await onDelete(u.id); setConfirming(false); } catch (e) { setErr(e.message); }
  };

  return (
    <div className={cls('rounded-2xl border bg-surface2/60 p-3 transition', selected ? 'border-primary ring-1 ring-primary/40' : 'border-line')}>
      <div className="flex items-start gap-3">
        {selectable && (
          <label className="mt-0.5 flex shrink-0 cursor-pointer items-center">
            <input type="checkbox" className="sr-only" checked={selected} onChange={() => onToggle(u.id)} aria-label={`Use ${u.filename} as context`} />
            <span className={cls('grid h-5 w-5 place-items-center rounded-md border transition', selected ? 'border-primary bg-primary text-white' : 'border-line bg-surface')}>
              {selected && <Check size={13} strokeWidth={3} />}
            </span>
          </label>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={info.tone}><Icon size={12} /> {info.label}</Pill>
            <span className="truncate text-sm font-semibold" title={u.filename}>{u.filename}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
            <span>{fmtSize(u.size)}</span>
            <span>·</span>
            <span>{timeAgo(u.created_at)}</span>
            <span>·</span>
            <span>{(u.extracted_text || '').length.toLocaleString()} chars extracted</span>
            {u.meta?.ocr_model && <><span>·</span><span className="truncate">OCR model: {u.meta.ocr_model}</span></>}
          </div>
          {u.meta?.ocr_meta && (u.meta.ocr_meta.subject || u.meta.ocr_meta.chapter) && (
            <p className="mt-1 text-xs text-muted">
              Detected: {[u.meta.ocr_meta.subject, u.meta.ocr_meta.chapter, u.meta.ocr_meta.topic].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          {!editing && (
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)} disabled={saving}>
              Edit text
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={() => setConfirming(true)} title="Delete upload" aria-label={`Delete ${u.filename}`}>
            <Trash2 size={16} />
          </Button>
        </div>
      </div>

      {editing ? (
        <div className="mt-3">
          <textarea className="input min-h-[140px] w-full font-mono text-xs leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} placeholder="Extracted text will appear here. You can correct or type it." />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-muted">{text.length.toLocaleString()} characters</span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => { setEditing(false); setText(u.extracted_text || ''); }} disabled={saving}>Cancel</Button>
              <Button size="sm" icon={saving ? Loader2 : Save} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save text'}</Button>
            </div>
          </div>
        </div>
      ) : (
        u.extracted_text ? (
          <details className="group mt-2">
            <summary className="cursor-pointer list-none text-xs font-semibold text-primary">
              View extracted text <span className="font-normal text-muted">({(u.extracted_text || '').length.toLocaleString()} chars)</span>
            </summary>
            <pre className="unicode mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-surface p-2.5 text-xs leading-relaxed">{u.extracted_text}</pre>
          </details>
        ) : (
          <p className="mt-2 text-xs text-muted">
            {(u.meta?.extraction === 'unavailable') ? (u.meta?.note || 'Text could not be extracted automatically. Use “Edit text” to type or paste the content.') : 'No text extracted. Use “Edit text” to add it.'}
          </p>
        )
      )}
      {err && <p className="mt-2 text-xs text-danger">{err}</p>}

      <Modal open={confirming} onClose={() => setConfirming(false)} title="Delete this upload?" size="sm"
        footer={<><Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button><Button variant="danger" icon={Loader2} onClick={confirmDelete}>Delete</Button></>}>
        <p className="text-sm text-muted">
          Remove <strong className="text-ink">{u.filename}</strong> and its extracted text. This does not affect your scores, notes, XP or chat history.
        </p>
      </Modal>
    </div>
  );
}

export function UploadTray({
  context = 'lockin', selectable = false, selected = [], onSelectedChange, onChange, compact = false,
  emptyHint = 'Upload textbook photos, handwritten notes, PDFs or text files. OCR extracts the text so you can check and correct it.',
}) {
  const { notify } = useApp();
  const { uploads, loading, busy, error, setError, reload, uploadFiles, updateText, remove } = useUploads(context);
  const fileRef = useRef(null);
  const camRef = useRef(null);

  useEffect(() => { onChange?.(uploads); }, [uploads, onChange]);

  const toggle = (id) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    onSelectedChange?.(next);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept={ACCEPT} multiple className="sr-only" onChange={(e) => { uploadFiles(e.target.files); e.target.value = ''; }} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { uploadFiles(e.target.files); e.target.value = ''; }} />
        <Button onClick={() => fileRef.current?.click()} disabled={!!busy} icon={busy ? Loader2 : UploadCloud} className="normal-case">
          {busy ? 'Processing…' : 'Upload files'}
        </Button>
        <Button variant="secondary" onClick={() => camRef.current?.click()} disabled={!!busy} icon={Camera} className="normal-case">
          Take a photo
        </Button>
        <Button variant="ghost" size="sm" onClick={reload} disabled={!!busy} icon={RefreshCw} aria-label="Refresh uploads">Refresh</Button>
        <span className="text-xs text-muted">PNG · JPG · WEBP · PDF · TXT — up to 15 MB each</span>
      </div>

      {busy && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
          <Loader2 size={16} className="animate-spin text-primary" />
          <span className="min-w-0 flex-1 truncate">Processing <strong>{busy.name}</strong> — {busy.text}</span>
        </div>
      )}
      {error && (
        <div className="mt-3">
          <Notice tone="danger" action={<Button variant="ghost" size="sm" onClick={() => setError('')}>Dismiss</Button>}>{error}</Notice>
        </div>
      )}

      <div className="mt-3">
        {loading ? (
          <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="skeleton h-20 rounded-2xl" />)}</div>
        ) : uploads.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line px-4 py-6 text-center">
            <p className="text-sm text-muted">{emptyHint}</p>
          </div>
        ) : (
          <div className={cls('space-y-2.5', compact && 'max-h-[46vh] overflow-y-auto pr-1')}>
            {selectable && uploads.length > 1 && (
              <div className="flex items-center justify-between px-1 text-xs text-muted">
                <span>{selected.length} of {uploads.length} selected for AI context</span>
                <div className="flex gap-2">
                  <button className="font-semibold text-primary" onClick={() => onSelectedChange?.(uploads.map((u) => u.id))}>Select all</button>
                  <button className="font-semibold text-muted" onClick={() => onSelectedChange?.([])}>Clear</button>
                </div>
              </div>
            )}
            {uploads.map((u) => (
              <UploadCard
                key={u.id} u={u} selectable={selectable} selected={selected.includes(u.id)} onToggle={toggle}
                onSave={async (id, text) => { await updateText(id, text); notify('Extracted text saved.', 'success'); }}
                onDelete={async (id) => { await remove(id); onSelectedChange?.(selected.filter((x) => x !== id)); notify('Upload deleted.', 'info'); }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default UploadTray;
