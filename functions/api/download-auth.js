// POST /api/download-auth  { app, credential }
// Checks a Google sign-in (ID token from Google Identity Services) for an app download page,
// records who signed in, returns that app's download links (the page starts the right one at once)
// and emails the links too, at most once a day per person, app and version.
// The links live in data/content.json (the page's "App download" section), bundled in here at build time,
// so they never appear in the public page HTML.
import content from '../../data/content.json';
import { json } from '../../lib/cf/shared.mjs';

function appConfig(appId) {
  for (const page of content.pages || []) {
    if (!page.published) continue;
    for (const s of page.sections || []) {
      if (s.type === 'appDownload' && !s.hidden && (s.data?.appId || page.slug) === appId) return { ...s.data, page: page.slug };
    }
  }
  return null;
}

async function sendMail(env, to, name, app, cfg, files, page) {
  if (!env.MAILER) return false;
  try {
    const res = await env.MAILER.fetch('https://mailer/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(4000),
      body: JSON.stringify({ to, name, app: cfg.name || app, version: cfg.version || '', files, page, help: cfg.installHelp || '' }),
    });
    return res.ok;
  } catch { return false; }
}

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request' }, 400); }
  const app = String(b.app || '').slice(0, 60);
  const cfg = appConfig(app);
  if (!cfg) return json({ error: 'Unknown app.' }, 404);
  const { status, ...r } = await signIn({ request, env, app, cfg, credential: String(b.credential || '') });
  return json(r, status);
}

// Also used by the SVR and TEXTIN pages (lib/cf/hosted-signin.mjs). Answers { status, ok, ... } or { status, error }.
export async function signIn({ request, env, app, cfg, credential }) {
  const no = (error, status) => ({ status, error });
  if (!credential || credential.length > 4096) return no('Please sign in with Google.', 400);

  // Google checks the token's signature and expiry for us.
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  if (!res.ok) return no('Your Google sign-in has expired. Please sign in again.', 401);
  const t = await res.json();
  const clientId = cfg.googleClientId || env.GOOGLE_CLIENT_ID || '';
  if (!clientId || t.aud !== clientId) return no('This sign-in is not valid for this page.', 401);
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(t.iss)) return no('This sign-in is not valid for this page.', 401);
  if (String(t.email_verified) !== 'true' || !t.email) return no('Please use a Google account with a verified email.', 401);

  const files = (cfg.files || []).filter((f) => f && f.url)
    .map((f) => ({ label: f.label || 'Download', url: new URL(f.url, request.url).href, os: f.os || '', size: f.size || '' }));

  // Record the sign-in (one record per person per app per day) when storage is set up.
  // Trouble with the storage or the email never holds up the download.
  const name = t.given_name || t.name || '', version = String(cfg.version || '');
  let id = '', had = null;
  if (env.MESSAGES) {
    id = `dl:${app}:${new Date().toISOString().slice(0, 10)}:${t.email.toLowerCase()}`;
    try { had = JSON.parse(await env.MESSAGES.get(id)); } catch { /* not readable: as if new */ }
  }
  let emailed = !!had && had.mailed === version && files.length > 0;
  if (files.length && !emailed) {
    emailed = await sendMail(env, t.email, name, app, cfg, files, new URL(`/${cfg.page}`, request.url).href);
  }
  if (id && (!had || (emailed && had.mailed !== version))) {
    try {
      await env.MESSAGES.put(id, JSON.stringify({
        app, email: t.email, name: t.name || '', picture: t.picture || '',
        at: had?.at || new Date().toISOString(), ready: files.length > 0, ...(emailed ? { mailed: version } : {}),
      }));
    } catch { /* full for today */ }
  }

  return { status: 200, ok: true, name, email: t.email, files, emailed };
}
