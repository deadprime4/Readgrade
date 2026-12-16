import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp, Bot, Copy, Check, Eraser, Keyboard, Loader2, Mic, MicOff, RefreshCw, Square, Volume2, Sparkles, User, Paperclip,
} from 'lucide-react';
import { del, get, post } from '../api.js';
import { useApp } from '../context.jsx';
import { Button, Markdown, Modal, Notice } from './ui.jsx';
import { cls, timeAgo } from '../lib/util.js';
import { langForSubject, speak, startListening, stopSpeaking, sttSupported, ttsSupported } from '../speech.js';

function MessageBubble({ msg, onCopy, copied, onSpeak, speakingId, subject }) {
  const isUser = msg.role === 'user';
  return (
    <div className={cls('flex gap-2.5 animate-fade-up', isUser ? 'flex-row-reverse' : 'flex-row')}>
      <div className={cls(
        'mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl',
        isUser ? 'bg-primary/15 text-primary' : 'bg-gradient-to-br from-primary to-primary2 text-white',
      )}>
        {isUser ? <User size={15} /> : <Bot size={16} />}
      </div>
      <div className={cls('min-w-0 max-w-[88%] sm:max-w-[80%]')}>
        <div className={cls(
          'rounded-2xl border px-3.5 py-2.5 text-sm',
          isUser ? 'rounded-tr-sm border-primary/30 bg-primary/10' : 'rounded-tl-sm border-line bg-surface',
        )}>
          {isUser ? <p className="unicode whitespace-pre-wrap break-words">{msg.content}</p> : <Markdown text={msg.content} />}
          {msg.attachments?.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {msg.attachments.map((a) => <span key={a.id || a.filename} className="inline-flex items-center gap-1 rounded-lg bg-surface2 px-2 py-0.5 text-[11px] text-muted"><Paperclip size={11} /> {a.filename}</span>)}
            </div>
          )}
        </div>
        <div className={cls('mt-1 flex flex-wrap items-center gap-2 px-1 text-[11px] text-muted', isUser && 'justify-end')}>
          <span>{timeAgo(msg.created_at)}</span>
          {msg.pending && <Loader2 size={11} className="animate-spin" />}
          {!isUser && !msg.pending && (
            <>
              <button onClick={() => onCopy(msg)} className="inline-flex items-center gap-1 hover:text-ink" title="Copy answer">
                {copied === msg.id ? <Check size={11} /> : <Copy size={11} />} {copied === msg.id ? 'Copied' : 'Copy'}
              </button>
              {ttsSupported() && (
                <button onClick={() => onSpeak(msg)} className="inline-flex items-center gap-1 hover:text-ink" title="Read aloud">
                  {speakingId === msg.id ? <Square size={11} /> : <Volume2 size={11} />} {speakingId === msg.id ? 'Stop' : 'Read aloud'}
                </button>
              )}
              {msg.model && <span className="hidden sm:inline">· {msg.model}</span>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// Reusable conversational panel. Uses real /api/chat and persists history per thread.
export default function Chat({
  thread = 'tutor', uploadIds, uploadCount = 0, onReply, suggestions = [], emptyTitle = 'Ask anything',
  emptyText, disabled = false, disabledHint = '', autoSpeak = false, subject = 'English', minHeightClass = 'min-h-[48vh]',
  showDisclaimer = true,
}) {
  const { refresh, notify } = useApp();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [listening, setListening] = useState(false);
  const [copied, setCopied] = useState(null);
  const [speakingId, setSpeakingId] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const scrollRef = useRef(null);
  const recRef = useRef(null);
  const mounted = useRef(true);
  const txtRef = useRef(null);

  useEffect(() => () => { mounted.current = false; stopSpeaking(); recRef.current?.abort?.(); }, []);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const data = await get(`/messages?thread=${encodeURIComponent(thread)}`);
      if (mounted.current) setMessages(data.messages || []);
    } catch (err) {
      if (mounted.current) setLoadError(err.message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [thread]);

  useEffect(() => { setLoading(true); setMessages([]); load(); }, [load]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  // "Thinking" timer so slow AI replies feel responsive instead of frozen.
  useEffect(() => {
    if (!sending) { setElapsed(0); return; }
    const t0 = Date.now();
    const id = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, [sending]);

  const send = async (raw) => {
    const text = String(raw ?? input).trim();
    if (!text || sending || disabled) return;
    setError('');
    const temp = { id: `tmp-${Date.now()}`, role: 'user', content: text, attachments: [], created_at: new Date().toISOString(), pending: true };
    setMessages((prev) => [...prev, temp]);
    setInput('');
    setSending(true);
    try {
      const body = { thread, message: text };
      if (uploadIds?.length) body.uploadIds = uploadIds;
      const data = await post('/chat', body);
      if (!mounted.current) return;
      const now = new Date().toISOString();
      const attachments = (data.usedSources || []).map((s) => ({ id: s.id, filename: s.filename }));
      setMessages((prev) => [
        ...prev.map((m) => (m.id === temp.id ? { ...m, pending: false, attachments } : m)),
        { id: data.messageId || `a-${Date.now()}`, role: 'assistant', content: data.reply, model: data.model, created_at: now },
      ]);
      onReply?.(data);
      if (data.unlocked?.length) notify(`Achievement unlocked: ${data.unlocked.map((a) => a.title || a).join(', ')}`, 'success');
      refresh?.();
      if ((autoSpeak || false) && ttsSupported()) {
        const id = data.messageId || `a-${Date.now()}`;
        setSpeakingId(id);
        speak(data.reply, { lang: langForSubject(subject), onEnd: () => { if (mounted.current) setSpeakingId(null); } });
      }
    } catch (err) {
      if (!mounted.current) return;
      setMessages((prev) => prev.filter((m) => m.id !== temp.id));
      setInput(text);
      setError(err.message);
    } finally {
      if (mounted.current) setSending(false);
    }
  };

  const toggleListen = () => {
    if (listening) {
      recRef.current?.stop?.();
      setListening(false);
      return;
    }
    if (!sttSupported()) {
      notify('Voice input is not supported in this browser. Chrome or Edge works best — you can still type.', 'warning');
      return;
    }
    setError('');
    const base = input.trim();
    recRef.current = startListening({
      lang: langForSubject(subject),
      onResult: (text) => setInput(base ? `${base} ${text}` : text),
      onEnd: () => { if (mounted.current) setListening(false); },
      onError: (e) => { if (mounted.current) { setListening(false); setError(e.message); } },
    });
    if (recRef.current) setListening(true);
  };

  const clearChat = async () => {
    setClearing(true); setError('');
    try {
      await del(`/messages?thread=${encodeURIComponent(thread)}`);
      setMessages([]);
      setConfirmClear(false);
      notify('Chat cleared. Uploads, extracted text, scores and progress were kept.', 'info');
    } catch (err) {
      setError(err.message);
    } finally {
      setClearing(false);
    }
  };

  const copyMsg = async (msg) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopied(msg.id);
      setTimeout(() => { if (mounted.current) setCopied(null); }, 1500);
    } catch { notify('Could not access the clipboard.', 'error'); }
  };

  const speakMsg = (msg) => {
    if (speakingId === msg.id) { stopSpeaking(); setSpeakingId(null); return; }
    setSpeakingId(msg.id);
    const ok = speak(msg.content, { lang: langForSubject(subject), onEnd: () => { if (mounted.current) setSpeakingId(null); } });
    if (!ok) { setSpeakingId(null); notify('Text-to-speech is not available in this browser.', 'warning'); }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };

  return (
    <div className="flex flex-col">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="inline-flex items-center gap-1"><Sparkles size={12} /> Powered by OpenRouter</span>
          {uploadCount > 0 && <span className="rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">Using {uploadCount} uploaded source{uploadCount > 1 ? 's' : ''}</span>}
        </div>
        <Button variant="ghost" size="sm" icon={Eraser} onClick={() => setConfirmClear(true)} disabled={!messages.length || sending}>
          Clear Chat
        </Button>
      </div>

      {disabled && disabledHint && <div className="mb-3"><Notice tone="warning">{disabledHint}</Notice></div>}

      <div ref={scrollRef} className={cls('overflow-y-auto rounded-2xl border border-line bg-bg/60 p-3', minHeightClass, 'max-h-[62vh]')} aria-live="polite">
        {loading ? (
          <div className="space-y-3">
            <div className="skeleton h-16 w-2/3 rounded-2xl" />
            <div className="skeleton ml-auto h-12 w-1/2 rounded-2xl" />
            <div className="skeleton h-20 w-3/4 rounded-2xl" />
          </div>
        ) : loadError ? (
          <Notice tone="danger" title="Could not load conversation" action={<Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => { setLoading(true); load(); }}>Retry</Button>}>
            {loadError}
          </Notice>
        ) : messages.length === 0 && !sending ? (
          <div className="flex min-h-[34vh] flex-col items-center justify-center px-3 text-center">
            <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-primary to-primary2 text-white shadow-lg shadow-primary/25 animate-float">
              <Bot size={26} />
            </div>
            <h3 className="text-base font-bold">{emptyTitle}</h3>
            {emptyText && <p className="mt-1 max-w-md text-sm text-muted">{emptyText}</p>}
            {suggestions.length > 0 && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {suggestions.map((s) => (
                  <button key={s} onClick={() => send(s)} className="chip text-xs" disabled={disabled}>{s}</button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((m) => (
              <MessageBubble key={m.id} msg={m} onCopy={copyMsg} copied={copied} onSpeak={speakMsg} speakingId={speakingId} subject={subject} />
            ))}
            {sending && (
              <div className="flex gap-2.5 animate-fade-up">
                <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-primary2 text-white"><Bot size={16} /></div>
                <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-line bg-surface px-3.5 py-2.5 text-sm text-muted">
                  <span className="flex gap-1">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" style={{ animationDelay: '0ms' }} />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" style={{ animationDelay: '140ms' }} />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" style={{ animationDelay: '280ms' }} />
                  </span>
                  Thinking{elapsed > 2 ? `… ${elapsed}s` : '…'}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="mt-2.5">
          <Notice tone="danger" title="Message not sent"
            action={<Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => send(input)} disabled={sending || !input.trim()}>Retry</Button>}>
            {error} Your typed message was kept so you can retry.
          </Notice>
        </div>
      )}

      <div className="mt-3">
        <div className={cls('flex items-end gap-2 rounded-2xl border bg-surface p-2 transition', listening ? 'border-danger shadow-[0_0_0_3px_rgba(239,68,68,.15)]' : 'border-line focus-within:border-primary')}>
          <textarea
            ref={txtRef}
            className="unicode max-h-36 min-h-[44px] flex-1 resize-none bg-transparent px-1.5 py-2 text-sm outline-none placeholder:text-muted"
            rows={1}
            value={input}
            onChange={(e) => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(140, e.target.scrollHeight)}px`; }}
            onKeyDown={onKeyDown}
            placeholder={listening ? 'Listening… speak now' : disabled ? 'AI is not available yet' : 'Type your question… (Enter to send, Shift+Enter for a new line)'}
            disabled={disabled || sending}
            aria-label="Chat message"
          />
          <button
            type="button" onClick={toggleListen}
            className={cls('grid h-10 w-10 shrink-0 place-items-center rounded-xl transition', listening ? 'bg-danger text-white animate-pulse-ring' : sttSupported() ? 'text-muted hover:bg-surface2 hover:text-ink' : 'text-muted/50')}
            title={sttSupported() ? (listening ? 'Stop listening' : 'Speak your question') : 'Voice input is not supported in this browser'}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}
          >
            {listening ? <MicOff size={17} /> : <Mic size={17} />}
          </button>
          <Button onClick={() => send()} disabled={disabled || sending || !input.trim()} icon={sending ? Loader2 : ArrowUp} className="h-10 px-3.5" aria-label="Send message">
            <span className="hidden sm:inline">Send</span>
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted">
          <span>{showDisclaimer ? 'AI answers can make mistakes and are not officially verified. Cross-check with your textbook.' : ' '}</span>
          {!sttSupported() && <span className="inline-flex items-center gap-1"><Keyboard size={11} /> Voice input unsupported in this browser</span>}
        </div>
      </div>

      <Modal
        open={confirmClear} onClose={() => setConfirmClear(false)} title="Clear this chat?" size="sm"
        footer={<><Button variant="ghost" onClick={() => setConfirmClear(false)} disabled={clearing}>Cancel</Button><Button variant="danger" icon={Eraser} loading={clearing} onClick={clearChat}>{clearing ? 'Clearing…' : 'Clear Chat'}</Button></>}
      >
        <p className="text-sm text-muted">
          This removes the conversation history only. Your uploads, extracted textbook text, quiz scores, weak topics and XP are <strong className="text-ink">not</strong> deleted. Delete uploads separately from the upload list.
        </p>
      </Modal>
    </div>
  );
}
