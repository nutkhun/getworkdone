// The sign-in of the SVR and TEXTIN pages, answered here while this site hosts the newest installers.
import { HOSTED, useHosted } from './hosted-apps.mjs';
import { signIn } from '../../functions/api/download-auth.js';
import { json } from './shared.mjs';

export const hostedSignin = (app) => async ({ request, env }) => {
  const legacy = env.LEGACY_ORIGIN || 'https://getworkdone.cvwow.workers.dev';
  const html = await fetch(`${legacy}/${HOSTED[app].page}`, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
  if (!useHosted(app, html)) return new Response(null, { status: 404 });   // functions/_middleware.js passes it to the old Worker

  let b;
  try { b = await request.json(); } catch { return json({ ok: false, error: 'Invalid request' }, 400); }
  const { status, ...r } = await signIn({ request, env, app, cfg: HOSTED[app], credential: String(b.credential || '') });
  if (!r.ok) return json({ ok: false, error: r.error }, status);
  const pick = (os) => { const i = HOSTED[app].files.findIndex((f) => f.os === os); return i < 0 ? undefined : { url: r.files[i].url, version: HOSTED[app].files[i].version, size: r.files[i].size }; };
  const win = pick('win'), out = { ok: true, name: r.name, email: r.email, emailFailed: !r.emailed };
  return json(app === 'svr' ? { ...out, download: win.url, version: win.version, size: win.size } : { ...out, win, mac: pick('mac') });
};
