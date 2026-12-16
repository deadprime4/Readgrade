import crypto from 'node:crypto';
import { get, insert, run, nowIso } from './db.js';

const COOKIE = 'ss_sid';
const SESSION_DAYS = 30;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(String(password), salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(candidate, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  insert('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?,?,?,?)', [token, userId, expires, nowIso()]);
  return token;
}

export function issueCookie(res, token) {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_DAYS * 86400000,
    path: '/',
  });
}

export function clearCookie(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

export function userFromRequest(req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  const row = get(
    `SELECT s.token, s.expires_at, u.id, u.email, u.name, u.created_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`,
    [token],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    run('DELETE FROM sessions WHERE token = ?', [token]);
    return null;
  }
  return { id: row.id, email: row.email, name: row.name, createdAt: row.created_at, token: row.token };
}

export function requireAuth(req, res, next) {
  const user = userFromRequest(req);
  if (!user) return res.status(401).json({ error: { message: 'Please sign in to continue.', code: 'unauthenticated' } });
  req.user = user;
  next();
}

export function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt };
}

export function destroySession(token) {
  if (token) run('DELETE FROM sessions WHERE token = ?', [token]);
}

// Light in-memory limiter to slow down credential stuffing on auth endpoints.
const buckets = new Map();
export function rateLimit(name, limit, windowMs) {
  return (req, res, next) => {
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    const entry = buckets.get(key) || { count: 0, reset: now + windowMs };
    if (now > entry.reset) {
      entry.count = 0;
      entry.reset = now + windowMs;
    }
    entry.count += 1;
    buckets.set(key, entry);
    if (buckets.size > 5000) buckets.clear();
    if (entry.count > limit) {
      return res.status(429).json({ error: { message: 'Too many attempts. Please wait a few minutes and try again.', code: 'rate_limited' } });
    }
    next();
  };
}

export const validateEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
export const validatePassword = (pw) => typeof pw === 'string' && pw.length >= 8 && pw.length <= 200;
