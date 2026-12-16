import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Loader2, AlertTriangle, Info, CheckCircle2, Sparkles, Copy, Check, Inbox } from 'lucide-react';
import { cls } from '../lib/util.js';
import { mdToHtml } from '../lib/markdown.js';

export function Markdown({ text, className = '' }) {
  const html = useMemo(() => mdToHtml(text || ''), [text]);
  return <div className={cls('md', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Button({ variant = 'primary', size = 'md', loading = false, icon: Icon, children, className = '', type = 'button', ...rest }) {
  const variants = {
    primary: 'btn-primary', secondary: 'btn-secondary', ghost: 'btn-ghost',
    danger: 'btn-danger', success: 'btn-success',
  };
  return (
    <button
      type={type}
      className={cls('btn', variants[variant] || variants.primary, size === 'sm' && 'btn-sm', size === 'lg' && 'btn-lg', className)}
      disabled={loading || rest.disabled}
      {...rest}
    >
      {loading ? <Loader2 size={16} className="animate-spin-slow" /> : Icon ? <Icon size={size === 'sm' ? 15 : 17} /> : null}
      {children}
    </button>
  );
}

export function Card({ className = '', hover = false, pad = true, children, ...rest }) {
  return <div className={cls('card', pad && 'card-pad', hover && 'card-hover', className)} {...rest}>{children}</div>;
}

export function SectionTitle({ title, sub, action, icon: Icon, className = '' }) {
  return (
    <div className={cls('flex items-end justify-between gap-3 mb-3', className)}>
      <div className="min-w-0">
        <h2 className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2">
          {Icon && <Icon size={18} className="text-primary shrink-0" />}
          <span className="truncate">{title}</span>
        </h2>
        {sub && <p className="text-xs sm:text-sm text-muted mt-0.5">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <label className={cls('block', className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {hint && !error && <span className="block text-[11px] text-muted mt-1">{hint}</span>}
      {error && <span className="block text-[11px] text-danger mt-1">{error}</span>}
    </label>
  );
}

export function Input(props) {
  return <input {...props} className={cls('input', props.className)} />;
}
export function Textarea(props) {
  return <textarea {...props} className={cls('input', props.className)} />;
}
export function Select({ options = [], children, ...props }) {
  return (
    <select {...props} className={cls('input', props.className)}>
      {children || options.map((o) => {
        const value = typeof o === 'string' ? o : o.value;
        const label = typeof o === 'string' ? o : o.label;
        return <option key={value} value={value}>{label}</option>;
      })}
    </select>
  );
}

export function Chip({ active, onClick, children, className = '', ...rest }) {
  return (
    <button type="button" onClick={onClick} className={cls('chip', active && 'chip-active', className)} {...rest}>{children}</button>
  );
}

export function Pill({ tone = 'primary', children, className = '' }) {
  const tones = {
    primary: 'bg-primary/15 text-primary', accent: 'bg-accent/15 text-accent', warn: 'bg-warn/15 text-warn',
    danger: 'bg-danger/15 text-danger', muted: 'bg-surface2 text-muted',
  };
  return <span className={cls('pill', tones[tone] || tones.primary, className)}>{children}</span>;
}

export function Spinner({ label = 'Loading…', className = '' }) {
  return (
    <div className={cls('flex items-center justify-center gap-2 text-muted text-sm py-6', className)}>
      <Loader2 size={18} className="animate-spin-slow" /> {label}
    </div>
  );
}

export function Skeleton({ className = 'h-24' }) {
  return <div className={cls('skeleton', className)} />;
}

export function EmptyState({ icon: Icon = Inbox, title, text, action, className = '' }) {
  return (
    <div className={cls('flex flex-col items-center text-center px-4 py-8', className)}>
      <div className="h-14 w-14 rounded-2xl bg-surface2 flex items-center justify-center text-muted mb-3">
        <Icon size={26} />
      </div>
      <p className="font-semibold">{title}</p>
      {text && <p className="text-sm text-muted mt-1 max-w-md">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = 'info', title, children, action, className = '' }) {
  const tones = {
    info: { box: 'border-primary/35 bg-primary/8', icon: Info, ic: 'text-primary' },
    warn: { box: 'border-warn/40 bg-warn/10', icon: AlertTriangle, ic: 'text-warn' },
    error: { box: 'border-danger/40 bg-danger/10', icon: AlertTriangle, ic: 'text-danger' },
    success: { box: 'border-accent/40 bg-accent/10', icon: CheckCircle2, ic: 'text-accent' },
    ai: { box: 'border-primary2/40 bg-primary2/10', icon: Sparkles, ic: 'text-primary2' },
  };
  const t = tones[tone] || tones.info;
  const Icon = t.icon;
  return (
    <div className={cls('rounded-2xl border px-3.5 py-3 text-sm', t.box, className)}>
      <div className="flex items-start gap-2.5">
        <Icon size={17} className={cls('mt-0.5 shrink-0', t.ic)} />
        <div className="flex-1 min-w-0">
          {title && <p className="font-semibold leading-snug">{title}</p>}
          {children && <div className={cls('text-muted leading-relaxed', title && 'mt-0.5')}>{children}</div>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </div>
  );
}

export function Stat({ label, value, sub, icon: Icon, tone = 'primary' }) {
  const tones = {
    primary: 'bg-primary/12 text-primary', accent: 'bg-accent/15 text-accent',
    warn: 'bg-warn/15 text-warn', danger: 'bg-danger/12 text-danger', violet: 'bg-primary2/12 text-primary2',
  };
  return (
    <Card className="p-3.5 sm:p-4" pad={false}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] sm:text-xs font-semibold text-muted uppercase tracking-wide">{label}</p>
          <p className="text-xl sm:text-2xl font-extrabold mt-1 leading-none truncate">{value}</p>
          {sub && <p className="text-[11px] sm:text-xs text-muted mt-1.5 truncate">{sub}</p>}
        </div>
        {Icon && <div className={cls('h-9 w-9 rounded-xl flex items-center justify-center shrink-0', tones[tone])}><Icon size={18} /></div>}
      </div>
    </Card>
  );
}

export function ProgressRing({ value = 0, size = 64, stroke = 7, label, sub, className = '' }) {
  const v = Math.max(0, Math.min(1, Number(value) || 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className={cls('relative inline-flex items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="ring-track" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="ring-bar" strokeDasharray={c} strokeDashoffset={c * (1 - v)} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-extrabold" style={{ fontSize: size * 0.24 }}>{label ?? `${Math.round(v * 100)}%`}</span>
        {sub && <span className="text-[9px] text-muted mt-0.5">{sub}</span>}
      </div>
    </div>
  );
}

export function ProgressBar({ value = 0, tone = 'primary', className = '' }) {
  const v = Math.max(0, Math.min(1, Number(value) || 0));
  const tones = { primary: 'from-primary to-primary2', accent: 'from-accent to-emerald-400', warn: 'from-warn to-amber-400', danger: 'from-danger to-rose-400' };
  return (
    <div className={cls('h-2 w-full rounded-full bg-surface2 overflow-hidden', className)}>
      <div className={cls('h-full rounded-full bg-gradient-to-r transition-[width] duration-500', tones[tone])} style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  const sizes = { sm: 'max-w-md', md: 'max-w-2xl', lg: 'max-w-4xl', xl: 'max-w-5xl' };
  return (
    <div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center p-0 sm:p-4 no-print" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} />
      <div ref={ref} className={cls('relative w-full bg-surface border border-line rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col animate-fade-up', sizes[size] || sizes.md)}>
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-line">
          <h3 className="font-bold text-base sm:text-lg truncate">{title}</h3>
          <button onClick={onClose} className="btn btn-ghost btn-icon" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto px-4 sm:px-5 py-4 flex-1">{children}</div>
        {footer && <div className="px-4 sm:px-5 py-3 border-t border-line flex gap-2 justify-end flex-wrap">{footer}</div>}
      </div>
    </div>
  );
}

export function CopyButton({ text, label = 'Copy', className = '', size = 'sm' }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text || '');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text || '';
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      document.body.removeChild(ta);
    }
    setDone(true);
    setTimeout(() => setDone(false), 1600);
  }
  return (
    <Button variant="secondary" size={size} onClick={copy} icon={done ? Check : Copy} className={className}>{done ? 'Copied' : label}</Button>
  );
}
