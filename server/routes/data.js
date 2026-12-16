import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import {
  all, get, insert, run, nowIso, today, readProfile, writeProfile, xpForLevel, levelInfo,
  totalXp, getStreak, addXp, evaluateAchievements, getDailyChallenges, bumpChallenge, weakTopicList,
  ACHIEVEMENTS, dataFilePath,
} from '../db.js';
import { isConfigured, defaultModel, defaultVisionModel, AiError } from '../ai.js';
import { ocrImage, extractPdfText } from '../extract.js';

const router = express.Router();

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof AiError) return res.status(err.status).json({ error: { message: err.message, code: err.code, configMissing: err.configMissing } });
    if (err instanceof HttpError) return res.status(err.status).json({ error: { message: err.message, code: err.extra.code || 'bad_request', ...err.extra } });
    console.error('[data] unexpected', err);
    res.status(500).json({ error: { message: 'Something went wrong on the server. Please try again.', code: 'server_error' } });
  }
};
const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};
const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* --------------------------------- dashboard --------------------------------- */
function recentActivity(userId, limit = 8) {
  const items = [];
  for (const q of all('SELECT id, subject, chapter, accuracy, total, mode, created_at FROM quiz_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 6', [userId])) {
    items.push({
      type: 'quiz', id: q.id, at: q.created_at,
      title: `${q.mode === 'boss' ? 'Boss battle' : q.mode === 'lockin' ? 'Lock In set' : 'Practice'} · ${q.subject}`,
      detail: `${Math.round((q.accuracy || 0) * 100)}% accuracy on ${q.total} questions`,
    });
  }
  for (const n of all('SELECT id, title, subject, updated_at FROM notes WHERE user_id = ? ORDER BY updated_at DESC LIMIT 5', [userId])) {
    items.push({ type: 'note', id: n.id, at: n.updated_at, title: `Note · ${n.title}`, detail: n.subject });
  }
  for (const f of all('SELECT id, mode, subject, actual_seconds, started_at FROM focus_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 4', [userId])) {
    items.push({ type: 'focus', id: f.id, at: f.started_at, title: `Focus · ${f.mode}`, detail: `${Math.round(f.actual_seconds / 60)} min${f.subject ? ` · ${f.subject}` : ''}` });
  }
  for (const u of all('SELECT id, filename, context, created_at FROM uploads WHERE user_id = ? ORDER BY id DESC LIMIT 4', [userId])) {
    items.push({ type: 'upload', id: u.id, at: u.created_at, title: `Upload · ${u.filename}`, detail: u.context === 'lockin' ? 'Lock In material' : 'Tutor attachment' });
  }
  return items.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
}

router.get('/dashboard', handle(async (req, res) => {
  const uid = req.user.id;
  const profile = readProfile(uid);
  const xp = totalXp(uid);
  const todayStr = today();
  const todayRow = get('SELECT COALESCE(SUM(actual_seconds),0) AS s FROM focus_sessions WHERE user_id = ? AND substr(started_at,1,10) = ?', [uid, todayStr]);
  const todayXp = get('SELECT COALESCE(SUM(amount),0) AS x FROM xp_events WHERE user_id = ? AND substr(created_at,1,10) = ?', [uid, todayStr])?.x || 0;
  const todayQuestions = get('SELECT COALESCE(SUM(total),0) AS c FROM quiz_sessions WHERE user_id = ? AND substr(created_at,1,10) = ?', [uid, todayStr])?.c || 0;
  const totals = get('SELECT COUNT(*) AS sessions, COALESCE(SUM(total),0) AS questions, COALESCE(AVG(accuracy),0) AS avgAcc, MAX(accuracy) AS best FROM quiz_sessions WHERE user_id = ?', [uid]);
  const lastQuiz = get('SELECT subject, chapter, accuracy, total, created_at FROM quiz_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1', [uid]);
  const lastNote = get('SELECT id, title, subject, chapter FROM notes WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1', [uid]);
  const unlockedCount = get('SELECT COUNT(*) AS c FROM achievements WHERE user_id = ?', [uid])?.c || 0;
  const challenges = getDailyChallenges(uid);

  res.json({
    user: { id: uid, name: req.user.name, email: req.user.email },
    profile,
    level: levelInfo(xp),
    streak: getStreak(uid),
    today: {
      minutes: Math.round((todayRow?.s || 0) / 60),
      xp: todayXp,
      questions: todayQuestions,
      goalMinutes: profile.dailyGoalMinutes,
    },
    quiz: {
      sessions: totals?.sessions || 0,
      questions: totals?.questions || 0,
      accuracy: totals?.avgAcc || 0,
      best: totals?.best || 0,
      last: lastQuiz || null,
    },
    weakTopics: weakTopicList(uid, 6),
    recent: recentActivity(uid),
    continueLearning: lastNote
      ? { type: 'note', id: lastNote.id, title: lastNote.title, subject: lastNote.subject, chapter: lastNote.chapter }
      : lastQuiz
        ? { type: 'quiz', title: `${lastQuiz.subject}${lastQuiz.chapter ? ` · ${lastQuiz.chapter}` : ''}`, subject: lastQuiz.subject, chapter: lastQuiz.chapter }
        : { type: 'start', title: 'Start your first practice set', subject: profile.subjects[0], chapter: '' },
    achievements: { unlocked: unlockedCount, total: ACHIEVEMENTS.length },
    challenges,
    config: { openrouter: isConfigured(), youtube: !!process.env.YOUTUBE_API_KEY },
  });
}));

