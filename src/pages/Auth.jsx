import { useState } from 'react';
import {
  Zap, Mail, LockKeyhole, User, ArrowRight, Bot, NotebookPen, Target, MonitorPlay, Trophy, Timer, Mic, Sparkles, BookOpen, ShieldCheck,
} from 'lucide-react';
import { post } from '../api.js';
import { useApp } from '../context.jsx';
import { Button, Field, Input, Notice } from '../components/ui.jsx';
import { cls } from '../lib/util.js';

const FEATURES = [
  { icon: Bot, title: 'AI Tutor', text: 'Step-by-step explanations, doubt solving and follow-up chats.' },
  { icon: Target, title: 'Smart Practice', text: 'Random questions that adapt and track your weak topics.' },
  { icon: LockKeyhole, title: 'Lock In', text: 'Upload pages & PDFs, get questions and instant corrections.' },
  { icon: NotebookPen, title: 'Notes & Solutions', text: 'AI notes, verified textbook solutions, print & PDF export.' },
  { icon: Trophy, title: 'Gamify', text: 'XP, levels, badges, daily challenges and boss battles.' },
  { icon: Mic, title: 'Voice & Visual', text: 'Talk to your tutor and watch animated concept diagrams.' },
];

export default function Auth() {
  const { notify, loginWith, theme } = useApp();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    if (mode === 'register' && name.trim().length < 2) { setError('Please enter your name.'); return; }
    if (mode === 'register' && password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    setBusy(true);
    try {
      const data = mode === 'register'
        ? await post('/auth/register', { name: name.trim(), email: email.trim(), password })
        : await post('/auth/login', { email: email.trim(), password });
      loginWith(data);
      notify(mode === 'register' ? `Welcome to StudySprint, ${name.trim().split(' ')[0]}!` : 'Welcome back!', 'success');
    } catch (err) {
      setError(err?.message || 'Could not sign you in. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next) {
    setMode(next); setError('');
  }

  return (
    <div className="min-h-screen bg-bg text-ink grid lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <div className="relative overflow-hidden bg-gradient-to-br from-primary via-primary to-primary2 text-white px-5 sm:px-10 pt-8 pb-10 lg:py-12 flex flex-col">
        <div className="absolute -top-24 -right-24 h-72 w-72 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
        <div className="absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-black/15 blur-2xl" aria-hidden="true" />
        <div className="relative flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center shadow-lg">
            <Zap size={22} />
          </div>
          <div>
            <p className="text-xl font-extrabold tracking-tight leading-none">StudySprint</p>
            <p className="text-xs text-white/75 mt-0.5">Your AI study companion for Class 10, 1st PUC &amp; 2nd PUC</p>
          </div>
        </div>
        <div className="relative mt-8 lg:mt-12 max-w-lg">
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight">
            Study smarter.<br className="hidden sm:block" /> Sprint past every exam.
          </h1>
          <p className="mt-3 text-white/85 text-sm sm:text-base leading-relaxed">
            Karnataka State Board, CBSE and NCERT — practice, revision, doubt solving, notes and focus tools in one fast workspace.
          </p>
        </div>
        <div className="relative mt-6 lg:mt-8 grid sm:grid-cols-2 gap-2.5 max-w-xl">
          {FEATURES.map((f) => (
            <div key={f.title} className="flex items-start gap-2.5 rounded-2xl bg-white/10 border border-white/15 px-3 py-2.5 backdrop-blur-sm">
              <div className="h-8 w-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0"><f.icon size={16} /></div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">{f.title}</p>
                <p className="text-[11px] text-white/75 leading-snug mt-0.5">{f.text}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="relative mt-auto hidden lg:flex items-center gap-2 pt-8 text-[11px] text-white/70">
          <ShieldCheck size={14} /> Your notes, answers and progress stay private to your account.
        </p>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center px-4 sm:px-8 py-8 lg:py-12">
        <div className="w-full max-w-md">
          <div className="lg:hidden flex items-center gap-2 mb-5">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-primary to-primary2 text-white flex items-center justify-center"><Zap size={18} /></div>
            <span className="font-extrabold tracking-tight">StudySprint</span>
          </div>
          <div className="inline-flex rounded-2xl bg-surface2 p-1 mb-5">
            {[['login', 'Sign in'], ['register', 'Create account']].map(([k, label]) => (
              <button key={k} type="button" onClick={() => switchMode(k)} className={cls('px-4 py-1.5 rounded-xl text-sm font-semibold transition-colors', mode === k ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}>
                {label}
              </button>
            ))}
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">{mode === 'login' ? 'Welcome back' : 'Start your first sprint'}</h2>
          <p className="text-sm text-muted mt-1">{mode === 'login' ? 'Sign in to continue your streak and pick up where you left off.' : 'Create a free account to save notes, quiz history and progress.'}</p>

          <form onSubmit={submit} className="mt-5 space-y-3.5" noValidate>
            {mode === 'register' && (
              <Field label="Full name">
                <div className="relative">
                  <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ananya Rao" autoComplete="name" className="pl-9" maxLength={80} />
                </div>
              </Field>
            )}
            <Field label="Email">
              <div className="relative">
                <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" className="pl-9" inputMode="email" />
              </div>
            </Field>
            <Field label="Password" hint={mode === 'register' ? 'At least 6 characters.' : undefined}>
              <div className="relative">
                <LockKeyhole size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} className="pl-9" />
              </div>
            </Field>
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" size="lg" loading={busy} className="w-full justify-center" icon={busy ? undefined : ArrowRight}>
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create my account'}
            </Button>
          </form>

          <p className="text-xs text-muted mt-4 text-center">
            {mode === 'login' ? 'New to StudySprint? ' : 'Already have an account? '}
            <button type="button" className="font-semibold text-primary hover:underline" onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}>
              {mode === 'login' ? 'Create an account' : 'Sign in instead'}
            </button>
          </p>
          <p className="text-[11px] text-muted mt-6 text-center leading-relaxed">
            AI answers are study support, not officially verified solutions. Always cross-check with your textbook.
          </p>
        </div>
      </div>
    </div>
  );
}
