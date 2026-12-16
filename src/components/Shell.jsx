import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Target, Bot, Mic, Sparkles, Lock, NotebookPen, BookOpen, MonitorPlay, Trophy, Timer,
  Settings as SettingsIcon, Menu, X, LogOut, User, Sun, Moon, Monitor, Flame, Zap, ChevronRight,
} from 'lucide-react';
import { useApp } from '../context.jsx';
import { cls } from '../lib/util.js';
import { ProgressBar } from './ui.jsx';

export const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true, bottom: true },
  { to: '/practice', label: 'Practice', icon: Target, bottom: true },
  { to: '/tutor', label: 'AI Tutor', icon: Bot, bottom: true },
  { to: '/lockin', label: 'Lock In', icon: Lock, bottom: true },
  { to: '/notes', label: 'Notes', icon: NotebookPen },
  { to: '/voice', label: 'Voice Learning', icon: Mic },
  { to: '/animated', label: 'Animated Learning', icon: Sparkles },
  { to: '/textbook', label: 'Textbook Solutions', icon: BookOpen },
  { to: '/youtube', label: 'Video Learning', icon: MonitorPlay },
  { to: '/gamify', label: 'Gamify', icon: Trophy },
  { to: '/focus', label: 'Focus Mode', icon: Timer },
  { to: '/settings', label: 'Settings', icon: SettingsIcon, bottom: true },
];

const THEME_ICON = { light: Sun, dark: Moon, system: Monitor };
const THEME_NEXT = { light: 'dark', dark: 'system', system: 'light' };
const THEME_LABEL = { light: 'Light', dark: 'Dark', system: 'System' };

function ThemeCycle({ compact = false }) {
  const { theme, setTheme, notify } = useApp();
  const Icon = THEME_ICON[theme] || Monitor;
  return (
    <button
      type="button"
      onClick={() => {
        const next = THEME_NEXT[theme] || 'dark';
        setTheme(next);
        notify(`Theme: ${THEME_LABEL[next]}`, 'info', 1400);
      }}
      className={cls('btn btn-secondary btn-icon', compact && 'h-10 w-10')}
      title={`Theme: ${THEME_LABEL[theme] || 'System'} — tap to change`}
      aria-label="Change theme"
    >
      <Icon size={17} />
    </button>
  );
}