/* ----------------------------------- notes ----------------------------------- */
function noteOut(row) {
  return { ...row, tags: JSON.parse(row.tags || '[]'), pinned: !!row.pinned };
}

router.get('/notes', handle(async (req, res) => {
  const q = str(req.query.q, 120);
  const rows = q
    ? all(
        `SELECT * FROM notes WHERE user_id = ? AND (title LIKE ? OR content LIKE ? OR subject LIKE ? OR chapter LIKE ? OR tags LIKE ?)
         ORDER BY pinned DESC, updated_at DESC LIMIT 200`,
        [req.user.id, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`],
      )
    : all('SELECT * FROM notes WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC LIMIT 200', [req.user.id]);
  res.json({ notes: rows.map(noteOut), query: q });
}));

router.post('/notes', handle(async (req, res) => {
  const body = req.body || {};
  const title = str(body.title, 160) || 'Untitled note';
  const content = typeof body.content === 'string' ? body.content.slice(0, 60000) : '';
  const stamp = nowIso();
  const id = insert('INSERT INTO notes (user_id, title, subject, chapter, content, tags, pinned, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [
    req.user.id, title, str(body.subject, 80), str(body.chapter, 160), content,
    JSON.stringify((Array.isArray(body.tags) ? body.tags : []).map((t) => String(t).slice(0, 40)).slice(0, 10)),
    body.pinned ? 1 : 0, stamp, stamp,
  ]);
  bumpChallenge(req.user.id, 'notes', 1);
  addXp(req.user.id, content.trim().length > 40 ? 8 : 4, 'note:create');
  res.json({ note: noteOut(get('SELECT * FROM notes WHERE id = ?', [id])), unlocked: evaluateAchievements(req.user.id) });
}));

router.patch('/notes/:id', handle(async (req, res) => {
  const id = Number(req.params.id);
  const existing = get('SELECT * FROM notes WHERE id = ? AND user_id = ?', [id, req.user.id]);
  if (!existing) throw new HttpError(404, 'Note not found.');
  const body = req.body || {};
  const next = {
    title: body.title !== undefined ? str(body.title, 160) || existing.title : existing.title,
    subject: body.subject !== undefined ? str(body.subject, 80) : existing.subject,
    chapter: body.chapter !== undefined ? str(body.chapter, 160) : existing.chapter,
    content: body.content !== undefined ? String(body.content).slice(0, 60000) : existing.content,
    tags: body.tags !== undefined ? JSON.stringify((Array.isArray(body.tags) ? body.tags : []).map((t) => String(t).slice(0, 40)).slice(0, 10)) : existing.tags,
    pinned: body.pinned !== undefined ? (body.pinned ? 1 : 0) : existing.pinned,
  };
  run('UPDATE notes SET title=?, subject=?, chapter=?, content=?, tags=?, pinned=?, updated_at=? WHERE id=?', [
    next.title, next.subject, next.chapter, next.content, next.tags, next.pinned, nowIso(), id,
  ]);
  res.json({ note: noteOut(get('SELECT * FROM notes WHERE id = ?', [id])) });
}));

router.delete('/notes/:id', handle(async (req, res) => {
  const id = Number(req.params.id);
  const existing = get('SELECT id FROM notes WHERE id = ? AND user_id = ?', [id, req.user.id]);
  if (!existing) throw new HttpError(404, 'Note not found.');
  run('DELETE FROM notes WHERE id = ?', [id]);
  res.json({ deleted: id });
}));

/* ---------------------------------- uploads ---------------------------------- */
const ALLOWED_MIME = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'md',
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME[file.mimetype]) return cb(new HttpError(415, 'Only PNG, JPG, WEBP, PDF, TXT or MD files are supported.'));
    cb(null, true);
  },
});

function uploadOut(row) {
  return {
    id: row.id,
    context: row.context,
    filename: row.filename,
    mime: row.mime,
    size: row.size,
    extracted_text: row.extracted_text || '',
    meta: JSON.parse(row.meta || '{}'),
    created_at: row.created_at,
  };
}

router.get('/uploads', handle(async (req, res) => {
  const UPLOAD_CONTEXTS = ['lockin', 'tutor', 'notes', 'textbook'];
  const context = UPLOAD_CONTEXTS.includes(String(req.query.context)) ? String(req.query.context) : 'lockin';
  const rows = all('SELECT * FROM uploads WHERE user_id = ? AND context = ? ORDER BY id DESC LIMIT 60', [req.user.id, context]);
  res.json({ uploads: rows.map(uploadOut) });
}));

router.post('/uploads', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than the 15 MB limit.' : err.message || 'Upload failed.';
      return res.status(err.status || 400).json({ error: { message, code: 'upload_failed' } });
    }
    next();
  });
}, handle(async (req, res) => {
  const file = req.file;
  if (!file) throw new HttpError(400, 'No file was uploaded.');
  const context = UPLOAD_CONTEXTS.includes(String(req.body.context)) ? String(req.body.context) : 'lockin';
  const profile = readProfile(req.user.id);
  const filename = String(file.originalname || 'file').replace(/[\u0000-\u001f<>"]/g, '').slice(0, 180) || 'file';
  const ext = ALLOWED_MIME[file.mimetype] || 'bin';
  const storedName = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), file.buffer);

  let extracted = '';
  let meta = { extraction: 'none' };
  const mime = file.mimetype;

  if (mime === 'application/pdf') {
    try {
      const { text, pages, truncated } = await extractPdfText(file.buffer);
      extracted = text;
      meta = { extraction: text ? 'pdf_text' : 'pdf_no_text_layer', pages, truncated };
      if (!text) meta.message = 'No selectable text found in this PDF. It may be a scan — export the pages as images and upload those for OCR, or type the text manually.';
    } catch (err) {
      meta = { extraction: 'pdf_failed', message: `PDF text extraction failed: ${err.message}. You can type or paste the text manually.` };
    }
  } else if (mime.startsWith('image/')) {
    if (!isConfigured()) {
      meta = { extraction: 'ocr_unavailable', message: 'Image OCR needs OPENROUTER_API_KEY. Add it in Settings → Environment variables, or type the text manually.' };
    } else {
      try {
        const ocr = await ocrImage(file.buffer, mime, profile, context === 'lockin' ? 'textbook page or handwritten notes' : 'textbook page, diagram or question');
        extracted = ocr.text;
        meta = {
          extraction: 'ai_vision_ocr',
          model: ocr.model,
          subject: ocr.subject,
          chapter: ocr.chapter,
          topics: ocr.topics,
          questionNumbers: ocr.questionNumbers,
          handwritten: ocr.handwritten,
        };
        if (!ocr.text) meta.message = 'No readable text was found in this image. Try a sharper, well-lit photo.';
      } catch (err) {
        meta = { extraction: 'ocr_failed', message: err instanceof AiError ? err.message : 'OCR failed. You can type the text manually.' };
      }
    }
  } else {
    extracted = file.buffer.toString('utf8').slice(0, 60000);
    meta = { extraction: 'text' };
  }

  const id = insert('INSERT INTO uploads (user_id, context, filename, mime, size, stored_name, extracted_text, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [
    req.user.id, context, filename, mime, file.size, storedName, extracted, JSON.stringify(meta), nowIso(),
  ]);
  const row = get('SELECT * FROM uploads WHERE id = ?', [id]);
  res.json({ upload: uploadOut(row), unlocked: evaluateAchievements(req.user.id) });
}));

router.patch('/uploads/:id', handle(async (req, res) => {
  const id = Number(req.params.id);
  const row = get('SELECT * FROM uploads WHERE id = ? AND user_id = ?', [id, req.user.id]);
  if (!row) throw new HttpError(404, 'Upload not found.');
  const text = typeof req.body?.extracted_text === 'string' ? req.body.extracted_text.slice(0, 60000) : row.extracted_text;
  run('UPDATE uploads SET extracted_text = ? WHERE id = ?', [text, id]);
  res.json({ upload: uploadOut(get('SELECT * FROM uploads WHERE id = ?', [id])) });
}));

router.delete('/uploads/:id', handle(async (req, res) => {
  const id = Number(req.params.id);
  const row = get('SELECT * FROM uploads WHERE id = ? AND user_id = ?', [id, req.user.id]);
  if (!row) throw new HttpError(404, 'Upload not found.');
  run('DELETE FROM uploads WHERE id = ?', [id]);
  if (row.stored_name) {
    try {
      fs.unlinkSync(path.join(UPLOAD_DIR, row.stored_name));
    } catch {
      /* file may already be gone */
    }
  }
  res.json({ deleted: id, uploadsKeptChat: true });
}));

/* ---------------------------------- youtube ---------------------------------- */
function youtubeKey() {
  return (process.env.YOUTUBE_API_KEY || '').trim();
}

async function youtubeSearch({ q, type = 'video', maxResults = 12 }) {
  const key = youtubeKey();
  if (!key) {
    throw new HttpError(503, 'YouTube Data API v3 is not configured. Add YOUTUBE_API_KEY in Settings → Environment variables to search real videos and playlists.', { code: 'config_missing', configMissing: true });
  }
  const url = new URL('https://www.googleapis.com/youtube/v3/search');
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('q', q);
  url.searchParams.set('type', type === 'playlist' ? 'playlist' : 'video');
  url.searchParams.set('maxResults', String(maxResults));
  url.searchParams.set('safeSearch', 'strict');
  url.searchParams.set('order', 'relevance');
  url.searchParams.set('relevanceLanguage', 'en');
  if (type !== 'playlist') url.searchParams.set('videoEmbeddable', 'true');
  url.searchParams.set('key', key);

  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch (err) {
    throw new HttpError(502, `Could not reach the YouTube API: ${err.message}`, { code: 'network_error' });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const reason = data?.error?.errors?.[0]?.reason || data?.error?.status || `http_${res.status}`;
    const message = data?.error?.message || res.statusText;
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      throw new HttpError(429, 'Your YouTube API daily quota is exhausted. Try again tomorrow or use a different API key.', { code: 'quota_exceeded' });
    }
    if (reason === 'keyInvalid' || reason === 'badRequest' || res.status === 400 || res.status === 403) {
      throw new HttpError(502, `YouTube rejected the API key or request (${reason}): ${message}`, { code: 'youtube_error' });
    }
    throw new HttpError(502, `YouTube API error (${res.status}): ${message}`, { code: 'youtube_error' });
  }
  const items = (data.items || [])
    .map((item) => {
      const id = type === 'playlist' ? item.id?.playlistId : item.id?.videoId;
      if (!id) return null;
      const s = item.snippet || {};
      const thumbs = s.thumbnails || {};
      return {
        kind: type === 'playlist' ? 'playlist' : 'video',
        youtubeId: id,
        title: s.title || '',
        channel: s.channelTitle || s.videoOwnerChannelTitle || '',
        description: s.description || '',
        publishedAt: s.publishedAt || '',
        thumbnail: (thumbs.medium || thumbs.high || thumbs.default || {}).url || '',
        url: type === 'playlist' ? `https://www.youtube.com/playlist?list=${id}` : `https://www.youtube.com/watch?v=${id}`,
        embedUrl: type === 'playlist' ? `https://www.youtube.com/embed/videoseries?list=${id}` : `https://www.youtube.com/embed/${id}`,
      };
    })
    .filter(Boolean);
  return items;
}

router.get('/youtube/search', handle(async (req, res) => {
  const qInput = str(req.query.q, 140);
  const subject = str(req.query.subject, 80);
  const chapter = str(req.query.chapter, 120);
  const board = str(req.query.board, 60);
  const level = str(req.query.level, 40);
  const type = req.query.type === 'playlist' ? 'playlist' : 'video';
  const query = qInput || [subject, chapter, level, board, type === 'playlist' ? 'playlist' : 'explained'].filter(Boolean).join(' ');
  if (!query.trim()) throw new HttpError(400, 'Choose a subject or type a search term.');
  const items = await youtubeSearch({ q: query, type });
  insert('INSERT INTO video_history (user_id, query, context, results, created_at) VALUES (?,?,?,?,?)', [
    req.user.id, query, JSON.stringify({ subject, chapter, board, level, type }), JSON.stringify(items.slice(0, 8).map((i) => ({ youtubeId: i.youtubeId, title: i.title, kind: i.kind }))), nowIso(),
  ]);
  res.json({ query, type, items, source: 'youtube-data-api-v3' });
}));

router.get('/videos', handle(async (req, res) => {
  const rows = all('SELECT * FROM saved_videos WHERE user_id = ? ORDER BY id DESC LIMIT 200', [req.user.id]);
  res.json({ saved: rows.map((r) => ({ ...r, meta: JSON.parse(r.meta || '{}') })) });
}));

router.post('/videos', handle(async (req, res) => {
  const b = req.body || {};
  const youtubeId = str(b.youtubeId, 80);
  if (!youtubeId) throw new HttpError(400, 'Missing YouTube id.');
  const kind = b.kind === 'playlist' ? 'playlist' : 'video';
  const existing = get('SELECT id FROM saved_videos WHERE user_id = ? AND kind = ? AND youtube_id = ?', [req.user.id, kind, youtubeId]);
  if (existing) {
    run('DELETE FROM saved_videos WHERE id = ?', [existing.id]);
    return res.json({ saved: false, youtubeId, kind });
  }
  insert('INSERT INTO saved_videos (user_id, kind, youtube_id, title, channel, thumbnail, description, published_at, url, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
    req.user.id, kind, youtubeId, str(b.title, 300), str(b.channel, 160), str(b.thumbnail, 500), str(b.description, 2000),
    str(b.publishedAt, 40), str(b.url, 400) || (kind === 'playlist' ? `https://www.youtube.com/playlist?list=${youtubeId}` : `https://www.youtube.com/watch?v=${youtubeId}`),
    JSON.stringify({ subject: str(b.subject, 80), chapter: str(b.chapter, 120) }), nowIso(),
  ]);
  addXp(req.user.id, 2, 'video:save');
  res.json({ saved: true, youtubeId, kind });
}));

