// node test/downloads-test.mjs: the download sign-in, its email and the file address, with stand-ins for Google and Cloudflare.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = new URL('../', import.meta.url), read = (f) => fs.readFileSync(new URL(f, root), 'utf8');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gwd-test-'));
const load = (name, src) => { const f = path.join(dir, name + '.mjs'); fs.writeFileSync(f, src); return import(pathToFileURL(f)); };
let fails = 0; const check = (n, ok, x) => { if (!ok) fails++; console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
await load('shared', read('lib/cf/shared.mjs'));
const auth = await load('auth', read('functions/api/download-auth.js').replace(/import content from .*;/, `const content = ${read('data/content.json')};`).replace('../../lib/cf/shared.mjs', './shared.mjs'));
const files = await load('files', read('functions/files/[[path]].js'));
const mail = await load('mail', read('workers/download-mail/index.js'));
const CLIENT = JSON.parse(read('data/content.json')).pages.find((p) => p.slug === 'takeditordownload').sections[0].data.googleClientId;

const google = { aud: CLIENT, iss: 'https://accounts.google.com', email_verified: 'true', email: 'Visitor@example.com', name: 'A <b> Visitor', given_name: 'A <b>' };
globalThis.fetch = async (u) => String(u).startsWith('https://oauth2.googleapis.com/tokeninfo') ? Response.json(google) : new Response('', { status: 500 });
const kv = new Map(), sent = []; let mailOk = true;
const EMAIL = { send: async (m) => { if (!mailOk) throw new Error('no'); sent.push(m); } };
const env = { MESSAGES: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } }, MAILER: { fetch: (u, o) => mail.default.fetch(new Request(u, o), { EMAIL, MAIL_FROM: 'hello@getworkdone.space' }) } };
const ask = async (app = 'takeditor', e = env) => { const r = await auth.onRequestPost({ request: new Request('https://getworkdone.space/api/download-auth', { method: 'POST', body: JSON.stringify({ app, credential: 'x' }) }), env: e }); return { status: r.status, ...(await r.json()) }; };

mailOk = false; let r = await ask();
check('the email fails: the download is there all the same', r.ok && r.files.length === 2 && r.emailed === false, r);
mailOk = true; r = await ask();
check('signed in: both files, for Windows and Android', r.ok && r.files[0].os === 'win' && r.files[0].url === 'https://getworkdone.space/files/takeditor/Takeditor-V9.exe' && r.files[1].os === 'android' && r.emailed, r);
check('one email with both links', sent.length === 1 && sent[0].to === 'Visitor@example.com' && r.files.every((f) => sent[0].html.includes(f.url) && sent[0].text.includes(f.url)), sent);
check('a name can’t put HTML in the email', !sent[0].html.includes('A <b>'));
await ask(); check('again the same day: no second email', sent.length === 1);
r = await ask('takeditor', {}); check('no storage and no mail set up: still downloads', r.ok && r.files.length === 2 && !r.emailed, r);
r = await ask('blackhole-timer'); check('an app without files yet: none, and no email', r.ok && r.files.length === 0 && sent.length === 1, r);
google.aud = 'other'; check('a sign-in for another site is refused', (await ask()).status === 401); google.aud = CLIENT;
google.email_verified = 'false'; check('an unverified email is refused', (await ask()).status === 401); google.email_verified = 'true';

