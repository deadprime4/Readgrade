import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipForward, SkipBack, Lightbulb } from 'lucide-react';
import { Button, Pill } from './ui.jsx';
import { cls } from '../lib/util.js';

function normalizeNodes(diagram) {
  const nodes = Array.isArray(diagram?.nodes)
    ? diagram.nodes.map((n, i) => (typeof n === 'string' ? { label: n, value: 0, id: i } : { ...n, label: n?.label ?? n?.title ?? `Step ${i + 1}`, value: Number(n?.value ?? 0) }))
    : [];
  if (nodes.length) return nodes;
  const series = Array.isArray(diagram?.series) ? diagram.series : [];
  return series.map((s, i) => ({ label: s?.name ?? s?.label ?? `Item ${i + 1}`, value: Number(s?.value ?? s?.amount ?? 0) }));
}

function NodeChip({ node, active, index, tone = 'primary' }) {
  return (
    <div
      className={cls(
        'relative flex min-w-[92px] max-w-[220px] flex-col items-center gap-0.5 rounded-2xl border px-3 py-2.5 text-center transition-all duration-500',
        active
          ? 'scale-105 border-primary bg-primary text-white shadow-lg shadow-primary/30'
          : 'border-line bg-surface text-ink opacity-75',
      )}
    >
      <span className={cls('grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold', active ? 'bg-white/25 text-white' : 'bg-surface2 text-muted')}>{index + 1}</span>
      <span className="unicode text-xs font-semibold leading-snug">{node.label}</span>
      {node.value > 0 && <span className={cls('text-[11px] font-bold', active ? 'text-white/90' : 'text-primary')}>{node.value}</span>}
    </div>
  );
}

function Arrow({ active }) {
  return (
    <svg width="34" height="18" viewBox="0 0 34 18" className="shrink-0" aria-hidden="true">
      <path d="M2 9 H26" stroke={active ? 'var(--c-primary)' : 'var(--c-line)'} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M22 4 L29 9 L22 14" fill="none" stroke={active ? 'var(--c-primary)' : 'var(--c-line)'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls('transition-all duration-500', active && 'translate-x-[1px]')} />
    </svg>
  );
}

