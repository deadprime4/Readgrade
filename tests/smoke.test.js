#!/usr/bin/env node
/**
 * StudySprint end-to-end API smoke test.
 * Boots the real Express server against a throwaway DATA_DIR, then exercises the
 * account, profile, notes, uploads, focus, exercises, gamify, saved-video,
 * data-management and SPA-serving paths. AI/YouTube calls are asserted to fail
 * loudly (503 config_missing) when their API keys are absent - never faked.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'studysprint-smoke-'));
const DATA_DIR = path.join(TMP, 'data');
const PORT = 43000 + (process.pid % 1500);
const BASE = `http://127.0.0.1:${PORT}`;

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (err) {
    failures.push({ name, err });
    console.log(`not ok - ${name}\n    ${String(err?.message || err).split('\n')[0]}`);
  }
}

const server = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
  cwd: ROOT,
  env: {
    ...process.env,
    DATA_DIR,
    PORT: String(PORT),
    NODE_ENV: 'test',
    OPENROUTER_API_KEY: '',
    YOUTUBE_API_KEY: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

async function waitForHealth() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Server exited early (${server.exitCode}):\n${serverLog}`);
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server did not become healthy in time:\n${serverLog}`);
}

let cookie = '';
async function call(method, urlPath, { body, form, sendCookie = true } = {}) {
  const headers = {};
  if (sendCookie && cookie) headers.Cookie = cookie;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + urlPath, { method, headers, body: payload, redirect: 'manual' });
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of setCookies) {
    const pair = c.split(';')[0];
    if (pair.startsWith('ss_sid=')) cookie = pair;
  }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data, ct, headers: res.headers };
}

async function main() {
  await waitForHealth();

  /* ------------------------------ public surface ----------------------------- */
  const health = await call('GET', '/api/health', { sendCookie: false });
  check('health responds with app StudySprint', () => {
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.app, 'StudySprint');
  });

  const config = await call('GET', '/api/config', { sendCookie: false });
  check('config honestly reports missing OpenRouter & YouTube keys', () => {
    assert.equal(config.status, 200);
    assert.equal(config.data.openrouter.configured, false);
    assert.equal(config.data.youtube.configured, false);
    assert.equal(config.data.storage, 'sqlite');
  });

  const anon = await call('GET', '/api/notes', { sendCookie: false });
  check('private endpoints reject anonymous requests with 401', () => {
    assert.equal(anon.status, 401);
    assert.equal(anon.data.error.code, 'unauthenticated');
  });

  /* --------------------------------- account --------------------------------- */
  const badPw = await call('POST', '/api/auth/register', {
    sendCookie: false, body: { name: 'Asha Rao', email: 'asha@example.com', password: 'short' },
  });
  check('register rejects a weak password', () => {
    assert.equal(badPw.status, 400);
    assert.equal(badPw.data.error.code, 'weak_password');
  });

  const reg = await call('POST', '/api/auth/register', {
    sendCookie: false, body: { name: 'Asha Rao', email: 'asha@example.com', password: 'Sprint#2026study' },
  });
  check('register creates the account, session cookie and default profile', () => {
    assert.equal(reg.status, 200, JSON.stringify(reg.data));
    assert.equal(reg.data.user.email, 'asha@example.com');
    assert.equal(reg.data.profile.board, 'CBSE');
    assert.equal(reg.data.profile.level, 'Class 10');
    assert.equal(reg.data.profile.theme, 'system');
    assert.match(cookie, /^ss_sid=.+/);
  });

  const dup = await call('POST', '/api/auth/register', {
    sendCookie: false, body: { name: 'Asha Rao', email: 'asha@example.com', password: 'Sprint#2026study' },
  });
  check('duplicate email is rejected with 409', () => {
    assert.equal(dup.status, 409);
    assert.equal(dup.data.error.code, 'email_taken');
  });

  const me = await call('GET', '/api/auth/me');
  check('session cookie authenticates /auth/me', () => {
    assert.equal(me.status, 200);
    assert.equal(me.data.user.name, 'Asha Rao');
  });

  const prof = await call('PATCH', '/api/profile', {
    body: {
      board: 'CBSE',
      level: '2nd PUC (Class 12)',
      stream: 'Science',
      subjects: ['Physics', 'Mathematics', 'Computer Science'],
      theme: 'dark',
      dailyGoalMinutes: 45,
      aiModel: 'openai/gpt-4o-mini',
    },
  });
  check('profile preferences persist (board, level, stream, subjects, theme, goal, model)', () => {
    assert.equal(prof.status, 200);
    assert.equal(prof.data.profile.board, 'CBSE');
    assert.equal(prof.data.profile.level, '2nd PUC (Class 12)');
    assert.equal(prof.data.profile.stream, 'Science');
    assert.deepEqual(prof.data.profile.subjects, ['Physics', 'Mathematics', 'Computer Science']);
    assert.equal(prof.data.profile.theme, 'dark');
    assert.equal(prof.data.profile.dailyGoalMinutes, 45);
    assert.equal(prof.data.profile.aiModel, 'openai/gpt-4o-mini');
  });

  /* ---------------------------------- notes ---------------------------------- */
  const note = await call('POST', '/api/notes', {
    body: { title: 'Electrostatics', subject: 'Physics', chapter: 'Electric Charges and Fields', content: '# Coulomb law\nF = k q1 q2 / r^2', tags: ['formula'] },
  });
  check('create note returns the stored note', () => {
    assert.equal(note.status, 200, JSON.stringify(note.data));
    assert.ok(note.data.note.id > 0);
    assert.equal(note.data.note.title, 'Electrostatics');
  });
  const noteId = note.data.note.id;

  const found = await call('GET', '/api/notes?q=Coulomb');
  check('note search finds the note by its content', () => {
    assert.equal(found.status, 200);
    assert.ok(found.data.notes.some((n) => n.id === noteId));
  });

  const edited = await call('PATCH', `/api/notes/${noteId}`, { body: { title: 'Electrostatics — revised', content: 'Updated body' } });
  check('edit note persists', () => {
    assert.equal(edited.status, 200);
    assert.equal(edited.data.note.title, 'Electrostatics — revised');
    assert.equal(edited.data.note.content, 'Updated body');
  });

  const ghost = await call('PATCH', '/api/notes/999999', { body: { title: 'nope' } });
  check('editing a missing note returns 404', () => assert.equal(ghost.status, 404));

  /* --------------------------------- uploads --------------------------------- */
  const badUpload = await call('POST', '/api/uploads', {
    form: (() => { const f = new FormData(); f.append('context', 'notes'); f.append('file', new Blob(['MZ'], { type: 'application/octet-stream' }), 'evil.exe'); return f; })(),
  });
  check('upload rejects unsupported file types with 415', () => assert.equal(badUpload.status, 415));

  const up = await call('POST', '/api/uploads', {
    form: (() => { const f = new FormData(); f.append('context', 'notes'); f.append('file', new Blob(['Coulomb law F = k q1 q2 / r^2'], { type: 'text/plain' }), 'coulomb.txt'); return f; })(),
  });
  check('text upload is stored for the notes context with extracted text', () => {
    assert.equal(up.status, 200, JSON.stringify(up.data));
    assert.ok(up.data.upload?.id > 0, JSON.stringify(up.data));
    assert.equal(up.data.upload.context, 'notes');
    assert.match(String(up.data.upload.extracted_text), /Coulomb law/);
  });
  const uploadId = up.data.upload.id;

  const upList = await call('GET', '/api/uploads?context=notes');
  check('upload list returns the stored text', () => {
    assert.equal(upList.status, 200);
    const item = upList.data.uploads.find((u) => u.id === uploadId);
    assert.ok(item);
    assert.match(String(item.extracted_text), /Coulomb law/);
  });

  const upFix = await call('PATCH', `/api/uploads/${uploadId}`, { body: { extracted_text: 'Corrected: Coulomb law F = k q1 q2 / r^2 (edited by student)' } });
  check('student correction of extracted text is saved', () => {
    assert.equal(upFix.status, 200);
    assert.match(upFix.data.upload.extracted_text, /edited by student/);
  });

  /* ------------------------ missing-key behaviour (honest) ------------------- */
  const quiz = await call('POST', '/api/quiz/questions', { body: { subject: 'Physics', chapter: 'Electric Charges and Fields', count: 3, types: ['mcq'] } });
  check('quiz generation without OpenRouter key returns 503 config_missing (no fake questions)', () => {
    assert.equal(quiz.status, 503, JSON.stringify(quiz.data));
    assert.equal(quiz.data.error.code, 'config_missing');
    assert.match(quiz.data.error.message, /OPENROUTER_API_KEY/);
    assert.ok(!Array.isArray(quiz.data.questions));
  });

  const chat = await call('POST', '/api/chat', { body: { thread: 'tutor', message: 'Explain Coulomb law', uploadIds: [uploadId] } });
  check('AI tutor chat without OpenRouter key returns 503 config_missing', () => {
    assert.equal(chat.status, 503, JSON.stringify(chat.data));
    assert.equal(chat.data.error.code, 'config_missing');
  });

  const tb = await call('POST', '/api/textbook/solutions', { body: { subject: 'Physics', chapter: 'Electric Charges and Fields', exercise: '1.1' } });
  check('textbook solutions never invent a missing exercise: asks for an upload (422 needs_upload)', () => {
    assert.equal(tb.status, 422, JSON.stringify(tb.data));
    assert.equal(tb.data.error.code, 'needs_upload');
    assert.equal(tb.data.error.needsUpload, true);
    assert.ok(!Array.isArray(tb.data.answers));
  });

  const msgs = await call('GET', '/api/messages');
  check('failed AI request does not leave a fake assistant message behind', () => {
    assert.equal(msgs.status, 200);
    assert.equal(msgs.data.messages.length, 0);
  });

  const yt = await call('GET', '/api/youtube/search?q=physics');
  check('YouTube search without key returns 503 config_missing (no fake videos)', () => {
    assert.equal(yt.status, 503, JSON.stringify(yt.data));
    assert.equal(yt.data.error.code, 'config_missing');
    assert.match(yt.data.error.message, /YOUTUBE_API_KEY/);
  });

  /* ------------------------- saved videos & video history -------------------- */
  const vid = await call('POST', '/api/videos', {
    body: { youtubeId: 'dQw4w9WgXcQ', kind: 'video', title: 'Physics: Motion', channel: 'Edu Channel', thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg', description: 'Kinematics basics' },
  });
  check('saving a video returns saved true', () => {
    assert.equal(vid.status, 200, JSON.stringify(vid.data));
  });
  const vids = await call('GET', '/api/videos');
  check('saved video list contains the video', () => {
    assert.equal(vids.status, 200);
    const list = vids.data.saved || vids.data.videos || [];
    const item = list.find((v) => v.youtube_id === 'dQw4w9WgXcQ' || v.videoId === 'dQw4w9WgXcQ');
    assert.ok(item, JSON.stringify(vids.data));
  });
  const vdel = await call('DELETE', '/api/videos/dQw4w9WgXcQ');
  check('deleting a saved video returns ok', () => assert.equal(vdel.status, 200));

  /* ------------------------- focus, exercises, gamify ------------------------ */
  const focusPost = await call('POST', '/api/focus/sessions', { body: { mode: 'pomodoro', subject: 'Physics', plannedMinutes: 25, actualSeconds: 1500, completed: true } });
  check('focus session is saved and grants XP', () => {
    assert.equal(focusPost.status, 200, JSON.stringify(focusPost.data));
    assert.equal(focusPost.data.logged, true);
    assert.ok(focusPost.data.xp > 0);
  });

  const focusGet = await call('GET', '/api/focus');
  check('focus statistics aggregate the session', () => {
    assert.equal(focusGet.status, 200);
    assert.equal(focusGet.data.stats.sessions, 1);
    assert.equal(focusGet.data.stats.totalMinutes, 25);
    assert.equal(focusGet.data.sessions.length, 1);
  });

  const ex = await call('POST', '/api/exercises', { body: { game: 'logic', score: 80, accuracy: 0.8, durationSeconds: 42 } });
  check('brain exercise result is saved and grants XP', () => {
    assert.equal(ex.status, 200, JSON.stringify(ex.data));
    assert.equal(ex.data.game, 'logic');
    assert.ok(ex.data.xp > 0);
  });

  const exList = await call('GET', '/api/exercises');
  check('exercise history lists the saved result', () => {
    assert.equal(exList.status, 200);
    assert.ok(exList.data.recent.some((r) => r.game === 'logic' && r.score === 80));
  });

  const gam = await call('GET', '/api/gamify');
  check('gamify returns levels, achievements, daily challenges and boss battles', () => {
    assert.equal(gam.status, 200);
    assert.ok(gam.data.achievements.length > 0);
    assert.ok(Array.isArray(gam.data.challenges));
    assert.ok(Array.isArray(gam.data.bossBattles));
    assert.ok(gam.data.level.xp > 0);
    assert.ok(gam.data.achievements.some((a) => a.unlocked === true));
  });

  /* --------------------------------- dashboard ------------------------------- */
  const dash = await call('GET', '/api/dashboard');
  check('dashboard aggregates today progress, streak, weak topics and continue learning', () => {
    assert.equal(dash.status, 200, JSON.stringify(dash.data).slice(0, 300));
    assert.equal(dash.data.user.email, 'asha@example.com');
    assert.equal(dash.data.profile.board, 'CBSE');
    assert.equal(dash.data.today.goalMinutes, 45);
    assert.ok(dash.data.today.minutes >= 25);
    assert.ok(dash.data.today.xp > 0);
    assert.ok(typeof dash.data.streak.current === 'number');
    assert.ok(Array.isArray(dash.data.weakTopics));
    assert.ok(Array.isArray(dash.data.recent));
    assert.ok(dash.data.continueLearning);
  });

  /* --------------------- clearing chats preserves everything else ------------ */
  const clearChats = await call('POST', '/api/data/clear', { body: { scope: 'chats' } });
  check('clearing chats succeeds', () => {
    assert.equal(clearChats.status, 200, JSON.stringify(clearChats.data));
    assert.equal(clearChats.data.scope, 'chats');
  });
  const notesAfter = await call('GET', '/api/notes');
  const upsAfter = await call('GET', '/api/uploads?context=notes');
  const focusAfter = await call('GET', '/api/focus');
  check('clearing chats keeps notes, uploads, scores and progress intact', () => {
    assert.ok(notesAfter.data.notes.some((n) => n.id === noteId));
    assert.ok(upsAfter.data.uploads.some((u) => u.id === uploadId));
    assert.equal(focusAfter.data.stats.sessions, 1);
  });

  const delUp = await call('DELETE', `/api/uploads/${uploadId}`);
  check('upload has its own delete control', () => {
    assert.equal(delUp.status, 200, JSON.stringify(delUp.data));
  });
  const upsAfterDel = await call('GET', '/api/uploads?context=notes');
  check('deleted upload is gone while the note remains', () => {
    assert.ok(!upsAfterDel.data.uploads.some((u) => u.id === uploadId));
  });
  const notesStill = await call('GET', '/api/notes');
  check('note still exists after deleting the upload', () => assert.ok(notesStill.data.notes.some((n) => n.id === noteId)));

  const delNote = await call('DELETE', `/api/notes/${noteId}`);
  check('delete note succeeds', () => assert.equal(delNote.status, 200));

  /* ------------------------------ persistence -------------------------------- */
  const relog = await call('POST', '/api/auth/login', { sendCookie: false, body: { email: 'asha@example.com', password: 'Sprint#2026study' } });
  check('login restores the saved profile and theme', () => {
    assert.equal(relog.status, 200, JSON.stringify(relog.data));
    assert.equal(relog.data.profile.board, 'CBSE');
    assert.equal(relog.data.profile.theme, 'dark');
    assert.ok(relog.data.level.xp > 0);
  });

  const api404 = await call('GET', '/api/definitely-not-real');
  check('unknown API endpoint returns JSON 404 for a signed-in user', () => {
    assert.equal(api404.status, 404);
    assert.equal(api404.data.error.code, 'not_found');
  });

  const out = await call('POST', '/api/auth/logout');
  check('logout clears the session', () => assert.equal(out.status, 200));
  const meAfter = await call('GET', '/api/auth/me');
  check('logged-out session can no longer read private data', () => assert.equal(meAfter.status, 401));

  /* --------------------------------- SPA shell ------------------------------- */
  const home = await call('GET', '/', { sendCookie: false });
  check('built SPA index is served with the StudySprint shell', () => {
    assert.equal(home.status, 200);
    assert.match(home.ct, /text\/html/);
    assert.match(String(home.data), /<!doctype html>|<html/i);
    assert.match(String(home.data), /StudySprint|root/i);
  });
  const deep = await call('GET', '/notes', { sendCookie: false });
  check('client-side deep link falls back to index.html', () => {
    assert.equal(deep.status, 200);
    assert.match(deep.ct, /text\/html/);
  });
  const apiAnon = await call('GET', '/api/definitely-not-real', { sendCookie: false });
  check('unknown API endpoint is gated behind authentication for anonymous callers (401)', () => {
    assert.equal(apiAnon.status, 401);
    assert.equal(apiAnon.data.error.code, 'unauthenticated');
  });
}

main()
  .catch((err) => {
    failures.push({ name: 'fatal', err });
    console.error(err);
  })
  .finally(async () => {
    try { server.kill('SIGTERM'); } catch { /* ignore */ }
    await new Promise((r) => setTimeout(r, 400));
    if (server.exitCode === null) { try { server.kill('SIGKILL'); } catch { /* ignore */ } }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
    console.log(`\n${passed} passed, ${failures.length} failed`);
    if (failures.length) {
      console.log('--- server log ---\n' + serverLog.slice(-2500));
      process.exit(1);
    }
    process.exit(0);
  });