router.delete('/videos/:id', handle(async (req, res) => {
  const id = Number(req.params.id);
  run('DELETE FROM saved_videos WHERE id = ? AND user_id = ?', [id, req.user.id]);
  res.json({ deleted: id });
}));

router.get('/videos/history', handle(async (req, res) => {
  const rows = all('SELECT * FROM video_history WHERE user_id = ? ORDER BY id DESC LIMIT 30', [req.user.id]);
  res.json({ history: rows.map((r) => ({ ...r, results: JSON.parse(r.results || '[]'), context: JSON.parse(r.context || '{}') })) });
}));

/* ---------------------------------- gamify ---------------------------------- */
router.get('/gamify', handle(async (req, res) => {
  const uid = req.user.id;
  const xp = totalXp(uid);
  const unlocked = all('SELECT key, unlocked_at FROM achievements WHERE user_id = ?', [uid]);
  const unlockMap = new Map(unlocked.map((u) => [u.key, u.unlocked_at]));
  const exercises = all('SELECT game, score, accuracy, duration_s, created_at FROM exercise_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 50', [uid]);
  const games = {};
  for (const e of exercises) {
    const g = (games[e.game] ||= { plays: 0, best: 0, accuracySum: 0 });
    g.plays += 1;
    g.best = Math.max(g.best, e.score || 0);
    g.accuracySum += e.accuracy || 0;
  }
  res.json({
    level: levelInfo(xp),
    nextLevelXp: xpForLevel(levelInfo(xp).level + 1),
    streak: getStreak(uid),
    achievements: ACHIEVEMENTS.map((a) => ({ ...a, unlocked: unlockMap.has(a.key), unlockedAt: unlockMap.get(a.key) || null })),
    challenges: getDailyChallenges(uid),
    xpHistory: all('SELECT amount, reason, created_at FROM xp_events WHERE user_id = ? ORDER BY id DESC LIMIT 20', [uid]),
    bossBattles: all('SELECT id, subject, chapter, difficulty, score, total, accuracy, duration_s, created_at FROM boss_battles WHERE user_id = ? ORDER BY id DESC LIMIT 10', [uid]),
    exercises: {
      recent: exercises.slice(0, 10),
      stats: Object.fromEntries(Object.entries(games).map(([k, v]) => [k, { plays: v.plays, best: v.best, avgAccuracy: v.plays ? v.accuracySum / v.plays : 0 }])),
      total: exercises.length,
    },
  });
}));

