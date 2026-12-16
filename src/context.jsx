import { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { api, post, patch } from './api.js';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const THEME_KEY = 'ss-theme';
const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function applyThemeClass(pref) {
  const dark = pref === 'dark' || (pref !== 'light' && !!media?.matches);
  document.documentElement.classList.toggle('dark', dark);
  return dark;
}

function AppProvider({ children }) {
  const [booted, setBooted] = useState(false);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [level, setLevel] = useState(null);
  const [streak, setStreak] = useState(null);
  const [config, setConfig] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [theme, setThemeState] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) || 'system'; } catch { return 'system'; }
  });
  const toastId = useRef(0);

  const notify = useCallback((message, tone = 'info', timeout = 3800) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-3), { id, message, tone }]);
    if (timeout) setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), timeout);
    return id;
  }, []);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const applyTheme = useCallback((pref, { persist = true } = {}) => {
    const next = ['light', 'dark', 'system'].includes(pref) ? pref : 'system';
    setThemeState(next);
    if (persist) {
      try { localStorage.setItem(THEME_KEY, next); } catch { /* storage may be blocked */ }
    }
    applyThemeClass(next);
  }, []);

  useEffect(() => {
    applyThemeClass(theme);
    if (!media) return undefined;
    const onChange = () => { if (theme === 'system') applyThemeClass(theme); };
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, [theme]);

  const absorb = useCallback((data) => {
    if (!data) return;
    if (data.user) setUser(data.user);
    if (data.profile) {
      setProfile(data.profile);
      if (data.profile.theme && data.profile.theme !== 'system') applyTheme(data.profile.theme);
    }
    if (data.level) setLevel(data.level);
    if (data.streak !== undefined) setStreak(data.streak);
    if (data.config) setConfig(data.config);
  }, [applyTheme]);

  const refresh = useCallback(async () => {
    try {
      const data = await api('/auth/me');
      absorb(data);
      return data;
    } catch (err) {
      if (err.status === 401) { setUser(null); }
      return null;
    } finally {
      setBooted(true);
    }
  }, [absorb]);

  useEffect(() => {
    refresh();
    const onUnauthorized = () => { setUser(null); };
    const onConfig = () => {
      api('/config').then((c) => setConfig(c)).catch(() => {});
      refresh();
    };
    window.addEventListener('ss-unauthorized', onUnauthorized);
    window.addEventListener('ss-config-changed', onConfig);
    return () => {
      window.removeEventListener('ss-unauthorized', onUnauthorized);
      window.removeEventListener('ss-config-changed', onConfig);
    };
  }, [refresh]);

  const saveProfile = useCallback(async (patchObj) => {
    const data = await patch('/profile', patchObj);
    absorb(data);
    return data;
  }, [absorb]);

  const loginWith = useCallback((data) => {
    absorb(data);
    setBooted(true);
  }, [absorb]);

  const logout = useCallback(async () => {
    try { await post('/auth/logout'); } catch { /* ignore */ }
    setUser(null); setProfile(null); setLevel(null); setStreak(null);
    applyTheme(theme);
  }, [theme, applyTheme]);

  const value = useMemo(() => ({
    booted, user, profile, level, streak, config, theme, toasts,
    notify, dismiss, refresh, saveProfile, setTheme: applyTheme, loginWith, logout, absorb,
  }), [booted, user, profile, level, streak, config, theme, toasts, notify, dismiss, refresh, saveProfile, applyTheme, loginWith, logout, absorb]);

  return <AppCtx.Provider value={value}>{children}{<ToastHost toasts={toasts} dismiss={dismiss} />}</AppCtx.Provider>;
}

function ToastHost({ toasts, dismiss }) {
  if (!toasts.length) return null;
  const tones = {
    success: 'border-accent/60 bg-surface text-ink',
    error: 'border-danger/60 bg-surface text-ink',
    warn: 'border-warn/60 bg-surface text-ink',
    info: 'border-primary/50 bg-surface text-ink',
  };
  const dots = { success: 'bg-accent', error: 'bg-danger', warn: 'bg-warn', info: 'bg-primary' };
  return (
    <div className="fixed z-[70] bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 w-[min(92vw,420px)] flex flex-col gap-2 pointer-events-none no-print">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={`pointer-events-auto text-left text-sm font-medium rounded-2xl border shadow-lg px-4 py-3 flex items-start gap-2.5 animate-fade-up ${tones[t.tone] || tones.info}`}
        >
          <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${dots[t.tone] || dots.info}`} />
          <span className="flex-1">{t.message}</span>
        </button>
      ))}
    </div>
  );
}

export { AppProvider };
export default AppProvider;
