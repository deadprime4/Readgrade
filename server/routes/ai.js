import express from 'express';
import crypto from 'node:crypto';
import { chatCompletion, chatJson, AiError, errorPayload, isConfigured, resolveModel, listModels } from '../ai.js';
import * as P from '../prompts.js';
import {
  all, get, insert, run, nowIso, readProfile, recordWeakTopics, bumpChallenge,
  addXp, totalXp, levelInfo, evaluateAchievements, getStreak, weakTopicList, today,
} from '../db.js';
import { QUESTION_TYPES, isUnicodeSubject } from '../../shared/curriculum.js';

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
    if (err instanceof AiError) {
      const payload = errorPayload(err);
      return res.status(payload.status).json(payload.body);
    }
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { message: err.message, code: err.extra.code || 'bad_request', ...err.extra } });
    }
    console.error('[api] unexpected', err);
    res.status(500).json({ error: { message: 'Something went wrong on the server. Please try again.', code: 'server_error' } });
  }
};

const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};
const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* ---------------------------------- helpers ---------------------------------- */
function normalizeText(s) {
  return String(s ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u200c\u200d]/g, '')
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function answerVariants(correctAnswer, alternatives = []) {
  const set = new Set();
  const push = (v) => {
    const n = normalizeText(v);
    if (n) set.add(n);
  };
  push(correctAnswer);
  for (const raw of [correctAnswer, ...(Array.isArray(alternatives) ? alternatives : [])]) {
    String(raw ?? '')
      .split(/\s*[\/|]\s*|\s+or\s+|,\s*/i)
      .forEach(push);
  }
  return [...set];
}

function checkObjective(type, userAnswer, correctAnswer, alternatives, options) {
  const userRaw = String(userAnswer ?? '').trim();
  if (!userRaw) return { verdict: 'incorrect', score: 0, feedback: 'No answer was given.' };
  const ua = normalizeText(userRaw);
  if (type === 'truefalse') {
    const ca = /^true$/i.test(correctAnswer) ? 'true' : 'false';
    const u = /^(true|t|yes|correct)$/i.test(userRaw) ? 'true' : /^(false|f|no|incorrect)$/i.test(userRaw) ? 'false' : ua;
    return u === ca
      ? { verdict: 'correct', score: 1, feedback: 'Correct.' }
      : { verdict: 'incorrect', score: 0, feedback: 'That statement is ' + (ca === 'true' ? 'True' : 'False') + '.' };
  }
  // Allow answering an MCQ by option letter (A-D) as well as full text.
  let userText = ua;
  if (type === 'mcq' && Array.isArray(options) && /^[a-d][.)]?$/.test(ua)) {
    const idx = 'abcd'.indexOf(ua[0]);
    if (options[idx]) userText = normalizeText(options[idx]);
  }
  const variants = answerVariants(correctAnswer, alternatives);
  if (variants.includes(userText)) return { verdict: 'correct', score: 1, feedback: 'Correct.' };
  if (type === 'fill') {
    const hit = variants.find((v) => v.length > 2 && (` ${userText} `).includes(` ${v} `));
    if (hit) return { verdict: 'correct', score: 1, feedback: 'Correct.' };
  }
  if (type === 'oneword') {
    const hit = variants.find((v) => v.length > 3 && (v === userText || v.replace(/s$/, '') === userText.replace(/s$/, '')));
    if (hit) return { verdict: 'correct', score: 1, feedback: 'Correct.' };
  }
  return { verdict: 'incorrect', score: 0, feedback: 'Not quite — compare with the model answer.' };
}

function keywordGrade(userAnswer, modelAnswer) {
  const stop = new Set(['the', 'and', 'that', 'this', 'with', 'from', 'have', 'into', 'your', 'their', 'which', 'because', 'there', 'these', 'those', 'about', 'when', 'then', 'also', 'will', 'would', 'should', 'could', 'being', 'been']);
  const tokens = (s) => normalizeText(s).split(' ').filter((w) => w.length > 3 && !stop.has(w));
  const model = tokens(modelAnswer);
  const user = new Set(tokens(userAnswer));
  if (!model.length) return userAnswer.trim().length > 3 ? 0.6 : 0;
  const hits = model.filter((w) => user.has(w)).length;
  return hits / model.length;
}