router.post('/gamify/challenge/claim', handle(async (req, res) => {
  const id = Number(req.body?.id);
  const row = get('SELECT * FROM daily_challenges WHERE id = ? AND user_id = ?', [id, req.user.id]);
  if (!row) throw new HttpError(404, 'Challenge not found.');
  if (!row.completed) throw new HttpError(400, 'Finish the challenge before claiming the reward.');
  if (row.claimed) throw new HttpError(400, 'This reward is already claimed.');
  run('UPDATE daily_challenges SET claimed = 1 WHERE id = ?', [id]);
  const xp = addXp(req.user.id, row.xp, `challenge:${row.key}`);
  res.json({ claimed: true, xp, challenges: getDailyChallenges(req.user.id), level: levelInfo(totalXp(req.user.id)), unlocked: evaluateAchievements(req.user.id) });
}));

/* --------------------------------- exercises --------------------------------- */
const GAMES = ['memory', 'focus', 'logic', 'speed', 'pattern'];

router.post('/exercises', handle(async (req, res) => {
  const b = req.body || {};
  const game = GAMES.includes(b.game) ? b.game : null;
  if (!game) throw new HttpError(400, 'Unknown exercise.');
  const score = clampInt(b.score, 0, 100000, 0);
  const accuracy = Math.max(0, Math.min(1, Number(b.accuracy) || 0));
  const durationSeconds = clampInt(b.durationSeconds ?? b.duration_s, 1, 3600, 30);
  const stamp = nowIso();
  insert('INSERT INTO exercise_sessions (user_id, game, score, accuracy, duration_s, meta, created_at) VALUES (?,?,?,?,?,?,?)', [
    req.user.id, game, score, accuracy, durationSeconds, JSON.stringify(b.meta && typeof b.meta === 'object' ? b.meta : {}), stamp,
  ]);
  const xp = Math.max(5, Math.min(60, Math.round(durationSeconds / 15) + Math.round(accuracy * 25)));
  addXp(req.user.id, xp, `exercise:${game}`);
  res.json({ game, score, accuracy, xp, level: levelInfo(totalXp(req.user.id)), unlocked: evaluateAchievements(req.user.id) });
}));

