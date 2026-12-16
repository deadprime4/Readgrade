import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  get, all, insert, run, readProfile, writeProfile, levelInfo, totalXp, getStreak, persistNow, nowIso,
} from './db.js';
import {
  hashPassword, verifyPassword, createSession, destroySession, issueCookie, clearCookie,
  requireAuth, publicUser, rateLimit, validateEmail, validatePassword,
} from './auth.js';
import aiRouter from './routes/ai.js';
import dataRouter, { configPayload, UPLOAD_DIR } from './routes/data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

const API_PREFIX = '/api';
const api = express.Router();

function fail(res, status, message, code = 'bad_request', extra = {}) {
  return res.status(status).json({ error: { message, code, ...extra } });
}

/* --------------------------------- public --------------------------------- */
api.get('/health', (req, res) => res.json({ ok: true, app: 'StudySprint', time: nowIso() }));
api.get('/config', (req, res) => res.json(configPayload()));

api.post('/auth/register', rateLimit('register', 12, 600000), (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const password = req.body?.password;
    if (!validateEmail(email)) return fail(res, 400, 'Enter a valid email address.', 'invalid_email');
    if (!validatePassword(password)) return fail(res, 400, 'Password must be at least 8 characters long.', 'weak_password');
    if (!name) return fail(res, 400, 'Enter your name.', 'invalid_name');
    const existing = get('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) return fail(res, 409, 'An account with this email already exists. Please sign in instead.', 'email_taken');

    const userId = insert('INSERT INTO users (email, name, password_hash, created_at) VALUES (?,?,?,?)', [email, name, hashPassword(password), nowIso()]);
    readProfile(userId); // creates default profile
    if (req.body?.profile && typeof req.body.profile === 'object') {
      writeProfile(userId, {
        board: req.body.profile.board,
        level: req.body.profile.level,
        stream: req.body.profile.stream,
        subjects: req.body.profile.subjects,
      });
    }
    const token = createSession(userId);
    issueCookie(res, token);
    const profile = readProfile(userId);
    res.json({ user: { id: userId, email, name }, profile, level: levelInfo(0), streak: getStreak(userId), config: configPayload() });
  } catch (err) {
    console.error('[auth] register failed', err);
    fail(res, 500, 'Could not create your account right now. Please try again.', 'server_error');
  }
});

api.post('/auth/login', rateLimit('login', 20, 600000), (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const user = get('SELECT * FROM users WHERE email = ?', [email]);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return fail(res, 401, 'Incorrect email or password.', 'invalid_credentials');
    }
    const token = createSession(user.id);
    issueCookie(res, token);
    res.json({
      user: publicUser({ id: user.id, email: user.email, name: user.name, createdAt: user.created_at }),
      profile: readProfile(user.id),
      level: levelInfo(totalXp(user.id)),
      streak: getStreak(user.id),
      config: configPayload(),
    });
  } catch (err) {
    console.error('[auth] login failed', err);
    fail(res, 500, 'Could not sign you in right now. Please try again.', 'server_error');
  }
});

api.post('/auth/logout', (req, res) => {
  destroySession(req.cookies?.ss_sid);
  clearCookie(res);
  res.json({ ok: true });
});

/* ------------------------------ authenticated ------------------------------ */
api.use(requireAuth);

api.get('/auth/me', (req, res) => {
  const profile = readProfile(req.user.id);
  res.json({
    user: publicUser(req.user),
    profile,
    level: levelInfo(totalXp(req.user.id)),
    streak: getStreak(req.user.id),
    config: configPayload(),
  });
});

api.patch('/profile', (req, res) => {
  const body = req.body || {};
  const patch = {};
  for (const key of ['board', 'level', 'stream', 'subjects', 'theme', 'notifications', 'dailyGoalMinutes']) {
    if (body[key] !== undefined) patch[key] = body[key];
  }
  if (body.aiModel !== undefined) patch.aiModel = String(body.aiModel || '').trim().replace(/[^\w.\-:/@]/g, '').slice(0, 120);
  if (body.aiVisionModel !== undefined) patch.aiVisionModel = String(body.aiVisionModel || '').trim().replace(/[^\w.\-:/@]/g, '').slice(0, 120);
  if (body.name !== undefined) {
    const name = String(body.name || '').trim().slice(0, 80);
    if (name.length < 2) return fail(res, 400, 'Enter your name (at least 2 characters).', 'invalid_name');
    run('UPDATE users SET name = ? WHERE id = ?', [name, req.user.id]);
  }
  const profile = writeProfile(req.user.id, patch);
  res.json({ profile, config: configPayload(), level: levelInfo(totalXp(req.user.id)) });
});

api.delete('/account', (req, res) => {
  const password = String(req.body?.password || '');
  const user = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return fail(res, 401, 'Password is incorrect, so the account was not deleted.', 'invalid_credentials');
  }
  const uploads = all('SELECT stored_name FROM uploads WHERE user_id = ?', [req.user.id]);
  for (const u of uploads) {
    try {
      if (u.stored_name) fs.unlinkSync(path.join(UPLOAD_DIR, u.stored_name));
    } catch { /* ignore */ }
  }
  const tables = [
    'quiz_answers WHERE quiz_id IN (SELECT id FROM quiz_sessions WHERE user_id = ?)',
    'quiz_sessions WHERE user_id = ?', 'weak_topics WHERE user_id = ?', 'notes WHERE user_id = ?',
    'uploads WHERE user_id = ?', 'messages WHERE user_id = ?', 'saved_videos WHERE user_id = ?',
    'video_history WHERE user_id = ?', 'xp_events WHERE user_id = ?', 'achievements WHERE user_id = ?',
    'focus_sessions WHERE user_id = ?', 'exercise_sessions WHERE user_id = ?', 'boss_battles WHERE user_id = ?',
    'daily_challenges WHERE user_id = ?', 'streak_days WHERE user_id = ?', 'textbook_cache WHERE user_id = ?',
    'profiles WHERE user_id = ?', 'sessions WHERE user_id = ?',
  ];
  for (const clause of tables) run(`DELETE FROM ${clause}`, [req.user.id]);
  run('DELETE FROM users WHERE id = ?', [req.user.id]);
  clearCookie(res);
  res.json({ deleted: true });
});

api.use(aiRouter);
api.use(dataRouter);

api.use((req, res) => fail(res, 404, 'That API endpoint does not exist.', 'not_found'));

app.use(API_PREFIX, api);

/* -------------------------------- SPA assets -------------------------------- */
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use('/assets', express.static(path.join(distDir, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith(API_PREFIX)) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('*', (req, res) => {
    res.status(503).type('text/plain').send('StudySprint client is not built yet. Run "npm run build" and restart the server.');
  });
}

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') return fail(res, 400, 'The request body was not valid JSON.', 'bad_json');
  if (err?.type === 'entity.too.large') return fail(res, 413, 'The request was too large.', 'too_large');
  console.error('[server] unhandled error', err);
  fail(res, 500, 'Unexpected server error.', 'server_error');
});

const PORT = Number(process.env.PORT) || 3000;
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`StudySprint listening on http://0.0.0.0:${PORT}`);
});

function shutdown() {
  persistNow();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('beforeExit', () => persistNow());
