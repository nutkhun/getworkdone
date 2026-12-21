// Paths that still live in the previous getworkdone.space app (a separate Cloudflare
// Worker). After getworkdone.space points at this Pages project, requests for these
// paths are passed through to that app at LEGACY_ORIGIN, so its download pages,
// Google sign-in, SVR/TEXTIN admins and Podcast Lab keep working at the same addresses.
import LEGACY_LIST from './legacy-paths.json' with { type: 'json' };
export const LEGACY_PATHS = LEGACY_LIST;

export const DEFAULT_LEGACY_ORIGIN = 'https://legacy.getworkdone.space';

export function isLegacy(pathname) {
  return LEGACY_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`) || pathname.startsWith(`${p}.`));
}


export async function proxyLegacy(request, env) {
  const url = new URL(request.url);
  const origin = new URL(env.LEGACY_ORIGIN || DEFAULT_LEGACY_ORIGIN);
  if (origin.host === url.host) return new Response('Legacy origin points at this site', { status: 508 });
  const target = new URL(url.pathname + url.search, origin);

  const headers = new Headers(request.headers);
  headers.set('X-Forwarded-Host', url.host);
  headers.set('X-Forwarded-Proto', url.protocol.replace(':', ''));
  const init = { method: request.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(request.method)) { init.body = request.body; init.duplex = 'half'; }

  let res;
  try {
    res = await fetch(target, init);
  } catch {
    return new Response('This part of the site is temporarily unavailable. Please try again in a minute.', { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }

  const out = new Headers(res.headers);
  // Keep visitors on the public address if the old app redirects to its own host.
  const loc = out.get('Location');
  if (loc) {
    try {
      const l = new URL(loc, target);
      if (l.host === origin.host) out.set('Location', `${url.protocol}//${url.host}${l.pathname}${l.search}${l.hash}`);
    } catch { /* leave as is */ }
  }
  // Cookies scoped to the old host would be rejected by browsers on the public host.
  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  if (cookies.length) {
    out.delete('Set-Cookie');
    for (const c of cookies) out.append('Set-Cookie', c.replace(/;\s*Domain=[^;]*/i, ''));
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}