router.get('/exercises', handle(async (req, res) => {
  res.json({
    recent: all('SELECT game, score, accuracy, duration_s, meta, created_at FROM exercise_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 20', [req.user.id]),
  });
}));

/* ----------------------------------- focus ----------------------------------- */
router.get('/focus', handle(async (req, res) => {
  const uid = req.user.id;
  const sessions = all('SELECT id, mode, subject, planned_minutes, actual_seconds, completed, started_at, ended_at FROM focus_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 40', [uid]);
  const stats = get('SELECT COUNT(*) AS sessions, COALESCE(SUM(actual_seconds),0) AS seconds, COALESCE(AVG(actual_seconds),0) AS avgSeconds, COALESCE(MAX(actual_seconds),0) AS bestSeconds FROM focus_sessions WHERE user_id = ?', [uid]);
  const todayRow = get('SELECT COALESCE(SUM(actual_seconds),0) AS s FROM focus_sessions WHERE user_id = ? AND substr(started_at,1,10) = ?', [uid, today()]);
  const weekRow = get("SELECT COALESCE(SUM(actual_seconds),0) AS s FROM focus_sessions WHERE user_id = ? AND started_at >= ?", [uid, new Date(Date.now() - 6 * 86400000).toISOString()]);
  const profile = readProfile(uid);
  res.json({
    sessions,
    stats: {
      sessions: stats?.sessions || 0,
      totalMinutes: Math.round((stats?.seconds || 0) / 60),
      avgMinutes: Math.round((stats?.avgSeconds || 0) / 60),
      bestMinutes: Math.round((stats?.bestSeconds || 0) / 60),
      todayMinutes: Math.round((todayRow?.s || 0) / 60),
      weekMinutes: Math.round((weekRow?.s || 0) / 60),
      goalMinutes: profile.dailyGoalMinutes,
    },
  });
}));

