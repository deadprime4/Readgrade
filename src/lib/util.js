export const cls = (...parts) => parts.filter(Boolean).join(' ');

export function formatDate(iso, opts = {}) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', ...opts });
}

export function timeAgo(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Math.max(0, Date.now() - t);
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return formatDate(iso);
}

export const pct = (v) => `${Math.round((Number(v) || 0) * 100)}%`;

export function fmtDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  if (m > 0) return `${m}m ${r}s`;
  return `${r}s`;
}

export function clock(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const formatClock = clock;

export function scoreTone(ratio) {
  const r = Number(ratio) || 0;
  if (r >= 0.8) return 'text-accent';
  if (r >= 0.5) return 'text-warn';
  return 'text-danger';
}

export function truncate(text, n = 140) {
  const t = String(text || '');
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

export const DIFFICULTY_LABELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard', adaptive: 'Adaptive' };
export const DIFF_COLORS = {
  easy: 'bg-accent/15 text-accent',
  medium: 'bg-warn/15 text-warn',
  hard: 'bg-danger/15 text-danger',
  adaptive: 'bg-primary/15 text-primary',
};
