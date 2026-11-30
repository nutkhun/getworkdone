'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

// Load .env if present (no dependency needed).
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env */ }

const store = require('./lib/store');
const auth = require('./lib/auth');
const { renderPage, render404 } = require('./lib/render');
const { SECTION_TYPES, emptyFor } = require('./lib/schemas');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/$/, '');
const GITHUB = store.MODE === 'github';
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ---------- static files ----------
const ALLOWED = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon', pdf: 'application/pdf' };
app.use('/uploads', (req, res, next) => {
  // Uploaded files can never run scripts, even SVGs opened directly.
  res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
  next();
}, GITHUB ? async (req, res, next) => {
  try {
    const name = path.basename(decodeURIComponent(req.path));
    const ext = name.split('.').pop().toLowerCase();
    if (!ALLOWED[ext]) return res.status(404).end();
    const buf = await store.readUpload(name);
    if (!buf) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=3600').type(ALLOWED[ext]).send(buf);
  } catch (e) { next(e); }
} : express.static(UPLOAD_DIR, { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', index: false }));

// ---------- auth helpers ----------
function currentUser(req) {
  return auth.readToken(auth.parseCookies(req.headers.cookie)[auth.COOKIE]);
}
function requireAdmin(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in again.' });
  // CSRF: state-changing calls must come from our own admin script.
  if (req.method !== 'GET' && req.get('X-Admin') !== '1') return res.status(403).json({ error: 'Bad request origin' });
  req.user = user;
  next();
}

const api = express.Router();
// Let route handlers be async: forward rejected promises to the error handler.
for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
  const orig = api[m].bind(api);
  api[m] = (route, ...fns) => orig(route, ...fns.map((fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)));
}
api.use(express.json({ limit: '15mb' }));

// ---------- admin: session ----------
api.post('/admin/login', (req, res) => {
  const ip = req.ip;
  if (auth.tooManyAttempts(ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const { username, password } = req.body || {};
  const user = auth.verify(String(username || ''), String(password || ''));
  if (!user) { auth.recordFailure(ip); return res.status(401).json({ error: 'Wrong username or password.' }); }
  auth.clearFailures(ip);
  res.set('Set-Cookie', auth.cookieHeader(auth.issueToken(user), auth.SESSION_HOURS * 3600));
  res.json({ ok: true, username: user.username });
});
api.post('/admin/logout', (req, res) => {
  res.set('Set-Cookie', auth.cookieHeader('', 0));
  res.json({ ok: true });
});
api.get('/admin/me', requireAdmin, (req, res) => res.json({ username: req.user.username, mode: store.MODE, siteUrl: SITE_URL || '/', repo: GITHUB ? process.env.GITHUB_REPO : null }));

// ---------- admin: content ----------
api.get('/admin/content', requireAdmin, async (req, res) => res.json(GITHUB ? await store.refresh() : store.getContent()));
api.put('/admin/content', requireAdmin, async (req, res) => {
  const { content, note, baseUpdatedAt } = req.body || {};
  const current = GITHUB ? await store.refresh() : store.getContent();
  if (typeof baseUpdatedAt === 'string' && baseUpdatedAt !== (current.updatedAt || '')) {
    return res.status(409).json({ error: 'Someone else saved changes since you loaded the dashboard. Reload to get their version (your edits are kept in the export).', current });
  }
  // On GitHub Pages the contact form must post to this server.
  if (GITHUB && content && content.settings && !content.settings.contactEndpoint && process.env.RENDER_EXTERNAL_URL) {
    content.settings.contactEndpoint = `${process.env.RENDER_EXTERNAL_URL.replace(/\/$/, '')}/api/contact`;
  }
  const saved = await store.saveContent(content, { author: req.user.username, note: String(note || '').slice(0, 200) });
  res.json({ ok: true, updatedAt: saved.updatedAt, message: GITHUB ? 'Published — the live site updates in about a minute.' : 'Published — the live site is updated.' });
});
api.get('/admin/schemas', requireAdmin, (req, res) => {
  const out = {};
  for (const [k, v] of Object.entries(SECTION_TYPES)) out[k] = { ...v, empty: emptyFor(v.fields) };
  res.json(out);
});
api.get('/admin/export', requireAdmin, (req, res) => {
  res.set('Content-Disposition', `attachment; filename="getworkdone-content-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(store.getContent());
});
api.post('/admin/reset', requireAdmin, async (req, res) => {
  const saved = await store.resetToSeed(req.user.username);
  res.json({ ok: true, updatedAt: saved.updatedAt });
});

// Draft previews: the admin posts unsaved content, then opens /admin/preview/<token>/<slug>.
const drafts = new Map();
api.post('/admin/preview', requireAdmin, (req, res) => {
  const content = req.body && req.body.content;
  const errors = store.validate(content);
  if (errors.length) return res.status(400).json({ error: errors.join('; ') });
  const token = crypto.randomBytes(12).toString('hex');
  drafts.set(token, { content, user: req.user.username, at: Date.now() });
  for (const [k, v] of drafts) if (Date.now() - v.at > 30 * 60e3) drafts.delete(k);
  res.json({ token });
});

// ---------- admin: revisions ----------
api.get('/admin/revisions', requireAdmin, async (req, res) => res.json(await store.listRevisions()));
api.get('/admin/revisions/:id', requireAdmin, async (req, res) => {
  const c = await store.getRevision(req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  res.json(c);
});
api.post('/admin/revisions/:id/restore', requireAdmin, async (req, res) => {
  const c = await store.getRevision(req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  const saved = await store.saveContent(c, { author: req.user.username, note: `Restored version ${req.params.id}` });
  res.json({ ok: true, updatedAt: saved.updatedAt });
});

// ---------- admin: media ----------
api.get('/admin/uploads', requireAdmin, async (req, res) => res.json(await store.listUploads()));
api.post('/admin/uploads', requireAdmin, async (req, res) => {
  const { filename, data } = req.body || {};
  const ext = String(filename || '').split('.').pop().toLowerCase();
  if (!ALLOWED[ext]) return res.status(400).json({ error: `File type .${ext} is not allowed. Use: ${Object.keys(ALLOWED).join(', ')}` });
  const buf = Buffer.from(String(data || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (!buf.length) return res.status(400).json({ error: 'Empty file' });
  if (buf.length > 10 * 1024 * 1024) return res.status(400).json({ error: 'Max file size is 10 MB' });
  const base = String(filename).replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'file';
  const name = `${base}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
  await store.putUpload(name, buf, req.user.username);
  res.json({ name, url: `/uploads/${name}` });
});
api.delete('/admin/uploads/:name', requireAdmin, async (req, res) => {
  const name = path.basename(req.params.name);
  if (name.startsWith('.') || !(await store.deleteUpload(name, req.user.username))) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

// ---------- admin: inbox ----------
api.get('/admin/messages', requireAdmin, (req, res) => res.json(store.listMessages()));
api.patch('/admin/messages/:id', requireAdmin, async (req, res) => {
  await store.updateMessages((all) => all.map((m) => (m.id === req.params.id ? { ...m, read: !!req.body.read } : m)));
  res.json({ ok: true });
});
api.delete('/admin/messages/:id', requireAdmin, async (req, res) => {
  await store.updateMessages((all) => all.filter((m) => m.id !== req.params.id));
  res.json({ ok: true });
});

// ---------- admin: accounts ----------
api.get('/admin/users', requireAdmin, (req, res) => {
  res.json(auth.loadUsers().map((u) => ({ username: u.username, createdAt: u.createdAt })));
});
api.post('/admin/users', requireAdmin, async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!/^[\w.@-]{3,60}$/.test(username)) return res.status(400).json({ error: 'Username: 3–60 letters, numbers, . _ - @' });
  if (password.length < 10) return res.status(400).json({ error: 'Password must be at least 10 characters.' });
  const users = auth.loadUsers();
  if (users.some((u) => u.username === username)) return res.status(400).json({ error: 'That username already exists.' });
  await auth.saveUsers([...users, { username, ...auth.hashPassword(password), version: 1, createdAt: new Date().toISOString() }]);
  res.json({ ok: true });
});
api.delete('/admin/users/:username', requireAdmin, async (req, res) => {
  const users = auth.loadUsers();
  if (req.params.username === req.user.username) return res.status(400).json({ error: "You can't remove your own account." });
  const next = users.filter((u) => u.username !== req.params.username);
  if (next.length === users.length) return res.status(404).json({ error: 'Not found' });
  await auth.saveUsers(next);
  res.json({ ok: true });
});
api.post('/admin/password', requireAdmin, async (req, res) => {
  const { current, next } = req.body || {};
  if (!auth.verify(req.user.username, String(current || ''))) return res.status(400).json({ error: 'Current password is wrong.' });
  if (String(next || '').length < 10) return res.status(400).json({ error: 'New password must be at least 10 characters.' });
  const users = auth.loadUsers().map((u) => (u.username === req.user.username
    ? { ...u, ...auth.hashPassword(String(next)), version: (u.version || 1) + 1 } : u));
  await auth.saveUsers(users);
  const me = users.find((u) => u.username === req.user.username);
  res.set('Set-Cookie', auth.cookieHeader(auth.issueToken(me), auth.SESSION_HOURS * 3600));
  res.json({ ok: true });
});

// ---------- public API ----------
const contactHits = new Map();
// The GitHub Pages site posts here from another origin.
const cors = (res) => res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
api.options('/contact', (req, res) => { cors(res); res.status(204).end(); });
api.post('/contact', async (req, res) => {
  cors(res);
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot: silently drop bots
  const ip = req.ip;
  const hits = (contactHits.get(ip) || []).filter((t) => Date.now() - t < 3600e3);
  if (hits.length >= 5) return res.status(429).json({ error: 'Too many messages. Please email us instead.' });
  const clean = (v, n) => String(v || '').trim().slice(0, n);
  const msg = { name: clean(b.name, 200), company: clean(b.company, 200), email: clean(b.email, 200), phone: clean(b.phone, 60), message: clean(b.message, 5000) };
  if (!msg.name || !msg.message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(msg.email)) {
    return res.status(400).json({ error: 'Please fill in your name, a valid email and a message.' });
  }
  hits.push(Date.now()); contactHits.set(ip, hits);
  await store.addMessage(msg);
  res.json({ ok: true });
});
// Read-only JSON of the published content, for any other frontend that wants it.
api.get('/content', (req, res) => {
  const c = store.getContent();
  res.set('Access-Control-Allow-Origin', '*');
  res.json({ ...c, settings: { ...c.settings, headScripts: undefined }, pages: c.pages.filter((p) => p.published) });
});

app.use('/api', api);
app.use('/api', (err, req, res, _next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File too large' });
  if (err.status === 409 && err.current) return res.status(409).json({ error: err.message, current: err.current });
  console.error(err);
  res.status(err.status && err.status < 500 ? err.status : 500).json({ error: err.status && err.status < 500 ? err.message : `Server error: ${err.message}` });
});

// ---------- admin pages ----------
const ADMIN_DIR = path.join(__dirname, 'admin');
app.get(['/admin', '/admin/'], (req, res) => {
  if (!currentUser(req)) return res.redirect('/admin/login');
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(ADMIN_DIR, 'index.html'));
});
app.get('/admin/login', (req, res) => {
  if (currentUser(req)) return res.redirect('/admin');
  res.sendFile(path.join(ADMIN_DIR, 'login.html'));
});
app.get(['/admin/preview/:token', '/admin/preview/:token/*'], (req, res) => {
  const draft = drafts.get(req.params.token);
  const user = currentUser(req);
  if (!user || !draft || draft.user !== user.username) return res.status(404).send('Preview expired. Click Preview again in the admin.');
  const slug = (req.params[0] || '').replace(/\/$/, '');
  const page = draft.content.pages.find((p) => p.slug === slug);
  res.set('Cache-Control', 'no-store');
  if (!page) return res.status(404).send(render404(draft.content));
  res.send(renderPage(draft.content, page, { preview: `/admin/preview/${req.params.token}/`, path: `/${slug}` }));
});
app.use('/admin', express.static(ADMIN_DIR, { index: false }));

// ---------- SEO helpers ----------
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /api\nSitemap: ${req.protocol}://${req.get('host')}/sitemap.xml\n`);
});
app.get('/sitemap.xml', (req, res) => {
  const base = SITE_URL || `${req.protocol}://${req.get('host')}`;
  const urls = store.getContent().pages.filter((p) => p.published).map((p) => `<url><loc>${base}/${p.slug}</loc></url>`).join('');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
});

// ---------- public pages ----------
app.get('*', (req, res) => {
  const content = store.getContent();
  const slug = decodeURIComponent(req.path).replace(/^\/+|\/+$/g, '');
  const page = content.pages.find((p) => p.slug === slug && p.published);
  if (!page) return res.status(404).send(render404(content));
  res.set('Cache-Control', 'no-cache');
  if (GITHUB) res.set('X-Robots-Tag', 'noindex'); // the real site is on GitHub Pages
  res.send(renderPage(content, page, { path: `/${slug}` }));
});

(async () => {
  await store.init();
  await auth.init();
  app.listen(PORT, () => {
    console.log(`Storage: ${store.MODE}${GITHUB ? ` (${process.env.GITHUB_REPO})` : ''}`);
    console.log(`Site:  http://localhost:${PORT}`);
    console.log(`Admin: http://localhost:${PORT}/admin`);
  });
})().catch((e) => { console.error(`Startup failed: ${e.message}`); process.exit(1); });
