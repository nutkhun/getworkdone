// File-backed content store with automatic revision history.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const CONTENT = path.join(DATA_DIR, 'content.json');
const SEED = path.join(__dirname, '..', 'data', 'seed.json');
const REV_DIR = path.join(DATA_DIR, 'revisions');
const MESSAGES = path.join(DATA_DIR, 'messages.json');
const MAX_REVISIONS = 100;

fs.mkdirSync(REV_DIR, { recursive: true });

function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

let cache = null;

function getContent() {
  if (cache) return cache;
  if (!fs.existsSync(CONTENT)) writeAtomic(CONTENT, fs.readFileSync(SEED, 'utf8'));
  cache = readJson(CONTENT, null);
  if (!cache) throw new Error(`Could not parse ${CONTENT}`);
  return cache;
}

function validate(c) {
  const errors = [];
  if (!c || typeof c !== 'object') return ['Content must be an object'];
  if (!c.settings || typeof c.settings !== 'object') errors.push('settings is missing');
  if (!c.nav || !Array.isArray(c.nav.items)) errors.push('nav.items must be a list');
  if (!c.footer || typeof c.footer !== 'object') errors.push('footer is missing');
  if (!Array.isArray(c.pages)) errors.push('pages must be a list');
  else {
    const slugs = new Set();
    c.pages.forEach((p, i) => {
      if (typeof p.slug !== 'string') errors.push(`page ${i + 1}: slug must be text`);
      else if (!/^[a-z0-9-]*(\/[a-z0-9-]+)*$/.test(p.slug)) errors.push(`page "${p.title}": slug may only use a-z, 0-9, - and /`);
      else if (slugs.has(p.slug)) errors.push(`two pages use the address "/${p.slug}"`);
      slugs.add(p.slug);
      if (!Array.isArray(p.sections)) errors.push(`page "${p.title}": sections must be a list`);
    });
  }
  return errors;
}

function saveContent(next, { author = 'admin', note = '' } = {}) {
  const errors = validate(next);
  if (errors.length) { const e = new Error(errors.join('; ')); e.status = 400; throw e; }
  // Snapshot the current version before overwriting it.
  const current = getContent();
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`;
  writeAtomic(path.join(REV_DIR, `${id}.json`), JSON.stringify({ author, note, savedAt: new Date().toISOString(), content: current }));
  pruneRevisions();
  next.updatedAt = new Date().toISOString();
  writeAtomic(CONTENT, JSON.stringify(next, null, 2));
  cache = next;
  return next;
}

function pruneRevisions() {
  const files = fs.readdirSync(REV_DIR).filter((f) => f.endsWith('.json')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - MAX_REVISIONS))) fs.unlinkSync(path.join(REV_DIR, f));
}

function listRevisions() {
  return fs.readdirSync(REV_DIR).filter((f) => f.endsWith('.json')).sort().reverse().map((f) => {
    const r = readJson(path.join(REV_DIR, f), {});
    return { id: f.replace(/\.json$/, ''), savedAt: r.savedAt, author: r.author, note: r.note };
  });
}

function getRevision(id) {
  if (!/^[\w-]+$/.test(id)) return null;
  const r = readJson(path.join(REV_DIR, `${id}.json`), null);
  return r && r.content;
}

function resetToSeed(author) {
  return saveContent(readJson(SEED, null), { author, note: 'Reset to original content' });
}

// ---- contact form messages ----
function listMessages() { return readJson(MESSAGES, []); }
function addMessage(m) {
  const all = listMessages();
  all.unshift({ id: crypto.randomUUID(), receivedAt: new Date().toISOString(), read: false, ...m });
  writeAtomic(MESSAGES, JSON.stringify(all.slice(0, 5000), null, 2));
}
function updateMessages(fn) {
  const all = fn(listMessages());
  writeAtomic(MESSAGES, JSON.stringify(all, null, 2));
  return all;
}

module.exports = {
  DATA_DIR, getContent, saveContent, validate, listRevisions, getRevision, resetToSeed,
  listMessages, addMessage, updateMessages, readJson, writeAtomic,
};
