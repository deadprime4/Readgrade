// Browser speech helpers with explicit capability checks (no silent fallbacks).
export function ttsSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';
}

export function sttSupported() {
  return typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function langForSubject(subject) {
  const s = String(subject || '').toLowerCase();
  if (s.includes('kannada')) return 'kn-IN';
  if (s.includes('hindi')) return 'hi-IN';
  if (s.includes('sanskrit')) return 'hi-IN';
  return 'en-IN';
}

function plainText(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~|]/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);
}

export function speak(text, { lang = 'en-IN', rate = 1, onStart, onEnd } = {}) {
  if (!ttsSupported()) { onEnd?.(); return false; }
  const clean = plainText(text);
  if (!clean) { onEnd?.(); return false; }
  try {
    window.speechSynthesis.cancel();
    const u = new window.SpeechSynthesisUtterance(clean);
    u.lang = lang;
    u.rate = Math.max(0.5, Math.min(2, rate));
    const voices = window.speechSynthesis.getVoices?.() || [];
    const base = lang.split('-')[0];
    const voice = voices.find((v) => v.lang === lang) || voices.find((v) => v.lang?.toLowerCase().startsWith(base));
    if (voice) u.voice = voice;
    u.onstart = () => onStart?.();
    u.onend = () => onEnd?.();
    u.onerror = () => onEnd?.();
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export function stopSpeaking() {
  if (!ttsSupported()) return;
  try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
}

// Starts speech-to-text. Returns a handle with stop(); calls onError with a readable message.
export function startListening({ lang = 'en-IN', onResult, onEnd, onError } = {}) {
  if (!sttSupported()) {
    onError?.(new Error('Speech recognition is not supported in this browser. Use Chrome or Edge, or type your question.'));
    return null;
  }
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec;
  try {
    rec = new Ctor();
  } catch (err) {
    onError?.(err);
    return null;
  }
  rec.lang = lang;
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const r = event.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    onResult?.(`${finalText}${interim}`.trim(), !!interim);
  };
  rec.onerror = (event) => {
    const map = {
      'not-allowed': 'Microphone permission was denied. Allow microphone access in your browser settings and try again.',
      'service-not-allowed': 'Speech recognition was blocked by the browser. Check microphone permissions.',
      'no-speech': 'No speech was detected. Try speaking again closer to the microphone.',
      'audio-capture': 'No microphone was found on this device.',
      network: 'Speech recognition needs a network connection and could not reach the speech service.',
      aborted: '',
    };
    const msg = map[event.error] ?? `Speech recognition stopped (${event.error || 'unknown error'}).`;
    if (msg) onError?.(new Error(msg));
  };
  rec.onend = () => onEnd?.();
  try {
    rec.start();
  } catch (err) {
    onError?.(err);
    return null;
  }
  return { stop: () => { try { rec.stop(); } catch { /* ignore */ } }, abort: () => { try { rec.abort(); } catch { /* ignore */ } } };
}