function sanitizeQuestions(rawList, allowedTypes, subject) {
  const out = [];
  for (const raw of Array.isArray(rawList) ? rawList : []) {
    if (!raw || typeof raw.question !== 'string' || !raw.question.trim()) continue;
    let type = String(raw.type || '').toLowerCase().trim();
    if (['true/false', 'tf', 'boolean', 'true_false'].includes(type)) type = 'truefalse';
    if (['fill_in_the_blanks', 'fillblank', 'fill-in-the-blank', 'fill_in_the_blank'].includes(type)) type = 'fill';
    if (['one_word', 'one-word', 'onewords'].includes(type)) type = 'oneword';
    if (['short_answer', 'shortanswer'].includes(type)) type = 'short';
    if (['long_answer', 'longanswer', 'descriptive'].includes(type)) type = 'long';
    if (!QUESTION_TYPES.some((t) => t.id === type)) type = allowedTypes[0] || 'mcq';
    if (allowedTypes.length && !allowedTypes.includes(type)) type = allowedTypes[0];

    let options = null;
    if (type === 'mcq') {
      options = (Array.isArray(raw.options) ? raw.options : [])
        .map((o) => String(o ?? '').trim())
        .filter(Boolean)
        .slice(0, 6);
      if (options.length < 2) continue;
    } else if (type === 'truefalse') {
      options = ['True', 'False'];
    }

    let answer = raw.answer == null ? '' : String(raw.answer).trim();
    if (!answer) continue;
    if (type === 'truefalse') {
      if (/^t(rue)?$/i.test(answer)) answer = 'True';
      else if (/^f(alse)?$/i.test(answer)) answer = 'False';
      else continue;
    }
    if (type === 'mcq') {
      const exact = options.find((o) => normalizeText(o) === normalizeText(answer));
      if (exact) answer = exact;
      else {
        const letter = answer.match(/^[a-dA-D][.)]?$/);
        const byLetter = letter ? options['abcd'.indexOf(letter[0].toLowerCase())] : null;
        const byContains = options.find((o) => normalizeText(o) && normalizeText(answer).includes(normalizeText(o)));
        answer = byLetter || byContains || answer;
      }
    }
    out.push({
      id: `q${out.length + 1}`,
      question: raw.question.trim().slice(0, 1500),
      type,
      options,
      answer: answer.slice(0, 800),
      alternatives: (Array.isArray(raw.alternatives) ? raw.alternatives : []).map((a) => String(a).slice(0, 200)).slice(0, 6),
      explanation: String(raw.explanation ?? '').trim().slice(0, 800),
      topic: (String(raw.topic ?? '').trim() || subject || 'General').slice(0, 80),
      difficulty: ['easy', 'medium', 'hard'].includes(String(raw.difficulty || '').toLowerCase()) ? String(raw.difficulty).toLowerCase() : 'medium',
      marks: clampInt(raw.marks, 1, 10, type === 'long' ? 5 : type === 'short' ? 2 : 1),
      language: isUnicodeSubject(subject) ? subject : 'en',
    });
  }
  return out;
}

function adaptiveDifficulty(userId, subject) {
  const rows = all('SELECT accuracy FROM quiz_sessions WHERE user_id = ? AND subject = ? ORDER BY id DESC LIMIT 5', [userId, subject]);
  if (!rows.length) return 'easy';
  const avg = rows.reduce((a, r) => a + (r.accuracy || 0), 0) / rows.length;
  if (avg >= 0.85) return 'hard';
  if (avg >= 0.6) return 'medium';
  return 'easy';
}

function ownedUploads(userId, ids) {
  if (!ids?.length) return [];
  const clean = ids.map((n) => Number(n)).filter(Number.isFinite);
  if (!clean.length) return [];
  const placeholders = clean.map(() => '?').join(',');
  return all(`SELECT * FROM uploads WHERE user_id = ? AND id IN (${placeholders})`, [userId, ...clean]);
}

