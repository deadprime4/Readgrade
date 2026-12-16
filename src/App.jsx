import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useApp } from './context.jsx';
import Shell from './components/Shell.jsx';
import Auth from './pages/Auth.jsx';

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Practice = lazy(() => import('./pages/Practice.jsx'));
const Tutor = lazy(() => import('./pages/Tutor.jsx'));
const Voice = lazy(() => import('./pages/Voice.jsx'));
const Animated = lazy(() => import('./pages/Animated.jsx'));
const LockIn = lazy(() => import('./pages/LockIn.jsx'));
const Notes = lazy(() => import('./pages/Notes.jsx'));
const Textbook = lazy(() => import('./pages/Textbook.jsx'));
const YouTube = lazy(() => import('./pages/YouTube.jsx'));
const Gamify = lazy(() => import('./pages/Gamify.jsx'));
const Focus = lazy(() => import('./pages/Focus.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));

function Splash() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-bg">
      <div className="h-16 w-16 rounded-3xl bg-gradient-to-br from-primary to-primary2 text-white flex items-center justify-center shadow-xl shadow-primary/25">
        <Loader2 size={30} className="animate-spin-slow" />
      </div>
      <p className="font-bold tracking-tight">StudySprint</p>
      <p className="text-xs text-muted -mt-3">Warming up your study space…</p>
    </div>
  );
}

function PageFallback() {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-muted text-sm">
      <Loader2 size={18} className="animate-spin-slow" /> Loading…
    </div>
  );
}

export default function App() {
  const { booted, user } = useApp();
  if (!booted) return <Splash />;
  if (!user) return <Auth />;

  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/" element={<Suspense fallback={<PageFallback />}><Dashboard /></Suspense>} />
        <Route path="/practice" element={<Suspense fallback={<PageFallback />}><Practice /></Suspense>} />
        <Route path="/tutor" element={<Suspense fallback={<PageFallback />}><Tutor /></Suspense>} />
        <Route path="/voice" element={<Suspense fallback={<PageFallback />}><Voice /></Suspense>} />
        <Route path="/animated" element={<Suspense fallback={<PageFallback />}><Animated /></Suspense>} />
        <Route path="/lockin" element={<Suspense fallback={<PageFallback />}><LockIn /></Suspense>} />
        <Route path="/notes" element={<Suspense fallback={<PageFallback />}><Notes /></Suspense>} />
        <Route path="/textbook" element={<Suspense fallback={<PageFallback />}><Textbook /></Suspense>} />
        <Route path="/youtube" element={<Suspense fallback={<PageFallback />}><YouTube /></Suspense>} />
        <Route path="/gamify" element={<Suspense fallback={<PageFallback />}><Gamify /></Suspense>} />
        <Route path="/focus" element={<Suspense fallback={<PageFallback />}><Focus /></Suspense>} />
        <Route path="/settings" element={<Suspense fallback={<PageFallback />}><Settings /></Suspense>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
