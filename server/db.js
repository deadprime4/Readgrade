import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { normalizeProfile } from '../shared/curriculum.js';

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'studysprint.db');
fs.mkdirSync(DATA_DIR, { recursive: true });

const SQL = await initSqlJs();
let db;
if (fs.existsSync(DB_FILE)) {
  try {
    db = new SQL.Database(new Uint8Array(fs.readFileSync(DB_FILE)));
  } catch (err) {
    console.error('[db] failed to open existing database, starting fresh:', err.message);
    db = new SQL.Database();
  }
} else {
  db = new SQL.Database();
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT,
  password_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL, created_at TEXT
);
CREATE TABLE IF NOT EXISTS profiles (
  user_id INTEGER PRIMARY KEY, board TEXT, level TEXT, stream TEXT, subjects TEXT,
  theme TEXT, notifications INTEGER, ai_model TEXT, ai_vision_model TEXT,
  daily_goal_minutes INTEGER, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS quiz_sessions (
  id INTEGER PRIMARY KEY, user_id INTEGER, mode TEXT, board TEXT, level TEXT,
  subject TEXT, chapter TEXT, difficulty TEXT, types TEXT, total INTEGER,
  correct INTEGER, accuracy REAL, duration_s INTEGER, weak_topics TEXT, meta TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS quiz_answers (
  id INTEGER PRIMARY KEY, quiz_id INTEGER, ord INTEGER, question TEXT, qtype TEXT,
  user_answer TEXT, correct_answer TEXT, is_correct INTEGER, explanation TEXT, topic TEXT
);
CREATE TABLE IF NOT EXISTS weak_topics (
  user_id INTEGER, subject TEXT, topic TEXT, misses INTEGER DEFAULT 0,
  hits INTEGER DEFAULT 0, updated_at TEXT, PRIMARY KEY(user_id, subject, topic)
);
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT, subject TEXT, chapter TEXT,
  content TEXT, tags TEXT, pinned INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS uploads (
  id INTEGER PRIMARY KEY, user_id INTEGER, context TEXT, filename TEXT, mime TEXT,
  size INTEGER, stored_name TEXT, extracted_text TEXT, meta TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, user_id INTEGER, thread TEXT, role TEXT, content TEXT,
  attachments TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS saved_videos (
  id INTEGER PRIMARY KEY, user_id INTEGER, kind TEXT, youtube_id TEXT, title TEXT,
  channel TEXT, thumbnail TEXT, description TEXT, published_at TEXT, url TEXT,
  meta TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS video_history (
  id INTEGER PRIMARY KEY, user_id INTEGER, query TEXT, context TEXT, results TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS xp_events (
  id INTEGER PRIMARY KEY, user_id INTEGER, amount INTEGER, reason TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS achievements (
  user_id INTEGER, key TEXT, unlocked_at TEXT, PRIMARY KEY(user_id, key)
);
CREATE TABLE IF NOT EXISTS focus_sessions (
  id INTEGER PRIMARY KEY, user_id INTEGER, mode TEXT, subject TEXT,
  planned_minutes INTEGER, actual_seconds INTEGER, completed INTEGER, started_at TEXT, ended_at TEXT
);
CREATE TABLE IF NOT EXISTS exercise_sessions (
  id INTEGER PRIMARY KEY, user_id INTEGER, game TEXT, score INTEGER,
  accuracy REAL, duration_s INTEGER, meta TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS boss_battles (
  id INTEGER PRIMARY KEY, user_id INTEGER, subject TEXT, chapter TEXT, difficulty TEXT,
  score INTEGER, total INTEGER, accuracy REAL, duration_s INTEGER, results TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS daily_challenges (
  id INTEGER PRIMARY KEY, user_id INTEGER, day TEXT, key TEXT, label TEXT,
  target INTEGER, progress INTEGER DEFAULT 0, xp INTEGER DEFAULT 0,
  completed INTEGER DEFAULT 0, claimed INTEGER DEFAULT 0, UNIQUE(user_id, day, key)
);
CREATE TABLE IF NOT EXISTS streak_days (
  user_id INTEGER, day TEXT, xp INTEGER DEFAULT 0, PRIMARY KEY(user_id, day)
);
CREATE TABLE IF NOT EXISTS textbook_cache (
  id INTEGER PRIMARY KEY, user_id INTEGER, cache_key TEXT, payload TEXT, created_at TEXT
);
`;
db.exec(SCHEMA);

let timer = null;
let dirty = false;

export function persistNow() {
  try {
    fs.writeFileSync(DB_FILE, Buffer.from(db.export()));
    dirty = false;
  } catch (err) {
    console.error('[db] persist failed:', err.message);
  }
}

export function saveSoon() {
  dirty = true;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    if (dirty) persistNow();
  }, 150);
  if (typeof timer.unref === 'function') timer.unref();
}

export function all(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

export function get(sql, params = []) {
  return all(sql, params)[0] ?? null;
}

export function run(sql, params = []) {
  db.run(sql, params);
  saveSoon();
}

export function insert(sql, params = []) {
  db.run(sql, params);
  const id = get('SELECT last_insert_rowid() AS id')?.id ?? null;
  saveSoon();
  return id;
}

export const nowIso = () => new Date().toISOString();
export const today = () => new Date().toISOString().slice(0, 10);

/* ---------------------------- xp / levels ---------------------------- */
export function xpForLevel(level) {
  // XP required to *reach* the given level (level 1 = 0 XP).
  return 100 * (level - 1) * (level - 1);
}

export function levelInfo(xp) {
  const total = Math.max(0, Math.round(xp || 0));
  let level = 1;
  while (xpForLevel(level + 1) <= total) level += 1;
  const base = xpForLevel(level);
  const next = xpForLevel(level + 1);
  return {
    xp: total,
    level,
    xpIntoLevel: total - base,
    xpForNext: next - base,
    progress: Math.min(1, (total - base) / (next - base)),
  };
}

export function addXp(userId, amount, reason) {
  const amt = Math.max(0, Math.round(amount));
  if (!amt) return 0;
  insert('INSERT INTO xp_events (user_id, amount, reason, created_at) VALUES (?,?,?,?)', [userId, amt, reason, nowIso()]);
  run(
    'INSERT INTO streak_days (user_id, day, xp) VALUES (?,?,?) ON CONFLICT(user_id, day) DO UPDATE SET xp = xp + ?',
    [userId, today(), amt, amt],
  );
  return amt;
}

export function totalXp(userId) {
  return get('SELECT COALESCE(SUM(amount),0) AS xp FROM xp_events WHERE user_id = ?', [userId])?.xp || 0;
}

export function getStreak(userId) {
  const rows = all('SELECT day FROM streak_days WHERE user_id = ? ORDER BY day DESC LIMIT 400', [userId]);
  if (!rows.length) return { current: 0, longest: 0, lastDay: null };
  const days = rows.map((r) => r.day);
  const dayMs = 86400000;
  const startOfToday = new Date(`${today()}T00:00:00Z`).getTime();
  let current = 0;
  const set = new Set(days);
  let cursor = startOfToday;
  if (!set.has(new Date(cursor).toISOString().slice(0, 10))) cursor -= dayMs;
  while (set.has(new Date(cursor).toISOString().slice(0, 10))) {
    current += 1;
    cursor -= dayMs;
  }
  let longest = 0;
  let runLen = 0;
  let prev = null;
  for (const d of [...days].sort()) {
    const t = new Date(`${d}T00:00:00Z`).getTime();
    runLen = prev !== null && t - prev === dayMs ? runLen + 1 : 1;
    longest = Math.max(longest, runLen);
    prev = t;
  }
  return { current, longest, lastDay: days[0] };
}

/* --------------------------- achievements --------------------------- */
export const ACHIEVEMENTS = [
  { key: 'first_quiz', label: 'First Sprint', desc: 'Complete your first question session', xp: 20 },
  { key: 'quiz_50', label: 'Fifty Club', desc: 'Answer 50 questions', xp: 60 },
  { key: 'streak_3', label: 'Three Day Streak', desc: 'Study 3 days in a row', xp: 40 },
  { key: 'streak_7', label: 'Week Warrior', desc: 'Study 7 days in a row', xp: 80 },
  { key: 'notes_5', label: 'Note Maker', desc: 'Create 5 notes', xp: 40 },
  { key: 'tutor_10', label: 'Curious Mind', desc: 'Ask the AI Tutor 10 questions', xp: 50 },
  { key: 'boss_clear', label: 'Boss Slayer', desc: 'Clear a 10-question boss battle', xp: 100 },
  { key: 'focus_first', label: 'Deep Work', desc: 'Finish a focus session', xp: 30 },
  { key: 'focus_300', label: 'Five Hour Focus', desc: 'Log 300 focus minutes', xp: 100 },
  { key: 'lockin_first', label: 'Locked In', desc: 'Generate a revision set from your own material', xp: 40 },
  { key: 'exercise_5', label: 'Brain Gym', desc: 'Complete 5 brain exercises', xp: 40 },
  { key: 'xp_500', label: '500 XP', desc: 'Earn 500 XP', xp: 50 },
  { key: 'perfect_set', label: 'Flawless', desc: 'Score 100% on a session of 5+ questions', xp: 60 },
];

export function unlockAchievement(userId, key) {
  const exists = get('SELECT 1 AS x FROM achievements WHERE user_id = ? AND key = ?', [userId, key]);
  if (exists) return null;
  insert('INSERT INTO achievements (user_id, key, unlocked_at) VALUES (?,?,?)', [userId, key, nowIso()]);
  const def = ACHIEVEMENTS.find((a) => a.key === key);
  if (def) addXp(userId, def.xp, `achievement:${key}`);
  return def || null;
}

export function evaluateAchievements(userId) {
  const unlocked = [];
  const quizCount = get('SELECT COUNT(*) AS c FROM quiz_sessions WHERE user_id = ?', [userId])?.c || 0;
  const answers = get('SELECT COALESCE(SUM(total),0) AS c FROM quiz_sessions WHERE user_id = ?', [userId])?.c || 0;
  const notes = get('SELECT COUNT(*) AS c FROM notes WHERE user_id = ?', [userId])?.c || 0;
  const tutorMsgs = get("SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND role = 'user'", [userId])?.c || 0;
  const focusMin = get('SELECT COALESCE(SUM(actual_seconds),0)/60 AS m FROM focus_sessions WHERE user_id = ?', [userId])?.m || 0;
  const exercises = get('SELECT COUNT(*) AS c FROM exercise_sessions WHERE user_id = ?', [userId])?.c || 0;
  const xp = totalXp(userId);
  const streak = getStreak(userId);

  const checks = [
    ['first_quiz', quizCount >= 1],
    ['quiz_50', answers >= 50],
    ['streak_3', streak.current >= 3 || streak.longest >= 3],
    ['streak_7', streak.current >= 7 || streak.longest >= 7],
    ['notes_5', notes >= 5],
    ['tutor_10', tutorMsgs >= 10],
    ['boss_clear', !!get('SELECT 1 AS x FROM boss_battles WHERE user_id = ? LIMIT 1', [userId])],
    ['focus_first', !!get('SELECT 1 AS x FROM focus_sessions WHERE user_id = ? LIMIT 1', [userId])],
    ['focus_300', focusMin >= 300],
    ['lockin_first', !!get("SELECT 1 AS x FROM quiz_sessions WHERE user_id = ? AND mode = 'lockin' LIMIT 1", [userId])],
    ['exercise_5', exercises >= 5],
    ['xp_500', xp >= 500],
    ['perfect_set', !!get('SELECT 1 AS x FROM quiz_sessions WHERE user_id = ? AND accuracy >= 1 AND total >= 5 LIMIT 1', [userId])],
  ];
  for (const [key, ok] of checks) {
    if (ok) {
      const unlockedDef = unlockAchievement(userId, key);
      if (unlockedDef) unlocked.push(unlockedDef);
    }
  }
  return unlocked;
}

/* -------------------------- daily challenges -------------------------- */
const CHALLENGE_TEMPLATES = [
  { key: 'questions', label: 'Answer 10 practice questions', target: 10, xp: 40 },
  { key: 'focus', label: 'Finish one focus session (min 10 min)', target: 1, xp: 30 },
  { key: 'tutor', label: 'Ask the AI Tutor 2 questions', target: 2, xp: 20 },
  { key: 'notes', label: 'Save 1 note', target: 1, xp: 25 },
];

export function getDailyChallenges(userId) {
  const day = today();
  const existing = all('SELECT * FROM daily_challenges WHERE user_id = ? AND day = ? ORDER BY id', [userId, day]);
  if (existing.length) return existing;
  for (const t of CHALLENGE_TEMPLATES) {
    insert(
      'INSERT OR IGNORE INTO daily_challenges (user_id, day, key, label, target, progress, xp, completed, claimed) VALUES (?,?,?,?,?,0,?,0,0)',
      [userId, day, t.key, t.label, t.target, t.xp],
    );
  }
  return all('SELECT * FROM daily_challenges WHERE user_id = ? AND day = ? ORDER BY id', [userId, day]);
}

export function bumpChallenge(userId, key, amount = 1) {
  getDailyChallenges(userId);
  const row = get('SELECT * FROM daily_challenges WHERE user_id = ? AND day = ? AND key = ?', [userId, today(), key]);
  if (!row) return;
  const progress = Math.min(row.target, row.progress + amount);
  run('UPDATE daily_challenges SET progress = ? WHERE id = ?', [progress, row.id]);
}

/* ------------------------------ profiles ------------------------------ */
export function getProfileRow(userId) {
  const row = get('SELECT * FROM profiles WHERE user_id = ?', [userId]);
  if (!row) {
    run('INSERT INTO profiles (user_id, board, level, stream, subjects, theme, notifications, ai_model, ai_vision_model, daily_goal_minutes, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
      userId, 'CBSE', 'Class 10', '', JSON.stringify([]), 'system', 1, '', '', 60, nowIso(),
    ]);
    return getProfileRow(userId);
  }
  return row;
}

export function readProfile(userId) {
  const row = getProfileRow(userId);
  return normalizeProfile({
    board: row.board,
    level: row.level,
    stream: row.stream,
    subjects: JSON.parse(row.subjects || '[]'),
    theme: row.theme,
    notifications: row.notifications,
    aiModel: row.ai_model,
    aiVisionModel: row.ai_vision_model,
    dailyGoalMinutes: row.daily_goal_minutes,
  });
}

export function writeProfile(userId, patch) {
  const current = readProfile(userId);
  const next = normalizeProfile({ ...current, ...patch });
  run(
    `UPDATE profiles SET board=?, level=?, stream=?, subjects=?, theme=?, notifications=?, ai_model=?, ai_vision_model=?, daily_goal_minutes=?, updated_at=? WHERE user_id=?`,
    [next.board, next.level, next.stream, JSON.stringify(next.subjects), next.theme, next.notifications, next.aiModel, next.aiVisionModel, next.dailyGoalMinutes, nowIso(), userId],
  );
  return next;
}

/* --------------------------- weak topic stats --------------------------- */
export function recordWeakTopics(userId, subject, topics) {
  const stamp = nowIso();
  for (const { topic, correct } of topics) {
    const name = (topic || '').trim().slice(0, 120) || 'General';
    const existing = get('SELECT * FROM weak_topics WHERE user_id = ? AND subject = ? AND topic = ?', [userId, subject, name]);
    if (existing) {
      run('UPDATE weak_topics SET misses = misses + ?, hits = hits + ?, updated_at = ? WHERE user_id = ? AND subject = ? AND topic = ?', [correct ? 0 : 1, correct ? 1 : 0, stamp, userId, subject, name]);
    } else {
      run('INSERT INTO weak_topics (user_id, subject, topic, misses, hits, updated_at) VALUES (?,?,?,?,?,?)', [userId, subject, name, correct ? 0 : 1, correct ? 1 : 0, stamp]);
    }
  }
}

export function weakTopicList(userId, limit = 8) {
  return all(
    `SELECT subject, topic, misses, hits, updated_at FROM weak_topics
     WHERE user_id = ? AND misses > 0 ORDER BY (misses - hits) DESC, misses DESC, updated_at DESC LIMIT ?`,
    [userId, limit],
  );
}

export function dataFilePath() {
  return DB_FILE;
}