// SVR and TEXTIN: hosted here, until their own admin (old Worker) holds the same version or a newer one
await load('hosted-apps', read('lib/cf/hosted-apps.mjs'));
const hosted = await load('hosted-signin', read('lib/cf/hosted-signin.mjs').replace('../../functions/api/download-auth.js', './auth.mjs'));
const { useHosted, showHosted } = await import(pathToFileURL(path.join(dir, 'hosted-apps.mjs')));
const SVR = (v) => `<span>ฟรี · Windows 10 &amp; 11 · v${v}</span>`, soon = '<span class="v"><span class="l-en">Coming soon</span><span class="l-th">เร็ว ๆ นี้</span></span>';
const TEXTIN = `<article class="p"><h3>Windows</h3>${soon}</article><article class="p"><h3>Mac</h3>${soon}</article>`;
check('SVR 2.7.0 in its admin: the file here is newer', useHosted('svr', SVR('2.7.0')) && showHosted('svr', SVR('2.7.0')) === SVR('2.9.2'));
check('SVR 2.9.2, 2.10 or 3.0.1 in its admin: that one is used', !useHosted('svr', SVR('2.9.2')) && !useHosted('svr', SVR('2.10.0')) && !useHosted('svr', SVR('3.0.1')));
check('TEXTIN: the page names both versions', useHosted('textin', TEXTIN) && /Windows<\/h3><span class="v">v1\.0\.3<.*Mac<\/h3><span class="v">v1\.0\.5</.test(showHosted('textin', TEXTIN)) && !useHosted('textin', TEXTIN.replaceAll(soon, 'v1.0.6')));
let legacy = SVR('2.7.0'); const google0 = globalThis.fetch;
globalThis.fetch = async (u, o) => String(u).endsWith('/svrdownload') || String(u).endsWith('/textindownload') ? (legacy === null ? Promise.reject(new Error('down')) : new Response(legacy)) : google0(u, o);
const into = async (app, credential = 'x') => { const x = await hosted.hostedSignin(app)({ request: new Request('https://getworkdone.space/x', { method: 'POST', body: JSON.stringify({ credential }) }), env }); return { status: x.status, ...(x.status === 404 ? {} : await x.json()) }; };
sent.length = 0; r = await into('svr');
check('SVR: signed in, the file at once and one email', r.ok && r.download === 'https://getworkdone.space/files/svr/SVR-webcam-V2.9.2.exe' && r.version === '2.9.2' && r.emailFailed === false && sent.length === 1 && sent[0].html.includes(r.download) && sent[0].subject === 'Your SVR 2.9.2 download', r);
legacy = TEXTIN; r = await into('textin');
check('TEXTIN: both computers, one email with both', r.ok && r.win.url.endsWith('/files/textin/TEXTIN-Setup-1.0.3.exe') && r.mac.url.endsWith('/files/textin/TEXTIN-1.0.5.dmg') && r.mac.version === '1.0.5' && sent.length === 2 && sent[1].html.includes(r.win.url) && sent[1].html.includes(r.mac.url) && sent[1].subject === 'Your TEXTIN download', r);
await into('textin'); check('TEXTIN again the same day: no second email', sent.length === 2);
legacy = SVR('2.9.3'); check('a newer SVR in its admin: left to the old Worker', (await into('svr')).status === 404);
legacy = null; check('the old Worker is down: still downloads', (await into('svr')).ok === true);
check('no sign-in: refused, no link', (r = await into('svr', '')).status === 400 && !r.ok && !r.download, r);
google.aud = 'other'; check('a sign-in for another site: refused, no link', (r = await into('textin')).status === 401 && !r.ok && !r.win, r); google.aud = CLIENT;
globalThis.fetch = google0;

const data = 'abcdefghij';
const DOWNLOADS = { get: async (k, o) => { if (k !== 'a/b.exe') return null; let range; const m = o && /bytes=(\d*)-(\d*)/.exec(o.range.get('range')); if (m) range = m[1] === '' ? { suffix: +m[2] } : { offset: +m[1], ...(m[2] ? { length: +m[2] - +m[1] + 1 } : {}) }; const s = !range ? 0 : range.suffix !== undefined ? data.length - range.suffix : range.offset; return { size: data.length, httpEtag: '"e"', range: range && { offset: undefined, length: undefined, suffix: undefined, ...range }, body: data.slice(s, range?.length ? s + range.length : undefined) }; }, head: async (k) => k === 'a/b.exe' ? { size: 10, httpEtag: '"e"' } : null };
const get = (p, range) => files.onRequestGet({ request: new Request('https://x/', { headers: range ? { range } : {} }), params: { path: p }, env: { DOWNLOADS } });
let f = await get(['a', 'b.exe']); check('a file is saved, not shown', f.status === 200 && f.headers.get('content-length') === '10' && f.headers.get('content-disposition') === 'attachment; filename="b.exe"' && await f.text() === data);
f = await get(['a', 'b.exe'], 'bytes=4-'); check('a broken download goes on', f.status === 206 && f.headers.get('content-range') === 'bytes 4-9/10' && await f.text() === 'efghij', f.headers.get('content-range'));
f = await get(['a', 'b.exe'], 'bytes=2-3'); check('a part', f.status === 206 && f.headers.get('content-range') === 'bytes 2-3/10' && await f.text() === 'cd');
check('no such file', (await get(['a', 'c.exe'])).status === 404);
fs.rmSync(dir, { recursive: true });
console.log(fails ? `FAILED ${fails}` : 'ALL OK'); process.exit(fails ? 1 : 0);
