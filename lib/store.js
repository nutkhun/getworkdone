// Content, uploads, messages and private admin data.
// STORAGE=local (default): files on this server's disk.
// STORAGE=github: content & uploads are committed to the repo (GitHub Pages rebuilds the site);
//                 accounts & messages are stored encrypted on a separate branch.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MODE = process.env.STORAGE === 'github' ? 'github' : 'local';
const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const CONTENT_PATH = 'data/content.json';
const SEED = path.join(ROOT, 'data', 'seed.json');
const UPLOAD_DIR = path.join(ROOT, 'public', 'uploads');
const REV_DIR = path.join(DATA_DIR, 'revisions');
const PRIVATE_BRANCH = process.env.GITHUB_DATA_BRANCH || 'admin-data';
const MAX_REVISIONS = 100;
const gh = MODE === 'github' ? require('./github') : null;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
if (MODE === 'local') fs.mkdirSync(REV_DIR, { recursive: true });

function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
const seedContent = () => readJson(SEED, null);

// Serialize writes so two requests never race on the same file.
let queue = Promise.resolve();
const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

// ------------------------------------------------------------------ encryption (github mode)
function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 24) throw new Error('SESSION_SECRET (24+ characters) is required when STORAGE=github');
  return crypto.createHash('sha256').update(`${secret}:admin-data`).digest();
}
function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj)), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
}
function decrypt(text) {
  const o = JSON.parse(text);
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(o.iv, 'base64'));
  d.setAuthTag(Buffer.from(o.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(o.data, 'base64')), d.final()]).toString());
}

// ------------------------------------------------------------------ content
let cache = null;      // current content
let cacheSha = null;   // github blob sha of data/content.json
let cacheAt = 0;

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
      else if (!/^[a-z0-9-]*(\/[a-z0-9-]+)*$/.test(p.slug)) errors.push(`page "${p.title}": address may only use a-z, 0-9, - and /`);
      else if (slugs.has(p.slug)) errors.push(`two pages use the address "/${p.slug}"`);
      slugs.add(p.slug);
      if (!Array.isArray(p.sections)) errors.push(`page "${p.title}": sections must be a list`);
    });
  }
  return errors;
}

async function refresh() {
  if (MODE === 'local') {
    const file = path.join(ROOT, CONTENT_PATH);
    if (!fs.existsSync(file)) writeAtomic(file, fs.readFileSync(SEED, 'utf8'));
    cache = readJson(file, null);
    if (!cache) throw new Error(`Could not parse ${file}`);
  } else {
    const f = await gh.getFile(CONTENT_PATH);
    if (f) { cache = JSON.parse(f.buf.toString('utf8')); cacheSha = f.sha; } else { cache = seedContent(); cacheSha = null; }
  }
  cacheAt = Date.now();
  return cache;
}

// Synchronous read for page rendering; refreshes in the background in github mode.
function getContent() {
  if (MODE === 'github' && Date.now() - cacheAt > 60e3) { cacheAt = Date.now(); refresh().catch((e) => console.error('Content refresh failed:', e.message)); }
  return cache;
}

function saveContent(next, { author = 'admin', note = '' } = {}) {
  return serial(async () => {
    const errors = validate(next);
    if (errors.length) { const e = new Error(errors.join('; ')); e.status = 400; throw e; }
    next.updatedAt = new Date().toISOString();
    const text = `${JSON.stringify(next, null, 2)}\n`;
    if (MODE === 'local') {
      const id = `${new Date().toISOString().replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`;
      writeAtomic(path.join(REV_DIR, `${id}.json`), JSON.stringify({ author, note, savedAt: new Date().toISOString(), content: cache }));
      const files = fs.readdirSync(REV_DIR).filter((f) => f.endsWith('.json')).sort();
      for (const f of files.slice(0, Math.max(0, files.length - MAX_REVISIONS))) fs.unlinkSync(path.join(REV_DIR, f));
      writeAtomic(path.join(ROOT, CONTENT_PATH), text);
    } else {
      const msg = `${note ? `Content: ${note}` : 'Update site content'}\n\nPublished by ${author} from the admin dashboard.`;
      try {
        const out = await gh.putFile(CONTENT_PATH, Buffer.from(text), msg, cacheSha);
        cacheSha = out.sha;
      } catch (e) {
        if (e.status === 409 || e.status === 422) {
          await refresh();
          const c = new Error('The content changed on GitHub since you loaded it. Reload to get the latest version.');
          c.status = 409; c.current = cache; throw c;
        }
        throw e;
      }
    }
    cache = next; cacheAt = Date.now();
    return next;
  });
}

async function listRevisions() {
  if (MODE === 'local') {
    return fs.readdirSync(REV_DIR).filter((f) => f.endsWith('.json')).sort().reverse().map((f) => {
      const r = readJson(path.join(REV_DIR, f), {});
      return { id: f.replace(/\.json$/, ''), savedAt: r.savedAt, author: r.author, note: r.note || 'Previous version' };
    });
  }
  const commits = await gh.listCommits(CONTENT_PATH, 60);
  return commits.map((c, i) => {
    const [first, ...rest] = c.commit.message.split('\n');
    const by = rest.join('\n').match(/Published by (.+?) from the admin/);
    return { id: c.sha, savedAt: c.commit.author.date, author: by ? by[1] : (c.author?.login || c.commit.author.name), note: `${first}${i === 0 ? ' (current)' : ''}` };
  });
}

