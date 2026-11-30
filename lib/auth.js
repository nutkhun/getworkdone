// Admin accounts (scrypt-hashed) and signed session cookies.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const { DATA_DIR, writeAtomic } = store;

const SECRET_FILE = path.join(DATA_DIR, 'secret.key');
const COOKIE = 'gwd_admin';
const SESSION_HOURS = 12;

function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (!fs.existsSync(SECRET_FILE)) writeAtomic(SECRET_FILE, crypto.randomBytes(48).toString('hex'));
  return fs.readFileSync(SECRET_FILE, 'utf8').trim();
}
const SECRET = secret();

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

// Load accounts once at startup (creates the first admin if there are none).
async function init() {
  let auth = await store.loadPrivate('auth.json', null);
  if (!auth || !Array.isArray(auth.users) || auth.users.length === 0) {
    const username = process.env.ADMIN_USER || 'admin';
    let password = process.env.ADMIN_PASSWORD;
    if (!password) {
      password = crypto.randomBytes(9).toString('base64url');
      console.log('\n================================================================');
      console.log(' No ADMIN_PASSWORD set. A one-time admin login was created:');
      console.log(`   username: ${username}`);
      console.log(`   password: ${password}`);
      console.log(' Change it under Admin → Account after you sign in.');
      console.log('================================================================\n');
    }
    auth = { users: [{ username, ...hashPassword(password), version: 1, createdAt: new Date().toISOString() }] };
    await store.savePrivate('auth.json', auth, 'Create first admin account');
  }
}

const loadUsers = () => (store.getPrivate('auth.json', { users: [] }).users || []);
const saveUsers = (users) => store.savePrivate('auth.json', { users }, 'Update admin accounts');

function verify(username, password) {
  const user = loadUsers().find((u) => u.username === username);
  if (!user) { hashPassword(password || ''); return null; } // keep timing similar
  const { hash } = hashPassword(password || '', user.salt);
  const ok = crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex'));
  return ok ? user : null;
}

function sign(data) { return crypto.createHmac('sha256', SECRET).update(data).digest('base64url'); }

function issueToken(user) {
  const payload = Buffer.from(JSON.stringify({ u: user.username, v: user.version, exp: Date.now() + SESSION_HOURS * 3600e3 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!data.exp || data.exp < Date.now()) return null;
  const user = loadUsers().find((u) => u.username === data.u);
  if (!user || user.version !== data.v) return null; // password changed or user removed
  return user;
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookieHeader(value, maxAgeSec) {
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure}`;
}

// Simple in-memory brute-force protection.
const attempts = new Map();
function tooManyAttempts(ip) {
  const a = attempts.get(ip);
  if (!a) return false;
  if (Date.now() - a.first > 15 * 60e3) { attempts.delete(ip); return false; }
  return a.count >= 10;
}
function recordFailure(ip) {
  const a = attempts.get(ip) || { count: 0, first: Date.now() };
  a.count += 1; attempts.set(ip, a);
}

module.exports = {
  init, COOKIE, SESSION_HOURS, loadUsers, saveUsers, hashPassword, verify, issueToken, readToken,
  parseCookies, cookieHeader, tooManyAttempts, recordFailure, clearFailures: (ip) => attempts.delete(ip),
};