export default function Shell() {
  const { user, profile, level, streak, logout } = useApp();
  const [drawer, setDrawer] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => { setDrawer(false); setAccountOpen(false); window.scrollTo?.({ top: 0 }); }, [location.pathname]);
  useEffect(() => {
    document.body.style.overflow = drawer ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [drawer]);

  const current = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));
  const bottomNav = NAV.filter((n) => n.bottom).slice(0, 4);
  const initials = (user?.name || user?.email || 'S').trim().slice(0, 1).toUpperCase();
  const xp = level?.xp ?? 0;

  async function handleLogout() {
    await logout();
    navigate('/');
  }

  return (
    <div className="min-h-screen bg-bg text-ink">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex flex-col fixed inset-y-0 left-0 w-[250px] border-r border-line bg-surface/80 backdrop-blur-xl z-30">
        <div className="px-4 py-5 flex items-center gap-2.5">
          <div className="h-10 w-10 rounded-2xl bg-gradient-to-br from-primary to-primary2 text-white flex items-center justify-center shadow-lg shadow-primary/25">
            <Zap size={20} />
          </div>
          <div className="leading-tight">
            <p className="font-extrabold tracking-tight">StudySprint</p>
            <p className="text-[11px] text-muted">Learn smarter, every day</p>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-0.5">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => cls('nav-item', isActive && 'nav-item-active')}
            >
              <item.icon size={17} className="shrink-0" />
              <span className="truncate">{item.label}</span>
              <ChevronRight size={14} className="ml-auto opacity-0 group-hover:opacity-50" />
            </NavLink>
          ))}
        </nav>
        <div className="p-3 border-t border-line">
          <div className="rounded-2xl bg-surface2 p-3">
            <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
              <span>Level {level?.level ?? 1} · {level?.title || ''}</span>
              <span className="text-muted">{xp} XP</span>
            </div>
            <ProgressBar value={Math.max(0, Math.min(1, Number(level?.progress) || 0))} />
            <p className="text-[11px] text-muted mt-1.5 flex items-center gap-1"><Flame size={12} className="text-warn" /> {streak?.current ?? 0}-day streak</p>
          </div>
        </div>
      </aside>

      {/* Mobile / tablet top bar */}
      <header className="lg:hidden sticky top-0 z-30 border-b border-line bg-surface/85 backdrop-blur-xl">
        <div className="flex items-center gap-2 px-3 h-14">
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => setDrawer(true)} aria-label="Open menu">
            <Menu size={20} />
          </button>
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-primary to-primary2 text-white flex items-center justify-center shrink-0">
              <Zap size={16} />
            </div>
            <div className="min-w-0 leading-tight">
              <p className="font-bold text-sm truncate">{current?.label || 'StudySprint'}</p>
              <p className="text-[10px] text-muted truncate">{profile?.board} · {profile?.level}</p>
            </div>
          </div>
          <span className="pill bg-primary/15 text-primary shrink-0"><Zap size={12} /> {xp}</span>
          <ThemeCycle compact />
          <button type="button" onClick={() => setAccountOpen((v) => !v)} className="h-10 w-10 rounded-xl bg-primary/15 text-primary font-bold text-sm shrink-0" aria-label="Account">
            {initials}
          </button>
        </div>
      </header>

      {/* Mobile bottom nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-line bg-surface/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5">
          {bottomNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => cls('flex flex-col items-center justify-center gap-0.5 py-2.5 text-[10px] font-semibold transition-colors', isActive ? 'text-primary' : 'text-muted')}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
            </NavLink>
          ))}
          <button type="button" onClick={() => setDrawer(true)} className="flex flex-col items-center justify-center gap-0.5 py-2.5 text-[10px] font-semibold text-muted">
            <Menu size={19} />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Main content */}
      <main className="lg:pl-[250px] pb-24 lg:pb-8">
        <div className="mx-auto w-full max-w-6xl px-3 sm:px-5 lg:px-8 pt-4 sm:pt-6">
          <Outlet />
        </div>
      </main>

      {/* Mobile drawer */}
      {drawer ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-[270px] max-w-[82vw] bg-surface border-r border-line flex flex-col animate-slide-in">
            <div className="px-4 h-14 flex items-center justify-between border-b border-line">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-primary to-primary2 text-white flex items-center justify-center"><Zap size={16} /></div>
                <span className="font-extrabold tracking-tight">StudySprint</span>
              </div>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setDrawer(false)} aria-label="Close menu"><X size={18} /></button>
            </div>
            <div className="px-4 py-3 border-b border-line">
              <p className="font-semibold text-sm truncate">{user?.name}</p>
              <p className="text-xs text-muted truncate">{profile?.board} · {profile?.level}{profile?.stream ? ` · ${profile.stream}` : ''}</p>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
              {NAV.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => cls('nav-item', isActive && 'nav-item-active')}>
                  <item.icon size={17} />
                  {item.label}
                </NavLink>
              ))}
            </nav>
            <div className="p-3 border-t border-line">
              <button type="button" onClick={handleLogout} className="btn btn-secondary w-full justify-center" >
                <LogOut size={16} /> Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Account popover (mobile top bar) */}
      {accountOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setAccountOpen(false)}>
          <div className="absolute top-16 right-3 w-56 rounded-2xl border border-line bg-surface shadow-2xl p-2" onClick={(e) => e.stopPropagation()}>
            <div className="px-3 py-2 border-b border-line">
              <p className="font-semibold text-sm truncate">{user?.name}</p>
              <p className="text-xs text-muted truncate">{user?.email}</p>
            </div>
            <button type="button" className="nav-item w-full" onClick={() => { setAccountOpen(false); navigate('/settings'); }}>
              <User size={16} /> Profile &amp; settings
            </button>
            <button type="button" className="nav-item w-full text-danger" onClick={handleLogout}>
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
