import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MonitorPlay, Search, Play, Bookmark, BookmarkCheck, Trash2, ExternalLink, History, RefreshCw,
  ListVideo, Film, AlertTriangle, Info, X, Clock, Library, Sparkles, Link2,
} from 'lucide-react';
import { get, post, del } from '../api.js';
import { useApp } from '../context.jsx';
import { Button, Card, Chip, EmptyState, Field, Input, Notice, Select, Skeleton } from '../components/ui.jsx';
import { cls, timeAgo, formatDate, truncate } from '../lib/util.js';

function watchUrl(kind, id) {
  return kind === 'playlist'
    ? `https://www.youtube.com/playlist?list=${encodeURIComponent(id)}`
    : `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
}

function embedUrl(kind, id) {
  return kind === 'playlist'
    ? `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(id)}&autoplay=1&rel=0`
    : `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`;
}

function fromSaved(r) {
  return {
    kind: r.kind === 'playlist' ? 'playlist' : 'video',
    youtubeId: r.youtube_id,
    title: r.title || 'Untitled',
    channel: r.channel || '',
    description: r.description || '',
    publishedAt: r.published_at || '',
    thumbnail: r.thumbnail || '',
    url: r.url || watchUrl(r.kind, r.youtube_id),
    savedRowId: r.id,
  };
}

const TABS = [
  { id: 'search', label: 'Search', icon: Search },
  { id: 'saved', label: 'Saved', icon: Bookmark },
  { id: 'history', label: 'History', icon: History },
];

export default function YouTube() {
  const { profile, config, notify } = useApp();
  const subjects = useMemo(() => {
    const list = Array.isArray(profile?.subjects) ? profile.subjects : [];
    return list.length ? [...list, 'General'] : ['General'];
  }, [profile]);

  const [tab, setTab] = useState('search');
  const [type, setType] = useState('video');
  const [q, setQ] = useState('');
  const [subject, setSubject] = useState('');
  const [chapter, setChapter] = useState('');

  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);

  const [saved, setSaved] = useState([]);
  const [savedLoading, setSavedLoading] = useState(true);
  const [savedErr, setSavedErr] = useState('');

  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const [playing, setPlaying] = useState(null);
  const [savingKey, setSavingKey] = useState('');

  const configured = config?.youtube !== false;

  const loadSaved = useCallback(async () => {
    setSavedLoading(true);
    setSavedErr('');
    try {
      const d = await get('/videos');
      setSaved(Array.isArray(d.saved) ? d.saved : []);
    } catch (e) {
      setSavedErr(e.message || 'Could not load your saved videos.');
    } finally {
      setSavedLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const d = await get('/videos/history');
      setHistory(Array.isArray(d.history) ? d.history : []);
    } catch {
      /* history is non-critical */
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSaved();
    loadHistory();
  }, [loadSaved, loadHistory]);

  useEffect(() => {
    if (!playing) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setPlaying(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing]);

  const savedKeys = useMemo(
    () => new Set(saved.map((r) => `${r.kind === 'playlist' ? 'playlist' : 'video'}:${r.youtube_id}`)),
    [saved],
  );

  const runSearch = useCallback(async (over = {}) => {
    const vq = (over.q ?? q).trim();
    const vsubject = (over.subject ?? subject).trim();
    const vchapter = (over.chapter ?? chapter).trim();
    const vtype = over.type ?? type;

    if (!vq && !vsubject && !vchapter) {
      setErr('Type a search query, or choose a subject/chapter to search with your study context.');
      return;
    }
    const params = new URLSearchParams();
    if (vq) params.set('q', vq);
    if (vsubject) params.set('subject', vsubject);
    if (vchapter) params.set('chapter', vchapter);
    if (profile?.board) params.set('board', profile.board);
    if (profile?.level) params.set('level', profile.level);
    params.set('type', vtype);

    setTab('search');
    setLoading(true);
    setErr('');
    setResult(null);
    try {
      const d = await get(`/youtube/search?${params.toString()}`);
      setResult(d);
      loadHistory();
    } catch (e) {
      setErr(e.message || 'YouTube search failed. Check your API key and quota, then try again.');
    } finally {
      setLoading(false);
    }
  }, [q, subject, chapter, type, profile, loadHistory]);

  const toggleSave = async (item) => {
    const key = `${item.kind}:${item.youtubeId}`;
    if (savingKey) return;
    setSavingKey(key);
    try {
      const d = await post('/videos', {
        youtubeId: item.youtubeId,
        kind: item.kind,
        title: item.title,
        channel: item.channel,
        thumbnail: item.thumbnail,
        description: item.description,
        publishedAt: item.publishedAt,
        url: item.url,
      });
      notify(d.saved ? 'Saved to your library.' : 'Removed from saved.', 'success');
      await loadSaved();
    } catch (e) {
      notify(e.message || 'Could not update saved videos.', 'error');
    } finally {
      setSavingKey('');
    }
  };

  const removeSaved = async (row) => {
    try {
      await del(`/videos/${row.id}`);
      setSaved((prev) => prev.filter((r) => r.id !== row.id));
      notify('Removed from saved.', 'success');
    } catch (e) {
      notify(e.message || 'Could not remove the saved item.', 'error');
    }
  };

  const runHistoryAgain = (h) => {
    const ctx = h.context && typeof h.context === 'object' ? h.context : {};
    const t = h.type === 'playlist' || ctx.type === 'playlist' ? 'playlist' : 'video';
    setQ(h.query || '');
    setType(t);
    setSubject(ctx.subject || '');
    setChapter(ctx.chapter || '');
    runSearch({ q: h.query || '', type: t, subject: ctx.subject || '', chapter: ctx.chapter || '' });
  };

  const renderItem = (item) => {
    const key = `${item.kind}:${item.youtubeId}`;
    const isSaved = savedKeys.has(key);
    return (
      <Card key={key} className="flex flex-col overflow-hidden p-0">
        <div className="relative aspect-video w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
          {item.thumbnail ? (
            <img src={item.thumbnail} alt={item.title} loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-slate-400">
              {item.kind === 'playlist' ? <ListVideo className="h-10 w-10" /> : <Film className="h-10 w-10" />}
            </div>
          )}
          {item.kind === 'playlist' && (
            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-semibold text-white">
              <ListVideo className="h-3 w-3" /> Playlist
            </span>
          )}
          <button
            type="button"
            onClick={() => setPlaying(item)}
            className="absolute inset-0 flex items-center justify-center bg-black/0 transition hover:bg-black/30 focus:bg-black/30"
            aria-label={`Play ${item.title}`}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-rose-600 shadow-lg transition group-hover:scale-105">
              <Play className="ml-0.5 h-5 w-5" />
            </span>
          </button>
        </div>
        <div className="flex flex-1 flex-col p-3">
          <h3 className="font-semibold leading-snug text-slate-800 dark:text-slate-100 line-clamp-2" title={item.title}>
            {item.title}
          </h3>
          <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-brand-700 dark:text-brand-300">
            <MonitorPlay className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{item.channel || 'Unknown channel'}</span>
          </p>
          {item.publishedAt && (
            <p className="mt-0.5 text-[11px] text-slate-400">
              {formatDate(item.publishedAt, { dateStyle: 'medium' })}
            </p>
          )}
          {item.description && (
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400 line-clamp-3" title={item.description}>
              {truncate(item.description, 220)}
            </p>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
            <Button size="sm" variant="secondary" onClick={() => setPlaying(item)}>
              <Play className="h-3.5 w-3.5" /> Play
            </Button>
            <a
              href={item.url || watchUrl(item.kind, item.youtubeId)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ExternalLink className="h-3.5 w-3.5" /> YouTube
            </a>
            <span className="flex-1" />
            <Button
              size="sm"
              variant={isSaved ? 'primary' : 'ghost'}
              onClick={() => toggleSave(item)}
              loading={savingKey === key}
              title={isSaved ? 'Remove from saved' : 'Save for later'}
            >
              {isSaved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
              {isSaved ? 'Saved' : 'Save'}
            </Button>
          </div>
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <MonitorPlay className="h-6 w-6 text-rose-600" /> YouTube Learning
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Find educational videos, channels and public playlists for your board, class, subject and chapter.
        </p>
      </div>

      {!configured && (
        <Notice tone="warn" title="YouTube Data API v3 is not configured">
          Add <code className="rounded bg-black/5 px-1 py-0.5 text-xs dark:bg-white/10">YOUTUBE_API_KEY</code> in Settings → Environment variables to search YouTube. Saved videos and history still work from your account, and no placeholder results are shown in the meantime.
        </Notice>
      )}

      {/* ---------------------------------- search --------------------------------- */}
      <Card className="p-4">
        <form
          onSubmit={(e) => { e.preventDefault(); runSearch(); }}
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800" role="tablist" aria-label="Search type">
              <button
                type="button"
                role="tab"
                aria-selected={type === 'video'}
                onClick={() => setType('video')}
                className={cls('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                  type === 'video' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400')}
              >
                <Film className="h-3.5 w-3.5" /> Videos
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={type === 'playlist'}
                onClick={() => setType('playlist')}
                className={cls('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                  type === 'playlist' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400')}
              >
                <ListVideo className="h-3.5 w-3.5" /> Playlists
              </button>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Public YouTube data via the official Data API v3.
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_180px_200px_auto]">
            <Field label="Search query (optional if you pick a subject/chapter)">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={type === 'playlist' ? 'e.g. Class 10 Science full chapter playlists' : 'e.g. photosynthesis explained in Kannada'}
                  className="pl-9"
                  aria-label="Search YouTube"
                />
              </div>
            </Field>
            <Field label="Subject">
              <Select value={subject} onChange={(e) => setSubject(e.target.value)}>
                <option value="">Any subject</option>
                {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </Field>
            <Field label="Chapter">
              <Input value={chapter} onChange={(e) => setChapter(e.target.value)} placeholder="e.g. Light – Reflection" />
            </Field>
            <div className="flex items-end">
              <Button type="submit" loading={loading} disabled={!configured} className="w-full md:w-auto">
                <Search className="h-4 w-4" /> Search
              </Button>
            </div>
          </div>
          {profile && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Search context: {[profile.board, profile.level, profile.stream].filter(Boolean).join(' · ')}
            </p>
          )}
        </form>
      </Card>

      {/* ----------------------------------- tabs ---------------------------------- */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
        {TABS.map((t) => {
          const Icon = t.icon;
          const count = t.id === 'saved' ? saved.length : t.id === 'history' ? history.length : (result?.items?.length || 0);
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cls(
                'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition',
                tab === t.id
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
              aria-pressed={tab === t.id}
            >
              <Icon className="h-4 w-4" /> {t.label}
              {t.id !== 'search' && count > 0 && (
                <span className={cls('rounded-full px-1.5 text-[11px]', tab === t.id ? 'bg-white/20' : 'bg-slate-200 dark:bg-slate-700')}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* -------------------------------- search tab ------------------------------- */}
      {tab === 'search' && (
        <div className="space-y-4">
          {err && (
            <Notice tone="error" title="YouTube search did not complete">
              {err}
              <div className="mt-2">
                <Button size="sm" variant="secondary" onClick={() => runSearch()}><RefreshCw className="h-3.5 w-3.5" /> Try again</Button>
              </div>
            </Notice>
          )}

          {loading && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Card key={i} className="overflow-hidden p-0">
                  <Skeleton className="aspect-video w-full rounded-none" />
                  <div className="space-y-2 p-3">
                    <Skeleton className="h-4 w-5/6" />
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-3 w-full" />
                  </div>
                </Card>
              ))}
            </div>
          )}

          {!loading && !err && !result && (
            <EmptyState
              icon={MonitorPlay}
              title="Search educational videos and playlists"
              text="Enter a query, or choose a subject and chapter and press Search. Results come straight from YouTube Data API v3 — nothing is invented when the API is unavailable."
            />
          )}

          {!loading && result && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  <span className="font-semibold">{result.items?.length || 0}</span> result{(result.items?.length || 0) === 1 ? '' : 's'} for{' '}
                  <span className="font-medium">“{result.query}”</span>
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip>{result.type === 'playlist' ? <ListVideo className="h-3 w-3" /> : <Film className="h-3 w-3" />} {result.type === 'playlist' ? 'Playlists' : 'Videos'}</Chip>
                  <Chip><Link2 className="h-3 w-3" /> Source: YouTube Data API v3</Chip>
                </div>
              </div>

              {(result.items || []).length === 0 ? (
                <EmptyState
                  icon={Search}
                  title="No results found"
                  text="Try simpler keywords, a different subject/chapter, or switch between Videos and Playlists. You can also open YouTube directly from the context link below."
                  action={
                    <a
                      href={`https://www.youtube.com/results?search_query=${encodeURIComponent(result.query || q)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                    >
                      <ExternalLink className="h-4 w-4" /> Search on YouTube
                    </a>
                  }
                />
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {result.items.map((it) => renderItem({
                    kind: it.kind === 'playlist' ? 'playlist' : 'video',
                    youtubeId: it.youtubeId,
                    title: it.title,
                    channel: it.channel,
                    description: it.description,
                    publishedAt: it.publishedAt,
                    thumbnail: it.thumbnail,
                    url: it.url || watchUrl(it.kind, it.youtubeId),
                  }))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* -------------------------------- saved tab -------------------------------- */}
      {tab === 'saved' && (
        <div className="space-y-4">
          {savedErr && (
            <Notice tone="error" title="Could not load saved videos">
              {savedErr}
              <div className="mt-2"><Button size="sm" variant="secondary" onClick={loadSaved}><RefreshCw className="h-3.5 w-3.5" /> Retry</Button></div>
            </Notice>
          )}
          {savedLoading ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full" />)}
            </div>
          ) : saved.length === 0 ? (
            <EmptyState
              icon={Bookmark}
              title="No saved videos yet"
              text="Search for videos or playlists and press Save to keep them here for revision."
              action={<Button onClick={() => setTab('search')}><Search className="h-4 w-4" /> Find videos</Button>}
            />
          ) : (
            <ul className="space-y-2">
              {saved.map((row) => {
                const item = fromSaved(row);
                return (
                  <li key={row.id} className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => setPlaying(item)}
                      className="relative h-20 w-32 shrink-0 overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800"
                      aria-label={`Play ${item.title}`}
                    >
                      {item.thumbnail ? (
                        <img src={item.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-slate-400">
                          {item.kind === 'playlist' ? <ListVideo className="h-6 w-6" /> : <Film className="h-6 w-6" />}
                        </span>
                      )}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/20 text-white">
                        <Play className="h-5 w-5" />
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold leading-snug line-clamp-2" title={item.title}>{item.title}</p>
                      <p className="mt-0.5 truncate text-xs font-medium text-brand-700 dark:text-brand-300">{item.channel || 'Unknown channel'}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                        {item.kind === 'playlist' ? 'Playlist' : 'Video'}
                        {item.publishedAt ? ` · ${formatDate(item.publishedAt, { dateStyle: 'medium' })}` : ''}
                        {row.created_at ? ` · Saved ${timeAgo(row.created_at)}` : ''}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => setPlaying(item)}><Play className="h-3.5 w-3.5" /> Play</Button>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Open
                        </a>
                        <span className="flex-1" />
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-900/20"
                          onClick={() => removeSaved(row)}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* ------------------------------- history tab ------------------------------- */}
      {tab === 'history' && (
        <div className="space-y-4">
          {historyLoading ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
          ) : history.length === 0 ? (
            <EmptyState
              icon={History}
              title="No learning history yet"
              text="Searches you run for videos and playlists are recorded here so you can jump back to them."
              action={<Button onClick={() => setTab('search')}><Search className="h-4 w-4" /> Start searching</Button>}
            />
          ) : (
            <ul className="space-y-2">
              {history.map((h) => {
                const ctx = h.context && typeof h.context === 'object' ? h.context : {};
                const results = Array.isArray(h.results) ? h.results : [];
                const t = h.type === 'playlist' || ctx.type === 'playlist' ? 'playlist' : 'video';
                return (
                  <li key={h.id} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold break-words">{h.query || '(context search)'}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {timeAgo(h.created_at)}</span>
                          <Chip>{t === 'playlist' ? 'Playlists' : 'Videos'}</Chip>
                          {ctx.subject && <Chip>{ctx.subject}</Chip>}
                          {ctx.chapter && <Chip>{ctx.chapter}</Chip>}
                          <Chip>{results.length} result{results.length === 1 ? '' : 's'}</Chip>
                        </div>
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => runHistoryAgain(h)} disabled={!configured}>
                        <RefreshCw className="h-3.5 w-3.5" /> Search again
                      </Button>
                    </div>
                    {results.length > 0 && (
                      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        {results.slice(0, 4).map((r, i) => (
                          <li key={i} className="flex items-center gap-2 rounded-xl bg-slate-50 px-2 py-1.5 text-xs dark:bg-slate-950/40">
                            <span className="flex h-7 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-200 text-slate-400 dark:bg-slate-800">
                              {r.thumbnail ? <img src={r.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Film className="h-3.5 w-3.5" />}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-medium" title={r.title}>{r.title}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* -------------------------------- player modal ------------------------------ */}
      {playing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={playing.title}
          onClick={(e) => { if (e.target === e.currentTarget) setPlaying(null); }}
        >
          <div className="w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold" title={playing.title}>{playing.title}</p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">{playing.channel}</p>
              </div>
              <button
                type="button"
                onClick={() => setPlaying(null)}
                className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                aria-label="Close player"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe
                key={`${playing.kind}:${playing.youtubeId}`}
                src={embedUrl(playing.kind, playing.youtubeId)}
                title={playing.title}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Played through the official YouTube embed. Some videos block embedding or need sign-in on YouTube.
              </p>
              <a
                href={playing.url || watchUrl(playing.kind, playing.youtubeId)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open on YouTube
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