async function getRevision(id) {
  if (MODE === 'local') {
    if (!/^[\w-]+$/.test(id)) return null;
    const r = readJson(path.join(REV_DIR, `${id}.json`), null);
    return r && r.content;
  }
  if (!/^[0-9a-f]{7,40}$/.test(id)) return null;
  const f = await gh.getFile(CONTENT_PATH, id);
  return f ? JSON.parse(f.buf.toString('utf8')) : null;
}

const resetToSeed = (author) => saveContent(seedContent(), { author, note: 'Reset to original content' });

// ------------------------------------------------------------------ uploads
const uploadCache = new Map(); // github mode: name -> Buffer
const UPLOAD_CACHE_MAX = 80 * 1024 * 1024;

async function listUploads() {
  if (MODE === 'local') {
    return fs.readdirSync(UPLOAD_DIR).filter((f) => !f.startsWith('.')).map((f) => {
      const st = fs.statSync(path.join(UPLOAD_DIR, f));
      return { name: f, url: `/uploads/${f}`, size: st.size, uploadedAt: st.mtime };
    }).sort((a, b) => b.uploadedAt - a.uploadedAt);
  }
  const items = await gh.listDir('public/uploads');
  return items.filter((i) => i.type === 'file' && !i.name.startsWith('.'))
    .map((i) => ({ name: i.name, url: `/uploads/${i.name}`, size: i.size, uploadedAt: null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function putUpload(name, buf, author) {
  if (MODE === 'local') { fs.writeFileSync(path.join(UPLOAD_DIR, name), buf); return Promise.resolve(); }
  return serial(async () => {
    await gh.putFile(`public/uploads/${name}`, buf, `Upload ${name}\n\nUploaded by ${author} from the admin dashboard.`);
    uploadCache.set(name, buf);
  });
}

function deleteUpload(name, author) {
  if (MODE === 'local') {
    const file = path.join(UPLOAD_DIR, name);
    if (!fs.existsSync(file)) return Promise.resolve(false);
    fs.unlinkSync(file); return Promise.resolve(true);
  }
  return serial(async () => {
    const items = await gh.listDir('public/uploads');
    const item = items.find((i) => i.name === name);
    if (!item) return false;
    await gh.deleteFile(`public/uploads/${name}`, item.sha, `Delete ${name}\n\nDeleted by ${author} from the admin dashboard.`);
    uploadCache.delete(name);
    return true;
  });
}

async function readUpload(name) {
  if (uploadCache.has(name)) return uploadCache.get(name);
  const buf = await gh.getRaw(`public/uploads/${name}`);
  if (buf) {
    let total = [...uploadCache.values()].reduce((n, b) => n + b.length, 0);
    for (const k of uploadCache.keys()) { if (total + buf.length <= UPLOAD_CACHE_MAX) break; total -= uploadCache.get(k).length; uploadCache.delete(k); }
    uploadCache.set(name, buf);
  }
  return buf;
}

// ------------------------------------------------------------------ private data (accounts, messages)
const privCache = new Map();
const privSha = new Map();

async function loadPrivate(name, fallback) {
  if (MODE === 'local') { const v = readJson(path.join(DATA_DIR, name), fallback); privCache.set(name, v); return v; }
  const f = await gh.getFile(`${name}.enc`, PRIVATE_BRANCH);
  let v = fallback;
  if (f) {
    try { v = decrypt(f.buf.toString('utf8')); } catch {
      throw new Error(`Cannot decrypt ${name} on the "${PRIVATE_BRANCH}" branch: SESSION_SECRET is not the one it was saved with. Restore the old SESSION_SECRET, or delete ${name}.enc on that branch to start over (this removes the admin accounts or the messages it holds).`);
    }
  }
  if (f) privSha.set(name, f.sha);
  privCache.set(name, v);
  return v;
}
const getPrivate = (name, fallback) => (privCache.has(name) ? privCache.get(name) : fallback);

function savePrivate(name, value, message) {
  privCache.set(name, value);
  if (MODE === 'local') { writeAtomic(path.join(DATA_DIR, name), JSON.stringify(value, null, 2)); return Promise.resolve(); }
  return serial(async () => {
    const out = await gh.putFile(`${name}.enc`, Buffer.from(encrypt(privCache.get(name))), message, privSha.get(name), PRIVATE_BRANCH);
    privSha.set(name, out.sha);
  });
}

const listMessages = () => getPrivate('messages.json', []);
function addMessage(m) {
  const all = [{ id: crypto.randomUUID(), receivedAt: new Date().toISOString(), read: false, ...m }, ...listMessages()].slice(0, 5000);
  return savePrivate('messages.json', all, 'New contact message');
}
const updateMessages = (fn) => savePrivate('messages.json', fn(listMessages()), 'Update messages');

// ------------------------------------------------------------------ startup
async function init() {
  if (MODE === 'github') {
    if (!gh.REPO || !gh.TOKEN) throw new Error('STORAGE=github needs GITHUB_REPO (owner/name) and GITHUB_TOKEN');
    key(); // fail fast without SESSION_SECRET
    await gh.checkAccess();
    await gh.ensureBranch(PRIVATE_BRANCH);
  }
  await refresh();
  await loadPrivate('messages.json', []);
}

module.exports = {
  MODE, DATA_DIR, init, refresh, getContent, saveContent, validate, listRevisions, getRevision, resetToSeed,
  listUploads, putUpload, deleteUpload, readUpload, loadPrivate, getPrivate, savePrivate,
  listMessages, addMessage, updateMessages, readJson, writeAtomic,
};