export function Diagram({ diagram, activeIndex = 0 }) {
  const nodes = useMemo(() => normalizeNodes(diagram), [diagram]);
  const type = diagram?.type || 'flow';
  const safeActive = nodes.length ? Math.min(Math.max(0, activeIndex), nodes.length - 1) : 0;

  if (!nodes.length && !diagram?.formula) {
    return <div className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-muted">No visual was generated for this step. Use the explanation above and ask a follow-up question.</div>;
  }

  if (type === 'equation' && diagram?.formula) {
    const tokens = String(diagram.formula).split(/(\s+)/).filter((t) => t.trim().length);
    const hi = tokens.length ? safeActive % tokens.length : 0;
    return (
      <div className="flex min-h-[160px] flex-col items-center justify-center gap-4 rounded-2xl border border-line bg-surface2/50 p-5 text-center">
        <div className="unicode flex flex-wrap items-center justify-center gap-x-2 gap-y-2 text-2xl font-bold sm:text-3xl">
          {tokens.map((t, i) => (
            <span key={`${t}-${i}`} className={cls('rounded-lg px-1.5 py-1 transition-all duration-500', i === hi ? 'scale-110 bg-primary text-white shadow-md' : 'text-ink')}>{t}</span>
          ))}
        </div>
        {diagram.series?.length > 0 && (
          <div className="grid w-full gap-2 sm:grid-cols-2">
            {diagram.series.map((s, i) => (
              <div key={i} className="rounded-xl border border-line bg-surface px-3 py-2 text-left text-xs">
                <span className="font-semibold text-primary">{s.name || s.label || `Part ${i + 1}`}</span>
                {s.value !== undefined && <span className="ml-1 text-muted">= {s.value}</span>}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (type === 'cycle') {
    const R = 88;
    const size = 252;
    const cx = size / 2;
    const cy = size / 2;
    const pts = nodes.map((_, i) => {
      const a = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
      return { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a), a };
    });
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-surface2/50 p-4 sm:p-6">
        <div className="relative w-full max-w-[420px]">
          <svg viewBox={`0 0 ${size} ${size}`} className="h-auto w-full">
            <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--c-line)" strokeWidth="2" strokeDasharray="6 6" className="animate-spin-slow" style={{ transformOrigin: 'center', animationDuration: '22s' }} />
            {pts.map((p, i) => {
              const n = pts[(i + 1) % pts.length];
              const mx = (p.x + n.x) / 2;
              const my = (p.y + n.y) / 2;
              const on = i === safeActive || (i + 1) % pts.length === safeActive;
              return <line key={i} x1={p.x} y1={p.y} x2={n.x} y2={n.y} stroke={on ? 'var(--c-primary)' : 'var(--c-line)'} strokeWidth={on ? 3 : 1.5} className="transition-all duration-500" />;
            })}
            <circle cx={cx} cy={cy} r="40" fill="var(--c-primary)" opacity="0.12" />
            <text x={cx} y={cy + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--c-primary)">CYCLE</text>
            {pts.map((p, i) => (
              <g key={`d-${i}`}>
                <circle cx={p.x} cy={p.y} r={i === safeActive ? 9 : 6} fill={i === safeActive ? 'var(--c-primary)' : 'var(--c-surface)'} stroke="var(--c-primary)" strokeWidth="2" className="transition-all duration-500" />
                {i === safeActive && <circle cx={p.x} cy={p.y} r="15" fill="none" stroke="var(--c-primary)" strokeWidth="1.5" opacity="0.5" className="animate-pulse-ring" style={{ transformOrigin: `${p.x}px ${p.y}px` }} />}
              </g>
            ))}
          </svg>
        </div>
        <div className="mt-3 grid w-full gap-2 sm:grid-cols-2">
          {nodes.map((n, i) => (
            <button key={i} type="button" onClick={undefined} className={cls('rounded-xl border px-3 py-2 text-left text-xs transition', i === safeActive ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-line bg-surface text-ink')}>
              <span className="mr-1.5 font-bold">{i + 1}.</span><span className="unicode">{n.label}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (type === 'timeline') {
    return (
      <div className="rounded-2xl border border-line bg-surface2/50 p-4 sm:p-5">
        <ol className="relative ml-3 space-y-4 border-l-2 border-line pl-5">
          {nodes.map((n, i) => {
            const on = i === safeActive;
            const done = i < safeActive;
            return (
              <li key={i} className="relative animate-fade-up">
                <span className={cls('absolute -left-[29px] top-1 grid h-5 w-5 place-items-center rounded-full border-2 text-[10px] font-bold transition-all duration-500', on ? 'border-primary bg-primary text-white scale-110' : done ? 'border-primary bg-surface text-primary' : 'border-line bg-surface text-muted')}>{i + 1}</span>
                <div className={cls('rounded-xl border px-3 py-2 transition-all duration-500', on ? 'border-primary bg-primary/10 shadow-sm' : 'border-line bg-surface')}>
                  <p className="unicode text-sm font-semibold">{n.label}</p>
                  {n.description && <p className="unicode mt-0.5 text-xs text-muted">{n.description}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }

  if (type === 'bars') {
    const max = Math.max(1, ...nodes.map((n) => Math.abs(n.value) || 0));
    return (
      <div className="rounded-2xl border border-line bg-surface2/50 p-4 sm:p-5">
        <div className="space-y-3">
          {nodes.map((n, i) => (
            <div key={i}>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="unicode font-semibold">{n.label}</span>
                <span className="font-bold text-primary">{n.value}</span>
              </div>
              <div className="h-4 overflow-hidden rounded-full bg-surface">
                <div
                  className={cls('h-full rounded-full bg-gradient-to-r from-primary to-primary2 transition-all duration-700 ease-out', i === safeActive && 'ring-2 ring-primary/40')}
                  style={{ width: `${Math.max(4, (Math.abs(n.value) / max) * 100)}%`, transitionDelay: `${i * 80}ms` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (type === 'graph') {
    const W = 360; const H = 200; const pad = 28;
    const max = Math.max(1, ...nodes.map((n) => n.value || 0));
    const pts = nodes.map((n, i) => ({
      x: pad + (i / Math.max(1, nodes.length - 1)) * (W - pad * 2),
      y: H - pad - ((n.value || 0) / max) * (H - pad * 2),
    }));
    const shown = Math.min(pts.length, safeActive + 1);
    const d = pts.slice(0, shown).map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const area = shown > 1 ? `${d} L${pts[shown - 1].x} ${H - pad} L${pts[0].x} ${H - pad} Z` : '';
    return (
      <div className="rounded-2xl border border-line bg-surface2/50 p-3 sm:p-4">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full">
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={pad} x2={W - pad} y1={H - pad - f * (H - pad * 2)} y2={H - pad - f * (H - pad * 2)} stroke="var(--c-line)" strokeDasharray="3 5" strokeWidth="1" />
          ))}
          <line x1={pad} y1={pad / 2} x2={pad} y2={H - pad} stroke="var(--c-line)" strokeWidth="1.5" />
          <line x1={pad} y1={H - pad} x2={W - pad / 2} y2={H - pad} stroke="var(--c-line)" strokeWidth="1.5" />
          {area && <path d={area} fill="var(--c-primary)" opacity="0.12" className="transition-all duration-500" />}
          {d && <path d={d} fill="none" stroke="var(--c-primary)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
          {pts.map((p, i) => (
            <g key={i} className="transition-all duration-500" style={{ opacity: i <= safeActive ? 1 : 0.25 }}>
              <circle cx={p.x} cy={p.y} r={i === safeActive ? 6 : 4} fill={i === safeActive ? 'var(--c-primary)' : 'var(--c-surface)'} stroke="var(--c-primary)" strokeWidth="2.2" />
              {nodes.length <= 8 && <text x={p.x} y={p.y - 11} textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--c-ink)">{nodes[i].value}</text>}
              <text x={p.x} y={H - pad + 14} textAnchor="middle" fontSize="8.5" fill="var(--c-muted)">{String(nodes[i].label).slice(0, 10)}</text>
            </g>
          ))}
        </svg>
      </div>
    );
  }

  if (type === 'layers') {
    return (
      <div className="rounded-2xl border border-line bg-surface2/50 p-4 sm:p-5">
        <div className="flex flex-col-reverse gap-2">
          {nodes.map((n, i) => {
            const on = i === safeActive;
            return (
              <div key={i} className={cls('rounded-xl border px-4 py-3 transition-all duration-500', on ? 'border-primary bg-primary text-white shadow-lg shadow-primary/25 -translate-x-1' : 'border-line bg-surface')} style={{ marginLeft: `${i * 6}px` }}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="unicode text-sm font-bold">{n.label}</p>
                    {n.description && <p className={cls('unicode mt-0.5 text-xs', on ? 'text-white/85' : 'text-muted')}>{n.description}</p>}
                  </div>
                  <span className={cls('shrink-0 rounded-lg px-2 py-0.5 text-[10px] font-bold', on ? 'bg-white/20' : 'bg-surface2 text-muted')}>Layer {i + 1}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // default: flow / concept map
  return (
    <div className="rounded-2xl border border-line bg-surface2/50 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-center gap-2">
        {nodes.map((n, i) => (
          <div key={i} className="flex items-center gap-2 animate-fade-up" style={{ animationDelay: `${i * 70}ms` }}>
            {i > 0 && <Arrow active={i <= safeActive || i === safeActive + 0} />}
            <NodeChip node={n} active={i === safeActive} index={i} />
          </div>
        ))}
      </div>
      {Array.isArray(diagram?.edges) && diagram.edges.length > 0 && (
        <ul className="mt-4 grid gap-1.5 text-xs text-muted sm:grid-cols-2">
          {diagram.edges.map((e, i) => (
            <li key={i} className="unicode rounded-lg bg-surface px-2.5 py-1.5">
              <span className="font-semibold text-ink">{e.from ?? e.source}</span> → <span className="font-semibold text-ink">{e.to ?? e.target}</span>
              {e.label ? ` · ${e.label}` : ''}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Interactive step player: play / pause / replay / prev / next, synced with diagram highlighting.
export function LessonStage({ lesson, onActiveChange }) {
  const steps = useMemo(() => (Array.isArray(lesson?.steps) ? lesson.steps : []), [lesson]);
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(true);
  const timer = useRef(null);

  useEffect(() => { setActive(0); setPlaying(true); }, [lesson]);

  useEffect(() => { onActiveChange?.(active); }, [active, onActiveChange]);

  useEffect(() => {
    if (!playing || steps.length <= 1) return undefined;
    timer.current = setInterval(() => {
      setActive((cur) => {
        if (cur >= steps.length - 1) { setPlaying(false); return cur; }
        return cur + 1;
      });
    }, 5200);
    return () => clearInterval(timer.current);
  }, [playing, steps.length]);

  const current = steps[active] || {};
  const diagram = lesson?.diagram || {};
  const total = steps.length;

  const prev = () => { setPlaying(false); setActive((c) => Math.max(0, c - 1)); };
  const next = () => { setPlaying(false); setActive((c) => Math.min(Math.max(0, total - 1), c + 1)); };
  const replay = () => { setActive(0); setPlaying(total > 1); };

  return (
    <div>
      <Diagram diagram={diagram} activeIndex={active} />

      {total > 0 && (
        <>
          <div className="mt-4 rounded-2xl border border-primary/25 bg-primary/[0.06] p-3.5 sm:p-4" aria-live="polite">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <Pill tone="primary"><Lightbulb size={12} /> Step {active + 1} of {total}</Pill>
              {current.title && <span className="unicode truncate text-sm font-bold">{current.title}</span>}
            </div>
            <p key={active} className="unicode animate-fade-up whitespace-pre-wrap text-sm leading-relaxed text-ink">{current.narration || current.description || current.detail || '—'}</p>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" size="sm" icon={SkipBack} onClick={prev} disabled={active === 0} aria-label="Previous step">Prev</Button>
              <Button size="sm" icon={playing ? Pause : Play} onClick={() => { if (!playing && active >= total - 1) replay(); else setPlaying((p) => !p); }}>
                {playing ? 'Pause' : active >= total - 1 ? 'Replay' : 'Play'}
              </Button>
              <Button variant="secondary" size="sm" icon={SkipForward} onClick={next} disabled={active >= total - 1} aria-label="Next step">Next</Button>
              <Button variant="ghost" size="icon" icon={RotateCcw} onClick={replay} title="Replay from start" aria-label="Replay from start" />
            </div>
            <div className="flex items-center gap-1.5">
              {steps.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => { setPlaying(false); setActive(i); }}
                  className={cls('h-2 rounded-full transition-all duration-300', i === active ? 'w-5 bg-primary' : i < active ? 'w-2 bg-primary/45' : 'w-2 bg-line hover:bg-primary/30')}
                  aria-label={`Go to step ${i + 1}`}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default LessonStage;