router.post('/focus/sessions', handle(async (req, res) => {
  const b = req.body || {};
  const mode = ['pomodoro', 'short_break', 'long_break', 'custom'].includes(b.mode) ? b.mode : 'pomodoro';
  const plannedMinutes = clampInt(b.plannedMinutes, 1, 240, 25);
  const actualSeconds = clampInt(b.actualSeconds, 1, 14400, plannedMinutes * 60);
  const completed = b.completed ? 1 : 0;
  const endedAt = nowIso();
  const startedAt = new Date(Date.now() - actualSeconds * 1000).toISOString();
  insert('INSERT INTO focus_sessions (user_id, mode, subject, planned_minutes, actual_seconds, completed, started_at, ended_at) VALUES (?,?,?,?,?,?,?,?)', [
    req.user.id, mode, str(b.subject, 80), plannedMinutes, actualSeconds, completed, startedAt, endedAt,
  ]);
  bumpChallenge(req.user.id, 'focus', completed ? 1 : 0);
  const minutes = Math.max(1, Math.round(actualSeconds / 60));
  const xp = mode.includes('break') ? Math.round(minutes / 2) : minutes * 2;
  addXp(req.user.id, xp, `focus:${mode}`);
  res.json({ logged: true, xp, minutes, level: levelInfo(totalXp(req.user.id)), unlocked: evaluateAchievements(req.user.id) });
}));

