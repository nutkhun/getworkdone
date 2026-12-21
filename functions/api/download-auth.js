// POST /api/download-auth  { app, credential }
// Checks a Google sign-in (ID token from Google Identity Services) for an app download page,
// records who signed in, and returns that app's download links.
// The links live in data/content.json (the page's "App download" section), bundled in here at build time,
// so they never appear in the public page HTML.
import content from '../../data/content.json';
import { json } from '../../lib/cf/shared.mjs';

function appConfig(appId) {
  for (const page of content.pages || []) {
    if (!page.published) continue;
    for (const s of page.sections || []) {
      if (s.type === 'appDownload' && !s.hidden && (s.data?.appId || page.slug) === appId) return s.data || {};
    }
  }
  return null;
}

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request' }, 400); }
  const app = String(b.app || '').slice(0, 60);
  const credential = String(b.credential || '');
  const cfg = appConfig(app);
  if (!cfg) return json({ error: 'Unknown app.' }, 404);
  if (!credential || credential.length > 4096) return json({ error: 'Please sign in with Google.' }, 400);

  // Google checks the token's signature and expiry for us.
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  if (!res.ok) return json({ error: 'Your Google sign-in has expired. Please sign in again.' }, 401);
  const t = await res.json();
  const clientId = cfg.googleClientId || env.GOOGLE_CLIENT_ID || '';
  if (!clientId || t.aud !== clientId) return json({ error: 'This sign-in is not valid for this page.' }, 401);
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(t.iss)) return json({ error: 'This sign-in is not valid for this page.' }, 401);
  if (String(t.email_verified) !== 'true' || !t.email) return json({ error: 'Please use a Google account with a verified email.' }, 401);

  const files = (cfg.files || []).filter((f) => f && f.url).map((f) => ({ label: f.label || 'Download', url: f.url }));

  // Record the sign-in (one record per person per app per day) when storage is set up.
  if (env.MESSAGES) {
    const day = new Date().toISOString().slice(0, 10);
    const id = `dl:${app}:${day}:${t.email.toLowerCase()}`;
    if (!(await env.MESSAGES.get(id))) {
      await env.MESSAGES.put(id, JSON.stringify({
        app, email: t.email, name: t.name || '', picture: t.picture || '',
        at: new Date().toISOString(), ready: files.length > 0,
      }));
    }
  }

  return json({ ok: true, name: t.given_name || t.name || '', email: t.email, files });
}