/* ----------------------------- quiz generation ----------------------------- */
router.post('/quiz/questions', handle(async (req, res) => {
  const profile = readProfile(req.user.id);
  const body = req.body || {};
  const subject = str(body.subject, 80) || profile.subjects[0] || 'General';
  const chapter = str(body.chapter, 160);
  const mode = ['random', 'boss', 'lockin'].includes(body.mode) ? body.mode : 'random';
  const count = clampInt(body.count, 1, mode === 'boss' ? 10 : 15, 5);
  const allowedTypes = (Array.isArray(body.types) && body.types.length ? body.types : ['mcq']).filter((t) => QUESTION_TYPES.some((q) => q.id === t));
  const types = allowedTypes.length ? allowedTypes : ['mcq'];
  const requestedDifficulty = ['easy', 'medium', 'hard', 'adaptive'].includes(body.difficulty) ? body.difficulty : 'adaptive';
  const difficulty = requestedDifficulty === 'adaptive' ? adaptiveDifficulty(req.user.id, subject) : requestedDifficulty;
  const sourceText = str(body.sourceText, 20000);
  const exclude = Array.isArray(body.exclude) ? body.exclude.slice(-40).map((q) => String(q).slice(0, 140)) : [];
  const weakTopics = weakTopicList(req.user.id, 4).filter((w) => !subject || w.subject === subject);

  const { data, model } = await chatJson({
    messages: [
      { role: 'system', content: P.quizSystemPrompt() },
      {
        role: 'user',
        content: P.buildQuizUserPrompt({
          profile: { ...profile, board: str(body.board, 60) || profile.board, level: str(body.level, 40) || profile.level },
          subject,
          chapter,
          difficulty,
          types,
          count,
          sourceText,
          exclude,
          weakTopics,
          mode,
        }),
      },
    ],
    model: resolveModel(profile),
    maxTokens: Math.min(4000, 700 + count * 320),
    temperature: 0.6,
  });

  const questions = sanitizeQuestions(data.questions, types, subject);
  if (!questions.length) {
    throw new HttpError(502, 'The AI provider did not return usable questions. Please try again.', { code: 'empty_questions' });
  }
  res.json({
    questions,
    meta: {
      model,
      requested: count,
      returned: questions.length,
      difficulty,
      requestedDifficulty,
      mode,
      source: sourceText ? 'uploaded material' : 'syllabus',
    },
  });
}));