/* ------------------------------ data management ------------------------------ */
router.post('/data/clear', handle(async (req, res) => {
  const scope = String(req.body?.scope || '');
  const uid = req.user.id;
  const cleared = {};
  if (scope === 'chats') {
    cleared.messages = get('SELECT COUNT(*) AS c FROM messages WHERE user_id = ?', [uid])?.c || 0;
    run('DELETE FROM messages WHERE user_id = ?', [uid]);
  } else if (scope === 'uploads') {
    const rows = all('SELECT stored_name FROM uploads WHERE user_id = ?', [uid]);
    for (const r of rows) {
      try {
        if (r.stored_name) fs.unlinkSync(path.join(UPLOAD_DIR, r.stored_name));
      } catch { /* ignore */ }
    }
    cleared.uploads = rows.length;
    run('DELETE FROM uploads WHERE user_id = ?', [uid]);
  } else if (scope === 'notes') {
    cleared.notes = get('SELECT COUNT(*) AS c FROM notes WHERE user_id = ?', [uid])?.c || 0;
    run('DELETE FROM notes WHERE user_id = ?', [uid]);
  } else if (scope === 'quizzes') {
    run('DELETE FROM quiz_answers WHERE quiz_id IN (SELECT id FROM quiz_sessions WHERE user_id = ?)', [uid]);
    run('DELETE FROM quiz_sessions WHERE user_id = ?', [uid]);
    run('DELETE FROM boss_battles WHERE user_id = ?', [uid]);
    run('DELETE FROM weak_topics WHERE user_id = ?', [uid]);
    cleared.quizzes = true;
  } else if (scope === 'videos') {
    run('DELETE FROM saved_videos WHERE user_id = ?', [uid]);
    run('DELETE FROM video_history WHERE user_id = ?', [uid]);
    cleared.videos = true;
  } else {
    throw new HttpError(400, 'Unknown data scope.');
  }
  res.json({ scope, cleared });
}));

export default router;

export function configPayload() {
  return {
    openrouter: { configured: isConfigured(), defaultModel: defaultModel(), defaultVisionModel: defaultVisionModel() },
    youtube: { configured: !!youtubeKey() },
    storage: 'sqlite',
  };
}