/* ------------------------------ quiz evaluation ------------------------------ */
router.post('/quiz/finish', handle(async (req, res) => {
  const body = req.body || {};
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) throw new HttpError(400, 'No answers were submitted.');
  if (items.length > 40) throw new HttpError(400, 'Too many answers in one submission.');

  const profile = readProfile(req.user.id);
  const mode = ['random', 'boss', 'lockin'].includes(body.mode) ? body.mode : 'random';
  const subject = str(body.subject, 80) || profile.subjects[0] || 'General';
  const chapter = str(body.chapter, 160);
  const difficulty = ['easy', 'medium', 'hard', 'adaptive'].includes(body.difficulty) ? body.difficulty : 'medium';
  const durationSeconds = clampInt(body.durationSeconds, 0, 14400, 0);

  const results = new Array(items.length);
  const written = [];

  items.forEach((it, i) => {
    const type = QUESTION_TYPES.some((t) => t.id === it.type) ? it.type : 'short';
    const base = {
      index: i,
      question: String(it.question ?? '').slice(0, 1500),
      type,
      userAnswer: String(it.userAnswer ?? '').slice(0, 4000),
      correctAnswer: String(it.correctAnswer ?? it.answer ?? '').slice(0, 4000),
      explanation: String(it.explanation ?? '').slice(0, 1500),
      topic: str(it.topic, 80) || subject,
      options: Array.isArray(it.options) ? it.options : null,
      marks: clampInt(it.marks, 1, 10, type === 'long' ? 5 : type === 'short' ? 2 : 1),
    };
    if (['mcq', 'fill', 'truefalse', 'oneword'].includes(type)) {
      const graded = checkObjective(type, base.userAnswer, base.correctAnswer, it.alternatives || [], base.options);
      results[i] = { ...base, ...graded, isCorrect: graded.verdict === 'correct', method: 'rule' };
    } else {
      written.push({ index: i, base, alternatives: it.alternatives || [] });
    }
  });

  let method = 'rule';
  let evalNote = null;
  let evalModel = null;

  if (written.length) {
    let gradedByAi = false;
    if (isConfigured()) {
      try {
        const payload = written.map((w, n) => ({
          id: `w${n}`,
          type: w.base.type,
          question: w.base.question,
          correctAnswer: w.base.correctAnswer,
          userAnswer: w.base.userAnswer,
          marks: w.base.marks,
        }));
        const { data, model } = await chatJson({
          messages: [
            { role: 'system', content: P.evalSystemPrompt() },
            { role: 'user', content: P.evalUserPrompt(payload) },
          ],
          model: resolveModel(profile),
          maxTokens: 1600,
          temperature: 0.1,
        });
        evalModel = model;
        const list = Array.isArray(data?.results) ? data.results : [];
        written.forEach((w, n) => {
          const hit = list.find((r) => String(r.id) === `w${n}`) || list[n];
          if (!hit) return;
          const verdict = ['correct', 'partial', 'incorrect'].includes(String(hit.verdict).toLowerCase()) ? String(hit.verdict).toLowerCase() : 'incorrect';
          const score = Number.isFinite(+hit.score) ? Math.max(0, Math.min(1, +hit.score)) : verdict === 'correct' ? 1 : verdict === 'partial' ? 0.5 : 0;
          if (!w.base.userAnswer.trim()) {
            results[w.index] = { ...w.base, verdict: 'incorrect', score: 0, feedback: 'No answer was given.', isCorrect: false, method: 'ai', explanation: w.base.explanation || hit.explanation || '' };
          } else {
            results[w.index] = {
              ...w.base,
              verdict,
              score,
              feedback: String(hit.feedback ?? '').slice(0, 400),
              explanation: w.base.explanation || String(hit.explanation ?? '').slice(0, 800),
              isCorrect: verdict === 'correct',
              method: 'ai',
            };
          }
          gradedByAi = true;
        });
      } catch (err) {
        evalNote = err instanceof AiError ? err.message : 'AI grading failed.';
      }
    } else {
      evalNote = 'Written answers were checked by keyword matching because OPENROUTER_API_KEY is not configured.';
    }
    written.forEach((w) => {
      if (results[w.index]) return;
      const ratio = keywordGrade(w.base.userAnswer, w.base.correctAnswer);
      const verdict = ratio >= 0.6 ? 'correct' : ratio >= 0.3 ? 'partial' : 'incorrect';
      results[w.index] = {
        ...w.base,
        verdict,
        score: Math.max(0, Math.min(1, ratio)),
        feedback: `Keyword match with the model answer: ${Math.round(ratio * 100)}%.${gradedByAi ? '' : ' Add an OpenRouter key for real written-answer grading.'}`,
        isCorrect: verdict === 'correct',
        method: 'keyword',
      };
    });
    method = gradedByAi ? 'ai' : 'keyword';
  }

  const total = items.length;
  const scoreSum = results.reduce((a, r) => a + (r?.score || 0), 0);
  const correct = results.filter((r) => r?.isCorrect).length;
  const accuracy = total ? scoreSum / total : 0;
  const wrongTopics = [...new Set(results.filter((r) => !r.isCorrect).map((r) => r.topic))];
  const stamp = nowIso();

  const quizId = insert(
    `INSERT INTO quiz_sessions (user_id, mode, board, level, subject, chapter, difficulty, types, total, correct, accuracy, duration_s, weak_topics, meta, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      req.user.id, mode, profile.board, profile.level, subject, chapter, difficulty,
      JSON.stringify([...new Set(results.map((r) => r.type))]), total, correct, accuracy, durationSeconds,
      JSON.stringify(wrongTopics), JSON.stringify({ evalMethod: method, evalModel }), stamp,
    ],
  );
  results.forEach((r, i) => {
    insert(
      'INSERT INTO quiz_answers (quiz_id, ord, question, qtype, user_answer, correct_answer, is_correct, explanation, topic) VALUES (?,?,?,?,?,?,?,?,?)',
      [quizId, i, r.question, r.type, r.userAnswer, r.correctAnswer, r.isCorrect ? 1 : 0, r.explanation, r.topic],
    );
  });
  recordWeakTopics(req.user.id, subject, results.map((r) => ({ topic: r.topic, correct: !!r.isCorrect })));
  bumpChallenge(req.user.id, 'questions', total);

  const baseXp = Math.round(scoreSum * 10) + (accuracy >= 0.999 && total >= 5 ? 20 : 0);
  const modeBonus = mode === 'boss' ? 30 : mode === 'lockin' ? 15 : 5;
  const xpEarned = addXp(req.user.id, baseXp + modeBonus, `quiz:${mode}`);
  const unlocked = evaluateAchievements(req.user.id);

  let boss = null;
  if (mode === 'boss') {
    const recommendation = accuracy >= 0.8
      ? 'Boss cleared. Move on to the next chapter and try a harder difficulty.'
      : accuracy >= 0.5
        ? `Good fight. Revise ${wrongTopics.slice(0, 2).join(' and ') || 'the wrong answers'} for 15 minutes, then retry the battle.`
        : 'Revise the chapter notes first, then retry the battle on easy difficulty to build confidence.';
    insert(
      'INSERT INTO boss_battles (user_id, subject, chapter, difficulty, score, total, accuracy, duration_s, results, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [req.user.id, subject, chapter, difficulty, correct, total, accuracy, durationSeconds, JSON.stringify({ results: results.map((r) => ({ q: r.question, ok: r.isCorrect, topic: r.topic })) }), stamp],
    );
    boss = { retryTopics: wrongTopics, recommendation };
  }

  res.json({
    quizId,
    total,
    correct,
    scoreSum,
    accuracy,
    xpEarned,
    durationSeconds,
    method,
    evalNote,
    results,
    weakTopics: wrongTopics,
    unlocked,
    boss,
    level: levelInfo(totalXp(req.user.id)),
    streak: getStreak(req.user.id),
    progress: { minutesToday: questMinutesToday(req.user.id) },
  });
}));

function questMinutesToday(userId) {
  const row = get('SELECT COALESCE(SUM(actual_seconds),0) AS s FROM focus_sessions WHERE user_id = ? AND substr(started_at,1,10) = ?', [userId, today()]);
  return Math.round((row?.s || 0) / 60);
}

/* ------------------------------- Lock In questions ------------------------------- */
router.post('/lockin/questions', handle(async (req, res) => {
  const profile = readProfile(req.user.id);
  const body = req.body || {};
  const uploads = ownedUploads(req.user.id, body.uploadIds || []);
  const text = uploads.map((u) => `[${u.filename}]\n${u.extracted_text || ''}`).join('\n\n').trim().slice(0, 14000);
  if (text.length < 40) {
    throw new HttpError(422, 'No extracted text available yet. Upload material and make sure the extracted text is filled in first.', { code: 'no_text', needsUpload: true });
  }
  const subject = str(body.subject, 80) || profile.subjects[0] || 'General';
  const chapter = str(body.chapter, 160);
  const allowedTypes = (Array.isArray(body.types) && body.types.length ? body.types : ['mcq', 'fill']).filter((t) => QUESTION_TYPES.some((q) => q.id === t));
  const types = allowedTypes.length ? allowedTypes : ['mcq'];
  const count = clampInt(body.count, 1, 12, 5);
  const difficulty = ['easy', 'medium', 'hard', 'adaptive'].includes(body.difficulty) ? body.difficulty : 'adaptive';
  const resolved = difficulty === 'adaptive' ? adaptiveDifficulty(req.user.id, subject) : difficulty;

  const { data, model } = await chatJson({
    messages: [
      { role: 'system', content: `${P.lockinContextPrompt(subject, chapter)}\nReturn ONLY JSON {"questions":[...],"note":"..."} using the same question shape as a quiz set (question, type, options, answer, explanation, topic, difficulty).` },
      {
        role: 'user',
        content: `Generate ${count} ${resolved} questions of types ${types.join(', ')} from this uploaded material:\n"""\n${text}\n"""\nIf the material cannot support ${count} questions, return as many as it supports and explain in "note".`,
      },
    ],
    model: resolveModel(profile),
    maxTokens: Math.min(3600, 700 + count * 300),
    temperature: 0.5,
  });

  const questions = sanitizeQuestions(data.questions, types, subject);
  if (!questions.length) throw new HttpError(502, 'The AI could not build questions from this material. Try adding clearer text or a different chapter.', { code: 'empty_questions' });
  res.json({ questions, meta: { model, returned: questions.length, requested: count, difficulty: resolved, note: String(data.note || ''), uploads: uploads.map((u) => u.filename) } });
}));

/* ------------------------------------ chat ------------------------------------ */
router.get('/messages', handle(async (req, res) => {
  const thread = ['tutor', 'lockin'].includes(String(req.query.thread)) ? String(req.query.thread) : 'tutor';
  const messages = all('SELECT id, role, content, attachments, created_at FROM messages WHERE user_id = ? AND thread = ? ORDER BY id DESC LIMIT 80', [req.user.id, thread])
    .reverse()
    .map((m) => ({ ...m, attachments: JSON.parse(m.attachments || '[]') }));
  res.json({ thread, messages });
}));

router.delete('/messages', handle(async (req, res) => {
  const thread = ['tutor', 'lockin'].includes(String(req.query.thread)) ? String(req.query.thread) : 'tutor';
  const before = get('SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND thread = ?', [req.user.id, thread])?.c || 0;
  run('DELETE FROM messages WHERE user_id = ? AND thread = ?', [req.user.id, thread]);
  res.json({ thread, cleared: before, uploadsKept: true });
}));

router.post('/chat', handle(async (req, res) => {
  const profile = readProfile(req.user.id);
  const body = req.body || {};
  const thread = body.thread === 'lockin' ? 'lockin' : 'tutor';
  const message = str(body.message, 4000);
  const uploadIds = Array.isArray(body.uploadIds) ? body.uploadIds : null;
  if (!message) throw new HttpError(400, 'Type a question first.');

  const uploads = thread === 'lockin' && !uploadIds?.length
    ? all("SELECT * FROM uploads WHERE user_id = ? AND context = 'lockin' ORDER BY id DESC LIMIT 6", [req.user.id])
    : ownedUploads(req.user.id, uploadIds || []);

  let budget = 14000;
  const contextBlocks = [];
  for (const u of uploads) {
    const text = (u.extracted_text || '').trim();
    if (!text) continue;
    const slice = text.slice(0, Math.min(5000, budget));
    budget -= slice.length;
    if (slice.length > 20) contextBlocks.push({ name: u.filename, text: slice });
    if (budget <= 0) break;
  }

  const history = all('SELECT role, content FROM messages WHERE user_id = ? AND thread = ? ORDER BY id DESC LIMIT 12', [req.user.id, thread]).reverse();
  const chatMessages = [
    { role: 'system', content: P.tutorSystemPrompt({ profile, contextBlocks }) },
    ...history.map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', content: h.content })),
    { role: 'user', content: message + (contextBlocks.length ? `\n\n[Context attached: ${contextBlocks.map((c) => c.name).join(', ')}]` : '') },
  ];

  const { content, model } = await chatCompletion({ messages: chatMessages, model: resolveModel(profile), maxTokens: 1800, temperature: 0.5 });
  const stamp = nowIso();
  const attachmentMeta = JSON.stringify((uploadIds?.length ? uploads : []).map((u) => ({ id: u.id, filename: u.filename })));
  insert('INSERT INTO messages (user_id, thread, role, content, attachments, created_at) VALUES (?,?,?,?,?,?)', [req.user.id, thread, 'user', message, attachmentMeta, stamp]);
  const assistantId = insert('INSERT INTO messages (user_id, thread, role, content, attachments, created_at) VALUES (?,?,?,?,?,?)', [req.user.id, thread, 'assistant', content, '[]', nowIso()]);
  bumpChallenge(req.user.id, 'tutor', 1);
  addXp(req.user.id, 2, `chat:${thread}`);
  const unlocked = evaluateAchievements(req.user.id);

  res.json({
    reply: content,
    model,
    messageId: assistantId,
    usedSources: contextBlocks.map((c) => c.name),
    unlocked,
    thread,
  });
}));

/* ------------------------------ animated explainer ------------------------------ */
router.post('/ai/explain', handle(async (req, res) => {
  const profile = readProfile(req.user.id);
  const body = req.body || {};
  const topic = str(body.topic, 160);
  if (!topic) throw new HttpError(400, 'Enter a topic to explain.');
  const subject = str(body.subject, 80) || profile.subjects[0] || 'General';
  const difficulty = ['simple', 'standard', 'detailed'].includes(body.difficulty) ? body.difficulty : 'standard';
  const context = str(body.sourceText, 8000);

  const { data, model } = await chatJson({
    messages: [
      { role: 'system', content: P.explainSystemPrompt() },
      { role: 'user', content: P.explainUserPrompt({ topic, subject, profile, difficulty, context }) },
    ],
    model: resolveModel(profile),
    maxTokens: 2200,
    temperature: 0.5,
  });

  const validTypes = ['flow', 'cycle', 'timeline', 'layers', 'bars', 'graph', 'equation'];
  const diagram = data.diagram && typeof data.diagram === 'object' ? data.diagram : {};
  const lesson = {
    title: String(data.title || topic).slice(0, 160),
    summary: String(data.summary || '').slice(0, 600),
    steps: (Array.isArray(data.steps) ? data.steps : [])
      .map((s) => ({ title: String(s?.title ?? '').slice(0, 120), narration: String(s?.narration ?? '').slice(0, 400) }))
      .filter((s) => s.title || s.narration)
      .slice(0, 8),
    diagram: {
      type: validTypes.includes(String(diagram.type)) ? String(diagram.type) : 'flow',
      title: String(diagram.title || topic).slice(0, 120),
      nodes: (Array.isArray(diagram.nodes) ? diagram.nodes : [])
        .map((n, i) => ({ id: String(n?.id ?? `n${i + 1}`), label: String(n?.label ?? '').slice(0, 60), value: Number.isFinite(+n?.value) ? +n.value : null }))
        .filter((n) => n.label)
        .slice(0, 8),
      edges: (Array.isArray(diagram.edges) ? diagram.edges : [])
        .map((e) => (Array.isArray(e) ? [String(e[0]), String(e[1])] : null))
        .filter(Boolean)
        .slice(0, 12),
      series: (Array.isArray(diagram.series) ? diagram.series : [])
        .map((s) => ({ label: String(s?.label ?? '').slice(0, 40), value: Number.isFinite(+s?.value) ? +s.value : 0 }))
        .filter((s) => s.label)
        .slice(0, 8),
      formula: String(diagram.formula || '').slice(0, 200),
    },
    keyPoints: (Array.isArray(data.keyPoints) ? data.keyPoints : []).map((k) => String(k).slice(0, 300)).slice(0, 8),
    formula: String(data.formula || '').slice(0, 200),
    followUps: (Array.isArray(data.followUps) ? data.followUps : []).map((k) => String(k).slice(0, 160)).slice(0, 4),
  };
  if (!lesson.steps.length) lesson.steps = [{ title: lesson.title, narration: lesson.summary || 'Summary of the topic.' }];
  res.json({ lesson, model, subject, difficulty });
}));

/* -------------------------------- notes writer -------------------------------- */
router.post('/ai/notes', handle(async (req, res) => {
  const profile = readProfile(req.user.id);
  const body = req.body || {};
  const mode = ['chapter', 'revision', 'detailed', 'important_questions', 'simplified'].includes(body.mode) ? body.mode : 'chapter';
  const subject = str(body.subject, 80) || profile.subjects[0] || 'General';
  const chapter = str(body.chapter, 160);
  const topic = str(body.topic, 160);
  const sourceText = str(body.sourceText, 12000);
  if (!chapter && !topic && !sourceText) throw new HttpError(400, 'Enter a chapter or topic for the notes.');

  const { data, model } = await chatJson({
    messages: [
      { role: 'system', content: P.notesSystemPrompt() },
      { role: 'user', content: P.notesUserPrompt({ mode, subject, chapter, topic, profile, sourceText }) },
    ],
    model: resolveModel(profile),
    maxTokens: 2600,
    temperature: 0.5,
  });
  const note = {
    title: String(data.title || chapter || topic || subject).slice(0, 160),
    content: String(data.content || '').trim(),
    tags: (Array.isArray(data.tags) ? data.tags : []).map((t) => String(t).slice(0, 40)).slice(0, 8),
    questions: (Array.isArray(data.questions) ? data.questions : []).map((q) => String(q).slice(0, 400)).slice(0, 12),
    keyFormulas: (Array.isArray(data.keyFormulas) ? data.keyFormulas : []).map((f) => String(f).slice(0, 200)).slice(0, 12),
  };
  if (!note.content) throw new HttpError(502, 'The AI returned empty notes. Please retry.');

  let saved = null;
  if (body.save) {
    const stamp = nowIso();
    const id = insert('INSERT INTO notes (user_id, title, subject, chapter, content, tags, pinned, created_at, updated_at) VALUES (?,?,?,?,?,?,0,?,?)', [
      req.user.id, note.title, subject, chapter || topic, note.content, JSON.stringify(note.tags), stamp, stamp,
    ]);
    bumpChallenge(req.user.id, 'notes', 1);
    addXp(req.user.id, 10, 'note:ai');
    saved = { id, ...note, subject, chapter: chapter || topic, created_at: stamp, updated_at: stamp };
  }
  res.json({ draft: note, saved, model, unlocked: evaluateAchievements(req.user.id) });
}));

/* ------------------------- revision recommendation ------------------------- */
router.post('/ai/recommend', handle(async (req, res) => {
  const profile = readProfile(req.user.id);
  const weak = weakTopicList(req.user.id, 6);
  const recent = all('SELECT subject, chapter, accuracy, created_at, total FROM quiz_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 6', [req.user.id]);
  const { data, model } = await chatJson({
    messages: [
      { role: 'system', content: P.recommendSystemPrompt() },
      {
        role: 'user',
        content: JSON.stringify({
          profile,
          weakTopics: weak,
          recentSessions: recent,
          streak: getStreak(req.user.id),
          note: weak.length ? 'Base the plan on the weak topics.' : 'No quiz data yet — suggest a starter plan for the chosen subjects.',
        }),
      },
    ],
    model: resolveModel(profile),
    maxTokens: 1200,
    temperature: 0.5,
  });
  res.json({
    recommendation: {
      headline: String(data.headline || 'Keep going!').slice(0, 160),
      summary: String(data.summary || '').slice(0, 600),
      priorities: (Array.isArray(data.priorities) ? data.priorities : []).slice(0, 4).map((p) => ({ topic: String(p?.topic ?? '').slice(0, 100), subject: String(p?.subject ?? '').slice(0, 60), why: String(p?.why ?? '').slice(0, 240), minutes: clampInt(p?.minutes, 5, 90, 20) })),
      tasks: (Array.isArray(data.tasks) ? data.tasks : []).slice(0, 5).map((t) => ({ title: String(t?.title ?? '').slice(0, 120), detail: String(t?.detail ?? '').slice(0, 300), minutes: clampInt(t?.minutes, 5, 90, 15) })),
      suggestedQuiz: data.suggestedQuiz && typeof data.suggestedQuiz === 'object' ? { subject: String(data.suggestedQuiz.subject ?? '').slice(0, 60), chapter: String(data.suggestedQuiz.chapter ?? '').slice(0, 120), difficulty: ['easy', 'medium', 'hard'].includes(data.suggestedQuiz.difficulty) ? data.suggestedQuiz.difficulty : 'medium' } : null,
    },
    model,
  });
}));

/* ---------------------------- textbook solutions ---------------------------- */
router.post('/textbook/solutions', handle(async (req, res) => {
  const profile = readProfile(req.user.id);
  const body = req.body || {};
  const board = str(body.board, 60) || profile.board;
  const level = str(body.level, 40) || profile.level;
  const subject = str(body.subject, 80) || profile.subjects[0] || 'General';
  const textbook = str(body.textbook, 160);
  const chapter = str(body.chapter, 160);
  const exercise = str(body.exercise, 160);
  const sourceText = str(body.sourceText, 20000);
  let questions = [];
  if (Array.isArray(body.questions)) questions = body.questions.map((q) => String(q).trim()).filter(Boolean).slice(0, 40);
  else if (typeof body.questions === 'string') questions = body.questions.split('\n').map((q) => q.trim()).filter(Boolean).slice(0, 40);

  if (!chapter) throw new HttpError(400, 'Select or enter a chapter first.');
  if (!questions.length && !sourceText) {
    throw new HttpError(422, 'Questions for this exercise are not in the app yet. Upload the textbook page (or paste the questions) and StudySprint will solve exactly those questions.', { code: 'needs_upload', needsUpload: true });
  }

  const cacheKey = crypto.createHash('sha1').update(JSON.stringify([board, level, subject, textbook, chapter, exercise, questions, sourceText.slice(0, 4000)])).digest('hex');
  const cached = get('SELECT payload, created_at FROM textbook_cache WHERE user_id = ? AND cache_key = ?', [req.user.id, cacheKey]);
  if (cached) {
    return res.json({ ...JSON.parse(cached.payload), cached: true, generatedAt: cached.created_at });
  }

  const { data, model } = await chatJson({
    messages: [
      { role: 'system', content: P.textbookSystemPrompt() },
      { role: 'user', content: P.textbookUserPrompt({ board, level, subject, textbook, chapter, exercise, questions, sourceText }) },
    ],
    model: resolveModel(profile),
    maxTokens: 3600,
    temperature: 0.25,
  });

  const sections = (Array.isArray(data.sections) ? data.sections : [])
    .map((s) => ({
      heading: String(s?.heading ?? '').slice(0, 160),
      instructions: String(s?.instructions ?? '').slice(0, 500),
      items: (Array.isArray(s?.items) ? s.items : [])
        .map((it, i) => ({
          number: String(it?.number ?? i + 1).slice(0, 20),
          question: String(it?.question ?? '').slice(0, 1200),
          answer: String(it?.answer ?? '').slice(0, 4000),
          steps: (Array.isArray(it?.steps) ? it.steps : []).map((x) => String(x).slice(0, 600)).slice(0, 12),
          alternatives: (Array.isArray(it?.alternatives) ? it.alternatives : []).map((x) => String(x).slice(0, 400)).slice(0, 5),
        }))
        .filter((it) => it.question || it.answer)
        .slice(0, 60),
    }))
    .filter((s) => s.heading || s.items.length);

  const payload = {
    board, level, subject, textbook, chapter, exercise,
    language: String(data.language || (isUnicodeSubject(subject) ? subject : 'English')).slice(0, 40),
    sections,
    notes: (Array.isArray(data.notes) ? data.notes : []).map((n) => String(n).slice(0, 400)).slice(0, 10),
    needsUpload: data.needsUpload === true || !!data.needs_upload,
    generatedBy: 'ai',
    verified: false,
    disclaimer: 'AI-generated solution — not an official board or textbook answer. Cross-check with your textbook before exams.',
    model,
  };
  if (!sections.length) throw new HttpError(502, 'The AI did not return usable solutions. Please retry or upload a clearer textbook page.', { code: 'empty_solution' });
  insert('INSERT INTO textbook_cache (user_id, cache_key, payload, created_at) VALUES (?,?,?,?)', [req.user.id, cacheKey, JSON.stringify(payload), nowIso()]);
  res.json({ ...payload, cached: false, generatedAt: nowIso() });
}));

/* -------------------------------- model list -------------------------------- */
router.get('/ai/models', handle(async (req, res) => {
  try {
    const models = await listModels();
    res.json({ models, configured: isConfigured(), defaultModel: resolveModel(readProfile(req.user.id)) });
  } catch (err) {
    throw new AiError(err.message || 'Could not load the OpenRouter model list.', { status: 502, code: 'models_unavailable' });
  }
}));

export default router;
